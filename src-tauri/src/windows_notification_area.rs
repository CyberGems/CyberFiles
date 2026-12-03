//! Opens the Windows tray-icon settings page. On Windows 10, Settings lands on
//! the parent Taskbar page, so this invokes the nested "Select which icons
//! appear on the taskbar" hyperlink via UI Automation on a dedicated STA thread.
//!
//! Do **not** launch the legacy Control Panel CLSID (`{05d7b0f4-…}`): that
//! applet is hosted by explorer.exe and can crash Explorer on Windows 10.

use windows::core::{w, BSTR, BOOL, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern,
    TreeScope_Descendants, UIA_ButtonControlTypeId, UIA_ControlTypePropertyId,
    UIA_HyperlinkControlTypeId, UIA_InvokePatternId,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetWindowTextW,
    GetWindowThreadProcessId, IsWindowVisible, SW_SHOWNORMAL,
};

const TASKBAR_SETTINGS_URI: PCWSTR = w!("ms-settings:taskbar");

const ICON_LIST_LINK_FRAGMENTS: &[&str] = &[
    "icons appear on the taskbar",
    "iconos que aparecen",
    "iconos que aparecer",
    "seleccionar qué iconos",
    "seleccionar que iconos",
    "seleccionar los iconos",
    "symbole in der taskleiste",
    "icônes qui s'affichent",
    "icones qui s'affichent",
    "icone da visualizzare sulla barra",
    "ícones que aparecem na barra",
    "icones que aparecem na barra",
    "タスク",
    "选择哪些图标",
    "選擇哪些圖示",
];

const ICON_LIST_PAGE_FRAGMENTS: &[&str] = &[
    "always show all icons in the notification area",
    "mostrar siempre todos los iconos",
    "alle symbole im infobereich",
    "toujours afficher toutes les icônes",
    "toujours afficher toutes les icones",
    "mostra sempre tutte le icone nell'area di notifica",
    "sempre mostrar todos os ícones na área de notificação",
    "sempre mostrar todos os icones na area de notificacao",
    "通知領域",
    "始终在通知区域",
    "始終在通知區域",
];

const SETTINGS_WINDOW_TITLES: &[&str] = &[
    "Settings",
    "Configuración",
    "Einstellungen",
    "Paramètres",
    "Impostazioni",
    "Configurações",
    "設定",
    "设置",
];

#[repr(C)]
struct RtlOsVersionInfoExW {
    dw_os_version_info_size: u32,
    dw_major_version: u32,
    dw_minor_version: u32,
    dw_build_number: u32,
    dw_platform_id: u32,
    sz_csd_version: [u16; 128],
    w_service_pack_major: u16,
    w_service_pack_minor: u16,
    w_suite_mask: u16,
    w_product_type: u8,
    w_reserved: u8,
}

#[link(name = "ntdll")]
extern "system" {
    fn RtlGetVersion(lp_version_information: *mut RtlOsVersionInfoExW) -> i32;
}

/// Open Taskbar settings. On Windows 10, also invoke the nested
/// "Select which icons appear on the taskbar" hyperlink via UI Automation.
pub fn open_icon_settings() {
    if !try_start_uri() {
        eprintln!("[CyberFiles] tray.open-icon-settings: failed to launch ms-settings:taskbar");
        return;
    }
    if is_windows_11_or_later() {
        return;
    }
    // Dedicated STA thread: UWP Settings Invoke is unreliable from a random worker pool.
    let _ = std::thread::Builder::new()
        .name("cyberfiles-tray-icon-settings".into())
        .spawn(|| {
            if let Err(e) = try_open_icon_list_page() {
                eprintln!("[CyberFiles] tray.open-icon-list: {e}");
            }
        });
}

fn is_windows_11_or_later() -> bool {
    let mut info = RtlOsVersionInfoExW {
        dw_os_version_info_size: std::mem::size_of::<RtlOsVersionInfoExW>() as u32,
        dw_major_version: 0,
        dw_minor_version: 0,
        dw_build_number: 0,
        dw_platform_id: 0,
        sz_csd_version: [0; 128],
        w_service_pack_major: 0,
        w_service_pack_minor: 0,
        w_suite_mask: 0,
        w_product_type: 0,
        w_reserved: 0,
    };
    let status = unsafe { RtlGetVersion(&mut info) };
    status == 0 && info.dw_build_number >= 22000
}

fn try_start_uri() -> bool {
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            TASKBAR_SETTINGS_URI,
            None,
            None,
            SW_SHOWNORMAL,
        )
    };
    result.0 as usize > 32
}

fn try_open_icon_list_page() -> Result<(), String> {
    let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if hr.is_err() && hr.0 != 0x80010106u32 as i32 {
        eprintln!("[CyberFiles] tray.open-icon-list: CoInitializeEx {hr:?}");
    }

    let automation: IUIAutomation = unsafe {
        CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
            .map_err(|e| format!("CUIAutomation: {e}"))?
    };

    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(12);
    while std::time::Instant::now() < deadline {
        if let Some(window) = find_settings_window(&automation) {
            if has_named_fragment(&automation, &window, ICON_LIST_PAGE_FRAGMENTS) {
                return Ok(());
            }
            if try_invoke_icon_list_link(&automation, &window) {
                return Ok(());
            }
        }
        std::thread::sleep(std::time::Duration::from_millis(250));
    }
    Ok(())
}

fn find_settings_window(automation: &IUIAutomation) -> Option<IUIAutomationElement> {
    let hwnd = find_system_settings_hwnd()?;
    if let Some(core) = find_descendant_by_class(hwnd, w!("Windows.UI.Core.CoreWindow")) {
        if let Ok(el) = unsafe { automation.ElementFromHandle(core) } {
            return Some(el);
        }
    }
    unsafe { automation.ElementFromHandle(hwnd) }.ok()
}

fn find_descendant_by_class(parent: HWND, class_name: PCWSTR) -> Option<HWND> {
    if let Ok(direct) = unsafe { FindWindowExW(Some(parent), None, class_name, PCWSTR::null()) } {
        if !direct.is_invalid() {
            return Some(direct);
        }
    }
    let mut child: Option<HWND> = None;
    loop {
        let Ok(next) = (unsafe { FindWindowExW(Some(parent), child, PCWSTR::null(), PCWSTR::null()) })
        else {
            break;
        };
        if next.is_invalid() {
            break;
        }
        if let Some(nested) = find_descendant_by_class(next, class_name) {
            return Some(nested);
        }
        child = Some(next);
    }
    None
}

fn find_system_settings_hwnd() -> Option<HWND> {
    let own_pid = unsafe { GetCurrentProcessId() };
    for title in SETTINGS_WINDOW_TITLES {
        let wide: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
        if let Ok(hwnd) =
            unsafe { FindWindowW(w!("ApplicationFrameWindow"), PCWSTR::from_raw(wide.as_ptr())) }
        {
            if hwnd_is_candidate(hwnd, own_pid) {
                return Some(hwnd);
            }
        }
    }
    enum_system_settings_hwnd(own_pid)
}

struct EnumState {
    own_pid: u32,
    found: HWND,
}

fn enum_system_settings_hwnd(own_pid: u32) -> Option<HWND> {
    let mut state = EnumState {
        own_pid,
        found: HWND::default(),
    };
    let _ = unsafe { EnumWindows(Some(enum_settings_proc), LPARAM(&mut state as *mut _ as isize)) };
    if state.found.is_invalid() {
        None
    } else {
        Some(state.found)
    }
}

unsafe extern "system" fn enum_settings_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let state = unsafe { &mut *(lparam.0 as *mut EnumState) };
    if !hwnd_is_candidate(hwnd, state.own_pid) {
        return BOOL(1);
    }
    if window_class(hwnd) != "ApplicationFrameWindow" {
        return BOOL(1);
    }
    let title = window_title(hwnd);
    if is_settings_window_title(&title) {
        state.found = hwnd;
        return BOOL(0);
    }
    BOOL(1)
}

fn hwnd_is_candidate(hwnd: HWND, own_pid: u32) -> bool {
    if hwnd.is_invalid() || !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        return false;
    }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid != 0 && pid != own_pid
}

fn window_class(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let len = unsafe { GetClassNameW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn window_title(hwnd: HWND) -> String {
    let mut buf = [0u16; 256];
    let len = unsafe { GetWindowTextW(hwnd, &mut buf) };
    if len <= 0 {
        return String::new();
    }
    String::from_utf16_lossy(&buf[..len as usize])
}

fn try_invoke_icon_list_link(automation: &IUIAutomation, window: &IUIAutomationElement) -> bool {
    for control_type in [UIA_HyperlinkControlTypeId.0, UIA_ButtonControlTypeId.0] {
        if invoke_matching(automation, window, Some(control_type)) {
            return true;
        }
    }
    invoke_matching(automation, window, None)
}

fn invoke_matching(
    automation: &IUIAutomation,
    window: &IUIAutomationElement,
    control_type: Option<i32>,
) -> bool {
    let condition = if let Some(ct) = control_type {
        let type_var = VARIANT::from(ct);
        match unsafe { automation.CreatePropertyCondition(UIA_ControlTypePropertyId, &type_var) } {
            Ok(c) => c,
            Err(_) => return false,
        }
    } else {
        match unsafe { automation.CreateTrueCondition() } {
            Ok(c) => c,
            Err(_) => return false,
        }
    };
    let Ok(nodes) = (unsafe { window.FindAll(TreeScope_Descendants, &condition) }) else {
        return false;
    };
    let Ok(count) = (unsafe { nodes.Length() }) else {
        return false;
    };
    for i in 0..count {
        let Ok(node) = (unsafe { nodes.GetElement(i) }) else {
            continue;
        };
        let name = unsafe { node.CurrentName() }
            .map(|n: BSTR| n.to_string())
            .unwrap_or_default();
        if name.is_empty() || !is_icon_list_link(&name) {
            continue;
        }
        if let Ok(invoke) =
            unsafe { node.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId) }
        {
            if unsafe { invoke.Invoke() }.is_ok() {
                return true;
            }
        }
    }
    false
}

fn has_named_fragment(
    automation: &IUIAutomation,
    window: &IUIAutomationElement,
    fragments: &[&str],
) -> bool {
    let Ok(true_cond) = (unsafe { automation.CreateTrueCondition() }) else {
        return false;
    };
    let Ok(nodes) = (unsafe { window.FindAll(TreeScope_Descendants, &true_cond) }) else {
        return false;
    };
    let Ok(count) = (unsafe { nodes.Length() }) else {
        return false;
    };
    for i in 0..count {
        let Ok(node) = (unsafe { nodes.GetElement(i) }) else {
            continue;
        };
        let name = unsafe { node.CurrentName() }
            .map(|n: BSTR| n.to_string())
            .unwrap_or_default();
        if !name.is_empty() && contains_any(&name, fragments) {
            return true;
        }
    }
    false
}

pub(crate) fn is_icon_list_link(name: &str) -> bool {
    contains_any(name, ICON_LIST_LINK_FRAGMENTS)
}

pub(crate) fn is_icon_list_page(name: &str) -> bool {
    contains_any(name, ICON_LIST_PAGE_FRAGMENTS)
}

pub(crate) fn is_settings_window_title(title: &str) -> bool {
    contains_any(title, SETTINGS_WINDOW_TITLES)
}

fn contains_any(text: &str, fragments: &[&str]) -> bool {
    let lower = text.to_lowercase();
    fragments.iter().any(|f| lower.contains(&f.to_lowercase()))
}

#[cfg(test)]
mod tests {
    use super::{is_icon_list_link, is_icon_list_page, is_settings_window_title};

    #[test]
    fn matches_icon_list_link_in_supported_locales() {
        for label in [
            "Select which icons appear on the taskbar",
            "Seleccionar los iconos que aparecerán en la barra de tareas",
            "Seleccionar qué iconos aparecen en la barra de tareas",
            "Sélectionner les icônes qui s'affichent dans la barre des tâches",
            "Symbole in der Taskleiste auswählen",
            "Seleziona le icone da visualizzare sulla barra delle applicazioni",
            "Selecione os ícones que aparecem na barra de tarefas",
        ] {
            assert!(is_icon_list_link(label), "expected match for {label}");
        }
        assert!(!is_icon_list_link("Lock the taskbar"));
    }

    #[test]
    fn matches_icon_list_page_in_supported_locales() {
        for label in [
            "Always show all icons in the notification area",
            "Mostrar siempre todos los iconos en el área de notificación",
            "Toujours afficher toutes les icônes dans la zone de notification",
            "Immer alle Symbole im Infobereich anzeigen",
            "Mostra sempre tutte le icone nell'area di notifica",
            "Sempre mostrar todos os ícones na área de notificação",
        ] {
            assert!(is_icon_list_page(label), "expected match for {label}");
        }
        assert!(!is_icon_list_page("Taskbar settings"));
    }

    #[test]
    fn matches_settings_window_titles() {
        for title in [
            "Settings",
            "Configuración",
            "Einstellungen",
            "Paramètres",
            "Impostazioni",
            "Configurações",
        ] {
            assert!(is_settings_window_title(title), "expected match for {title}");
        }
        assert!(!is_settings_window_title("CyberFiles"));
    }
}
