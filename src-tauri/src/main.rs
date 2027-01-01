#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

mod dev_tray_badge;
mod github_star;
mod github_star_cli;
mod languages;

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, VecDeque},
    fs,
    io::{self, Cursor, Read, Write},
    path::{Path, PathBuf},
    sync::{atomic::{AtomicBool, AtomicU64, Ordering}, Arc, Condvar, Mutex, OnceLock},
};
use tauri::{
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, PhysicalPosition, PhysicalSize, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

// UnRAR source code may be used in any software to handle RAR archives without limitations free of charge, but cannot be used to develop RAR (WinRAR) compatible archiver and to re-create RAR compression algorithm, which is proprietary. Distribution of modified UnRAR source code in separate form or as a part of other software is permitted, provided that full text of this paragraph, starting from "UnRAR source code" words, is included in license, or in documentation if license is not available, and in source code comments of resulting package.
use unrar_rs::{sanitize_path as sanitize_rar_path, RarArchive};
use zip::{
    read::ZipArchive,
    write::{SimpleFileOptions, ZipWriter},
    CompressionMethod,
};

mod update_download;
mod windows_file_icons;
#[cfg(target_os = "windows")]
mod windows_folder_handler;
#[cfg(target_os = "windows")]
mod windows_notification_area;
mod windows_outbound_drag;
mod transfer_safety;
mod transfer_decisions;

#[tauri::command]
fn transfer_conflict(job_id: String) -> Option<transfer_decisions::Conflict> {
    transfer_decisions::pending(&job_id)
}

#[tauri::command]
fn answer_transfer_conflict(job_id: String, id: u64, choice: transfer_decisions::Choice, all: bool) -> bool {
    transfer_decisions::answer(&job_id, id, choice, all)
}

#[tauri::command]
async fn recovery_items() -> Result<Vec<transfer_decisions::Recovery>, String> {
    tauri::async_runtime::spawn_blocking(transfer_decisions::items).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn resolve_recovery_item(id: String, previous: bool, discard: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || transfer_decisions::recover(&id, previous, discard)).await.map_err(|e| e.to_string())?
}
mod windows_portable_devices;
mod windows_shell_menu;
mod windows_thumbnails;

#[derive(Serialize)]
struct RuntimeInfo {
    app_name: &'static str,
    version: &'static str,
    platform: &'static str,
    mode: &'static str,
}

struct TrayMenuState {
    /// Language code the tray window renders with, resolved against the registry.
    language: Mutex<String>,
    shortcut_hint: Mutex<Option<String>>,
    tray: Mutex<Option<TrayIcon<tauri::Wry>>>,
}

/// Screen position of the tray click that opened the custom tray menu. It is
/// kept so the window can be re-anchored once the page reports its real size.
struct TrayMenuAnchor(Mutex<Option<(i32, i32)>>);

/// Last size the webview reported, keyed by deck view. The menu opens at the
/// cached size of the view it is about to show, so the window is already at
/// its final geometry on the first frame instead of appearing at an estimated
/// size and visibly sliding while it is resized.
struct TrayMenuSizes(Mutex<HashMap<String, (f64, f64)>>);

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct GlobalShortcutPreferences {
    enabled: bool,
    shortcut: String,
}

impl Default for GlobalShortcutPreferences {
    fn default() -> Self {
        Self {
            enabled: true,
            shortcut: "Alt+Shift+F".to_string(),
        }
    }
}

struct GlobalShortcutState {
    preferences: Mutex<GlobalShortcutPreferences>,
    registered: Mutex<Option<String>>,
    config_path: PathBuf,
}

const APP_IDENTIFIER: &str = "com.cybergems.cyberfiles";
const INSTANCE_PREFERENCES_FILE: &str = "cyberfiles-instance-preferences.json";
const SUITE_PREFERENCES_FILE: &str = "cyberfiles-suite-preferences.json";
const ONBOARDING_STATE_FILE: &str = "cyberfiles-onboarding.json";
const PORTABLE_MODE_MARKER: &str = "portable.mode";
const PORTABLE_DATA_DIRECTORY: &str = "CyberFiles_Data";

fn portable_data_directory_from_executable() -> Option<PathBuf> {
    let executable_directory = std::env::current_exe().ok()?.parent()?.to_path_buf();
    executable_directory
        .join(PORTABLE_MODE_MARKER)
        .is_file()
        .then(|| executable_directory.join(PORTABLE_DATA_DIRECTORY))
}

fn resolve_app_config_directory() -> Result<PathBuf, String> {
    if let Some(data_directory) = portable_data_directory_from_executable() {
        let config_directory = data_directory.join("config");
        fs::create_dir_all(&config_directory).map_err(|error| error.to_string())?;
        return Ok(config_directory);
    }

    #[cfg(target_os = "windows")]
    {
        std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .map(|directory| directory.join(APP_IDENTIFIER))
            .ok_or_else(|| "The Windows roaming application-data directory is unavailable".to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::env::var_os("HOME")
            .map(PathBuf::from)
            .map(|directory| directory.join(".config").join(APP_IDENTIFIER))
            .ok_or_else(|| "The home directory is unavailable".to_string())
    }
}

fn app_config_directory<R: tauri::Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, String> {
    if let Ok(directory) = resolve_app_config_directory() {
        return Ok(directory);
    }

    app.path()
        .app_config_dir()
        .map_err(|error| error.to_string())
}

#[cfg(target_os = "windows")]
fn configure_portable_webview_data_directory() {
    if let Some(data_directory) = portable_data_directory_from_executable() {
        let webview_directory = data_directory.join("WebView2");
        if let Err(error) = fs::create_dir_all(&webview_directory) {
            eprintln!("Could not create the portable WebView2 data directory: {error}");
            return;
        }
        std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", webview_directory);
    }
}

#[derive(Clone, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct InstancePreferences {
    allow_multiple_instances: bool,
}

struct InstancePreferencesState {
    preferences: Mutex<InstancePreferences>,
    config_path: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstancePreferencesStatus {
    allow_multiple_instances: bool,
    supported: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GlobalShortcutStatus {
    enabled: bool,
    shortcut: String,
    registered: bool,
}

#[tauri::command]
fn runtime_info() -> RuntimeInfo {
    RuntimeInfo {
        app_name: "CyberFiles",
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
        mode: "development",
    }
}

/// The portable edition is a folder beside its executable, not an installation:
/// running the NSIS updater there would install a second copy instead of
/// updating this one, so the updater stays off and the UI offers the download.
#[tauri::command]
fn is_portable_build() -> bool {
    portable_data_directory_from_executable().is_some()
}

#[cfg(target_os = "windows")]
fn suppress_window_border(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;

    if let Ok(hwnd) = window.hwnd() {
        // DWMWA_BORDER_COLOR (34, Windows 11 Build 22000+): DWMWA_COLOR_NONE
        // disables the system-drawn active/inactive border around frameless windows.
        let color_none: u32 = 0xFFFFFFFE;
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0 as _,
                34,
                &color_none as *const _ as *const _,
                std::mem::size_of::<u32>() as u32,
            );
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn suppress_window_border(_window: &tauri::WebviewWindow) {}

#[cfg(target_os = "windows")]
fn ensure_main_window_styles(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos,
        GWL_STYLE, GWL_EXSTYLE,
        WS_SYSMENU, WS_MINIMIZEBOX, WS_MAXIMIZEBOX, WS_EX_APPWINDOW,
        SWP_FRAMECHANGED, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, SWP_NOACTIVATE,
    };

    if let Ok(hwnd) = window.hwnd() {
        let hwnd_raw = hwnd.0 as _;
        unsafe {
            let style = GetWindowLongPtrW(hwnd_raw, GWL_STYLE);
            let new_style = style | (WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX) as isize;
            if new_style != style {
                SetWindowLongPtrW(hwnd_raw, GWL_STYLE, new_style);
            }

            let ex_style = GetWindowLongPtrW(hwnd_raw, GWL_EXSTYLE);
            let new_ex_style = ex_style | WS_EX_APPWINDOW as isize;
            if new_ex_style != ex_style {
                SetWindowLongPtrW(hwnd_raw, GWL_EXSTYLE, new_ex_style);
            }

            SetWindowPos(
                hwnd_raw,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }

    suppress_window_border(window);
}

#[cfg(not(target_os = "windows"))]
fn ensure_main_window_styles(window: &tauri::WebviewWindow) {
    suppress_window_border(window);
}

#[tauri::command]
fn minimize_main_window(window: tauri::WebviewWindow) -> Result<(), String> {
    ensure_main_window_styles(&window);
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            PostMessageW, SC_MINIMIZE, WM_SYSCOMMAND,
        };
        if let Ok(hwnd) = window.hwnd() {
            unsafe {
                PostMessageW(hwnd.0 as _, WM_SYSCOMMAND, SC_MINIMIZE as usize, 0);
            }
            return Ok(());
        }
    }
    window.minimize().map_err(|error| error.to_string())
}

#[tauri::command]
fn toggle_maximize_main_window(window: tauri::WebviewWindow) -> Result<bool, String> {
    ensure_main_window_styles(&window);
    let is_maximized = window.is_maximized().unwrap_or(false);
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            PostMessageW, SC_MAXIMIZE, SC_RESTORE, WM_SYSCOMMAND,
        };
        if let Ok(hwnd) = window.hwnd() {
            unsafe {
                let command = if is_maximized { SC_RESTORE } else { SC_MAXIMIZE };
                PostMessageW(hwnd.0 as _, WM_SYSCOMMAND, command as usize, 0);
            }
            return Ok(!is_maximized);
        }
    }
    if is_maximized {
        window.unmaximize().map_err(|error| error.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|error| error.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), String> {
    ensure_main_window_styles(&window);
    let _ = ensure_tray_icon_registered(&app);
    let state_path = window_state_path(&app)?;
    let restore_maximized = fs::read(&state_path)
        .ok()
        .and_then(|encoded| serde_json::from_slice::<StoredWindowState>(&encoded).ok())
        .is_some_and(|state| state.maximized);
    window.show().map_err(|error| error.to_string())?;
    // Bounds assigned while the initially hidden native window is being
    // created can be ignored by Windows. Apply its normal, centered rectangle
    // once it is visible, before switching back to maximized mode.
    restore_window_state(&window, &state_path)?;
    if restore_maximized {
        window.maximize().map_err(|error| error.to_string())?;
    }
    window.set_focus().map_err(|error| error.to_string())
}

#[tauri::command]
fn hide_main_window(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), String> {
    let _ = ensure_tray_icon_registered(&app);
    if let Ok(path) = window_state_path(&app) {
        let _ = save_window_state(&window, &path);
    }
    window.hide().map_err(|error| error.to_string())
}

#[tauri::command]
fn set_window_theme(app: tauri::AppHandle, theme: String) -> Result<(), String> {
    let native_theme = match theme.as_str() {
        "light" => tauri::Theme::Light,
        _ => tauri::Theme::Dark,
    };
    if let Some(main_window) = app.get_webview_window("main") {
        main_window
            .set_theme(Some(native_theme))
            .map_err(|error| error.to_string())?;
    }
    if let Some(tray_window) = app.get_webview_window("tray_menu") {
        let _ = tray_window.set_theme(Some(native_theme));
    }
    if let Some(pin_window) = app.get_webview_window("tray_pin_tip") {
        let _ = pin_window.set_theme(Some(native_theme));
    }
    let _ = app.emit("cyberfiles-theme-changed", theme);
    Ok(())
}

#[tauri::command]
fn quit_app(window: tauri::WebviewWindow, app: tauri::AppHandle) -> Result<(), String> {
    if has_active_transfer_jobs() {
        return Err("File transfers are still running.".to_string());
    }
    if let Ok(path) = window_state_path(&app) {
        let _ = save_window_state(&window, &path);
    }
    // A graceful quit means the recovery snapshot no longer applies: every exit path goes
    // through here, including the tray menu, so nothing can leave a stale file behind.
    if let Ok(path) = recovery_snapshot_path() {
        let _ = fs::remove_file(&path);
    }
    app.exit(0);
    Ok(())
}


fn load_global_shortcut_preferences(path: &Path) -> GlobalShortcutPreferences {
    let Ok(contents) = fs::read(path) else {
        return GlobalShortcutPreferences::default();
    };
    let Ok(preferences) = serde_json::from_slice::<GlobalShortcutPreferences>(&contents) else {
        preserve_corrupt_file(path, &contents);
        return GlobalShortcutPreferences::default();
    };
    if preferences.shortcut.contains('+')
        && preferences
            .shortcut
            .parse::<tauri_plugin_global_shortcut::Shortcut>()
            .is_ok()
    {
        preferences
    } else {
        preserve_corrupt_file(path, &contents);
        GlobalShortcutPreferences::default()
    }
}

fn save_global_shortcut_preferences(
    path: &Path,
    preferences: &GlobalShortcutPreferences,
) -> Result<(), String> {
    let contents = serde_json::to_vec(preferences).map_err(|error| error.to_string())?;
    atomic_write_file(path, &contents)
}

fn global_shortcut_status(state: &GlobalShortcutState) -> Result<GlobalShortcutStatus, String> {
    let preferences = state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    let registered = state.registered.lock().map_err(|error| error.to_string())?;
    Ok(GlobalShortcutStatus {
        enabled: preferences.enabled,
        shortcut: preferences.shortcut.clone(),
        registered: registered.is_some(),
    })
}

#[tauri::command]
fn get_global_shortcut_settings(app: tauri::AppHandle) -> Result<GlobalShortcutStatus, String> {
    let state = app
        .try_state::<GlobalShortcutState>()
        .ok_or_else(|| "CyberFiles global shortcut state is not ready".to_string())?;
    global_shortcut_status(&state)
}

fn startup_global_shortcut_config_path() -> Result<PathBuf, String> {
    resolve_app_config_directory().map(|dir| dir.join("cyberfiles-global-shortcut.json"))
}


fn load_instance_preferences(path: &Path) -> InstancePreferences {
    let Ok(contents) = fs::read(path) else {
        return InstancePreferences::default();
    };
    serde_json::from_slice(&contents).unwrap_or_else(|_| {
        preserve_corrupt_file(path, &contents);
        InstancePreferences::default()
    })
}

fn save_instance_preferences(path: &Path, preferences: &InstancePreferences) -> Result<(), String> {
    let contents = serde_json::to_vec(preferences).map_err(|error| error.to_string())?;
    atomic_write_file(path, &contents)
}

#[derive(Clone, Deserialize, Serialize, Default)]
struct OnboardingState {
    #[serde(default)]
    completed: bool,
    #[serde(default)]
    has_seen_tray_pin_tip: bool,
}

fn onboarding_state_path() -> Result<PathBuf, String> {
    resolve_app_config_directory().map(|directory| directory.join(ONBOARDING_STATE_FILE))
}

fn read_onboarding_state() -> OnboardingState {
    let Ok(path) = onboarding_state_path() else {
        return OnboardingState::default();
    };
    let Ok(contents) = fs::read(&path) else {
        return OnboardingState::default();
    };
    serde_json::from_slice(&contents).unwrap_or_else(|_| {
        preserve_corrupt_file(&path, &contents);
        OnboardingState::default()
    })
}

fn write_onboarding_state(state: &OnboardingState) -> Result<(), String> {
    let path = onboarding_state_path()?;
    let contents = serde_json::to_vec(state).map_err(|error| error.to_string())?;
    atomic_write_file(&path, &contents)
}

#[cfg(test)]
fn parse_onboarding_completed(contents: &[u8]) -> bool {
    serde_json::from_slice::<OnboardingState>(contents)
        .map(|state| state.completed)
        .unwrap_or(false)
}

#[tauri::command]
fn get_onboarding_completed() -> bool {
    read_onboarding_state().completed
}

#[tauri::command]
fn set_onboarding_completed(app: tauri::AppHandle, completed: bool) -> Result<bool, String> {
    let mut state = read_onboarding_state();
    let was_completed = state.completed;
    state.completed = completed;
    write_onboarding_state(&state)?;
    if completed && !was_completed {
        schedule_tray_pin_tip_automatically(&app, 1500);
    }
    Ok(completed)
}

#[tauri::command]
fn mark_tray_pin_tip_seen() -> Result<bool, String> {
    let mut state = read_onboarding_state();
    if !state.has_seen_tray_pin_tip {
        state.has_seen_tray_pin_tip = true;
        write_onboarding_state(&state)?;
    }
    Ok(true)
}

fn instance_preferences_status(preferences: &InstancePreferences) -> InstancePreferencesStatus {
    InstancePreferencesStatus {
        allow_multiple_instances: preferences.allow_multiple_instances,
        supported: cfg!(target_os = "windows"),
    }
}

#[tauri::command]
fn get_instance_preferences(app: tauri::AppHandle) -> Result<InstancePreferencesStatus, String> {
    let state = app
        .try_state::<InstancePreferencesState>()
        .ok_or_else(|| "CyberFiles instance preferences state is not ready".to_string())?;
    state
        .preferences
        .lock()
        .map(|preferences| instance_preferences_status(&preferences))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_instance_preferences(
    allow_multiple_instances: bool,
    app: tauri::AppHandle,
) -> Result<InstancePreferencesStatus, String> {
    let state = app
        .try_state::<InstancePreferencesState>()
        .ok_or_else(|| "CyberFiles instance preferences state is not ready".to_string())?;
    let next_preferences = InstancePreferences {
        allow_multiple_instances,
    };
    save_instance_preferences(&state.config_path, &next_preferences)?;
    let mut preferences = state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    *preferences = next_preferences.clone();
    Ok(instance_preferences_status(&next_preferences))
}

#[cfg(target_os = "windows")]
struct SingleInstanceGuard(windows_sys::Win32::Foundation::HANDLE);

#[cfg(target_os = "windows")]
impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        unsafe {
            windows_sys::Win32::Foundation::CloseHandle(self.0);
        }
    }
}

fn startup_instance_preferences_path() -> Result<PathBuf, String> {
    resolve_app_config_directory().map(|directory| directory.join(INSTANCE_PREFERENCES_FILE))
}

#[derive(Clone, Deserialize, Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct SuitePreferences {
    /// Whether the tray "More from CyberGems" suite entry and flyout are shown.
    /// Defaults to true: only an explicit `false` in the stored file hides them.
    #[serde(default = "suite_recommendations_default")]
    show_suite_recommendations: bool,
}

impl Default for SuitePreferences {
    fn default() -> Self {
        Self {
            show_suite_recommendations: true,
        }
    }
}

fn suite_recommendations_default() -> bool {
    true
}

struct SuitePreferencesState {
    preferences: Mutex<SuitePreferences>,
    config_path: PathBuf,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SuitePreferencesStatus {
    show_suite_recommendations: bool,
}

fn load_suite_preferences(path: &Path) -> SuitePreferences {
    let Ok(contents) = fs::read(path) else {
        return SuitePreferences::default();
    };
    serde_json::from_slice(&contents).unwrap_or_else(|_| {
        preserve_corrupt_file(path, &contents);
        SuitePreferences::default()
    })
}

fn save_suite_preferences(path: &Path, preferences: &SuitePreferences) -> Result<(), String> {
    let contents = serde_json::to_vec(preferences).map_err(|error| error.to_string())?;
    atomic_write_file(path, &contents)
}

fn startup_suite_preferences_path() -> Result<PathBuf, String> {
    resolve_app_config_directory().map(|directory| directory.join(SUITE_PREFERENCES_FILE))
}

#[tauri::command]
fn get_suite_preferences(app: tauri::AppHandle) -> Result<SuitePreferencesStatus, String> {
    let state = app
        .try_state::<SuitePreferencesState>()
        .ok_or_else(|| "CyberFiles suite preferences state is not ready".to_string())?;
    state
        .preferences
        .lock()
        .map(|preferences| SuitePreferencesStatus {
            show_suite_recommendations: preferences.show_suite_recommendations,
        })
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_suite_preferences(
    show_suite_recommendations: bool,
    app: tauri::AppHandle,
) -> Result<SuitePreferencesStatus, String> {
    let state = app
        .try_state::<SuitePreferencesState>()
        .ok_or_else(|| "CyberFiles suite preferences state is not ready".to_string())?;
    let next_preferences = SuitePreferences {
        show_suite_recommendations,
    };
    save_suite_preferences(&state.config_path, &next_preferences)?;
    let mut preferences = state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    *preferences = next_preferences;
    Ok(SuitePreferencesStatus {
        show_suite_recommendations,
    })
}

/// Open a suite URL in the default browser. Only http/https URLs are
/// accepted, so a tampered manifest or caller cannot trigger a scheme
/// handler (file:, ms-settings:, javascript:, ...).
#[tauri::command]
fn open_suite_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let scheme = url
        .split_once("://")
        .map(|(scheme, _)| scheme.to_ascii_lowercase());
    if !matches!(scheme.as_deref(), Some("http") | Some("https")) {
        return Err("Suite URLs must use http or https".to_string());
    }
    tauri_plugin_opener::OpenerExt::opener(&app)
        .open_url(&url, None::<&str>)
        .map_err(|error| error.to_string())
}

const RECOVERY_SNAPSHOT_FILE: &str = "cyberfiles-recovery.json";

/// Set by the first webview boot of this process. sessionStorage would be the natural place
/// for this distinction, but WebView2 backs it to disk, so it can survive an unclean kill and
/// would silence the recovery dialog after a crash. A process-lifetime flag cannot lie.
static WEBVIEW_BOOT_CLAIMED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Claims the webview boot for this process run: true on the first call (fresh process), false
/// afterwards (a reload inside the same process).
#[tauri::command]
fn claim_webview_boot() -> bool {
    !WEBVIEW_BOOT_CLAIMED.swap(true, std::sync::atomic::Ordering::SeqCst)
}

/// Writes a file atomically: the payload lands in a sibling `.tmp` file and is renamed over
/// the destination, so a power cut can never leave a half-written recovery snapshot in place.
fn atomic_write_file(path: &Path, contents: &[u8]) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "The target file has no parent directory".to_string())?;
    fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    let file_name = path
        .file_name()
        .ok_or_else(|| "The target file has no file name".to_string())?
        .to_string_lossy();
    let temp_path = parent.join(format!("{file_name}.tmp"));
    fs::write(&temp_path, contents).map_err(|error| error.to_string())?;
    fs::rename(&temp_path, path).map_err(|error| {
        let _ = fs::remove_file(&temp_path);
        error.to_string()
    })
}

/// Keeps an unreadable preference payload beside the original before a loader
/// falls back to defaults, so the user's settings can be inspected or recovered.
fn preserve_corrupt_file(path: &Path, contents: &[u8]) {
    if contents.is_empty() {
        return;
    }
    let mut backup_name = path.as_os_str().to_owned();
    backup_name.push(".bak");
    let _ = atomic_write_file(&PathBuf::from(backup_name), contents);
}

fn recovery_snapshot_path() -> Result<PathBuf, String> {
    resolve_app_config_directory().map(|directory| directory.join(RECOVERY_SNAPSHOT_FILE))
}

#[tauri::command]
fn write_recovery_snapshot(data: String) -> Result<(), String> {
    if serde_json::from_str::<serde_json::Value>(&data).is_err() {
        return Err("The recovery snapshot payload is not valid JSON.".to_string());
    }
    atomic_write_file(&recovery_snapshot_path()?, data.as_bytes())
}

#[tauri::command]
fn read_recovery_snapshot() -> Option<String> {
    fs::read_to_string(recovery_snapshot_path().ok()?).ok()
}

#[tauri::command]
fn clear_recovery_snapshot() -> Result<(), String> {
    let path = recovery_snapshot_path()?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        // A missing file is already the state the caller asked for.
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(target_os = "windows")]
fn focus_existing_main_window() {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE,
    };

    // The second instance exits before Tauri builds a window registry, so the
    // running window is found through Win32 by title; it must match the main
    // window's "title" in tauri.conf.json.
    let title: Vec<u16> = "CyberFiles".encode_utf16().chain(Some(0)).collect();
    let window = unsafe { FindWindowW(std::ptr::null(), title.as_ptr()) };
    if !window.is_null() {
        unsafe {
            ShowWindow(window, SW_RESTORE);
            SetForegroundWindow(window);
        }
    }
}

/* Global\ rather than Local\: a Local mutex only covers one logon session, so
   a second session for the same user started another copy of the app. */
#[cfg(target_os = "windows")]
fn single_instance_mutex_name(portable: bool) -> &'static str {
    if portable {
        r"Global\com.cybergems.cyberfiles.portable.single-instance"
    } else {
        r"Global\com.cybergems.cyberfiles.single-instance"
    }
}

#[cfg(target_os = "windows")]
fn acquire_single_instance_guard(portable: bool) -> Result<Option<SingleInstanceGuard>, String> {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, GetLastError, SetLastError, ERROR_ALREADY_EXISTS},
        System::Threading::CreateMutexW,
    };

    let mutex_name = single_instance_mutex_name(portable);
    let name: Vec<u16> = mutex_name.encode_utf16().chain(Some(0)).collect();
    unsafe {
        SetLastError(0);
    }
    let handle = unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) };
    let last_error = unsafe { GetLastError() };
    if handle.is_null() {
        return Err(format!(
            "Could not create the CyberFiles single-instance mutex (Windows error {last_error})."
        ));
    }
    if last_error == ERROR_ALREADY_EXISTS {
        unsafe {
            CloseHandle(handle);
        }
        Ok(None)
    } else {
        Ok(Some(SingleInstanceGuard(handle)))
    }
}

#[cfg(target_os = "windows")]
fn single_instance_pipe_name(portable: bool) -> String {
    if portable {
        r"\\.\pipe\com.cybergems.cyberfiles.portable.pipe".to_string()
    } else {
        r"\\.\pipe\com.cybergems.cyberfiles.pipe".to_string()
    }
}

/// Dev convenience: `cargo run` under `tauri dev` does not propagate the
/// terminal's Ctrl+C to the GUI child on Windows, leaving an orphaned app
/// whose devUrl server is gone (blank gray window on the next `npm run dev`).
/// Two guards make the app exit with the terminal instead:
/// 1. A console control handler. The npm/node chain can leave the child
///    inheriting the console's "ignore Ctrl+C" state, so re-enable delivery
///    before registering the handler.
/// 2. A parent-death watchdog (debug builds only): the terminal side (npm,
///    tauri CLI) dies on Ctrl+C even when the console event never reaches
///    this GUI child, so watching those processes is the deterministic path.
///    Host shell wrappers are not watched, because they can exit while the
///    terminal-side dev processes and the app are still alive. A production
///    app must not die with whatever launched it, hence debug-only.
#[cfg(windows)]
fn install_console_exit_handler(app: tauri::AppHandle) {
    use std::sync::OnceLock;
    use windows_sys::Win32::System::Console::{
        SetConsoleCtrlHandler, CTRL_BREAK_EVENT, CTRL_C_EVENT, CTRL_CLOSE_EVENT,
    };

    static EXITING_APP: OnceLock<tauri::AppHandle> = OnceLock::new();
    let watchdog_app = app.clone();
    let _ = EXITING_APP.set(app);

    unsafe {
        // Undo the inherited ignore state so CTRL_C_EVENT reaches the handler.
        SetConsoleCtrlHandler(None, 0);
    }

    unsafe extern "system" fn handle_console_ctrl(ctrl_type: u32) -> i32 {
        if matches!(ctrl_type, CTRL_C_EVENT | CTRL_BREAK_EVENT | CTRL_CLOSE_EVENT) {
            if let Some(app) = EXITING_APP.get() {
                app.exit(0);
            }
            return 1;
        }
        0
    }

    unsafe {
        SetConsoleCtrlHandler(Some(handle_console_ctrl), 1);
    }

    #[cfg(debug_assertions)]
    start_parent_death_watchdog(watchdog_app);
}

/// Watches the terminal-side dev processes and exits the app when the first
/// of them disappears. Debug builds only. Watching cargo alone is not enough:
/// on Ctrl+C it can outlive npm and the tauri CLI. Unrelated host shells in
/// the same ancestor chain must not be watched, or an embedded terminal that
/// drops a wrapper would close a healthy app.
#[cfg(all(windows, debug_assertions))]
fn start_parent_death_watchdog(app: tauri::AppHandle) {
    use std::collections::{HashMap, HashSet};
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcessId, OpenProcess, WaitForMultipleObjects,
    };

    let current_pid = unsafe { GetCurrentProcessId() };
    let snapshot = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if snapshot.is_null() || snapshot == INVALID_HANDLE_VALUE {
        return;
    }
    // pid -> (parent pid, name) for every living process.
    let mut processes: HashMap<u32, (u32, String)> = HashMap::new();
    unsafe {
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..std::mem::zeroed()
        };
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                processes.insert(
                    entry.th32ProcessID,
                    (
                        entry.th32ParentProcessID,
                        String::from_utf16_lossy(&entry.szExeFile).trim_end_matches('\0').to_string(),
                    ),
                );
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);
    }

    // Walk the ancestor chain from the app up to the shell (or explorer), but
    // only watch the terminal-side dev processes. A host shell wrapper (for
    // example an embedded bash.exe) can exit while npm and the app are still
    // alive, which previously produced a spurious app.exit(0).
    const TERMINAL_PROCESSES: [&str; 3] = ["node.exe", "npm.exe", "cmd.exe"];
    let mut ancestor_handles: Vec<usize> = Vec::new();
    let mut watched: Vec<(u32, String)> = Vec::new();
    let mut visited: HashSet<u32> = HashSet::new();
    let mut current = current_pid;
    for _ in 0..15 {
        let Some(&(parent_pid, ref parent_name)) = processes.get(&current) else {
            break;
        };
        if visited.contains(&parent_pid) || parent_name.eq_ignore_ascii_case("explorer.exe") {
            break;
        }
        visited.insert(parent_pid);
        if TERMINAL_PROCESSES
            .iter()
            .any(|name| parent_name.eq_ignore_ascii_case(name))
        {
            // 0x00100000 = SYNCHRONIZE. A missing process already died; it
            // cannot be watched, so keep walking past it.
            let handle = unsafe { OpenProcess(0x00100000, 0, parent_pid) };
            if !handle.is_null() {
                ancestor_handles.push(handle as usize);
                watched.push((parent_pid, parent_name.clone()));
            }
        }
        current = parent_pid;
    }

    if ancestor_handles.is_empty() {
        // Nothing watchable (launched directly under explorer): run without
        // the watchdog instead of exiting.
        return;
    }
    #[cfg(debug_assertions)]
    {
        if let Ok(mut log) = std::fs::OpenOptions::new().create(true).append(true).open(std::env::temp_dir().join("cyberfiles-watchdog.log")) {
            use std::io::Write;
            let _ = writeln!(log, "[watchdog] watching {} terminal ancestors: {:?}", ancestor_handles.len(), watched);
        }
    }
    std::thread::spawn(move || {
        // Wait until ANY watched terminal ancestor exits. Raw HANDLEs are not
        // Send, so they travel as usize and are restored here.
        let handles: Vec<*mut std::ffi::c_void> = ancestor_handles.iter().map(|&handle| handle as *mut std::ffi::c_void).collect();
        let signaled = unsafe { WaitForMultipleObjects(handles.len() as u32, handles.as_ptr(), 0, 0xFFFFFFFF) };
        #[cfg(debug_assertions)]
        {
            if let Ok(mut log) = std::fs::OpenOptions::new().create(true).append(true).open(std::env::temp_dir().join("cyberfiles-watchdog.log")) {
                use std::io::Write;
                let detail = (signaled < handles.len() as u32)
                    .then(|| watched.get(signaled as usize))
                    .flatten()
                    .map(|(pid, name)| format!(" (pid={pid} name={name})"))
                    .unwrap_or_default();
                let _ = writeln!(log, "[watchdog] a terminal ancestor died; exiting{}", detail);
            }
        }
        unsafe {
            for handle in handles {
                CloseHandle(handle);
            }
        }
        app.exit(0);
    });
}

#[cfg(target_os = "windows")]
fn send_message_to_existing_instance(portable: bool, message: &str) -> bool {
    let pipe_name = single_instance_pipe_name(portable);
    for _ in 0..40 {
        if let Ok(mut file) = std::fs::OpenOptions::new().write(true).open(&pipe_name) {
            return file.write_all(message.as_bytes()).is_ok();
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    false
}

static PENDING_OPEN_PATHS: Mutex<Vec<String>> = Mutex::new(Vec::new());

/* Folders the renderer has actually listed in this session. The elevated terminal
   entry point only accepts one of them, so an injected IPC call cannot open a
   PowerShell or cmd prompt in a folder the UI never showed. */
const MAX_LISTED_TERMINAL_DIRECTORIES: usize = 256;
static LISTED_TERMINAL_DIRECTORIES: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn terminal_directory_key(path: &Path) -> String {
    display_path(path)
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

fn terminal_directory_is_listed(path: &Path, listed: &[String]) -> bool {
    let key = terminal_directory_key(path);
    !key.is_empty() && listed.iter().any(|entry| entry == &key)
}

fn remember_listed_terminal_directory(path: &Path) {
    let key = terminal_directory_key(path);
    if key.is_empty() {
        return;
    }
    if let Ok(mut listed) = LISTED_TERMINAL_DIRECTORIES.lock() {
        listed.retain(|entry| entry != &key);
        listed.push(key);
        let overflow = listed.len().saturating_sub(MAX_LISTED_TERMINAL_DIRECTORIES);
        if overflow > 0 {
            listed.drain(0..overflow);
        }
    }
}

fn terminal_directory_was_listed(path: &Path) -> bool {
    LISTED_TERMINAL_DIRECTORIES
        .lock()
        .map(|listed| terminal_directory_is_listed(path, &listed))
        .unwrap_or(false)
}

#[tauri::command]
fn take_pending_open_paths() -> Result<Vec<String>, String> {
    let mut paths = PENDING_OPEN_PATHS.lock().map_err(|error| error.to_string())?;
    Ok(std::mem::take(&mut *paths))
}

#[cfg(target_os = "windows")]
struct PipeSecurity {
    _sid: Vec<u64>,
    _acl: Vec<u64>,
    _descriptor: Box<windows_sys::Win32::Security::SECURITY_DESCRIPTOR>,
    attributes: windows_sys::Win32::Security::SECURITY_ATTRIBUTES,
}

/// Builds a DACL that grants pipe access only to the current user, so another
/// local account cannot inject paths into this instance.
#[cfg(target_os = "windows")]
fn current_user_pipe_security() -> Option<PipeSecurity> {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, FALSE, GENERIC_ALL, HANDLE, TRUE},
        Security::{
            AddAccessAllowedAce, GetTokenInformation, InitializeAcl, InitializeSecurityDescriptor,
            SetSecurityDescriptorDacl, TokenUser, ACL, ACL_REVISION, SECURITY_ATTRIBUTES,
            SECURITY_DESCRIPTOR, TOKEN_QUERY, TOKEN_USER,
        },
        System::Threading::{GetCurrentProcess, OpenProcessToken},
    };

    let mut token: HANDLE = std::ptr::null_mut();
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) } == 0 {
        return None;
    }
    let mut needed = 0u32;
    unsafe {
        GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut needed);
    }
    if needed == 0 {
        unsafe { CloseHandle(token) };
        return None;
    }
    let mut sid_buffer = vec![0u64; (needed as usize).div_ceil(8)];
    let sid_info = sid_buffer.as_mut_ptr() as *mut core::ffi::c_void;
    let queried = unsafe {
        GetTokenInformation(token, TokenUser, sid_info, needed, &mut needed) != 0
    };
    unsafe { CloseHandle(token) };
    if !queried {
        return None;
    }
    let sid = unsafe { (*(sid_info as *const TOKEN_USER)).User.Sid };
    if sid.is_null() {
        return None;
    }

    let mut acl_storage = vec![0u64; 64];
    let acl = acl_storage.as_mut_ptr() as *mut ACL;
    let acl_len = (acl_storage.len() * std::mem::size_of::<u64>()) as u32;
    let mut descriptor = Box::new(SECURITY_DESCRIPTOR::default());
    let descriptor_ptr = (&mut *descriptor) as *mut SECURITY_DESCRIPTOR as *mut core::ffi::c_void;
    let ok = unsafe {
        InitializeAcl(acl, acl_len, ACL_REVISION) != 0
            && AddAccessAllowedAce(acl, ACL_REVISION, GENERIC_ALL, sid) != 0
            && InitializeSecurityDescriptor(descriptor_ptr, 1) != 0
            && SetSecurityDescriptorDacl(descriptor_ptr, TRUE, acl, FALSE) != 0
    };
    if !ok {
        return None;
    }
    let attributes = SECURITY_ATTRIBUTES {
        nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
        lpSecurityDescriptor: descriptor_ptr,
        bInheritHandle: FALSE,
    };
    Some(PipeSecurity {
        _sid: sid_buffer,
        _acl: acl_storage,
        _descriptor: descriptor,
        attributes,
    })
}

fn pipe_open_path_is_valid(message: &str) -> bool {
    let path = Path::new(message);
    path.is_absolute() && path.exists()
}

#[cfg(target_os = "windows")]
fn start_single_instance_listener(app: tauri::AppHandle, portable: bool) {
    use std::os::windows::io::FromRawHandle;
    use windows_sys::Win32::{
        Foundation::{GetLastError, ERROR_PIPE_CONNECTED, INVALID_HANDLE_VALUE},
        System::Pipes::{ConnectNamedPipe, CreateNamedPipeW},
    };

    const PIPE_ACCESS_INBOUND: u32 = 0x00000001;
    const PIPE_TYPE_BYTE: u32 = 0x00000000;
    const PIPE_READMODE_BYTE: u32 = 0x00000000;
    const PIPE_WAIT: u32 = 0x00000000;
    const MAX_MESSAGE_BYTES: u64 = 3 * 32_767;

    let pipe_name = single_instance_pipe_name(portable);
    let name_utf16: Vec<u16> = pipe_name.encode_utf16().chain(Some(0)).collect();

    std::thread::spawn(move || {
        let Some(security) = current_user_pipe_security() else {
            eprintln!("Could not create the CyberFiles single-instance pipe security descriptor");
            return;
        };
        loop {
            let pipe = unsafe {
                CreateNamedPipeW(
                    name_utf16.as_ptr(),
                    PIPE_ACCESS_INBOUND,
                    PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT,
                    1,
                    4096,
                    4096,
                    0,
                    &security.attributes,
                )
            };

            if pipe == INVALID_HANDLE_VALUE {
                std::thread::sleep(std::time::Duration::from_millis(500));
                continue;
            }

            let connected = unsafe { ConnectNamedPipe(pipe, std::ptr::null_mut()) };
            let is_connected = connected != 0 || unsafe { GetLastError() } == ERROR_PIPE_CONNECTED;
            let file = unsafe { fs::File::from_raw_handle(pipe) };
            if !is_connected {
                continue;
            }
            let mut message = String::new();
            if file.take(MAX_MESSAGE_BYTES + 1).read_to_string(&mut message).is_err()
                || message.len() as u64 > MAX_MESSAGE_BYTES
            {
                continue;
            }
            // Accept the newline written by earlier CyberFiles builds during an update.
            let message = message.trim_end_matches(['\r', '\n']);
            if message.is_empty() {
                continue;
            }
            if message == "__WIN_E__" {
                let _ = app.emit("win-e-activated", ());
            } else if message != "__FOCUS__" {
                if !pipe_open_path_is_valid(message) {
                    continue;
                }
                if let Ok(mut paths) = PENDING_OPEN_PATHS.lock() {
                    paths.push(message.to_string());
                }
                let _ = app.emit("open-path", ());
            }
            let _ = ensure_tray_icon_registered(&app);
            if let Some(main_window) = app.get_webview_window("main") {
                let _ = main_window.unminimize();
                let _ = main_window.show();
                let _ = main_window.set_focus();
            }
            focus_existing_main_window();
        }
    });
}

#[tauri::command]
fn set_global_shortcut_settings(
    enabled: bool,
    shortcut: String,
    app: tauri::AppHandle,
) -> Result<GlobalShortcutStatus, String> {
    if !shortcut.contains('+') {
        return Err("A global shortcut must include at least one modifier key".to_string());
    }
    shortcut
        .parse::<tauri_plugin_global_shortcut::Shortcut>()
        .map_err(|error| error.to_string())?;

    let state = app
        .try_state::<GlobalShortcutState>()
        .ok_or_else(|| "CyberFiles global shortcut state is not ready".to_string())?;
    let mut preferences = state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    let mut registered = state.registered.lock().map_err(|error| error.to_string())?;
    let previous_preferences = preferences.clone();
    let previous_registered = registered.clone();
    let next_preferences = GlobalShortcutPreferences {
        enabled,
        shortcut: shortcut.clone(),
    };
    let next_registered = enabled.then_some(shortcut.clone());
    let shortcut_manager = app.global_shortcut();
    let mut newly_registered = false;

    if enabled && previous_registered.as_deref() != Some(shortcut.as_str()) {
        shortcut_manager
            .register(shortcut.as_str())
            .map_err(|error| error.to_string())?;
        newly_registered = true;
    }

    if let Err(error) = save_global_shortcut_preferences(&state.config_path, &next_preferences) {
        if newly_registered {
            let _ = shortcut_manager.unregister(shortcut.as_str());
        }
        return Err(error);
    }

    if let Some(previous) = previous_registered.as_deref() {
        if Some(previous) != next_registered.as_deref() {
            if let Err(error) = shortcut_manager.unregister(previous) {
                let _ = save_global_shortcut_preferences(&state.config_path, &previous_preferences);
                if newly_registered {
                    let _ = shortcut_manager.unregister(shortcut.as_str());
                }
                return Err(error.to_string());
            }
        }
    }

    *preferences = next_preferences;
    *registered = next_registered;
    drop(registered);
    drop(preferences);

    update_tray_hotkey_hint(&app, enabled.then_some(shortcut.as_str()))?;

    global_shortcut_status(&state)
}

/* Restore the folder association and reset the native preferences before reloading the webview. */
#[tauri::command]
async fn reset_app_preferences(app: tauri::AppHandle) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || reset_app_preferences_blocking(app))
        .await
        .map_err(|error| format!("Preference reset worker failed: {error}"))?
}

fn reset_app_preferences_blocking(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        windows_folder_handler::set_enabled(false).map_err(|error| error.to_string())?;
        windows_folder_handler::set_win_e_enabled(false).map_err(|error| error.to_string())?;
        if let Ok(path) = folder_handler_exceptions_path() {
            let _ = fs::remove_file(path);
        }
    }

    let shortcut_state = app
        .try_state::<GlobalShortcutState>()
        .ok_or_else(|| "CyberFiles global shortcut state is not ready".to_string())?;
    let shortcut_defaults = GlobalShortcutPreferences::default();
    let mut shortcut_preferences = shortcut_state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    let mut registered = shortcut_state.registered.lock().map_err(|error| error.to_string())?;
    let shortcut_manager = app.global_shortcut();
    let target = shortcut_defaults.shortcut.clone();

    /* Register the default before dropping the old one, so a refused registration (another app
       holding the key) leaves the current shortcut working instead of losing both. */
    if shortcut_defaults.enabled && registered.as_deref() != Some(target.as_str()) {
        shortcut_manager
            .register(target.as_str())
            .map_err(|error| error.to_string())?;
    }
    if let Some(previous) = registered.as_deref() {
        if Some(previous) != (shortcut_defaults.enabled.then_some(target.as_str())) {
            let _ = shortcut_manager.unregister(previous);
        }
    }
    save_global_shortcut_preferences(&shortcut_state.config_path, &shortcut_defaults)?;
    *shortcut_preferences = shortcut_defaults.clone();
    *registered = shortcut_defaults.enabled.then_some(target);
    drop(registered);
    drop(shortcut_preferences);
    update_tray_hotkey_hint(
        &app,
        shortcut_defaults.enabled.then_some(shortcut_defaults.shortcut.as_str()),
    )?;

    let instance_state = app
        .try_state::<InstancePreferencesState>()
        .ok_or_else(|| "CyberFiles instance preferences state is not ready".to_string())?;
    let mut instance_preferences = instance_state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    let instance_defaults = InstancePreferences::default();
    save_instance_preferences(&instance_state.config_path, &instance_defaults)?;
    *instance_preferences = instance_defaults;
    drop(instance_preferences);

    let suite_state = app
        .try_state::<SuitePreferencesState>()
        .ok_or_else(|| "CyberFiles suite preferences state is not ready".to_string())?;
    let mut suite_preferences = suite_state
        .preferences
        .lock()
        .map_err(|error| error.to_string())?;
    let suite_defaults = SuitePreferences::default();
    save_suite_preferences(&suite_state.config_path, &suite_defaults)?;
    *suite_preferences = suite_defaults;
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeFolderEntry {
    name: String,
    path: String,
    is_folder: bool,
    is_hidden: bool,
    is_read_only: bool,
    is_system: bool,
    size: u64,
    modified_ms: Option<u64>,
    created_ms: Option<u64>,
}

fn read_basic_file_flags(metadata: &fs::Metadata) -> (bool, bool) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        let attrs = metadata.file_attributes();
        ((attrs & ATTR_READ_ONLY) != 0, (attrs & ATTR_SYSTEM) != 0)
    }
    #[cfg(not(target_os = "windows"))]
    {
        (metadata.permissions().readonly(), false)
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NativeFileIconRequest {
    id: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeFileIconGroup {
    item_ids: Vec<String>,
    data_url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowsSpecialFolder {
    id: String,
    path: String,
    is_file: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryListing {
    root_path: String,
    root_name: String,
    entries: Vec<NativeFolderEntry>,
    counts: DirectoryCounts,
    has_more: bool,
    next_offset: usize,
    /// Raw `Mode=` value from the folder's `desktop.ini` `[ViewState]` section,
    /// when Explorer saved one: the frontend uses it to pick the default view.
    view_state_mode: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FlatDirectoryListing {
    entries: Vec<NativeFolderEntry>,
    counts: DirectoryCounts,
    skipped_count: usize,
    /// True when the scan stopped at the safety cap or was superseded by a newer scan.
    truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DirectoryCounts {
    file_count: usize,
    folder_count: usize,
    visible_file_count: usize,
    visible_folder_count: usize,
    hidden_count: usize,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeOperationFailure {
    path: String,
    error: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeOperationResult {
    completed_paths: Vec<String>,
    failures: Vec<NativeOperationFailure>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TransferOperationProgress {
    job_id: String,
    phase: String,
    current_item: String,
    bytes_copied: u64,
    total_bytes: u64,
    current_file_bytes: u64,
    current_file_total: u64,
    items_completed: usize,
    total_items: usize,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TransferOperationFinished {
    job_id: String,
    result: NativeOperationResult,
    decisions: transfer_decisions::Summary,
}

#[derive(Default)]
struct TransferJobState {
    conflict: Option<transfer_decisions::Conflict>,
    answer: Option<(transfer_decisions::Choice, bool)>,
    paused: bool,
    cancelled: bool,
}

struct TransferJobControl {
    state: Mutex<TransferJobState>,
    changed: Condvar,
}

static TRANSFER_JOBS: OnceLock<Mutex<HashMap<String, Arc<TransferJobControl>>>> = OnceLock::new();

const TRANSFER_CANCELLED_ERROR: &str = "TRANSFER_CANCELLED";
const TRANSFER_JOB_NOT_FOUND_ERROR: &str = "TRANSFER_JOB_NOT_FOUND";

fn transfer_jobs() -> &'static Mutex<HashMap<String, Arc<TransferJobControl>>> {
    TRANSFER_JOBS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn has_active_transfer_jobs() -> bool {
    transfer_jobs().lock().map(|jobs| !jobs.is_empty()).unwrap_or(true)
}

fn find_transfer_job(job_id: &str) -> Result<Option<Arc<TransferJobControl>>, String> {
    let jobs = transfer_jobs().lock().map_err(|_| "File transfer registry is unavailable.".to_string())?;
    Ok(jobs.get(job_id).cloned())
}

fn wait_for_transfer_job(control: &TransferJobControl) -> Result<(), String> {
    let mut state = control.state.lock().map_err(|_| "File transfer state is unavailable.".to_string())?;
    while state.paused && !state.cancelled {
        state = control.changed.wait(state).map_err(|_| "File transfer state is unavailable.".to_string())?;
    }
    if state.cancelled {
        Err(TRANSFER_CANCELLED_ERROR.to_string())
    } else {
        Ok(())
    }
}

struct TransferProgressTracker {
    app: tauri::AppHandle,
    job_id: String,
    phase: String,
    current_item: String,
    bytes_copied: u64,
    total_bytes: u64,
    current_file_bytes: u64,
    current_file_total: u64,
    items_completed: usize,
    total_items: usize,
    last_emit: std::time::Instant,
}

impl TransferProgressTracker {
    fn emit(&mut self, force: bool) {
        if !force && self.last_emit.elapsed() < std::time::Duration::from_millis(180) {
            return;
        }
        self.last_emit = std::time::Instant::now();
        let _ = self.app.emit("transfer-operation-progress", TransferOperationProgress {
            job_id: self.job_id.clone(),
            phase: self.phase.clone(),
            current_item: self.current_item.clone(),
            bytes_copied: self.bytes_copied,
            total_bytes: self.total_bytes,
            current_file_bytes: self.current_file_bytes,
            current_file_total: self.current_file_total,
            items_completed: self.items_completed,
            total_items: self.total_items,
        });
    }
}

fn count_copy_tree(
    root: &Path,
    control: &TransferJobControl,
    tracker: &mut TransferProgressTracker,
) -> Result<(), String> {
    wait_for_transfer_job(control)?;
    let root_metadata = fs::symlink_metadata(root).map_err(|error| format!("Cannot inspect {}: {error}", display_path(root)))?;
    tracker.total_items += 1;
    if root_metadata.is_file() && !root_metadata.file_type().is_symlink() {
        tracker.total_bytes = tracker.total_bytes.saturating_add(root_metadata.len());
    }
    tracker.current_item = root.file_name().map(|name| name.to_string_lossy().to_string()).unwrap_or_else(|| display_path(root));
    tracker.emit(false);
    let mut pending = if root_metadata.is_dir() && !root_metadata.file_type().is_symlink() {
        vec![root.to_path_buf()]
    } else {
        Vec::new()
    };
    while let Some(directory) = pending.pop() {
        wait_for_transfer_job(control)?;
        let entries = fs::read_dir(&directory).map_err(|error| format!("Cannot read {}: {error}", display_path(&directory)))?;
        for entry in entries {
            wait_for_transfer_job(control)?;
            let entry = entry.map_err(|error| error.to_string())?;
            let path = entry.path();
            tracker.current_item = entry.file_name().to_string_lossy().to_string();
            let metadata = fs::symlink_metadata(&path).map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
            tracker.total_items += 1;
            if archive_metadata_is_link_like(&metadata) {
                return Err("Symbolic links are not followed by file operations.".to_string());
            }
            if metadata.is_dir() {
                pending.push(path);
            } else if metadata.is_file() {
                tracker.total_bytes = tracker.total_bytes.saturating_add(metadata.len());
            }
            tracker.emit(false);
        }
    }
    tracker.emit(true);
    Ok(())
}

fn copy_path_with_progress(
    source: &Path,
    destination: &Path,
    control: &TransferJobControl,
    tracker: &mut TransferProgressTracker,
    buffer: &mut [u8],
    mut originals: Option<&mut transfer_safety::Originals>,
) -> Result<(), String> {
    /* Explicit work stack: a deeply nested tree must not exhaust the blocking worker's stack. */
    let mut pending = vec![(source.to_path_buf(), destination.to_path_buf())];
    while let Some((source, destination)) = pending.pop() {
        wait_for_transfer_job(control)?;
        let metadata = fs::symlink_metadata(&source).map_err(|error| error.to_string())?;
        tracker.current_item = source
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| display_path(&source));
        tracker.current_file_bytes = 0;
        tracker.current_file_total = 0;
        if archive_metadata_is_link_like(&metadata) {
            return Err("Symbolic links are not followed by file operations.".to_string());
        }
        if let Some(entries) = originals.as_deref_mut() {
            entries.record(&source, &metadata)?;
        }
        if metadata.is_dir() {
            fs::create_dir(&destination).map_err(|error| error.to_string())?;
            tracker.items_completed += 1;
            tracker.emit(false);
            let entries = fs::read_dir(&source).map_err(|error| error.to_string())?;
            let mut children = Vec::new();
            for entry in entries {
                wait_for_transfer_job(control)?;
                let entry = entry.map_err(|error| error.to_string())?;
                children.push((entry.path(), destination.join(entry.file_name())));
            }
            for child in children.into_iter().rev() {
                pending.push(child);
            }
        } else if metadata.is_file() {
            tracker.current_file_bytes = 0;
            tracker.current_file_total = metadata.len();
            tracker.emit(false);
            let mut input = fs::File::open(&source).map_err(|error| error.to_string())?;
            let mut output = fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&destination)
                .map_err(|error| error.to_string())?;
            transfer_safety::copy_bytes(&mut input, &mut output, buffer, metadata.len(), |count| {
                if count == 0 {
                    return wait_for_transfer_job(control);
                }
                tracker.bytes_copied = tracker.bytes_copied.saturating_add(count);
                tracker.current_file_bytes = tracker.current_file_bytes.saturating_add(count);
                tracker.emit(false);
                Ok(())
            })?;
            if input.metadata().and_then(|m| m.modified()).map_err(|e| e.to_string())?
                != metadata.modified().map_err(|e| e.to_string())? {
                return Err("TRANSFER_SOURCE_CHANGED".into());
            }
            output.set_modified(metadata.modified().map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
            output.sync_all().map_err(|e| e.to_string())?;
            drop(output);
            fs::set_permissions(&destination, metadata.permissions())
                .map_err(|error| error.to_string())?;
            tracker.items_completed += 1;
            tracker.emit(false);
        } else {
            return Err("This filesystem item type is not supported.".to_string());
        }
    }
    Ok(())
}

fn portable_item_label(path: &str) -> String {
    windows_portable_devices::parse_portable_path(path)
        .and_then(|(device, segments)| segments.into_iter().last().or(Some(device)))
        .unwrap_or_else(|| path.to_string())
}

fn portable_same_or_descendant(candidate: &str, root: &str) -> bool {
    let a = candidate.trim().replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase();
    let b = root.trim().replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase();
    a == b || a.starts_with(&format!("{b}\\"))
}

struct TempTransferDir(PathBuf);

impl Drop for TempTransferDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn transfer_portable_items_with_progress(
    app: tauri::AppHandle,
    paths: Vec<String>,
    target_path: &str,
    job_id: &str,
    move_items: bool,
    preserve_names: bool,
    control: &TransferJobControl,
) -> NativeOperationResult {
    let target_is_portable = windows_portable_devices::is_portable_path(target_path);
    if target_is_portable && windows_portable_devices::is_portable_device_root(target_path) {
        let error = "Open a storage volume inside the device before transferring items.".to_string();
        return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: paths
                .into_iter()
                .map(|path| NativeOperationFailure { path, error: error.clone() })
                .collect(),
        };
    }

    let local_target = if target_is_portable {
        None
    } else {
        match canonical_directory(target_path) {
            Ok(dir) => Some(dir),
            Err(error) => {
                return NativeOperationResult {
                    completed_paths: Vec::new(),
                    failures: paths
                        .into_iter()
                        .map(|path| NativeOperationFailure { path, error: error.clone() })
                        .collect(),
                };
            }
        }
    };

    let mut failures = Vec::new();
    let mut tracker = TransferProgressTracker {
        app,
        job_id: job_id.to_string(),
        phase: "scanning".to_string(),
        current_item: String::new(),
        bytes_copied: 0,
        total_bytes: 0,
        current_file_bytes: 0,
        current_file_total: 0,
        items_completed: 0,
        total_items: 0,
        last_emit: std::time::Instant::now() - std::time::Duration::from_secs(1),
    };

    enum ValidSource {
        Local {
            original_path: String,
            source: PathBuf,
            destination_name: String,
        },
        Portable {
            original_path: String,
            destination_name: String,
            bytes: u64,
            items: usize,
        },
    }

    let mut valid_sources = Vec::new();
    let mut reserved_names: std::collections::HashSet<String> = std::collections::HashSet::new();

    for path in paths {
        if windows_portable_devices::is_portable_path(&path) {
            if windows_portable_devices::is_portable_device_root(&path)
                || windows_portable_devices::is_portable_storage_root(&path)
            {
                failures.push(NativeOperationFailure {
                    path,
                    error: "Portable device and storage roots cannot be transferred directly.".to_string(),
                });
                continue;
            }
            if target_is_portable && portable_same_or_descendant(target_path, &path) {
                failures.push(NativeOperationFailure {
                    path,
                    error: "A folder cannot be transferred inside itself.".to_string(),
                });
                continue;
            }
            let src_name = portable_item_label(&path);
            let final_name = if target_is_portable {
                let exists = windows_portable_devices::child_exists_on_portable(target_path, &src_name)
                    .unwrap_or(false)
                    || reserved_names.contains(&src_name.to_ascii_lowercase());
                if preserve_names && exists {
                    failures.push(NativeOperationFailure {
                        path,
                        error: "UNDO_DESTINATION_CONFLICT".to_string(),
                    });
                    continue;
                }
                let mut candidate = if preserve_names {
                    src_name.clone()
                } else {
                    match windows_portable_devices::unique_portable_child_name(target_path, &src_name) {
                        Ok(name) => name,
                        Err(error) => {
                            failures.push(NativeOperationFailure { path, error });
                            continue;
                        }
                    }
                };
                if reserved_names.contains(&candidate.to_ascii_lowercase()) {
                    let (stem, ext) = match candidate.rfind('.') {
                        Some(idx) if idx > 0 && idx < candidate.len() - 1 => (&candidate[..idx], &candidate[idx..]),
                        _ => (candidate.as_str(), ""),
                    };
                    let mut idx = 1u32;
                    while reserved_names.contains(&format!("{stem} ({idx}){ext}").to_ascii_lowercase()) {
                        idx += 1;
                    }
                    candidate = format!("{stem} ({idx}){ext}");
                }
                reserved_names.insert(candidate.to_ascii_lowercase());
                candidate
            } else {
                if let Err(error) = validate_child_name(&src_name) {
                    failures.push(NativeOperationFailure { path, error });
                    continue;
                }
                src_name
            };

            let mut scan_cb = |item_name: &str, _size: u64| -> Result<(), String> {
                wait_for_transfer_job(control)?;
                tracker.current_item = item_name.to_string();
                tracker.emit(false);
                Ok(())
            };
            match windows_portable_devices::inspect_portable_tree(&path, &mut scan_cb) {
                Ok(summary) => {
                    tracker.total_bytes = tracker.total_bytes.saturating_add(summary.total_bytes);
                    tracker.total_items = tracker.total_items.saturating_add(summary.total_items as usize);
                    tracker.emit(true);
                    valid_sources.push(ValidSource::Portable {
                        original_path: path,
                        destination_name: final_name,
                        bytes: summary.total_bytes,
                        items: summary.total_items as usize,
                    });
                }
                Err(error) => {
                    failures.push(NativeOperationFailure { path, error });
                    if wait_for_transfer_job(control).is_err() {
                        break;
                    }
                }
            }
        } else {
            let source = match canonical_item(&path) {
                Ok(src) => src,
                Err(error) => {
                    failures.push(NativeOperationFailure { path, error });
                    continue;
                }
            };
            let Some(raw_name) = source.file_name() else {
                failures.push(NativeOperationFailure {
                    path,
                    error: "A filesystem root cannot be transferred as an item.".to_string(),
                });
                continue;
            };
            let src_name = windows_portable_devices::sanitize_portable_segment(&raw_name.to_string_lossy());
            let exists = windows_portable_devices::child_exists_on_portable(target_path, &src_name)
                .unwrap_or(false)
                || reserved_names.contains(&src_name.to_ascii_lowercase());
            if preserve_names && exists {
                failures.push(NativeOperationFailure {
                    path,
                    error: "UNDO_DESTINATION_CONFLICT".to_string(),
                });
                continue;
            }
            let mut candidate = if preserve_names {
                src_name.clone()
            } else {
                match windows_portable_devices::unique_portable_child_name(target_path, &src_name) {
                    Ok(name) => name,
                    Err(error) => {
                        failures.push(NativeOperationFailure { path, error });
                        continue;
                    }
                }
            };
            if reserved_names.contains(&candidate.to_ascii_lowercase()) {
                let (stem, ext) = match candidate.rfind('.') {
                    Some(idx) if idx > 0 && idx < candidate.len() - 1 => (&candidate[..idx], &candidate[idx..]),
                    _ => (candidate.as_str(), ""),
                };
                let mut idx = 1u32;
                while reserved_names.contains(&format!("{stem} ({idx}){ext}").to_ascii_lowercase()) {
                    idx += 1;
                }
                candidate = format!("{stem} ({idx}){ext}");
            }
            reserved_names.insert(candidate.to_ascii_lowercase());

            match count_copy_tree(&source, control, &mut tracker) {
                Ok(()) => valid_sources.push(ValidSource::Local {
                    original_path: path,
                    source,
                    destination_name: candidate,
                }),
                Err(error) => {
                    failures.push(NativeOperationFailure { path, error });
                    if wait_for_transfer_job(control).is_err() {
                        break;
                    }
                }
            }
        }
    }

    tracker.phase = "copying".to_string();
    tracker.current_item.clear();
    tracker.emit(true);

    let mut completed_paths = Vec::new();
    for item in valid_sources {
        if wait_for_transfer_job(control).is_err() {
            let orig = match &item {
                ValidSource::Local { original_path, .. } => original_path.clone(),
                ValidSource::Portable { original_path, .. } => original_path.clone(),
            };
            failures.push(NativeOperationFailure {
                path: orig,
                error: TRANSFER_CANCELLED_ERROR.to_string(),
            });
            break;
        }

        let bytes_before = tracker.bytes_copied;
        let items_before = tracker.items_completed;

        match item {
            ValidSource::Local { original_path, source, destination_name, .. } => {
                let mut check_cb = |name: &str, delta_bytes: u64, file_total: u64, completed: bool| -> Result<(), String> {
                    wait_for_transfer_job(control)?;
                    if completed {
                        tracker.current_file_bytes = file_total;
                        tracker.items_completed = tracker.items_completed.saturating_add(1);
                        tracker.emit(false);
                        tracker.current_file_bytes = 0;
                        tracker.current_file_total = 0;
                    } else {
                        tracker.current_item = name.to_string();
                        tracker.current_file_total = file_total;
                        if delta_bytes > 0 {
                            tracker.bytes_copied = tracker.bytes_copied.saturating_add(delta_bytes);
                            tracker.current_file_bytes = tracker.current_file_bytes.saturating_add(delta_bytes);
                        }
                        tracker.emit(false);
                    }
                    Ok(())
                };
                let mut originals = transfer_safety::Originals::default();
                match windows_portable_devices::upload_with_originals(
                    move_items.then_some(&mut originals),
                    &source,
                    target_path,
                    &destination_name,
                    &mut check_cb,
                ) {
                    Ok(uploaded_path) => {
                        if move_items {
                            if let Err(error) = transfer_safety::finish_move(originals.remove()) {
                                failures.push(NativeOperationFailure { path: original_path, error });
                                continue;
                            }
                        }
                        tracker.emit(true);
                        completed_paths.push(uploaded_path);
                    }
                    Err(error) => {
                        tracker.bytes_copied = bytes_before;
                        tracker.items_completed = items_before;
                        let cancelled = error.contains(TRANSFER_CANCELLED_ERROR);
                        failures.push(NativeOperationFailure { path: original_path, error });
                        if cancelled {
                            break;
                        }
                    }
                }
            }
            ValidSource::Portable { original_path, destination_name, bytes, items } => {
                let mut snapshot = windows_portable_devices::DownloadedTree::default();
                if let Some(target_dir) = &local_target {
                    let destination = target_dir.join(&destination_name);
                    let mut check_cb = |name: &str, delta_bytes: u64, file_total: u64, completed: bool| -> Result<(), String> {
                        wait_for_transfer_job(control)?;
                        if completed {
                            tracker.current_file_bytes = file_total;
                            tracker.items_completed = tracker.items_completed.saturating_add(1);
                            tracker.emit(false);
                            tracker.current_file_bytes = 0;
                            tracker.current_file_total = 0;
                        } else {
                            tracker.current_item = name.to_string();
                            tracker.current_file_total = file_total;
                            if delta_bytes > 0 {
                                tracker.bytes_copied = tracker.bytes_copied.saturating_add(delta_bytes);
                                tracker.current_file_bytes = tracker.current_file_bytes.saturating_add(delta_bytes);
                            }
                            tracker.emit(false);
                        }
                        Ok(())
                    };
                    match transfer_safety::staged_copy(&destination, || wait_for_transfer_job(control), preserve_names, |stage| {
                        windows_portable_devices::download_with_snapshot(
                            move_items.then_some(&mut snapshot), &original_path, stage, &mut check_cb,
                        )
                    }) {
                        Ok(destination) => {
                            if move_items {
                                if let Err(error) = transfer_safety::finish_move(snapshot.remove(&original_path)) {
                                    failures.push(NativeOperationFailure { path: original_path, error });
                                    continue;
                                }
                            }
                            tracker.emit(true);
                            completed_paths.push(display_path(&destination));
                        }
                        Err(error) => {
                            tracker.bytes_copied = bytes_before;
                            tracker.items_completed = items_before;
                            let cancelled = error.contains(TRANSFER_CANCELLED_ERROR);
                            failures.push(NativeOperationFailure { path: original_path, error });
                            if cancelled {
                                break;
                            }
                        }
                    }
                } else {
                    // Portable -> Portable (same device move when possible, else download-to-temp + upload)
                    let src_name = portable_item_label(&original_path);
                    let same_parent = windows_portable_devices::parse_portable_path(&original_path)
                        .and_then(|(dev, mut segs)| {
                            segs.pop();
                            Some(windows_portable_devices::build_portable_path(&dev, &segs))
                        })
                        .is_some_and(|parent| parent.eq_ignore_ascii_case(target_path));
                    if move_items && same_parent {
                        tracker.bytes_copied = tracker.bytes_copied.saturating_add(bytes);
                        tracker.items_completed = tracker.items_completed.saturating_add(items);
                        tracker.emit(true);
                        completed_paths.push(original_path);
                        continue;
                    }
                    if move_items && src_name.eq_ignore_ascii_case(&destination_name) {
                        if let Ok(Some(moved_path)) =
                            windows_portable_devices::move_portable_same_device(&original_path, target_path)
                        {
                            tracker.bytes_copied = tracker.bytes_copied.saturating_add(bytes);
                            tracker.items_completed = tracker.items_completed.saturating_add(items);
                            tracker.emit(true);
                            completed_paths.push(moved_path);
                            continue;
                        }
                    }
                    let temp_root = std::env::temp_dir()
                        .join("CyberFiles")
                        .join("portable-xfer")
                        .join(format!(
                            "{}-{}",
                            std::process::id(),
                            std::time::SystemTime::now()
                                .duration_since(std::time::UNIX_EPOCH)
                                .unwrap_or_default()
                                .as_nanos()
                        ));
                    if let Err(err) = fs::create_dir_all(temp_root.parent().expect("transfer parent"))
                        .and_then(|_| fs::create_dir(&temp_root)) {
                        failures.push(NativeOperationFailure {
                            path: original_path,
                            error: format!("Could not prepare temporary transfer folder: {err}"),
                        });
                        continue;
                    }
                    let _temp_guard = TempTransferDir(temp_root.clone());
                    let staged = temp_root.join(&destination_name);
                    let mut dl_cb = |name: &str, _delta: u64, file_total: u64, _done: bool| -> Result<(), String> {
                        wait_for_transfer_job(control)?;
                        tracker.current_item = name.to_string();
                        tracker.current_file_total = file_total;
                        tracker.emit(false);
                        Ok(())
                    };
                    if let Err(error) = windows_portable_devices::download_with_snapshot(
                        move_items.then_some(&mut snapshot),
                        &original_path,
                        &staged,
                        &mut dl_cb,
                    ) {
                        let cancelled = error.contains(TRANSFER_CANCELLED_ERROR);
                        failures.push(NativeOperationFailure { path: original_path, error });
                        if cancelled {
                            break;
                        }
                        continue;
                    }
                    let mut ul_cb = |name: &str, delta_bytes: u64, file_total: u64, completed: bool| -> Result<(), String> {
                        wait_for_transfer_job(control)?;
                        if completed {
                            tracker.current_file_bytes = file_total;
                            tracker.items_completed = tracker.items_completed.saturating_add(1);
                            tracker.emit(false);
                            tracker.current_file_bytes = 0;
                            tracker.current_file_total = 0;
                        } else {
                            tracker.current_item = name.to_string();
                            tracker.current_file_total = file_total;
                            if delta_bytes > 0 {
                                tracker.bytes_copied = tracker.bytes_copied.saturating_add(delta_bytes);
                                tracker.current_file_bytes = tracker.current_file_bytes.saturating_add(delta_bytes);
                            }
                            tracker.emit(false);
                        }
                        Ok(())
                    };
                    match windows_portable_devices::upload_local_to_portable(
                        &staged,
                        target_path,
                        &destination_name,
                        &mut ul_cb,
                    ) {
                        Ok(uploaded_path) => {
                            if move_items {
                                if let Err(error) = transfer_safety::finish_move(snapshot.remove(&original_path)) {
                                    failures.push(NativeOperationFailure { path: original_path, error });
                                    continue;
                                }
                            }
                            tracker.emit(true);
                            completed_paths.push(uploaded_path);
                        }
                        Err(error) => {
                            tracker.bytes_copied = bytes_before;
                            tracker.items_completed = items_before;
                            let cancelled = error.contains(TRANSFER_CANCELLED_ERROR);
                            failures.push(NativeOperationFailure { path: original_path, error });
                            if cancelled {
                                break;
                            }
                        }
                    }
                }
            }
        }
    }

    NativeOperationResult { completed_paths, failures }
}

fn transfer_native_items_with_progress(
    app: tauri::AppHandle,
    paths: Vec<String>,
    target_path: &str,
    job_id: &str,
    move_items: bool,
    preserve_names: bool,
    control: &TransferJobControl,
    decisions: &mut transfer_decisions::Summary,
) -> NativeOperationResult {
    if windows_portable_devices::is_portable_path(target_path)
        || paths.iter().any(|path| windows_portable_devices::is_portable_path(path))
    {
        return transfer_portable_items_with_progress(
            app,
            paths,
            target_path,
            job_id,
            move_items,
            preserve_names,
            control,
        );
    }
    let mut failures = Vec::new();
    let target = match canonical_directory(target_path) {
        Ok(target) => target,
        Err(error) => return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: paths.into_iter().map(|path| NativeOperationFailure { path, error: error.clone() }).collect(),
        },
    };
    let mut sources: Vec<(String, PathBuf)> = Vec::new();
    for path in paths {
        if let Err(error) = wait_for_transfer_job(control) {
            failures.push(NativeOperationFailure { path, error });
            return NativeOperationResult { completed_paths: Vec::new(), failures };
        }
        match canonical_item(&path) {
            Ok(source) => sources.push((path, source)),
            Err(error) => failures.push(NativeOperationFailure { path, error }),
        }
    }
    let mut tracker = TransferProgressTracker {
        app,
        job_id: job_id.to_string(),
        phase: "scanning".to_string(),
        current_item: String::new(),
        bytes_copied: 0,
        total_bytes: 0,
        current_file_bytes: 0,
        current_file_total: 0,
        items_completed: 0,
        total_items: 0,
        last_emit: std::time::Instant::now() - std::time::Duration::from_secs(1),
    };
    let mut valid_sources = Vec::new();
    let mut exact_targets = std::collections::HashSet::new();
    for (original_path, source) in transfer_safety::selection_roots(sources) {
        if same_or_descendant_path(&target, &source) {
            failures.push(NativeOperationFailure { path: original_path, error: "A folder cannot be transferred inside itself.".to_string() });
            continue;
        }
        let Some(name) = source.file_name() else {
            failures.push(NativeOperationFailure { path: original_path, error: "A filesystem root cannot be transferred as an item.".to_string() });
            continue;
        };
        let requested_destination = target.join(name);
        if preserve_names
            && (requested_destination.exists()
                || !exact_targets.insert(display_path(&requested_destination).to_lowercase()))
        {
            failures.push(NativeOperationFailure {
                path: original_path,
                error: "UNDO_DESTINATION_CONFLICT".to_string(),
            });
            continue;
        }
        let previous_bytes = tracker.total_bytes;
        let previous_items = tracker.total_items;
        match count_copy_tree(&source, control, &mut tracker) {
            Ok(()) => valid_sources.push((
                original_path,
                source,
                requested_destination,
                tracker.total_bytes.saturating_sub(previous_bytes),
                tracker.total_items.saturating_sub(previous_items),
            )),
            Err(error) => {
                failures.push(NativeOperationFailure { path: original_path, error });
                if let Err(error) = wait_for_transfer_job(control) {
                    failures.push(NativeOperationFailure { path: display_path(&source), error });
                    break;
                }
            }
        }
    }
    tracker.phase = "copying".to_string();
    tracker.current_item.clear();
    tracker.emit(true);
    let mut completed_paths = Vec::new();
    let mut buffer = vec![0u8; 1024 * 1024];
    for (original_path, source, destination, source_bytes, source_items) in valid_sources {
        if wait_for_transfer_job(control).is_err() {
            failures.push(NativeOperationFailure { path: original_path, error: TRANSFER_CANCELLED_ERROR.to_string() });
            break;
        }
        if move_items && source.parent().is_some_and(|parent| parent == target) {
            tracker.bytes_copied = tracker.bytes_copied.saturating_add(source_bytes);
            tracker.items_completed = tracker.items_completed.saturating_add(source_items);
            tracker.emit(true);
            completed_paths.push(display_path(&source));
            continue;
        }
        let replacement = match decisions.decide(control, &source, &destination, preserve_names) {
            Ok(transfer_decisions::Decision::Skip) => {
                tracker.total_bytes = tracker.total_bytes.saturating_sub(source_bytes);
                tracker.total_items = tracker.total_items.saturating_sub(source_items);
                tracker.emit(true);
                continue;
            }
            Ok(transfer_decisions::Decision::Both) => None,
            Ok(transfer_decisions::Decision::Replace(entry)) => Some(entry),
            Err(error) => {
                let cancelled = error == TRANSFER_CANCELLED_ERROR;
                failures.push(NativeOperationFailure { path: original_path, error });
                if cancelled { break; }
                continue;
            }
        };
        let bytes_before = tracker.bytes_copied;
        let items_before = tracker.items_completed;
        let transfer = (|| -> Result<PathBuf, String> {
            if move_items && replacement.is_none() {
                match transfer_safety::publish(&source, &destination, preserve_names) {
                    Ok(path) => {
                        tracker.bytes_copied = tracker.bytes_copied.saturating_add(source_bytes);
                        tracker.items_completed = tracker.items_completed.saturating_add(source_items);
                        return Ok(path);
                    }
                    Err(e) if e.raw_os_error() == Some(windows_sys::Win32::Foundation::ERROR_NOT_SAME_DEVICE as i32) => {}
                    Err(e) => return Err(transfer_safety::describe(e, preserve_names)),
                }
            }
            let mut originals = transfer_safety::Originals::default();
            let published = transfer_safety::stage_with_choice(&destination, || wait_for_transfer_job(control), preserve_names, replacement.as_ref(), |stage| {
                copy_path_with_progress(&source, stage, control, &mut tracker, &mut buffer,
                    move_items.then_some(&mut originals))
            })?;
            if replacement.is_some() { decisions.replaced += 1; }
            if move_items {
                transfer_safety::finish_move(originals.remove_after_publish(&source, &published))?;
            }
            Ok(published)
        })();
        match transfer {
            Ok(published) => {
                tracker.emit(true);
                completed_paths.push(display_path(&published));
            }
            Err(error) => {
                tracker.bytes_copied = bytes_before;
                tracker.items_completed = items_before;
                let cancelled = error.contains(TRANSFER_CANCELLED_ERROR);
                failures.push(NativeOperationFailure { path: original_path, error });
                if cancelled { break; }
            }
        }
    }
    NativeOperationResult { completed_paths, failures }
}


struct ZipSourceEntry {
    source_path: PathBuf,
    archive_name: String,
    is_directory: bool,
    size: u64,
}

fn scan_zip_source_tree(
    root: &Path,
    archive_root: &str,
    control: &TransferJobControl,
    tracker: &mut TransferProgressTracker,
    entries: &mut Vec<ZipSourceEntry>,
) -> Result<(), String> {
    let mut pending = vec![(root.to_path_buf(), archive_root.to_string())];
    while let Some((path, archive_name)) = pending.pop() {
        wait_for_transfer_job(control)?;
        if entries.len() >= MAX_ARCHIVE_MEMBERS {
            return Err("ARCHIVE_SOURCE_TOO_MANY_ENTRIES".to_string());
        }
        let metadata = fs::symlink_metadata(&path)
            .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
        if metadata.file_type().is_symlink() {
            return Err("ARCHIVE_SOURCE_SYMLINK".to_string());
        }
        tracker.current_item = archive_name.clone();
        tracker.total_items = tracker.total_items.saturating_add(1);
        if metadata.is_dir() {
            entries.push(ZipSourceEntry {
                source_path: path.clone(),
                archive_name: archive_name.clone(),
                is_directory: true,
                size: 0,
            });
            let mut children = fs::read_dir(&path)
                .map_err(|error| format!("Cannot read {}: {error}", display_path(&path)))?
                .map(|entry| entry.map_err(|error| error.to_string()))
                .collect::<Result<Vec<_>, _>>()?;
            children.sort_by_key(|entry| entry.file_name().to_string_lossy().to_lowercase());
            for child in children.into_iter().rev() {
                let child_name = child.file_name().to_string_lossy().into_owned();
                pending.push((
                    child.path(),
                    format!("{archive_name}/{child_name}"),
                ));
            }
        } else if metadata.is_file() {
            tracker.total_bytes = tracker.total_bytes.saturating_add(metadata.len());
            entries.push(ZipSourceEntry {
                source_path: path,
                archive_name,
                is_directory: false,
                size: metadata.len(),
            });
        } else {
            return Err("ARCHIVE_UNSUPPORTED_SOURCE".to_string());
        }
        tracker.emit(false);
    }
    Ok(())
}

fn reserve_zip_output(target: &Path, requested_name: &str) -> Result<(PathBuf, fs::File), String> {
    let requested = Path::new(requested_name);
    let stem = requested.file_stem().unwrap_or_default().to_string_lossy();
    let extension = requested
        .extension()
        .map(|value| format!(".{}", value.to_string_lossy()))
        .unwrap_or_else(|| ".zip".to_string());
    for index in 0..=1_000_000u32 {
        let candidate_name = if index == 0 {
            requested_name.to_string()
        } else {
            format!("{stem} ({index}){extension}")
        };
        let candidate = target.join(candidate_name);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => return Ok((candidate, file)),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("Cannot create ZIP archive: {error}")),
        }
    }
    Err("Cannot create a unique ZIP archive name.".to_string())
}

fn create_zip_with_progress(
    app: tauri::AppHandle,
    paths: Vec<String>,
    target_path: &str,
    archive_name: &str,
    job_id: &str,
    control: &TransferJobControl,
) -> NativeOperationResult {
    let target = match canonical_directory(target_path) {
        Ok(target) => target,
        Err(error) => return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: vec![NativeOperationFailure { path: target_path.to_string(), error }],
        },
    };
    let mut requested_name = archive_name.trim().to_string();
    if requested_name.is_empty() {
        return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: vec![NativeOperationFailure { path: target_path.to_string(), error: "ARCHIVE_OUTPUT_NAME".to_string() }],
        };
    }
    if !requested_name.to_lowercase().ends_with(".zip") {
        requested_name.push_str(".zip");
    }
    if validate_child_name(&requested_name).is_err() {
        return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: vec![NativeOperationFailure { path: requested_name, error: "ARCHIVE_OUTPUT_NAME".to_string() }],
        };
    }

    let mut inputs = Vec::with_capacity(paths.len());
    for path in &paths {
        if let Err(error) = wait_for_transfer_job(control) {
            return archive_failure(path, error);
        }
        let source = match canonical_item(path) {
            Ok(source) => source,
            Err(error) => return NativeOperationResult {
                completed_paths: Vec::new(),
                failures: vec![NativeOperationFailure { path: path.clone(), error }],
            },
        };
        inputs.push((path.clone(), source));
    }
    let roots: Vec<_> = transfer_safety::selection_roots(inputs).into_iter().map(|(_, path)| path).collect();
    if roots.is_empty() {
        return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: vec![NativeOperationFailure { path: target_path.to_string(), error: "ARCHIVE_NO_SOURCES".to_string() }],
        };
    }
    if roots.iter().any(|source| same_or_descendant_path(&target, source)) {
        return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: roots.into_iter().map(|source| NativeOperationFailure {
                path: display_path(&source),
                error: "ARCHIVE_OUTPUT_INSIDE_SOURCE".to_string(),
            }).collect(),
        };
    }

    let mut tracker = TransferProgressTracker {
        app,
        job_id: job_id.to_string(),
        phase: "scanning".to_string(),
        current_item: String::new(),
        bytes_copied: 0,
        total_bytes: 0,
        current_file_bytes: 0,
        current_file_total: 0,
        items_completed: 0,
        total_items: 0,
        last_emit: std::time::Instant::now() - std::time::Duration::from_secs(1),
    };
    let mut entries = Vec::new();
    let mut used_archive_roots = std::collections::HashSet::new();
    for source in roots {
        let Some(name) = source.file_name() else {
            return NativeOperationResult {
                completed_paths: Vec::new(),
                failures: vec![NativeOperationFailure { path: display_path(&source), error: "ARCHIVE_INVALID_SOURCE".to_string() }],
            };
        };
        let base_name = name.to_string_lossy().replace('\\', "/");
        let mut archive_root = base_name.clone();
        let mut suffix = 2usize;
        while !used_archive_roots.insert(archive_root.to_lowercase()) {
            archive_root = format!("{base_name} ({suffix})");
            suffix = suffix.saturating_add(1);
        }
        if let Err(error) = scan_zip_source_tree(&source, &archive_root, control, &mut tracker, &mut entries) {
            return NativeOperationResult {
                completed_paths: Vec::new(),
                failures: vec![NativeOperationFailure { path: display_path(&source), error }],
            };
        }
    }
    tracker.emit(true);
    if let Err(error) = wait_for_transfer_job(control) {
        return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: vec![NativeOperationFailure { path: target_path.to_string(), error }],
        };
    }

    let (output_path, output_file) = match reserve_zip_output(&target, &requested_name) {
        Ok(output) => output,
        Err(error) => return NativeOperationResult {
            completed_paths: Vec::new(),
            failures: vec![NativeOperationFailure { path: requested_name, error }],
        },
    };
    tracker.phase = "compressing".to_string();
    tracker.current_item.clear();
    tracker.emit(true);
    let mut zip = ZipWriter::new(output_file);
    let mut buffer = vec![0u8; 512 * 1024];
    let result = (|| -> Result<(), String> {
        for entry in entries {
            wait_for_transfer_job(control)?;
            tracker.current_item = entry.archive_name.clone();
            tracker.current_file_bytes = 0;
            tracker.current_file_total = entry.size;
            if entry.is_directory {
                zip.add_directory(
                    format!("{}/", entry.archive_name.trim_end_matches('/')),
                    SimpleFileOptions::default(),
                ).map_err(|error| format!("Cannot add folder to ZIP: {error}"))?;
            } else {
                let metadata = fs::symlink_metadata(&entry.source_path)
                    .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&entry.source_path)))?;
                if metadata.file_type().is_symlink() || !metadata.is_file() || metadata.len() != entry.size {
                    return Err("ARCHIVE_SOURCE_CHANGED".to_string());
                }
                zip.start_file(
                    entry.archive_name.clone(),
                    SimpleFileOptions::default()
                        .compression_method(CompressionMethod::Deflated)
                        .large_file(true),
                ).map_err(|error| format!("Cannot add file to ZIP: {error}"))?;
                let mut input = fs::File::open(&entry.source_path)
                    .map_err(|error| format!("Cannot open {}: {error}", display_path(&entry.source_path)))?;
                loop {
                    wait_for_transfer_job(control)?;
                    let count = input.read(&mut buffer).map_err(|error| error.to_string())?;
                    if count == 0 { break; }
                    zip.write_all(&buffer[..count])
                        .map_err(|error| format!("Cannot compress {}: {error}", display_path(&entry.source_path)))?;
                    tracker.bytes_copied = tracker.bytes_copied.saturating_add(count as u64);
                    tracker.current_file_bytes = tracker.current_file_bytes.saturating_add(count as u64);
                    tracker.emit(false);
                }
                if tracker.current_file_bytes != entry.size {
                    return Err("ARCHIVE_SOURCE_CHANGED".to_string());
                }
            }
            tracker.items_completed = tracker.items_completed.saturating_add(1);
            tracker.emit(false);
        }
        wait_for_transfer_job(control)?;
        let output_file = zip.finish().map_err(|error| format!("Cannot finish ZIP archive: {error}"))?;
        output_file.sync_all().map_err(|error| format!("Cannot flush ZIP archive: {error}"))?;
        drop(output_file);
        Ok(())
    })();

    match result {
        Ok(()) => {
            tracker.current_item.clear();
            tracker.current_file_bytes = 0;
            tracker.current_file_total = 0;
            tracker.emit(true);
            NativeOperationResult {
                completed_paths: vec![display_path(&output_path)],
                failures: Vec::new(),
            }
        }
        Err(error) => {
            let error = fs::remove_file(&output_path).err().map_or(error.clone(), |cleanup| {
                format!("{error} Partial ZIP cleanup failed: {cleanup}")
            });
            NativeOperationResult {
                completed_paths: Vec::new(),
                failures: vec![NativeOperationFailure { path: display_path(&output_path), error }],
            }
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeCreatedFolder {
    path: String,
    name: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeFileClipboard {
    paths: Vec<String>,
    is_cut: bool,
    sequence_number: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeCreatedImage {
    path: String,
    name: String,
    size: u64,
    modified_ms: Option<u64>,
    created_ms: Option<u64>,
}

fn validate_child_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    let device_stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_ascii_uppercase();
    let is_reserved_device = matches!(device_stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|prefix| {
            device_stem.strip_prefix(prefix).is_some_and(|number| {
                matches!(number, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9")
            })
        });
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.ends_with('.')
        || name.ends_with(' ')
        || name.chars().any(|c| {
            c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
        || name.encode_utf16().count() > 255
        || is_reserved_device
    {
        return Err("The name is not valid for a Windows file or folder.".to_string());
    }
    Ok(())
}

/// Expands `%VAR%` environment variable tokens in a user-provided Windows path,
/// e.g. `%APPDATA%\CyberSnap\logs` or `%USERPROFILE%`. Lookup is case-insensitive,
/// matching how the Windows command parser treats variable names. Unresolvable,
/// empty, or unterminated tokens are left untouched so the downstream canonicalize
/// call reports the real filesystem error instead of a wrong expansion. Existing
/// absolute paths keep percent signs that are part of their names.
fn expand_windows_environment_path(path: &str) -> String {
    let literal = Path::new(path);
    if !path.contains('%') || (literal.is_absolute() && literal.exists()) {
        return path.to_string();
    }
    let mut expanded = String::with_capacity(path.len());
    let mut remainder = path;
    while let Some(start) = remainder.find('%') {
        expanded.push_str(&remainder[..start]);
        let after_start = &remainder[start + 1..];
        match after_start.find('%') {
            Some(end) => {
                let name = &after_start[..end];
                let value = if name.is_empty() {
                    None
                } else {
                    std::env::var(name)
                        .ok()
                        .or_else(|| std::env::var(name.to_uppercase()).ok())
                };
                match value {
                    Some(value) => {
                        expanded.push_str(&value);
                        remainder = &after_start[end + 1..];
                    }
                    None => {
                        // Keep the token in place so scanning continues after this '%' marker.
                        expanded.push('%');
                        remainder = after_start;
                    }
                }
            }
            None => {
                // No closing separator: the trailing text is not a variable.
                expanded.push_str(&remainder[start..]);
                remainder = "";
            }
        }
    }
    expanded.push_str(remainder);
    expanded
}

/// Expands a user-typed `%VAR%` path so the UI can store the resolved location.
#[tauri::command]
async fn expand_environment_path(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || expand_windows_environment_path(&path))
        .await
        .map_err(|error| error.to_string())
}

fn canonical_directory(path: &str) -> Result<PathBuf, String> {
    let expanded = expand_windows_environment_path(path);
    let requested = Path::new(&expanded);
    if !requested.is_absolute() {
        return Err("The destination must be an absolute folder path.".to_string());
    }
    let metadata = fs::symlink_metadata(requested).map_err(|e| e.to_string())?;
    if archive_metadata_is_link_like(&metadata) || !metadata.is_dir() {
        return Err("The destination is not a regular folder.".to_string());
    }
    Ok(fs::canonicalize(requested).unwrap_or_else(|_| requested.to_path_buf()))
}

fn canonical_item(path: &str) -> Result<PathBuf, String> {
    let expanded = expand_windows_environment_path(path);
    let requested = Path::new(&expanded);
    if !requested.is_absolute() {
        return Err("The source must be an absolute filesystem path.".to_string());
    }
    let metadata = fs::symlink_metadata(requested).map_err(|e| e.to_string())?;
    if archive_metadata_is_link_like(&metadata) {
        return Err("Symbolic links are not followed by file operations.".to_string());
    }
    Ok(fs::canonicalize(requested).unwrap_or_else(|_| requested.to_path_buf()))
}

fn is_windows_network_auth_error(code: i32) -> bool {
    matches!(
        code,
        5      // ERROR_ACCESS_DENIED
        | 86   // ERROR_INVALID_PASSWORD
        | 1219 // ERROR_SESSION_CREDENTIAL_CONFLICT
        | 1244 // ERROR_NOT_AUTHENTICATED
        | 1312 // ERROR_NO_SUCH_LOGON_SESSION
        | 1326 // ERROR_LOGON_FAILURE
        | 1327 // ERROR_ACCOUNT_RESTRICTION
        | 1328 // ERROR_INVALID_LOGON_HOURS
        | 1330 // ERROR_PASSWORD_EXPIRED
        | 1331 // ERROR_ACCOUNT_DISABLED
        | 1907 // ERROR_PASSWORD_MUST_CHANGE
        | 1909 // ERROR_ACCOUNT_LOCKED_OUT
        | 2202 // ERROR_BAD_USERNAME
    )
}

fn format_network_access_error(expanded: &str, error: &std::io::Error, prefix: &str) -> String {
    let is_unc = expanded.trim().replace('/', "\\").starts_with("\\\\");
    if is_unc {
        if let Some(code) = error.raw_os_error().filter(|&code| is_windows_network_auth_error(code))
        {
            return format!("NETWORK_AUTH_REQUIRED:{code}:{prefix}: {error}");
        }
    }
    format!("{prefix}: {error}")
}

fn resolve_accessible_directory(expanded: &str) -> Result<PathBuf, String> {
    match fs::canonicalize(expanded) {
        Ok(canonical) => {
            if !canonical.is_dir() {
                return Err("The selected location is not a folder.".to_string());
            }
            Ok(canonical)
        }
        Err(error) => {
            let fallback = PathBuf::from(expanded);
            if fallback.is_absolute() {
                match fs::metadata(&fallback) {
                    Ok(metadata) if metadata.is_dir() => return Ok(fallback),
                    Ok(_) => return Err("The selected location is not a folder.".to_string()),
                    Err(meta_err) => {
                        return Err(format_network_access_error(
                            expanded,
                            &meta_err,
                            "Cannot access folder",
                        ));
                    }
                }
            }
            Err(format_network_access_error(
                expanded,
                &error,
                "Cannot access folder",
            ))
        }
    }
}

fn same_or_descendant_path(candidate: &Path, root: &Path) -> bool {
    let candidate = display_path(candidate)
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase();
    let root = display_path(root)
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase();
    candidate == root || candidate.starts_with(&format!("{root}\\"))
}

fn unique_child_name(desired_name: &str, index: u32) -> String {
    if index == 0 {
        return desired_name.to_string();
    }
    let desired = Path::new(desired_name);
    let stem = desired.file_stem().unwrap_or_default().to_string_lossy();
    let extension = desired
        .extension()
        .map(|v| format!(".{}", v.to_string_lossy()))
        .unwrap_or_default();
    format!("{stem} ({index}){extension}")
}

/* Reserve a name with an atomic create_new/create_dir call so two concurrent operations never
   pick the same destination; AlreadyExists moves on to the next numbered candidate. */
fn create_unique_path<F>(parent: &Path, desired_name: &str, mut create: F) -> Result<PathBuf, String>
where
    F: FnMut(&Path) -> io::Result<()>,
{
    for index in 0..=1_000_000u32 {
        let candidate = parent.join(unique_child_name(desired_name, index));
        match create(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error.to_string()),
        }
    }
    Err("Could not find an unused item name.".to_string())
}

fn remove_path_without_following_links(path: &Path) -> Result<(), String> {
    let metadata = fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    if metadata.is_dir() && !metadata.file_type().is_symlink() {
        fs::remove_dir_all(path).map_err(|e| e.to_string())
    } else {
        fs::remove_file(path).map_err(|e| e.to_string())
    }
}

fn create_native_directory(parent_path: &str, name: &str) -> Result<NativeCreatedFolder, String> {
    validate_child_name(name)?;
    if windows_portable_devices::is_portable_path(parent_path) {
        let (path, name) = windows_portable_devices::create_portable_directory(parent_path, name)?;
        return Ok(NativeCreatedFolder { path, name });
    }
    let parent = canonical_directory(parent_path)?;
    let requested = create_unique_path(&parent, name, |candidate| {
        fs::create_dir(candidate)
    })?;
    let created = fs::canonicalize(&requested).map_err(|e| e.to_string())?;
    Ok(NativeCreatedFolder {
        path: display_path(&created),
        name: created
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| name.to_string()),
    })
}

fn created_native_entry(path: &Path, fallback_name: &str) -> Result<NativeCreatedFolder, String> {
    let created = fs::canonicalize(path).map_err(|error| error.to_string())?;
    Ok(NativeCreatedFolder {
        path: display_path(&created),
        name: created
            .file_name()
            .map(|value| value.to_string_lossy().to_string())
            .unwrap_or_else(|| fallback_name.to_string()),
    })
}

fn create_native_text_file(parent_path: &str, name: &str) -> Result<NativeCreatedFolder, String> {
    validate_child_name(name)?;
    if windows_portable_devices::is_portable_path(parent_path) {
        let (path, name, _) =
            windows_portable_devices::create_portable_file_from_bytes(parent_path, name, &[])?;
        return Ok(NativeCreatedFolder { path, name });
    }
    let parent = canonical_directory(parent_path)?;
    let requested = create_unique_path(&parent, name, |candidate| {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(candidate)
            .map(|_| ())
    })?;
    created_native_entry(&requested, name)
}

#[cfg(target_os = "windows")]
fn create_native_shortcut(
    parent_path: &str,
    name: &str,
    target_path: &str,
) -> Result<NativeCreatedFolder, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{IUnknown, Interface, PCWSTR};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};

    validate_child_name(name)?;
    if windows_portable_devices::is_portable_path(parent_path)
        || windows_portable_devices::is_portable_path(target_path)
    {
        return Err("Windows shortcuts cannot be created on portable devices.".to_string());
    }
    let parent = canonical_directory(parent_path)?;
    let target = canonical_item(target_path)?;
    /* Reserve the .lnk path first: IPersistFile::Save overwrites the file, so an existing
       shortcut must never be selected by a check-then-write race. */
    let requested = create_unique_path(&parent, name, |candidate| {
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(candidate)
            .map(|_| ())
    })?;
    let result = (|| -> Result<NativeCreatedFolder, String> {
        let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        if initialized.is_err() {
            return Err(format!(
                "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
                initialized.0 as u32
            ));
        }
        struct ComApartment;
        impl Drop for ComApartment {
            fn drop(&mut self) {
                unsafe { CoUninitialize() };
            }
        }
        let _apartment = ComApartment;

        let target_wide: Vec<u16> = target.as_os_str().encode_wide().chain(Some(0)).collect();
        let shortcut_wide: Vec<u16> = requested.as_os_str().encode_wide().chain(Some(0)).collect();
        let shortcut: IShellLinkW =
            unsafe { CoCreateInstance(&ShellLink, None::<&IUnknown>, CLSCTX_INPROC_SERVER) }
                .map_err(|error| format!("Windows could not create the shortcut: {error}"))?;
        unsafe {
            shortcut
                .SetPath(PCWSTR(target_wide.as_ptr()))
                .map_err(|error| format!("Windows could not set the shortcut target: {error}"))?;
            let persist: IPersistFile = shortcut
                .cast()
                .map_err(|error| format!("Windows could not save the shortcut: {error}"))?;
            persist
                .Save(PCWSTR(shortcut_wide.as_ptr()), true)
                .map_err(|error| format!("Windows could not save the shortcut: {error}"))?;
        }
        created_native_entry(&requested, name)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&requested);
    }
    result
}

#[cfg(not(target_os = "windows"))]
fn create_native_shortcut(
    _parent_path: &str,
    _name: &str,
    _target_path: &str,
) -> Result<NativeCreatedFolder, String> {
    Err("Windows shortcuts are available only in CyberFiles for Windows.".to_string())
}

fn rename_native_item(source_path: &str, new_name: &str) -> Result<String, String> {
    validate_child_name(new_name)?;
    if windows_portable_devices::is_portable_path(source_path) {
        return windows_portable_devices::rename_portable_item(source_path, new_name);
    }
    let source = canonical_item(source_path)?;
    let parent = source
        .parent()
        .ok_or("The selected item has no parent folder.")?;
    let destination = parent.join(new_name);
    let source_key = display_path(&source).to_lowercase();
    let destination_key = display_path(&destination).to_lowercase();
    if source_key == destination_key {
        if source
            .file_name()
            .is_some_and(|name| name.to_string_lossy() == new_name)
        {
            return Ok(display_path(&source));
        }
        let temporary = parent.join(format!(
            ".cyberfiles-rename-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        transfer_safety::rename_exclusive(&source, &temporary).map_err(|e| e.to_string())?;
        if let Err(error) = transfer_safety::rename_exclusive(&temporary, &destination) {
            let rollback = transfer_safety::rename_exclusive(&temporary, &source);
            return Err(match rollback {
                Ok(()) => error.to_string(),
                Err(e) => format!("{error}; rollback failed: {e}"),
            });
        }
    } else {
        transfer_safety::rename_exclusive(&source, &destination).map_err(|e| {
            if e.kind() == std::io::ErrorKind::AlreadyExists || destination.exists() {
                "An item with that name already exists.".to_string()
            } else {
                e.to_string()
            }
        })?;
    }
    let renamed = fs::canonicalize(&destination).map_err(|e| e.to_string())?;
    Ok(display_path(&renamed))
}

#[tauri::command]
async fn create_directory(
    parent_path: String,
    name: String,
) -> Result<NativeCreatedFolder, String> {
    tauri::async_runtime::spawn_blocking(move || create_native_directory(&parent_path, &name))
        .await
        .map_err(|e| format!("Folder creation worker failed: {e}"))?
}

#[tauri::command]
async fn create_text_file(
    parent_path: String,
    name: String,
) -> Result<NativeCreatedFolder, String> {
    tauri::async_runtime::spawn_blocking(move || create_native_text_file(&parent_path, &name))
        .await
        .map_err(|error| format!("File creation worker failed: {error}"))?
}

#[tauri::command]
async fn create_shortcut(
    parent_path: String,
    name: String,
    target_path: String,
) -> Result<NativeCreatedFolder, String> {
    tauri::async_runtime::spawn_blocking(move || {
        create_native_shortcut(&parent_path, &name, &target_path)
    })
    .await
    .map_err(|error| format!("Shortcut creation worker failed: {error}"))?
}

#[tauri::command]
async fn rename_item(path: String, new_name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || rename_native_item(&path, &new_name))
        .await
        .map_err(|e| format!("Rename worker failed: {e}"))?
}

fn start_native_transfer_operation(
    app: tauri::AppHandle,
    paths: Vec<String>,
    target_path: String,
    job_id: String,
    move_items: bool,
    preserve_names: bool,
) -> Result<(), String> {
    let control = Arc::new(TransferJobControl {
        state: Mutex::new(TransferJobState::default()),
        changed: Condvar::new(),
    });
    {
        let mut jobs = transfer_jobs().lock().map_err(|_| "File transfer queue is unavailable.".to_string())?;
        if jobs.contains_key(&job_id) {
            return Err("A file transfer with this identifier already exists.".to_string());
        }
        jobs.insert(job_id.clone(), Arc::clone(&control));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut decisions = transfer_decisions::Summary::default();
        let result = transfer_native_items_with_progress(app.clone(), paths, &target_path, &job_id, move_items, preserve_names, &control, &mut decisions);
        if let Ok(mut jobs) = transfer_jobs().lock() {
            jobs.remove(&job_id);
        }
        let _ = app.emit("transfer-operation-finished", TransferOperationFinished { job_id, result, decisions });
    });
    Ok(())
}

#[tauri::command]
fn start_copy_operation(app: tauri::AppHandle, paths: Vec<String>, target_path: String, job_id: String, preserve_names: bool) -> Result<(), String> {
    start_native_transfer_operation(app, paths, target_path, job_id, false, preserve_names)
}

#[tauri::command]
fn start_move_operation(app: tauri::AppHandle, paths: Vec<String>, target_path: String, job_id: String, preserve_names: bool) -> Result<(), String> {
    start_native_transfer_operation(app, paths, target_path, job_id, true, preserve_names)
}

#[tauri::command]
fn pause_transfer_operation(job_id: String) -> Result<(), String> {
    let control = find_transfer_job(&job_id)?
        .ok_or_else(|| TRANSFER_JOB_NOT_FOUND_ERROR.to_string())?;
    let mut state = control
        .state
        .lock()
        .map_err(|_| "File transfer state is unavailable.".to_string())?;
    state.paused = true;
    Ok(())
}

#[tauri::command]
fn resume_transfer_operation(job_id: String) -> Result<(), String> {
    let control = find_transfer_job(&job_id)?
        .ok_or_else(|| TRANSFER_JOB_NOT_FOUND_ERROR.to_string())?;
    let mut state = control
        .state
        .lock()
        .map_err(|_| "File transfer state is unavailable.".to_string())?;
    state.paused = false;
    control.changed.notify_all();
    Ok(())
}

#[tauri::command]
fn cancel_transfer_operation(job_id: String) -> Result<(), String> {
    let control = find_transfer_job(&job_id)?
        .ok_or_else(|| TRANSFER_JOB_NOT_FOUND_ERROR.to_string())?;
    let mut state = control
        .state
        .lock()
        .map_err(|_| "File transfer state is unavailable.".to_string())?;
    state.cancelled = true;
    state.paused = false;
    control.changed.notify_all();
    Ok(())
}

#[cfg(target_os = "windows")]
#[derive(Clone)]
struct PortableFileClipboard {
    paths: Vec<String>,
    is_cut: bool,
    sequence_number: u32,
}

#[cfg(target_os = "windows")]
static PORTABLE_FILE_CLIPBOARD: Mutex<Option<PortableFileClipboard>> = Mutex::new(None);

#[cfg(target_os = "windows")]
fn set_portable_file_clipboard(paths: &[String], is_cut: bool) -> Result<u32, String> {
    use windows_sys::Win32::{
        Foundation::GlobalFree,
        System::{
            DataExchange::{
                CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber, OpenClipboard,
                RegisterClipboardFormatW, SetClipboardData,
            },
            Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
        },
    };

    if paths.iter().any(|path| {
        windows_portable_devices::is_portable_device_root(path)
            || windows_portable_devices::is_portable_storage_root(path)
    }) {
        return Err("Portable device and storage roots cannot be copied to the clipboard.".to_string());
    }
    let format_name: Vec<u16> = "CyberFilesPortablePaths"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let format = unsafe { RegisterClipboardFormatW(format_name.as_ptr()) };
    if format == 0 {
        return Err("Windows could not register the portable clipboard format.".to_string());
    }
    let payload = paths.join("\n").into_bytes();
    let handle = unsafe { GlobalAlloc(GMEM_MOVEABLE, payload.len().max(1)) };
    if handle.is_null() {
        return Err("Windows could not allocate clipboard data.".to_string());
    }
    let ptr = unsafe { GlobalLock(handle) }.cast::<u8>();
    if ptr.is_null() {
        unsafe { GlobalFree(handle) };
        return Err("Windows could not lock clipboard data.".to_string());
    }
    unsafe {
        if !payload.is_empty() {
            std::ptr::copy_nonoverlapping(payload.as_ptr(), ptr, payload.len());
        } else {
            *ptr = 0;
        }
        GlobalUnlock(handle);
    }
    if unsafe { OpenClipboard(std::ptr::null_mut()) } == 0 {
        unsafe { GlobalFree(handle) };
        return Err("Windows could not open the clipboard. Try again shortly.".to_string());
    }
    let mut owns_handle = true;
    let res = unsafe {
        if EmptyClipboard() == 0 {
            Err("Windows could not update the clipboard.".to_string())
        } else if SetClipboardData(format, handle).is_null() {
            Err("Windows could not place the portable items on the clipboard.".to_string())
        } else {
            owns_handle = false;
            Ok(())
        }
    };
    unsafe {
        CloseClipboard();
        if owns_handle {
            GlobalFree(handle);
        }
    }
    res?;
    let sequence_number = unsafe { GetClipboardSequenceNumber() };
    if let Ok(mut guard) = PORTABLE_FILE_CLIPBOARD.lock() {
        *guard = Some(PortableFileClipboard {
            paths: paths.to_vec(),
            is_cut,
            sequence_number,
        });
    }
    Ok(sequence_number)
}

#[cfg(target_os = "windows")]
fn set_windows_file_clipboard(paths: &[String], is_cut: bool) -> Result<u32, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::{
        Foundation::GlobalFree,
        System::{
            DataExchange::{
                CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW,
                SetClipboardData,
            },
            Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE},
        },
        UI::Shell::DROPFILES,
    };
    if paths.is_empty() {
        return Err("There are no files to place on the clipboard.".to_string());
    }
    if paths.iter().any(|path| windows_portable_devices::is_portable_path(path)) {
        return set_portable_file_clipboard(paths, is_cut);
    }
    if let Ok(mut guard) = PORTABLE_FILE_CLIPBOARD.lock() {
        *guard = None;
    }
    let mut wide_paths = Vec::new();
    for path in paths {
        let canonical = canonical_item(path)?;
        wide_paths.extend(std::ffi::OsStr::new(&canonical).encode_wide());
        wide_paths.push(0);
    }
    wide_paths.push(0);
    let header_size = std::mem::size_of::<DROPFILES>();
    let file_list = unsafe { GlobalAlloc(GMEM_MOVEABLE, header_size + wide_paths.len() * 2) };
    if file_list.is_null() {
        return Err("Windows could not allocate file clipboard data.".to_string());
    }
    let data = unsafe { GlobalLock(file_list) }.cast::<u8>();
    if data.is_null() {
        unsafe {
            GlobalFree(file_list);
        }
        return Err("Windows could not lock file clipboard data.".to_string());
    }
    unsafe {
        std::ptr::write_bytes(data, 0, header_size);
        let header = data.cast::<DROPFILES>();
        (*header).pFiles = header_size as u32;
        (*header).fWide = 1;
        std::ptr::copy_nonoverlapping(
            wide_paths.as_ptr(),
            data.add(header_size).cast::<u16>(),
            wide_paths.len(),
        );
        GlobalUnlock(file_list);
    }

    let effect_name: Vec<u16> = "Preferred DropEffect"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let effect_format = unsafe { RegisterClipboardFormatW(effect_name.as_ptr()) };
    let effect_handle = unsafe { GlobalAlloc(GMEM_MOVEABLE, 4) };
    if effect_format == 0 || effect_handle.is_null() {
        unsafe {
            GlobalFree(file_list);
            if !effect_handle.is_null() {
                GlobalFree(effect_handle);
            }
        }
        return Err("Windows could not prepare the file transfer format.".to_string());
    }
    let effect = unsafe { GlobalLock(effect_handle) }.cast::<u32>();
    if effect.is_null() {
        unsafe {
            GlobalFree(file_list);
            GlobalFree(effect_handle);
        }
        return Err("Windows could not lock file transfer data.".to_string());
    }
    unsafe {
        *effect = if is_cut { 2 } else { 1 };
        GlobalUnlock(effect_handle);
    }
    if unsafe { OpenClipboard(std::ptr::null_mut()) } == 0 {
        unsafe {
            GlobalFree(file_list);
            GlobalFree(effect_handle);
        }
        return Err("Windows could not open the clipboard. Try again shortly.".to_string());
    }
    let mut owns_files = true;
    let mut owns_effect = true;
    let result = unsafe {
        if EmptyClipboard() == 0 {
            Err("Windows could not update the clipboard.".to_string())
        } else if SetClipboardData(15, file_list).is_null() {
            Err("Windows could not place the files on the clipboard.".to_string())
        } else {
            owns_files = false;
            if SetClipboardData(effect_format, effect_handle).is_null() {
                Err("Windows placed the files on the clipboard, but could not mark them as cut or copied.".to_string())
            } else {
                owns_effect = false;
                Ok(())
            }
        }
    };
    unsafe {
        CloseClipboard();
        if owns_files {
            GlobalFree(file_list);
        }
        if owns_effect {
            GlobalFree(effect_handle);
        }
    }
    result?;
    Ok(unsafe { windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() })
}

#[cfg(not(target_os = "windows"))]
fn set_windows_file_clipboard(_paths: &[String], _is_cut: bool) -> Result<u32, String> {
    Err("File clipboard integration is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn set_file_clipboard(paths: Vec<String>, is_cut: bool) -> Result<u32, String> {
    tauri::async_runtime::spawn_blocking(move || set_windows_file_clipboard(&paths, is_cut))
        .await
        .map_err(|e| format!("Clipboard worker failed: {e}"))?
}

#[cfg(target_os = "windows")]
fn get_windows_file_clipboard() -> Result<NativeFileClipboard, String> {
    use windows_sys::Win32::{
        System::{
            DataExchange::{
                GetClipboardData, GetClipboardSequenceNumber, IsClipboardFormatAvailable,
                OpenClipboard, RegisterClipboardFormatW,
            },
            Memory::{GlobalLock, GlobalSize, GlobalUnlock},
        },
        UI::Shell::{DragQueryFileW, HDROP},
    };
    const CF_HDROP: u32 = 15;
    if unsafe { OpenClipboard(std::ptr::null_mut()) } == 0 {
        return Err("Windows could not open the clipboard. Try again shortly.".to_string());
    }
    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe {
                windows_sys::Win32::System::DataExchange::CloseClipboard();
            }
        }
    }
    let _guard = ClipboardGuard;
    let sequence_number = unsafe { GetClipboardSequenceNumber() };
    if unsafe { IsClipboardFormatAvailable(CF_HDROP) } == 0 {
        if let Ok(guard) = PORTABLE_FILE_CLIPBOARD.lock() {
            if let Some(portable) = guard.as_ref() {
                if portable.sequence_number == sequence_number {
                    return Ok(NativeFileClipboard {
                        paths: portable.paths.clone(),
                        is_cut: portable.is_cut,
                        sequence_number,
                    });
                }
            }
        }
        return Ok(NativeFileClipboard {
            paths: Vec::new(),
            is_cut: false,
            sequence_number,
        });
    }
    let drop_handle = unsafe { GetClipboardData(CF_HDROP) } as HDROP;
    if drop_handle.is_null() {
        return Err("Windows could not read file paths from the clipboard.".to_string());
    }
    let count = unsafe { DragQueryFileW(drop_handle, u32::MAX, std::ptr::null_mut(), 0) };
    let mut paths = Vec::with_capacity(count as usize);
    for index in 0..count {
        let length =
            unsafe { DragQueryFileW(drop_handle, index, std::ptr::null_mut(), 0) } as usize;
        if length == 0 {
            continue;
        }
        let mut buffer = vec![0u16; length + 1];
        let written =
            unsafe { DragQueryFileW(drop_handle, index, buffer.as_mut_ptr(), buffer.len() as u32) }
                as usize;
        buffer.truncate(written);
        paths.push(String::from_utf16_lossy(&buffer));
    }
    let name: Vec<u16> = "Preferred DropEffect"
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let format = unsafe { RegisterClipboardFormatW(name.as_ptr()) };
    let handle = if format == 0 {
        std::ptr::null_mut()
    } else {
        unsafe { GetClipboardData(format) }
    };
    let is_cut = if handle.is_null() || unsafe { GlobalSize(handle) } < std::mem::size_of::<u32>() {
        false
    } else {
        let effect = unsafe { GlobalLock(handle) }.cast::<u32>();
        if effect.is_null() {
            false
        } else {
            let value = unsafe { std::ptr::read_unaligned(effect) };
            unsafe {
                GlobalUnlock(handle);
            }
            value & 2 != 0
        }
    };
    Ok(NativeFileClipboard {
        paths,
        is_cut,
        sequence_number,
    })
}

#[cfg(target_os = "windows")]
fn read_windows_clipboard_text() -> Result<String, String> {
    use windows_sys::Win32::System::{
        DataExchange::{
            CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        },
        Memory::{GlobalLock, GlobalSize, GlobalUnlock},
    };
    const CF_UNICODETEXT: u32 = 13;

    if unsafe { OpenClipboard(std::ptr::null_mut()) } == 0 {
        return Err("Windows could not open the clipboard. Try again shortly.".to_string());
    }
    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe {
                CloseClipboard();
            }
        }
    }
    let _guard = ClipboardGuard;
    if unsafe { IsClipboardFormatAvailable(CF_UNICODETEXT) } == 0 {
        return Ok(String::new());
    }
    let handle = unsafe { GetClipboardData(CF_UNICODETEXT) };
    if handle.is_null() {
        return Err("Windows could not read text from the clipboard.".to_string());
    }
    let size = unsafe { GlobalSize(handle) } / std::mem::size_of::<u16>();
    if size == 0 {
        return Ok(String::new());
    }
    let text = unsafe { GlobalLock(handle) }.cast::<u16>();
    if text.is_null() {
        return Err("Windows could not read text from the clipboard.".to_string());
    }
    let wide = unsafe { std::slice::from_raw_parts(text, size) };
    let length = wide
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(wide.len());
    let value = String::from_utf16_lossy(&wide[..length]);
    unsafe {
        GlobalUnlock(handle);
    }
    Ok(value)
}

#[cfg(not(target_os = "windows"))]
fn read_windows_clipboard_text() -> Result<String, String> {
    Err("Clipboard text integration is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn read_clipboard_text() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(read_windows_clipboard_text)
        .await
        .map_err(|error| format!("Clipboard worker failed: {error}"))?
}

#[cfg(not(target_os = "windows"))]
fn get_windows_file_clipboard() -> Result<NativeFileClipboard, String> {
    Err("File clipboard integration is available only in the Windows desktop app.".to_string())
}

#[cfg(target_os = "windows")]
fn clear_windows_file_clipboard(expected_sequence_number: u32) -> Result<bool, String> {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, GetClipboardSequenceNumber, OpenClipboard,
    };
    if unsafe { OpenClipboard(std::ptr::null_mut()) } == 0 {
        return Err("Windows could not open the clipboard. Try again shortly.".to_string());
    }
    let same_contents = unsafe { GetClipboardSequenceNumber() } == expected_sequence_number;
    let cleared = !same_contents || unsafe { EmptyClipboard() } != 0;
    unsafe {
        CloseClipboard();
    }
    if !cleared {
        return Err(
            "Windows could not clear the completed file transfer from the clipboard.".to_string(),
        );
    }
    if same_contents {
        if let Ok(mut guard) = PORTABLE_FILE_CLIPBOARD.lock() {
            if guard
                .as_ref()
                .is_some_and(|portable| portable.sequence_number == expected_sequence_number)
            {
                *guard = None;
            }
        }
    }
    Ok(same_contents)
}

#[cfg(not(target_os = "windows"))]
fn clear_windows_file_clipboard(_expected_sequence_number: u32) -> Result<bool, String> {
    Err("File clipboard integration is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn get_file_clipboard() -> Result<NativeFileClipboard, String> {
    tauri::async_runtime::spawn_blocking(get_windows_file_clipboard)
        .await
        .map_err(|e| format!("Clipboard worker failed: {e}"))?
}

#[tauri::command]
async fn clear_file_clipboard(sequence_number: u32) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || clear_windows_file_clipboard(sequence_number))
        .await
        .map_err(|e| format!("Clipboard worker failed: {e}"))?
}

const MAX_CLIPBOARD_IMAGE_BYTES: usize = 256 * 1024 * 1024;

fn dib_to_bmp_bytes(dib: &[u8]) -> Result<Vec<u8>, String> {
    if dib.len() < 40 {
        return Err("The clipboard bitmap header is incomplete.".to_string());
    }
    let read_u32 = |offset: usize| -> Result<u32, String> {
        let bytes = dib
            .get(offset..offset + 4)
            .ok_or_else(|| "The clipboard bitmap header is incomplete.".to_string())?;
        Ok(u32::from_le_bytes(
            bytes.try_into().expect("four byte slice"),
        ))
    };
    let header_size = read_u32(0)? as usize;
    if header_size < 40 || header_size > dib.len() {
        return Err("The clipboard bitmap header is not supported.".to_string());
    }
    let bits_per_pixel = u16::from_le_bytes([dib[14], dib[15]]) as u32;
    let compression = read_u32(16)?;
    let colors_used = read_u32(32)? as usize;
    let external_masks = if header_size == 40 {
        match compression {
            3 => 12,
            6 => 16,
            _ => 0,
        }
    } else {
        0
    };
    let palette_entries = if colors_used > 0 {
        colors_used
    } else if bits_per_pixel <= 8 {
        1usize << bits_per_pixel
    } else {
        0
    };
    let pixel_data_offset = 14usize
        .checked_add(header_size)
        .and_then(|offset| offset.checked_add(external_masks))
        .and_then(|offset| offset.checked_add(palette_entries.checked_mul(4)?))
        .ok_or_else(|| "The clipboard bitmap is too large.".to_string())?;
    if pixel_data_offset > 14 + dib.len() || 14 + dib.len() > u32::MAX as usize {
        return Err("The clipboard bitmap data is incomplete or too large.".to_string());
    }

    let file_size = (14 + dib.len()) as u32;
    let mut bmp = Vec::with_capacity(file_size as usize);
    bmp.extend_from_slice(b"BM");
    bmp.extend_from_slice(&file_size.to_le_bytes());
    bmp.extend_from_slice(&[0; 4]);
    bmp.extend_from_slice(&(pixel_data_offset as u32).to_le_bytes());
    bmp.extend_from_slice(dib);
    Ok(bmp)
}

fn apply_clipboard_image_limits(reader: &mut image::ImageReader<impl io::BufRead + io::Seek>) {
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(16_384);
    limits.max_image_height = Some(16_384);
    limits.max_alloc = Some(256 * 1024 * 1024);
    reader.limits(limits);
}

fn validate_clipboard_png(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_CLIPBOARD_IMAGE_BYTES || !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("The clipboard PNG data is invalid or exceeds the 256 MB limit.".to_string());
    }
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), image::ImageFormat::Png);
    apply_clipboard_image_limits(&mut reader);
    reader
        .decode()
        .map_err(|error| format!("Windows clipboard PNG could not be decoded: {error}"))?;
    Ok(bytes.to_vec())
}

fn clipboard_bitmap_to_png(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.len() > MAX_CLIPBOARD_IMAGE_BYTES {
        return Err("The clipboard image exceeds the 256 MB limit.".to_string());
    }
    let bmp = dib_to_bmp_bytes(bytes)?;
    let mut reader = image::ImageReader::with_format(Cursor::new(bmp), image::ImageFormat::Bmp);
    apply_clipboard_image_limits(&mut reader);
    let bitmap = reader
        .decode()
        .map_err(|error| format!("Windows clipboard image could not be decoded: {error}"))?;
    let mut output = Cursor::new(Vec::new());
    bitmap
        .write_to(&mut output, image::ImageFormat::Png)
        .map_err(|error| format!("Could not encode clipboard image as PNG: {error}"))?;
    let png = output.into_inner();
    if png.len() > MAX_CLIPBOARD_IMAGE_BYTES {
        return Err("The converted clipboard image exceeds the 256 MB limit.".to_string());
    }
    Ok(png)
}

#[cfg(target_os = "windows")]
fn copy_windows_clipboard_format(format: u32) -> Result<Option<Vec<u8>>, String> {
    use windows_sys::Win32::System::{
        DataExchange::{
            CloseClipboard, GetClipboardData, IsClipboardFormatAvailable, OpenClipboard,
        },
        Memory::{GlobalLock, GlobalSize, GlobalUnlock},
    };

    if format == 0 || unsafe { OpenClipboard(std::ptr::null_mut()) } == 0 {
        return if format == 0 {
            Ok(None)
        } else {
            Err("Windows could not open the clipboard. Try again shortly.".to_string())
        };
    }
    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            unsafe { CloseClipboard() };
        }
    }
    let _guard = ClipboardGuard;
    if unsafe { IsClipboardFormatAvailable(format) } == 0 {
        return Ok(None);
    }
    let handle = unsafe { GetClipboardData(format) };
    if handle.is_null() {
        return Ok(None);
    }
    let size = unsafe { GlobalSize(handle) };
    if size == 0 {
        return Ok(None);
    }
    if size > MAX_CLIPBOARD_IMAGE_BYTES {
        return Err("The clipboard image exceeds the 256 MB limit.".to_string());
    }
    let locked = unsafe { GlobalLock(handle) }.cast::<u8>();
    if locked.is_null() {
        return Err("Windows could not read the clipboard image data.".to_string());
    }
    let bytes = unsafe { std::slice::from_raw_parts(locked, size) }.to_vec();
    unsafe { GlobalUnlock(handle) };
    Ok(Some(bytes))
}

#[cfg(target_os = "windows")]
fn read_windows_clipboard_image_png() -> Result<Option<Vec<u8>>, String> {
    use windows_sys::Win32::System::DataExchange::RegisterClipboardFormatW;

    const CF_DIB: u32 = 8;
    const CF_DIBV5: u32 = 17;
    let png_name: Vec<u16> = "PNG".encode_utf16().chain(Some(0)).collect();
    let png_mime_name: Vec<u16> = "image/png".encode_utf16().chain(Some(0)).collect();
    let formats = [
        (unsafe { RegisterClipboardFormatW(png_name.as_ptr()) }, true),
        (
            unsafe { RegisterClipboardFormatW(png_mime_name.as_ptr()) },
            true,
        ),
        (CF_DIBV5, false),
        (CF_DIB, false),
    ];
    let mut decode_error = None;
    for (format, is_png) in formats {
        let Some(bytes) = copy_windows_clipboard_format(format)? else {
            continue;
        };
        let png = if is_png {
            validate_clipboard_png(&bytes)
        } else {
            clipboard_bitmap_to_png(&bytes)
        };
        match png {
            Ok(data) => return Ok(Some(data)),
            Err(error) => decode_error = Some(error),
        }
    }
    if let Some(error) = decode_error {
        Err(error)
    } else {
        Ok(None)
    }
}

#[cfg(not(target_os = "windows"))]
fn read_windows_clipboard_image_png() -> Result<Option<Vec<u8>>, String> {
    Err("Clipboard image paste is available only in the Windows desktop app.".to_string())
}

fn create_native_clipboard_image(
    target_path: &str,
    base_name: &str,
) -> Result<Option<NativeCreatedImage>, String> {
    let Some(png_bytes) = read_windows_clipboard_image_png()? else {
        return Ok(None);
    };
    let base = base_name.trim();
    validate_child_name(base)?;
    if windows_portable_devices::is_portable_path(target_path) {
        let (path, name, size) = windows_portable_devices::create_portable_file_from_bytes(
            target_path,
            &format!("{base}.png"),
            &png_bytes,
        )?;
        let now_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .ok()
            .and_then(|d| d.as_millis().try_into().ok());
        return Ok(Some(NativeCreatedImage {
            path,
            name,
            size,
            modified_ms: now_ms,
            created_ms: now_ms,
        }));
    }
    let parent = canonical_directory(target_path)?;

    for index in 0..=1_000_000u32 {
        let name = if index == 0 {
            format!("{base}.png")
        } else {
            format!("{base} ({index}).png")
        };
        let candidate = parent.join(&name);
        let mut file = match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => file,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("Could not create the pasted image: {error}")),
        };
        if let Err(error) = file.write_all(&png_bytes) {
            drop(file);
            let _ = fs::remove_file(&candidate);
            return Err(format!("Could not write the pasted image: {error}"));
        }
        drop(file);
        let metadata = match fs::metadata(&candidate) {
            Ok(metadata) => metadata,
            Err(error) => {
                let _ = fs::remove_file(&candidate);
                return Err(format!("Could not read pasted image metadata: {error}"));
            }
        };
        let created = match fs::canonicalize(&candidate) {
            Ok(path) => path,
            Err(error) => {
                let _ = fs::remove_file(&candidate);
                return Err(format!("Could not resolve the pasted image path: {error}"));
            }
        };
        return Ok(Some(NativeCreatedImage {
            path: display_path(&created),
            name,
            size: png_bytes.len() as u64,
            modified_ms: metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .and_then(|duration| duration.as_millis().try_into().ok()),
            created_ms: metadata
                .created()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .and_then(|duration| duration.as_millis().try_into().ok()),
        }));
    }
    Err("Could not find an available name for the pasted image.".to_string())
}

#[tauri::command]
async fn paste_clipboard_image(
    target_path: String,
    base_name: String,
) -> Result<Option<NativeCreatedImage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        create_native_clipboard_image(&target_path, &base_name)
    })
    .await
    .map_err(|error| format!("Clipboard image worker failed: {error}"))?
}

fn display_path(path: &Path) -> String {
    let value = path.to_string_lossy();
    #[cfg(target_os = "windows")]
    {
        if let Some(unc_path) = value.strip_prefix("\\\\?\\UNC\\") {
            return format!("\\\\{unc_path}");
        }
        if let Some(drive_path) = value.strip_prefix("\\\\?\\") {
            return drive_path.to_string();
        }
    }
    value.to_string()
}

fn is_hidden_metadata(metadata: &fs::Metadata, _path: &Path) -> bool {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        metadata.file_attributes() & 0x2 != 0
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = metadata;
        _path.file_name()
            .is_some_and(|name| name.to_string_lossy().starts_with('.'))
    }
}

fn is_unc_server_root(path: &str) -> Option<String> {
    let normalized = path.trim().replace('/', "\\");
    if !normalized.starts_with("\\\\") || normalized.starts_with("\\\\?\\") {
        return None;
    }
    let parts: Vec<&str> = normalized[2..]
        .split('\\')
        .filter(|segment| !segment.is_empty())
        .collect();
    if parts.len() == 1 {
        Some(format!("\\\\{}", parts[0]))
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
unsafe fn wide_ptr_to_string(ptr: *const u16) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while unsafe { *ptr.add(len) } != 0 {
        len += 1;
    }
    String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(ptr, len) })
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct ShareInfo1 {
    shi1_netname: *mut u16,
    shi1_type: u32,
    shi1_remark: *mut u16,
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct NetResourceW {
    dw_scope: u32,
    dw_type: u32,
    dw_display_type: u32,
    dw_usage: u32,
    lp_local_name: *mut u16,
    lp_remote_name: *mut u16,
    lp_comment: *mut u16,
    lp_provider: *mut u16,
}

#[cfg(target_os = "windows")]
#[link(name = "netapi32")]
extern "system" {
    fn NetShareEnum(
        servername: *const u16,
        level: u32,
        bufptr: *mut *mut u8,
        prefmaxlen: u32,
        entriesread: *mut u32,
        totalentries: *mut u32,
        resume_handle: *mut u32,
    ) -> u32;
    fn NetApiBufferFree(buffer: *const std::ffi::c_void) -> u32;
}

#[cfg(target_os = "windows")]
#[link(name = "mpr")]
extern "system" {
    fn WNetOpenEnumW(
        dw_scope: u32,
        dw_type: u32,
        dw_usage: u32,
        lp_net_resource: *const NetResourceW,
        lph_enum: *mut isize,
    ) -> u32;
    fn WNetEnumResourceW(
        h_enum: isize,
        lpc_count: *mut u32,
        lp_buffer: *mut u8,
        lp_buffer_size: *mut u32,
    ) -> u32;
    fn WNetCloseEnum(h_enum: isize) -> u32;
    fn WNetGetConnectionW(
        lp_local_name: *const u16,
        lp_remote_name: *mut u16,
        lpn_length: *mut u32,
    ) -> u32;
    fn WNetAddConnection2W(
        lp_net_resource: *const NetResourceW,
        lp_password: *const u16,
        lp_user_name: *const u16,
        dw_flags: u32,
    ) -> u32;
    fn WNetCancelConnection2W(
        lp_name: *const u16,
        dw_flags: u32,
        f_force: i32,
    ) -> u32;
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct CredentialW {
    flags: u32,
    cred_type: u32,
    target_name: *mut u16,
    comment: *mut u16,
    last_written_low: u32,
    last_written_high: u32,
    credential_blob_size: u32,
    credential_blob: *mut u8,
    persist: u32,
    attribute_count: u32,
    attributes: *mut std::ffi::c_void,
    target_alias: *mut u16,
    user_name: *mut u16,
}

#[cfg(target_os = "windows")]
#[link(name = "advapi32")]
extern "system" {
    fn CredWriteW(credential: *const CredentialW, flags: u32) -> i32;
}

#[cfg(target_os = "windows")]
fn list_unc_server_shares(server_root: &str, offset: usize) -> Result<DirectoryListing, String> {
    list_unc_server_shares_paged(server_root, offset, DIRECTORY_PAGE_SIZE)
}

#[cfg(target_os = "windows")]
fn list_all_unc_server_shares(server_root: &str) -> Result<DirectoryListing, String> {
    list_unc_server_shares_paged(server_root, 0, usize::MAX)
}

#[cfg(target_os = "windows")]
fn list_unc_server_shares_paged(
    server_root: &str,
    offset: usize,
    page_size: usize,
) -> Result<DirectoryListing, String> {
    let server_name = server_root.trim_start_matches('\\').to_string();
    let server_wide: Vec<u16> = server_root.encode_utf16().chain(Some(0)).collect();
    let mut buf_ptr: *mut u8 = std::ptr::null_mut();
    let mut entries_read: u32 = 0;
    let mut total_entries: u32 = 0;
    let mut resume_handle: u32 = 0;

    let status = unsafe {
        NetShareEnum(
            server_wide.as_ptr(),
            1,
            &mut buf_ptr,
            u32::MAX,
            &mut entries_read,
            &mut total_entries,
            &mut resume_handle,
        )
    };

    let mut entries = Vec::new();
    let mut counts = DirectoryCounts {
        file_count: 0,
        folder_count: 0,
        visible_file_count: 0,
        visible_folder_count: 0,
        hidden_count: 0,
    };

    if status == 0 || status == 234 {
        if !buf_ptr.is_null() {
            let items = unsafe {
                std::slice::from_raw_parts(buf_ptr as *const ShareInfo1, entries_read as usize)
            };
            for item in items {
                let base_type = item.shi1_type & 0xFF;
                if base_type != 0 {
                    continue;
                }
                let name = unsafe { wide_ptr_to_string(item.shi1_netname) };
                if name.is_empty() {
                    continue;
                }
                let is_hidden = (item.shi1_type & 0x8000_0000) != 0 || name.ends_with('$');
                if is_hidden {
                    counts.hidden_count += 1;
                }
                counts.folder_count += 1;
                if !is_hidden {
                    counts.visible_folder_count += 1;
                }
                entries.push(NativeFolderEntry {
                    path: format!("\\\\{server_name}\\{name}"),
                    name,
                    is_folder: true,
                    is_hidden,
                    is_read_only: false,
                    is_system: false,
                    size: 0,
                    modified_ms: None,
                    created_ms: None,
                });
            }
            unsafe {
                NetApiBufferFree(buf_ptr.cast());
            }
        }
    } else {
        // Fallback to WNetOpenEnumW on the server container when NetShareEnum RPC is blocked.
        let mut remote_wide = server_wide.clone();
        let container = NetResourceW {
            dw_scope: 2, // RESOURCE_GLOBALNET
            dw_type: 1,  // RESOURCETYPE_DISK
            dw_display_type: 2,
            dw_usage: 2, // RESOURCEUSAGE_CONTAINER
            lp_local_name: std::ptr::null_mut(),
            lp_remote_name: remote_wide.as_mut_ptr(),
            lp_comment: std::ptr::null_mut(),
            lp_provider: std::ptr::null_mut(),
        };
        let mut handle: isize = 0;
        let open_status = unsafe { WNetOpenEnumW(2, 1, 0, &container, &mut handle) };
        if open_status != 0 {
            if is_windows_network_auth_error(status as i32)
                || is_windows_network_auth_error(open_status as i32)
            {
                let auth_code = if is_windows_network_auth_error(status as i32) {
                    status
                } else {
                    open_status
                };
                return Err(format!(
                    "NETWORK_AUTH_REQUIRED:{auth_code}:Cannot access network host {server_root} (Windows error {auth_code})."
                ));
            }
            return Err(format!(
                "Cannot access network host {server_root} (Windows error {status})."
            ));
        }
        let mut buffer = vec![0u8; 32 * 1024];
        loop {
            let mut count: u32 = u32::MAX;
            let mut buffer_size = buffer.len() as u32;
            let enum_status = unsafe {
                WNetEnumResourceW(handle, &mut count, buffer.as_mut_ptr(), &mut buffer_size)
            };
            if enum_status != 0 || count == 0 {
                break;
            }
            let resources = unsafe {
                std::slice::from_raw_parts(
                    buffer.as_ptr() as *const NetResourceW,
                    count as usize,
                )
            };
            for resource in resources {
                let remote = unsafe { wide_ptr_to_string(resource.lp_remote_name) };
                let Some(share_name) = remote
                    .trim_start_matches('\\')
                    .split('\\')
                    .nth(1)
                    .filter(|value| !value.is_empty())
                    .map(|value| value.to_string())
                else {
                    continue;
                };
                let is_hidden = share_name.ends_with('$');
                if is_hidden {
                    counts.hidden_count += 1;
                }
                counts.folder_count += 1;
                if !is_hidden {
                    counts.visible_folder_count += 1;
                }
                entries.push(NativeFolderEntry {
                    path: format!("\\\\{server_name}\\{share_name}"),
                    name: share_name,
                    is_folder: true,
                    is_hidden,
                    is_read_only: false,
                    is_system: false,
                    size: 0,
                    modified_ms: None,
                    created_ms: None,
                });
            }
        }
        unsafe {
            WNetCloseEnum(handle);
        }
    }

    let total = entries.len();
    let start = offset.min(total);
    let end = start.saturating_add(page_size).min(total);
    let page: Vec<NativeFolderEntry> = entries.into_iter().skip(start).take(end - start).collect();
    let next_offset = end;
    Ok(DirectoryListing {
        root_path: server_root.to_string(),
        root_name: server_name,
        entries: page,
        counts,
        has_more: next_offset < total,
        next_offset,
        view_state_mode: None,
    })
}

#[cfg(not(target_os = "windows"))]
fn list_unc_server_shares(_server_root: &str, _offset: usize) -> Result<DirectoryListing, String> {
    Err("SMB share enumeration is available only on Windows.".to_string())
}

#[cfg(not(target_os = "windows"))]
fn list_all_unc_server_shares(_server_root: &str) -> Result<DirectoryListing, String> {
    Err("SMB share enumeration is available only on Windows.".to_string())
}

/// Reads the view mode Windows Explorer saved for a folder from its
/// `desktop.ini` (`[ViewState]` section, `Mode=` key). Explorer writes that
/// file as UTF-16, so the BOM decides the decoding before the INI scan.
/// Returns None when the file is missing, unreadable, oversized, or carries
/// no Mode value.
fn read_view_state_mode(root: &Path) -> Option<String> {
    let bytes = std::fs::read(root.join("desktop.ini")).ok()?;
    if bytes.len() > 64 * 1024 {
        return None;
    }
    let text = match (bytes.first(), bytes.get(1)) {
        (Some(0xFF), Some(0xFE)) => {
            let units: Vec<u16> = bytes[2..]
                .chunks(2)
                .map(|pair| {
                    let low = pair.get(1).copied().unwrap_or(0);
                    u16::from_le_bytes([pair[0], low])
                })
                .collect();
            String::from_utf16_lossy(&units)
        }
        (Some(0xFE), Some(0xFF)) => {
            let units: Vec<u16> = bytes[2..]
                .chunks(2)
                .map(|pair| {
                    let low = pair.get(1).copied().unwrap_or(0);
                    u16::from_be_bytes([pair[0], low])
                })
                .collect();
            String::from_utf16_lossy(&units)
        }
        _ => String::from_utf8_lossy(&bytes).into_owned(),
    };
    let mut inside_view_state = false;
    let mut mode = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            inside_view_state = trimmed[1..trimmed.len() - 1].eq_ignore_ascii_case("ViewState");
            continue;
        }
        if !inside_view_state {
            continue;
        }
        if let Some((key, value)) = trimmed.split_once('=') {
            if key.trim().eq_ignore_ascii_case("Mode") {
                mode = Some(value.trim().to_string());
                break;
            }
        }
    }
    match mode {
        Some(value) if !value.is_empty() => Some(value),
        _ => None,
    }
}

/// Maximum number of entries a single directory page carries over IPC. The
/// folder is still scanned to keep counts accurate, but only one bounded page
/// is materialized and transmitted; the renderer asks for the next offset.
const DIRECTORY_PAGE_SIZE: usize = 1000;

#[tauri::command]
async fn list_directory(path: String, offset: usize) -> Result<DirectoryListing, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let expanded = expand_windows_environment_path(&path);
        if windows_portable_devices::is_portable_path(&expanded) {
            let (root_path, root_name, portable_entries) =
                windows_portable_devices::list_portable_directory(&expanded)?;
            let total = portable_entries.len();
            let start = offset.min(total);
            let end = start
                .saturating_add(DIRECTORY_PAGE_SIZE)
                .min(total);
            let mut counts = DirectoryCounts {
                file_count: 0,
                folder_count: 0,
                visible_file_count: 0,
                visible_folder_count: 0,
                hidden_count: 0,
            };
            let mut entries = Vec::with_capacity(end.saturating_sub(start));
            for (index, entry) in portable_entries.into_iter().enumerate() {
                if entry.is_hidden {
                    counts.hidden_count += 1;
                }
                if entry.is_folder {
                    counts.folder_count += 1;
                    if !entry.is_hidden {
                        counts.visible_folder_count += 1;
                    }
                } else {
                    counts.file_count += 1;
                    if !entry.is_hidden {
                        counts.visible_file_count += 1;
                    }
                }
                if index >= start && index < end {
                    entries.push(NativeFolderEntry {
                        name: entry.name,
                        path: entry.path,
                        is_folder: entry.is_folder,
                        is_hidden: entry.is_hidden,
                        is_read_only: false,
                        is_system: false,
                        size: entry.size,
                        modified_ms: entry.modified_ms,
                        created_ms: entry.created_ms,
                    });
                }
            }
            let next_offset = end;
            return Ok(DirectoryListing {
                root_path,
                root_name,
                entries,
                counts,
                has_more: next_offset < total,
                next_offset,
                view_state_mode: None,
            });
        }
        if let Some(server_root) = is_unc_server_root(&expanded) {
            return list_unc_server_shares(&server_root, offset);
        }
        let root = resolve_accessible_directory(&expanded)?;

        // UNC shares skip the desktop.ini probe: one extra network round trip
        // per navigation is not worth the signal.
        let view_state_mode = if expanded.starts_with("\\\\") {
            None
        } else {
            read_view_state_mode(&root)
        };

        let root_name = root
            .file_name()
            .map(|name| name.to_string_lossy().to_string())
            .unwrap_or_else(|| root.to_string_lossy().to_string());
        let read_dir = fs::read_dir(&root)
            .map_err(|error| format_network_access_error(&expanded, &error, "Cannot read folder"))?;
        remember_listed_terminal_directory(&root);
        // Count every valid entry so the status bar totals stay exact, but keep
        // only the requested page in memory and in the IPC payload. A folder
        // with hundreds of thousands of files therefore cannot allocate a giant
        // Vec or serialize a giant response.
        let mut entries = Vec::with_capacity(DIRECTORY_PAGE_SIZE);
        let mut counts = DirectoryCounts {
            file_count: 0,
            folder_count: 0,
            visible_file_count: 0,
            visible_folder_count: 0,
            hidden_count: 0,
        };
        let mut valid_index = 0usize;

        for entry in read_dir {
            // One unreadable child must not take the whole folder down. An entry can vanish
            // between read_dir and stat, or deny access to its metadata; skip it and keep
            // listing, the same criterion list_flat_directory already uses.
            let entry = match entry {
                Ok(entry) => entry,
                Err(_) => continue,
            };
            let entry_path = entry.path();
            let metadata = match fs::symlink_metadata(&entry_path) {
                Ok(metadata) => metadata,
                Err(_) => continue,
            };
            // Do not follow links outside the user-selected workspace.
            if metadata.file_type().is_symlink() {
                continue;
            }

            let is_folder = metadata.is_dir();
            let is_hidden = is_hidden_metadata(&metadata, &entry_path);
            if is_hidden {
                counts.hidden_count += 1;
            }
            if is_folder {
                counts.folder_count += 1;
                if !is_hidden {
                    counts.visible_folder_count += 1;
                }
            } else {
                counts.file_count += 1;
                if !is_hidden {
                    counts.visible_file_count += 1;
                }
            }
            let collect = valid_index >= offset && entries.len() < DIRECTORY_PAGE_SIZE;
            valid_index += 1;
            if !collect {
                continue;
            }
            let modified_ms = metadata
                .modified()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .and_then(|duration| duration.as_millis().try_into().ok());
            let created_ms = metadata
                .created()
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .and_then(|duration| duration.as_millis().try_into().ok());

            let (is_read_only, is_system) = read_basic_file_flags(&metadata);
            entries.push(NativeFolderEntry {
                name: entry.file_name().to_string_lossy().to_string(),
                path: display_path(&entry_path),
                is_folder,
                is_hidden,
                is_read_only,
                is_system,
                size: if is_folder { 0 } else { metadata.len() },
                modified_ms,
                created_ms,
            });
        }

        let total = valid_index;
        let next_offset = offset.min(total).saturating_add(entries.len());
        Ok(DirectoryListing {
            root_path: display_path(&root),
            root_name,
            entries,
            counts,
            has_more: next_offset < total,
            next_offset,
            view_state_mode,
        })
    })
    .await
    .map_err(|error| format!("Folder scan worker failed: {error}"))?
}

/// A flat scan walks an arbitrary tree, so it needs a hard ceiling: without it, searching
/// from a drive root can allocate millions of entries and freeze the renderer.
const MAX_FLAT_ENTRIES: usize = 100_000;

/// Every flat scan bumps this counter. An older worker notices that a newer scan started
/// and stops early instead of walking a tree nobody is waiting for anymore.
static FLAT_SCAN_GENERATION: AtomicU64 = AtomicU64::new(0);

#[tauri::command]
async fn list_flat_directory(path: String) -> Result<FlatDirectoryListing, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let expanded = expand_windows_environment_path(&path);
        if windows_portable_devices::is_portable_path(&expanded) {
            return Err("Flat view is not supported on portable devices.".to_string());
        }
        if let Some(server_root) = is_unc_server_root(&expanded) {
            let listing = list_all_unc_server_shares(&server_root)?;
            return Ok(FlatDirectoryListing {
                entries: listing.entries,
                counts: listing.counts,
                skipped_count: 0,
                truncated: false,
            });
        }
        let root = resolve_accessible_directory(&expanded)?;
        let mut entries = Vec::new();
        let mut counts = DirectoryCounts {
            file_count: 0,
            folder_count: 0,
            visible_file_count: 0,
            visible_folder_count: 0,
            hidden_count: 0,
        };
        let scan_generation = FLAT_SCAN_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
        let mut skipped_count = 0;
        let mut truncated = false;
        let mut stack = vec![(root.clone(), false)];
        while let Some((directory, parent_hidden)) = stack.pop() {
            if truncated
                || entries.len() >= MAX_FLAT_ENTRIES
                || FLAT_SCAN_GENERATION.load(Ordering::SeqCst) != scan_generation
            {
                truncated = true;
                break;
            }
            let children = match fs::read_dir(&directory) {
                Ok(children) => children,
                Err(error) if directory == root => {
                    return Err(format!("Cannot read folder: {error}"));
                }
                Err(_) => {
                    skipped_count += 1;
                    continue;
                }
            };
            for child in children {
                if entries.len() >= MAX_FLAT_ENTRIES {
                    truncated = true;
                    break;
                }
                let child = match child {
                    Ok(child) => child,
                    Err(_) => {
                        skipped_count += 1;
                        continue;
                    }
                };
                let entry_path = child.path();
                let metadata = match fs::symlink_metadata(&entry_path) {
                    Ok(metadata) => metadata,
                    Err(_) => {
                        skipped_count += 1;
                        continue;
                    }
                };
                if metadata.file_type().is_symlink() {
                    continue;
                }
                #[cfg(target_os = "windows")]
                {
                    use std::os::windows::fs::MetadataExt;
                    if metadata.file_attributes() & 0x400 != 0 {
                        continue;
                    }
                }
                let is_folder = metadata.is_dir();
                let is_hidden = parent_hidden || is_hidden_metadata(&metadata, &entry_path);
                if is_hidden {
                    counts.hidden_count += 1;
                }
                if is_folder {
                    counts.folder_count += 1;
                    if !is_hidden {
                        counts.visible_folder_count += 1;
                    }
                    stack.push((entry_path.clone(), is_hidden));
                } else {
                    counts.file_count += 1;
                    if !is_hidden {
                        counts.visible_file_count += 1;
                    }
                }
                let modified_ms = metadata
                    .modified()
                    .ok()
                    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                    .and_then(|duration| duration.as_millis().try_into().ok());
                let created_ms = metadata
                    .created()
                    .ok()
                    .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                    .and_then(|duration| duration.as_millis().try_into().ok());
                let (is_read_only, is_system) = read_basic_file_flags(&metadata);
                entries.push(NativeFolderEntry {
                    name: child.file_name().to_string_lossy().to_string(),
                    path: display_path(&entry_path),
                    is_folder,
                    is_hidden,
                    is_read_only,
                    is_system,
                    size: if is_folder { 0 } else { metadata.len() },
                    modified_ms,
                    created_ms,
                });
            }
        }
        remember_listed_terminal_directory(&root);
        Ok(FlatDirectoryListing {
            entries,
            counts,
            skipped_count,
            truncated,
        })
    })
    .await
    .map_err(|error| format!("Flat folder scan worker failed: {error}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderChildCounts {
    file_count: usize,
    folder_count: usize,
    extension_counts: HashMap<String, usize>,
}

#[tauri::command]
async fn count_folder_children(path: String, job_id: Option<String>) -> Result<FolderChildCounts, String> {
    let cancel_token = match job_id.as_deref() {
        Some(id) => match register_folder_scan_job(id)? {
            Some(token) => Some(token),
            None => return Err("Folder child count cancelled.".to_string()),
        },
        None => None,
    };

    let job_id_for_cleanup = job_id.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = job_id_for_cleanup.map(FolderScanJobGuard);
        let is_cancelled = || {
            cancel_token
                .as_ref()
                .is_some_and(|flag| flag.load(Ordering::Relaxed))
        };
        if is_cancelled() {
            return Err("Folder child count cancelled.".to_string());
        }

        let expanded = expand_windows_environment_path(&path);
        if windows_portable_devices::is_portable_path(&expanded) {
            if windows_portable_devices::is_portable_device_root(&expanded) {
                return Ok(FolderChildCounts {
                    file_count: 0,
                    folder_count: 0,
                    extension_counts: HashMap::new(),
                });
            }
            let (_, _, entries) = windows_portable_devices::list_portable_directory(&expanded)?;
            let mut counts = FolderChildCounts {
                file_count: 0,
                folder_count: 0,
                extension_counts: HashMap::new(),
            };
            for entry in entries {
                if is_cancelled() {
                    return Err("Folder child count cancelled.".to_string());
                }
                if entry.is_folder {
                    counts.folder_count += 1;
                } else {
                    counts.file_count += 1;
                    let ext = Path::new(&entry.name)
                        .extension()
                        .and_then(|v| v.to_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    *counts.extension_counts.entry(ext).or_insert(0) += 1;
                }
            }
            return Ok(counts);
        }
        if let Some(server_root) = is_unc_server_root(&expanded) {
            let listing = list_all_unc_server_shares(&server_root)?;
            return Ok(FolderChildCounts {
                file_count: 0,
                folder_count: listing.counts.folder_count,
                extension_counts: HashMap::new(),
            });
        }
        let root = resolve_accessible_directory(&expanded)?;
        if is_cancelled() {
            return Err("Folder child count cancelled.".to_string());
        }

        let entries = fs::read_dir(&root)
            .map_err(|error| format!("Cannot read folder: {error}"))?;
        let mut counts = FolderChildCounts {
            file_count: 0,
            folder_count: 0,
            extension_counts: HashMap::new(),
        };
        for entry in entries {
            if is_cancelled() {
                return Err("Folder child count cancelled.".to_string());
            }
            let entry = entry.map_err(|error| format!("Cannot read folder entry: {error}"))?;
            let entry_path = entry.path();
            #[cfg(target_os = "windows")]
            let (is_symlink, is_dir) = {
                // DirEntry::file_type reads WIN32_FIND_DATAW directly with zero extra syscalls.
                let file_type = entry
                    .file_type()
                    .map_err(|error| format!("Cannot read folder entry metadata: {error}"))?;
                (file_type.is_symlink(), file_type.is_dir())
            };
            #[cfg(not(target_os = "windows"))]
            let (is_symlink, is_dir) = {
                let metadata = fs::symlink_metadata(&entry_path)
                    .map_err(|error| format!("Cannot read folder entry metadata: {error}"))?;
                (metadata.file_type().is_symlink(), metadata.is_dir())
            };
            // Match the lister: links are omitted rather than followed.
            if is_symlink {
                continue;
            }
            if is_dir {
                counts.folder_count += 1;
            } else {
                counts.file_count += 1;
                let extension = entry_path
                    .extension()
                    .and_then(|value| value.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                *counts.extension_counts.entry(extension).or_insert(0) += 1;
            }
        }
        Ok(counts)
    })
    .await
    .map_err(|error| format!("Folder child count worker failed: {error}"))?
}

#[tauri::command]
async fn count_hidden_items(path: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let expanded = expand_windows_environment_path(&path);
        if windows_portable_devices::is_portable_path(&expanded) {
            if windows_portable_devices::is_portable_device_root(&expanded) {
                return Ok(0);
            }
            let (_, _, entries) = windows_portable_devices::list_portable_directory(&expanded)?;
            return Ok(entries.into_iter().filter(|entry| entry.is_hidden).count());
        }
        if let Some(server_root) = is_unc_server_root(&expanded) {
            let listing = list_all_unc_server_shares(&server_root)?;
            return Ok(listing.counts.hidden_count);
        }
        let root = resolve_accessible_directory(&expanded)?;

        let entries = fs::read_dir(&root)
            .map_err(|error| format!("Cannot read folder: {error}"))?;
        let mut hidden_count = 0;
        for entry in entries {
            let entry = entry.map_err(|error| format!("Cannot read folder entry: {error}"))?;
            let entry_path = entry.path();
            let metadata = fs::symlink_metadata(&entry_path)
                .map_err(|error| format!("Cannot read folder entry metadata: {error}"))?;
            if !metadata.file_type().is_symlink() && is_hidden_metadata(&metadata, &entry_path) {
                hidden_count += 1;
            }
        }
        Ok(hidden_count)
    })
    .await
    .map_err(|error| format!("Hidden item count worker failed: {error}"))?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderSizeCalculation {
    size: u64,
    entries_scanned: usize,
    complete: bool,
}

const MAX_PRE_CANCELLED_SCAN_JOBS: usize = 64;

#[derive(Default)]
struct FolderScanJobRegistry {
    active: HashMap<String, Arc<AtomicBool>>,
    cancelled_before_start: VecDeque<String>,
}

struct FolderScanJobGuard(String);

impl Drop for FolderScanJobGuard {
    fn drop(&mut self) {
        unregister_folder_scan_job(&self.0);
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderSizeJobProgress {
    job_id: String,
    size: u64,
    entries_scanned: usize,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct FolderSizeJobResult {
    job_id: String,
    size: Option<u64>,
    complete: bool,
    error: Option<String>,
}

static FOLDER_SCAN_JOBS: OnceLock<Mutex<FolderScanJobRegistry>> = OnceLock::new();

fn folder_scan_jobs() -> &'static Mutex<FolderScanJobRegistry> {
    FOLDER_SCAN_JOBS.get_or_init(|| Mutex::new(FolderScanJobRegistry::default()))
}

fn register_folder_scan_job(job_id: &str) -> Result<Option<Arc<AtomicBool>>, String> {
    let mut registry = folder_scan_jobs()
        .lock()
        .map_err(|_| "Folder scan job registry is unavailable.".to_string())?;
    if let Some(index) = registry
        .cancelled_before_start
        .iter()
        .position(|queued| queued == job_id)
    {
        registry.cancelled_before_start.remove(index);
        return Ok(None);
    }
    if registry.active.contains_key(job_id) {
        return Err("A folder scan with this identifier already exists.".to_string());
    }
    let cancelled = Arc::new(AtomicBool::new(false));
    registry.active.insert(job_id.to_string(), Arc::clone(&cancelled));
    Ok(Some(cancelled))
}

fn unregister_folder_scan_job(job_id: &str) {
    if let Ok(mut registry) = folder_scan_jobs().lock() {
        registry.active.remove(job_id);
    }
}

fn cancel_folder_scan_job(job_id: &str) -> Result<(), String> {
    let mut registry = folder_scan_jobs()
        .lock()
        .map_err(|_| "Folder scan job registry is unavailable.".to_string())?;
    if let Some(cancelled) = registry.active.get(job_id) {
        cancelled.store(true, Ordering::Relaxed);
        return Ok(());
    }
    if !registry
        .cancelled_before_start
        .iter()
        .any(|queued| queued == job_id)
    {
        if registry.cancelled_before_start.len() >= MAX_PRE_CANCELLED_SCAN_JOBS {
            registry.cancelled_before_start.pop_front();
        }
        registry.cancelled_before_start.push_back(job_id.to_string());
    }
    Ok(())
}

const MAX_FOLDER_SIZE_SCAN_ENTRIES: usize = 50_000;
const MAX_FOLDER_SIZE_SCAN_DEPTH: usize = 64;

#[derive(Debug, PartialEq, Eq)]
enum CancellableSizeOutcome {
    Completed { size: u64, complete: bool },
    Cancelled,
}

fn walk_directory_size_cancellable<F>(
    root: &Path,
    cancelled: &AtomicBool,
    mut on_progress: F,
) -> Result<CancellableSizeOutcome, String>
where
    F: FnMut(u64, usize),
{
    let mut pending = vec![(root.to_path_buf(), 0usize)];
    let mut total = 0u64;
    let mut entries_scanned = 0usize;
    let mut last_emit = std::time::Instant::now() - std::time::Duration::from_secs(1);

    while let Some((directory, depth)) = pending.pop() {
        if cancelled.load(Ordering::Relaxed) {
            return Ok(CancellableSizeOutcome::Cancelled);
        }
        let entries = fs::read_dir(&directory)
            .map_err(|error| format!("Cannot read {}: {error}", display_path(&directory)))?;
        for entry in entries {
            if cancelled.load(Ordering::Relaxed) {
                return Ok(CancellableSizeOutcome::Cancelled);
            }
            if entries_scanned >= MAX_FOLDER_SIZE_SCAN_ENTRIES {
                on_progress(total, entries_scanned);
                return Ok(CancellableSizeOutcome::Completed {
                    size: total,
                    complete: false,
                });
            }

            let entry = entry.map_err(|error| {
                format!(
                    "Cannot read an entry in {}: {error}",
                    display_path(&directory)
                )
            })?;
            let path = entry.path();
            entries_scanned += 1;

            #[cfg(target_os = "windows")]
            {
                // Use DirEntry::file_type/metadata on Windows to avoid extra per-entry opens
                // unless an entry is a symlink.
                let file_type = entry
                    .file_type()
                    .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
                if file_type.is_symlink() {
                    continue;
                }
                if file_type.is_dir() {
                    if depth >= MAX_FOLDER_SIZE_SCAN_DEPTH {
                        on_progress(total, entries_scanned);
                        return Ok(CancellableSizeOutcome::Completed {
                            size: total,
                            complete: false,
                        });
                    }
                    pending.push((path, depth + 1));
                } else if file_type.is_file() {
                    let metadata = entry
                        .metadata()
                        .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
                    total = total
                        .checked_add(metadata.len())
                        .ok_or_else(|| "The folder size exceeds the supported range.".to_string())?;
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                let metadata = fs::symlink_metadata(&path)
                    .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
                if !metadata.file_type().is_symlink() {
                    if metadata.is_dir() {
                        if depth >= MAX_FOLDER_SIZE_SCAN_DEPTH {
                            on_progress(total, entries_scanned);
                            return Ok(CancellableSizeOutcome::Completed {
                                size: total,
                                complete: false,
                            });
                        }
                        pending.push((path, depth + 1));
                    } else if metadata.is_file() {
                        total = total
                            .checked_add(metadata.len())
                            .ok_or_else(|| "The folder size exceeds the supported range.".to_string())?;
                    }
                }
            }

            if last_emit.elapsed() >= std::time::Duration::from_millis(220) {
                on_progress(total, entries_scanned);
                last_emit = std::time::Instant::now();
            }
        }
    }

    if cancelled.load(Ordering::Relaxed) {
        return Ok(CancellableSizeOutcome::Cancelled);
    }

    on_progress(total, entries_scanned);
    Ok(CancellableSizeOutcome::Completed {
        size: total,
        complete: true,
    })
}

fn calculate_directory_size_controlled(
    root: &Path,
    cancelled: &AtomicBool,
    app: &tauri::AppHandle,
    job_id: &str,
) -> Result<CancellableSizeOutcome, String> {
    walk_directory_size_cancellable(root, cancelled, |size, entries_scanned| {
        let _ = app.emit(
            "folder-size-calculation-progress",
            FolderSizeJobProgress {
                job_id: job_id.to_string(),
                size,
                entries_scanned,
            },
        );
    })
}

#[tauri::command]
fn start_folder_size_calculation(app: tauri::AppHandle, path: String, job_id: String) -> Result<(), String> {
    let Some(cancelled) = register_folder_scan_job(&job_id)? else {
        return Ok(());
    };

    tauri::async_runtime::spawn_blocking(move || {
        let _guard = FolderScanJobGuard(job_id.clone());
        if cancelled.load(Ordering::Relaxed) {
            return;
        }

        let expanded = expand_windows_environment_path(&path);
        if windows_portable_devices::is_portable_path(&expanded) {
            let _ = app.emit(
                "folder-size-calculation-finished",
                FolderSizeJobResult {
                    job_id,
                    size: None,
                    complete: false,
                    error: Some("Folder size calculation is not supported on portable devices.".to_string()),
                },
            );
            return;
        }

        let root = match fs::canonicalize(&expanded) {
            Ok(root) => root,
            Err(error) => {
                if !cancelled.load(Ordering::Relaxed) {
                    let _ = app.emit(
                        "folder-size-calculation-finished",
                        FolderSizeJobResult {
                            job_id,
                            size: None,
                            complete: false,
                            error: Some(format!("Cannot access folder: {error}")),
                        },
                    );
                }
                return;
            }
        };

        if cancelled.load(Ordering::Relaxed) {
            return;
        }

        if !root.is_dir() {
            let _ = app.emit(
                "folder-size-calculation-finished",
                FolderSizeJobResult {
                    job_id,
                    size: None,
                    complete: false,
                    error: Some("The selected location is not a folder.".to_string()),
                },
            );
            return;
        }

        let payload = match calculate_directory_size_controlled(&root, &cancelled, &app, &job_id) {
            Ok(CancellableSizeOutcome::Completed { size, complete }) => Some(FolderSizeJobResult {
                job_id,
                size: Some(size),
                complete,
                error: None,
            }),
            Ok(CancellableSizeOutcome::Cancelled) => None,
            Err(error) => {
                if cancelled.load(Ordering::Relaxed) {
                    None
                } else {
                    Some(FolderSizeJobResult {
                        job_id,
                        size: None,
                        complete: false,
                        error: Some(error),
                    })
                }
            }
        };

        if let Some(payload) = payload {
            let _ = app.emit("folder-size-calculation-finished", payload);
        }
    });
    Ok(())
}

#[tauri::command]
fn cancel_folder_size_calculation(job_id: String) -> Result<(), String> {
    cancel_folder_scan_job(&job_id)
}

fn calculate_directory_size(
    root: &Path,
    max_entries: Option<usize>,
    cancelled: Option<&AtomicBool>,
) -> Result<FolderSizeCalculation, String> {
    let mut pending = vec![root.to_path_buf()];
    let mut total = 0u64;
    let mut entries_scanned = 0usize;
    let is_cancelled = || cancelled.is_some_and(|flag| flag.load(Ordering::Relaxed));
    while let Some(directory) = pending.pop() {
        if is_cancelled() {
            return Err("Folder size calculation cancelled.".to_string());
        }
        let entries = fs::read_dir(&directory)
            .map_err(|error| format!("Cannot read {}: {error}", display_path(&directory)))?;
        for entry in entries {
            if is_cancelled() {
                return Err("Folder size calculation cancelled.".to_string());
            }
            if max_entries.is_some_and(|limit| entries_scanned >= limit) {
                return Ok(FolderSizeCalculation {
                    size: total,
                    entries_scanned,
                    complete: false,
                });
            }
            let entry = entry.map_err(|error| {
                format!(
                    "Cannot read an entry in {}: {error}",
                    display_path(&directory)
                )
            })?;
            entries_scanned += 1;
            let path = entry.path();
            #[cfg(target_os = "windows")]
            {
                let file_type = entry
                    .file_type()
                    .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
                if file_type.is_symlink() {
                    continue;
                }
                if file_type.is_dir() {
                    pending.push(path);
                } else if file_type.is_file() {
                    let metadata = entry
                        .metadata()
                        .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
                    total = total
                        .checked_add(metadata.len())
                        .ok_or_else(|| "The folder size exceeds the supported range.".to_string())?;
                }
            }
            #[cfg(not(target_os = "windows"))]
            {
                let metadata = fs::symlink_metadata(&path)
                    .map_err(|error| format!("Cannot inspect {}: {error}", display_path(&path)))?;
                if metadata.file_type().is_symlink() {
                    continue;
                }
                if metadata.is_dir() {
                    pending.push(path);
                } else if metadata.is_file() {
                    total = total
                        .checked_add(metadata.len())
                        .ok_or_else(|| "The folder size exceeds the supported range.".to_string())?;
                }
            }
        }
    }
    Ok(FolderSizeCalculation {
        size: total,
        entries_scanned,
        complete: true,
    })
}

#[tauri::command]
async fn calculate_folder_size_bounded(
    path: String,
    max_entries: usize,
    job_id: Option<String>,
) -> Result<FolderSizeCalculation, String> {
    let cancel_token = match job_id.as_deref() {
        Some(id) => match register_folder_scan_job(id)? {
            Some(token) => Some(token),
            None => return Err("Folder size calculation cancelled.".to_string()),
        },
        None => None,
    };

    let job_id_for_cleanup = job_id.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = job_id_for_cleanup.map(FolderScanJobGuard);
        if cancel_token
            .as_ref()
            .is_some_and(|flag| flag.load(Ordering::Relaxed))
        {
            return Err("Folder size calculation cancelled.".to_string());
        }

        let expanded = expand_windows_environment_path(&path);
        if windows_portable_devices::is_portable_path(&expanded) {
            return Err("Folder size calculation is not supported on portable devices.".to_string());
        }
        let root =
            fs::canonicalize(&expanded).map_err(|error| format!("Cannot access folder: {error}"))?;
        if cancel_token
            .as_ref()
            .is_some_and(|flag| flag.load(Ordering::Relaxed))
        {
            return Err("Folder size calculation cancelled.".to_string());
        }
        if !root.is_dir() {
            return Err("The selected location is not a folder.".to_string());
        }
        calculate_directory_size(
            &root,
            Some(max_entries.clamp(1, 50_000)),
            cancel_token.as_deref(),
        )
    })
    .await
    .map_err(|error| format!("Folder size worker failed: {error}"))?
}

const MAX_TEXT_PREVIEW_BYTES: u64 = 200_000;
const MAX_PDF_PREVIEW_BYTES: u64 = 100 * 1024 * 1024;

fn is_text_preview_extension_allowed(path: &Path) -> bool {
    let filename = path
        .file_name()
        .map(|name| name.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let is_common_dotfile = matches!(
        filename.as_str(),
        ".editorconfig"
            | ".env"
            | ".gitattributes"
            | ".gitignore"
            | ".npmrc"
            | "dockerfile"
            | "license"
            | "makefile"
            | "readme"
    );
    if filename.starts_with(".env.") || is_common_dotfile {
        return true;
    }
    let extension = path
        .extension()
        .map(|value| value.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        extension.as_str(),
        "bat"
            | "c"
            | "cfg"
            | "cmd"
            | "cpp"
            | "css"
            | "csv"
            | "env"
            | "go"
            | "h"
            | "htm"
            | "html"
            | "ini"
            | "java"
            | "js"
            | "jsx"
            | "json"
            | "jsonl"
            | "log"
            | "md"
            | "markdown"
            | "php"
            | "properties"
            | "ps1"
            | "py"
            | "rb"
            | "rs"
            | "sh"
            | "sql"
            | "toml"
            | "ts"
            | "tsx"
            | "txt"
            | "xml"
            | "yaml"
            | "yml"
    )
}

const MAX_ARCHIVE_MEMBERS: usize = 50_000;
const MAX_ARCHIVE_PREVIEW_ENTRIES: usize = 500;
const MAX_ARCHIVE_TOTAL_BYTES: u64 = 4 * 1024 * 1024 * 1024;
const MAX_ARCHIVE_FILE_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MIN_ARCHIVE_RATIO_CHECK_BYTES: u64 = 16 * 1024 * 1024;
const MAX_ARCHIVE_COMPRESSION_RATIO: u64 = 200;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ArchivePreviewEntry {
    name: String,
    is_directory: bool,
    size: u64,
    compressed_size: u64,
    unsafe_path: bool,
    link: bool,
    extractable: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ArchivePreview {
    entries: Vec<ArchivePreviewEntry>,
    total_entries: usize,
    total_bytes: u64,
    truncated: bool,
}

struct ArchiveMember {
    index: usize,
    name: String,
    relative_path: Option<PathBuf>,
    is_directory: bool,
    size: u64,
    compressed_size: u64,
    is_link: bool,
    extractable: bool,
    encrypted: bool,
}

fn archive_metadata_is_link_like(metadata: &fs::Metadata) -> bool {
    if metadata.file_type().is_symlink() {
        return true;
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::MetadataExt;
        // FILE_ATTRIBUTE_REPARSE_POINT: symlinks, junctions, mount points and
        // other reparse tags must not be traversed as ordinary folders.
        metadata.file_attributes() & 0x400 != 0
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

fn archive_compression_ratio_is_suspicious(size: u64, compressed_size: u64) -> bool {
    size >= MIN_ARCHIVE_RATIO_CHECK_BYTES
        && (compressed_size == 0
            || size
                > compressed_size.saturating_mul(MAX_ARCHIVE_COMPRESSION_RATIO))
}

fn archive_members_exceed_compression_policy(members: &[ArchiveMember]) -> bool {
    let mut total_size = 0u64;
    let mut total_compressed = 0u64;
    for member in members.iter().filter(|member| !member.is_directory) {
        if archive_compression_ratio_is_suspicious(member.size, member.compressed_size) {
            return true;
        }
        total_size = total_size.saturating_add(member.size);
        total_compressed = total_compressed.saturating_add(member.compressed_size);
    }
    total_size >= MIN_ARCHIVE_RATIO_CHECK_BYTES
        && (total_compressed == 0
            || total_size
                > total_compressed.saturating_mul(MAX_ARCHIVE_COMPRESSION_RATIO))
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum ArchiveExtractionMode {
    Here,
    Folder,
}

fn archive_extension(path: &Path) -> Result<&str, String> {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match extension.as_str() {
        "zip" | "rar" => Ok(if extension == "zip" { "zip" } else { "rar" }),
        _ => Err("Only ZIP and RAR archives are supported.".to_string()),
    }
}

fn safe_archive_relative_path(raw_name: &str, is_rar: bool) -> Option<PathBuf> {
    if raw_name.is_empty() || raw_name.contains('\0') {
        return None;
    }
    let normalized = raw_name.replace('\\', "/");
    if normalized.starts_with('/') || normalized.starts_with("//") {
        return None;
    }
    if is_rar {
        let sanitized = sanitize_rar_path(raw_name);
        if sanitized.replace('\\', "/") != normalized {
            return None;
        }
    }
    let mut relative = PathBuf::new();
    let parts: Vec<&str> = normalized.split('/').collect();
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() && index + 1 == parts.len() {
            continue;
        }
        if part.is_empty()
            || *part == "."
            || *part == ".."
            || part.contains(':')
            || part.ends_with('.')
            || part.ends_with(' ')
            || part.chars().any(|character| {
                character.is_control() || matches!(character, '<' | '>' | '"' | '|' | '?' | '*')
            })
        {
            return None;
        }
        let device_name = part
            .split('.')
            .next()
            .unwrap_or("")
            .trim_end_matches([' ', '.'])
            .to_ascii_uppercase();
        if matches!(
            device_name.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        ) || (device_name.len() == 4
            && (device_name.starts_with("COM") || device_name.starts_with("LPT"))
            && device_name.as_bytes()[3].is_ascii_digit()
            && device_name.as_bytes()[3] != b'0')
        {
            return None;
        }
        relative.push(part);
    }
    if relative.as_os_str().is_empty()
        || relative.is_absolute()
        || relative
            .components()
            .any(|component| !matches!(component, std::path::Component::Normal(_)))
    {
        return None;
    }
    Some(relative)
}

fn collect_archive_members(
    path: &Path,
    password: Option<&str>,
    cancelled: Option<&AtomicBool>,
) -> Result<Vec<ArchiveMember>, String> {
    let is_cancelled = || cancelled.is_some_and(|flag| flag.load(Ordering::Relaxed));
    if is_cancelled() {
        return Err("Archive preview cancelled.".to_string());
    }
    let extension = archive_extension(path)?;
    let metadata =
        fs::symlink_metadata(path).map_err(|error| format!("Cannot inspect archive: {error}"))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("Only regular archive files can be opened.".to_string());
    }
    let resolved = path
        .canonicalize()
        .map_err(|error| format!("Cannot resolve archive: {error}"))?;
    if is_cancelled() {
        return Err("Archive preview cancelled.".to_string());
    }
    if extension == "zip" {
        let file =
            fs::File::open(&resolved).map_err(|error| format!("Cannot open archive: {error}"))?;
        let mut archive =
            ZipArchive::new(file).map_err(|error| format!("Cannot read ZIP archive: {error}"))?;
        if archive.len() > MAX_ARCHIVE_MEMBERS {
            return Err("ARCHIVE_TOO_MANY_ENTRIES".to_string());
        }
        let mut members = Vec::with_capacity(archive.len());
        for index in 0..archive.len() {
            if is_cancelled() {
                return Err("Archive preview cancelled.".to_string());
            }
            let entry = archive
                .by_index_raw(index)
                .map_err(|error| format!("Cannot read ZIP entry: {error}"))?;
            let name = entry.name().to_string();
            let encrypted = entry.encrypted();
            let mode = entry.unix_mode().unwrap_or(0);
            let file_type = mode & 0o170000;
            let is_link = file_type == 0o120000
                || (file_type != 0 && file_type != 0o100000 && file_type != 0o040000);
            members.push(ArchiveMember {
                index,
                relative_path: safe_archive_relative_path(&name, false),
                name,
                is_directory: entry.is_dir(),
                size: entry.size(),
                compressed_size: entry.compressed_size(),
                is_link,
                extractable: true,
                encrypted,
            });
        }
        Ok(members)
    } else {
        let file =
            fs::File::open(&resolved).map_err(|error| format!("Cannot open archive: {error}"))?;
        let archive = match password {
            Some(password) => RarArchive::open_with_password(file, password).map_err(|error| match error {
                unrar_rs::RarError::InvalidPassword | unrar_rs::RarError::WrongPassword { .. } => "ARCHIVE_INVALID_PASSWORD".to_string(),
                unrar_rs::RarError::EncryptedArchive => "ARCHIVE_PASSWORD_REQUIRED".to_string(),
                other => format!("Cannot read RAR archive: {other}"),
            })?,
            None => RarArchive::open(file).map_err(|error| match error {
                unrar_rs::RarError::EncryptedArchive => "ARCHIVE_PASSWORD_REQUIRED".to_string(),
                other => format!("Cannot read RAR archive: {other}"),
            })?,
        };
        if is_cancelled() {
            return Err("Archive preview cancelled.".to_string());
        }
        let has_complete_volume_set = !archive.more_volumes();
        let indexed_members = archive.indexed_member_infos();
        if indexed_members.len() > MAX_ARCHIVE_MEMBERS {
            return Err("ARCHIVE_TOO_MANY_ENTRIES".to_string());
        }
        let mut members = Vec::with_capacity(indexed_members.len());
        for entry in indexed_members {
            if is_cancelled() {
                return Err("Archive preview cancelled.".to_string());
            }
            let info = entry.info;
            let raw_name = info.raw_name;
            members.push(ArchiveMember {
                index: entry.index,
                relative_path: safe_archive_relative_path(&raw_name, true),
                name: info.name,
                is_directory: info.is_directory,
                size: info.unpacked_size.unwrap_or(0),
                compressed_size: info.compressed_size,
                is_link: info.is_symlink || info.is_hardlink || info.is_file_copy,
                extractable: entry.extractable && has_complete_volume_set,
                encrypted: info.is_encrypted,
            });
        }
        Ok(members)
    }
}

fn read_archive_preview_blocking(
    path: &str,
    password: Option<&str>,
    cancelled: Option<&AtomicBool>,
) -> Result<ArchivePreview, String> {
    let source = Path::new(path);
    let members = collect_archive_members(source, password, cancelled)?;
    let total_entries = members.len();
    let total_bytes = members
        .iter()
        .fold(0u64, |total, member| total.saturating_add(member.size));
    let entries = members
        .iter()
        .take(MAX_ARCHIVE_PREVIEW_ENTRIES)
        .map(|member| ArchivePreviewEntry {
            name: member.name.clone(),
            is_directory: member.is_directory,
            size: member.size,
            compressed_size: member.compressed_size,
            unsafe_path: member.relative_path.is_none(),
            link: member.is_link,
            extractable: member.extractable,
        })
        .collect();
    Ok(ArchivePreview {
        entries,
        total_entries,
        total_bytes,
        truncated: total_entries > MAX_ARCHIVE_PREVIEW_ENTRIES,
    })
}

#[tauri::command]
async fn read_archive_preview(
    path: String,
    password: Option<String>,
    job_id: Option<String>,
) -> Result<ArchivePreview, String> {
    let cancel_token = match job_id.as_deref() {
        Some(id) => match register_folder_scan_job(id)? {
            Some(token) => Some(token),
            None => return Err("Archive preview cancelled.".to_string()),
        },
        None => None,
    };

    let job_id_for_cleanup = job_id.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = job_id_for_cleanup.map(FolderScanJobGuard);
        if cancel_token
            .as_ref()
            .is_some_and(|flag| flag.load(Ordering::Relaxed))
        {
            return Err("Archive preview cancelled.".to_string());
        }
        read_archive_preview_blocking(&path, password.as_deref(), cancel_token.as_deref())
    })
    .await
    .map_err(|error| format!("Archive preview worker failed: {error}"))?
}

struct ArchiveProgressWriter<'a> {
    file: fs::File,
    control: &'a TransferJobControl,
    tracker: &'a mut TransferProgressTracker,
    start_bytes: u64,
    file_bytes: u64,
}

impl Write for ArchiveProgressWriter<'_> {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        transfer_safety::check_archive_write(self.control)?;
        if self.file_bytes.saturating_add(buffer.len() as u64) > MAX_ARCHIVE_FILE_BYTES
            || self
                .start_bytes
                .saturating_add(self.file_bytes)
                .saturating_add(buffer.len() as u64)
                > MAX_ARCHIVE_TOTAL_BYTES
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "ARCHIVE_SIZE_LIMIT",
            ));
        }
        let written = self.file.write(buffer)?;
        self.file_bytes = self.file_bytes.saturating_add(written as u64);
        self.tracker.bytes_copied = self.start_bytes.saturating_add(self.file_bytes);
        self.tracker.current_file_bytes = self.file_bytes;
        self.tracker.emit(false);
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.file.sync_all()
    }
}

fn create_archive_output_root(parent: &Path, archive_path: &Path, mode: ArchiveExtractionMode) -> Result<PathBuf, String> {
    if mode == ArchiveExtractionMode::Here {
        return Ok(parent.to_path_buf());
    }
    let base = archive_path
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("Extracted");
    for suffix in 0..=1_000_000u32 {
        let name = if suffix == 0 {
            base.to_string()
        } else {
            format!("{base} ({suffix})")
        };
        if validate_child_name(&name).is_err() {
            return Err("ARCHIVE_OUTPUT_NAME".to_string());
        }
        let candidate = parent.join(name);
        match fs::create_dir(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(format!("Cannot create extraction folder: {error}")),
        }
    }
    Err("Could not find an unused extraction folder name.".to_string())
}

fn archive_entry_extraction_error(member_name: &str, error: impl std::fmt::Display, encrypted: bool) -> String {
    let error = error.to_string();
    if error.contains(TRANSFER_CANCELLED_ERROR) {
        TRANSFER_CANCELLED_ERROR.to_string()
    } else if error.contains("ARCHIVE_SIZE_LIMIT") {
        "ARCHIVE_SIZE_LIMIT".to_string()
    } else if encrypted && (error.to_ascii_lowercase().contains("password") || error.to_ascii_lowercase().contains("crc")) {
        "ARCHIVE_INVALID_PASSWORD".to_string()
    } else {
        format!("Cannot extract {member_name}: {error}")
    }
}

fn archive_failure(path: &str, error: String) -> NativeOperationResult {
    NativeOperationResult {
        completed_paths: Vec::new(),
        failures: vec![NativeOperationFailure {
            path: path.to_string(),
            error,
        }],
    }
}

fn validate_archive_directory(root: &Path, directory: &Path) -> Result<fs::Metadata, String> {
    let metadata = fs::symlink_metadata(directory).map_err(|_| "ARCHIVE_UNSAFE_ENTRY".to_string())?;
    if !metadata.is_dir() || archive_metadata_is_link_like(&metadata) {
        return Err("ARCHIVE_UNSAFE_ENTRY".to_string());
    }
    let resolved = fs::canonicalize(directory).map_err(|_| "ARCHIVE_UNSAFE_ENTRY".to_string())?;
    if !same_or_descendant_path(&resolved, root) {
        return Err("ARCHIVE_UNSAFE_ENTRY".to_string());
    }
    Ok(metadata)
}

fn ensure_archive_directory(root: &Path, directory: &Path, created: &mut Vec<PathBuf>) -> Result<(), String> {
    // Resolve the root once, then verify each component with a no-follow check
    // immediately before the caller creates or opens the output beneath it.
    let root_metadata = fs::symlink_metadata(root).map_err(|_| "ARCHIVE_UNSAFE_ENTRY".to_string())?;
    if !root_metadata.is_dir() || archive_metadata_is_link_like(&root_metadata) {
        return Err("ARCHIVE_UNSAFE_ENTRY".to_string());
    }
    let canonical_root = fs::canonicalize(root).map_err(|_| "ARCHIVE_UNSAFE_ENTRY".to_string())?;
    let relative = directory
        .strip_prefix(root)
        .map_err(|_| "ARCHIVE_UNSAFE_ENTRY".to_string())?;
    let mut current = canonical_root.clone();
    for component in relative.components() {
        let std::path::Component::Normal(part) = component else {
            return Err("ARCHIVE_UNSAFE_ENTRY".to_string());
        };
        current.push(part);
        match fs::symlink_metadata(&current) {
            Ok(metadata) => {
                if !metadata.is_dir() || archive_metadata_is_link_like(&metadata) {
                    return Err("ARCHIVE_UNSAFE_ENTRY".to_string());
                }
                validate_archive_directory(&canonical_root, &current)?;
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                match fs::create_dir(&current) {
                    Ok(()) => {
                        created.push(current.clone());
                        validate_archive_directory(&canonical_root, &current)?;
                    }
                    Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
                        validate_archive_directory(&canonical_root, &current)?;
                    }
                    Err(error) => {
                        return Err(format!(
                            "Cannot create folder {}: {error}",
                            display_path(&current)
                        ))
                    }
                }
            }
            Err(error) => {
                return Err(format!(
                    "Cannot inspect folder {}: {error}",
                    display_path(&current)
                ))
            }
        }
    }
    // Re-check the final directory right before the caller opens its output.
    validate_archive_directory(&canonical_root, &current)?;
    Ok(())
}

fn cleanup_archive_extraction_artifacts(files: &[PathBuf], directories: &[PathBuf]) -> Result<(), String> {
    let mut first_error = None;
    for path in files.iter().rev() {
        match fs::symlink_metadata(path) {
            Ok(metadata) if metadata.is_file() && !metadata.file_type().is_symlink() => {
                if let Err(error) = fs::remove_file(path) { first_error.get_or_insert(error.to_string()); }
            }
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => { first_error.get_or_insert(error.to_string()); }
        }
    }
    for path in directories.iter().rev() {
        match fs::symlink_metadata(path) {
            Ok(metadata) if metadata.is_dir() && !metadata.file_type().is_symlink() => {
                if let Err(error) = fs::remove_dir(path) {
                    if error.kind() != io::ErrorKind::DirectoryNotEmpty { first_error.get_or_insert(error.to_string()); }
                }
            }
            Ok(_) => {}
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => { first_error.get_or_insert(error.to_string()); }
        }
    }
    first_error.map_or(Ok(()), |error| Err(error))
}

fn extract_archive_with_progress(
    app: tauri::AppHandle,
    archive_path: &str,
    target_path: &str,
    job_id: &str,
    extraction_mode: ArchiveExtractionMode,
    password: Option<String>,
    control: &TransferJobControl,
) -> NativeOperationResult {
    let source = match canonical_item(archive_path) {
        Ok(source) => source,
        Err(error) => return archive_failure(archive_path, error),
    };
    let target = match canonical_directory(target_path) {
        Ok(target) => target,
        Err(error) => return archive_failure(archive_path, error),
    };
    let members = match collect_archive_members(&source, password.as_deref(), None) {
        Ok(members) => members,
        Err(error) => return archive_failure(archive_path, error),
    };
    if members
        .iter()
        .any(|member| member.relative_path.is_none() || member.is_link)
    {
        return archive_failure(archive_path, "ARCHIVE_UNSAFE_ENTRY".to_string());
    }
    if members.iter().any(|member| !member.extractable) {
        return archive_failure(archive_path, "ARCHIVE_ADDITIONAL_VOLUMES".to_string());
    }
    if password.is_none() && members.iter().any(|member| member.encrypted) {
        return archive_failure(archive_path, "ARCHIVE_PASSWORD_REQUIRED".to_string());
    }
    let total_bytes = members
        .iter()
        .fold(0u64, |total, member| total.saturating_add(member.size));
    if total_bytes > MAX_ARCHIVE_TOTAL_BYTES
        || members
            .iter()
            .any(|member| member.size > MAX_ARCHIVE_FILE_BYTES)
    {
        return archive_failure(archive_path, "ARCHIVE_SIZE_LIMIT".to_string());
    }
    if archive_members_exceed_compression_policy(&members) {
        return archive_failure(archive_path, "ARCHIVE_SUSPICIOUS_COMPRESSION".to_string());
    }
    if let Err(error) = wait_for_transfer_job(control) {
        return archive_failure(archive_path, error);
    }
    let output_root = match create_archive_output_root(&target, &source, extraction_mode) {
        Ok(path) => path,
        Err(error) => return archive_failure(archive_path, error),
    };
    let mut created_files = Vec::new();
    let mut created_directories = Vec::new();
    if extraction_mode == ArchiveExtractionMode::Folder {
        created_directories.push(output_root.clone());
    }
    let mut tracker = TransferProgressTracker {
        app,
        job_id: job_id.to_string(),
        phase: "copying".to_string(),
        current_item: String::new(),
        bytes_copied: 0,
        total_bytes,
        current_file_bytes: 0,
        current_file_total: 0,
        items_completed: 0,
        total_items: members.len(),
        last_emit: std::time::Instant::now(),
    };
    tracker.emit(true);

    let result = (|| -> Result<(), String> {
        match archive_extension(&source)? {
            "zip" => {
                let file = fs::File::open(&source)
                    .map_err(|error| format!("Cannot open ZIP archive: {error}"))?;
                let mut archive = ZipArchive::new(file)
                    .map_err(|error| format!("Cannot read ZIP archive: {error}"))?;
                for member in &members {
                    wait_for_transfer_job(control)?;
                    let relative = member
                        .relative_path
                        .as_ref()
                        .expect("archive paths were prevalidated");
                    let output = output_root.join(relative);
                    tracker.current_item = member.name.clone();
                    tracker.current_file_bytes = 0;
                    tracker.current_file_total = member.size;
                    if member.is_directory {
                        ensure_archive_directory(&output_root, &output, &mut created_directories)?;
                    } else {
                        let parent = output
                            .parent()
                            .ok_or_else(|| "Archive entry has no parent folder.".to_string())?;
                        ensure_archive_directory(&output_root, parent, &mut created_directories)?;
                        let output_file = fs::OpenOptions::new()
                            .write(true)
                            .create_new(true)
                            .open(&output)
                            .map_err(|error| {
                                format!("Cannot create {}: {error}", display_path(&output))
                            })?;
                        created_files.push(output.clone());
                        let mut entry = if member.encrypted {
                            let password = password.as_deref().ok_or_else(|| "ARCHIVE_PASSWORD_REQUIRED".to_string())?;
                            archive.by_index_decrypt(member.index, password.as_bytes()).map_err(|error| match error {
                                zip::result::ZipError::InvalidPassword => "ARCHIVE_INVALID_PASSWORD".to_string(),
                                other => format!("Cannot open ZIP entry {}: {other}", member.name),
                            })?
                        } else {
                            archive.by_index(member.index).map_err(|error| format!("Cannot open ZIP entry {}: {error}", member.name))?
                        };
                        if entry.is_dir() || entry.unix_mode().unwrap_or(0) & 0o170000 == 0o120000 {
                            return Err("ARCHIVE_UNSAFE_ENTRY".to_string());
                        }
                        let start_bytes = tracker.bytes_copied;
                        let mut writer = ArchiveProgressWriter {
                            file: output_file,
                            control,
                            tracker: &mut tracker,
                            start_bytes,
                            file_bytes: 0,
                        };
                        io::copy(&mut entry, &mut writer)
                            .map_err(|error| archive_entry_extraction_error(&member.name, error, member.encrypted))?;
                        writer
                            .flush()
                            .map_err(|error| format!("Cannot flush {}: {error}", member.name))?;
                    }
                    tracker.items_completed += 1;
                    tracker.emit(true);
                }
            }
            "rar" => {
                let file = fs::File::open(&source)
                    .map_err(|error| format!("Cannot open RAR archive: {error}"))?;
                let mut archive = match password.as_deref() {
                    Some(password) => RarArchive::open_with_password(file, password).map_err(|error| match error {
                        unrar_rs::RarError::InvalidPassword | unrar_rs::RarError::WrongPassword { .. } => "ARCHIVE_INVALID_PASSWORD".to_string(),
                        unrar_rs::RarError::EncryptedArchive => "ARCHIVE_PASSWORD_REQUIRED".to_string(),
                        other => format!("Cannot read RAR archive: {other}"),
                    })?,
                    None => RarArchive::open(file).map_err(|error| match error {
                        unrar_rs::RarError::EncryptedArchive => "ARCHIVE_PASSWORD_REQUIRED".to_string(),
                        other => format!("Cannot read RAR archive: {other}"),
                    })?,
                };
                let volume_provider =
                    unrar_rs::volume::StaticVolumeProvider::from_ordered(vec![source.clone()]);
                for member in &members {
                    wait_for_transfer_job(control)?;
                    let relative = member
                        .relative_path
                        .as_ref()
                        .expect("archive paths were prevalidated");
                    let output = output_root.join(relative);
                    tracker.current_item = member.name.clone();
                    tracker.current_file_bytes = 0;
                    tracker.current_file_total = member.size;
                    if member.is_directory {
                        ensure_archive_directory(&output_root, &output, &mut created_directories)?;
                    } else {
                        let parent = output
                            .parent()
                            .ok_or_else(|| "Archive entry has no parent folder.".to_string())?;
                        ensure_archive_directory(&output_root, parent, &mut created_directories)?;
                        let output_file = fs::OpenOptions::new()
                            .write(true)
                            .create_new(true)
                            .open(&output)
                            .map_err(|error| {
                                format!("Cannot create {}: {error}", display_path(&output))
                            })?;
                        created_files.push(output.clone());
                        let start_bytes = tracker.bytes_copied;
                        let mut writer = ArchiveProgressWriter {
                            file: output_file,
                            control,
                            tracker: &mut tracker,
                            start_bytes,
                            file_bytes: 0,
                        };
                        archive
                            .extract_member_streaming(
                                member.index,
                                &unrar_rs::ExtractOptions { password: password.clone(), ..unrar_rs::ExtractOptions::default() },
                                &volume_provider,
                                &mut writer,
                            )
                            .map_err(|error| archive_entry_extraction_error(&member.name, error, member.encrypted))?;
                        writer
                            .flush()
                            .map_err(|error| format!("Cannot flush {}: {error}", member.name))?;
                    }
                    tracker.items_completed += 1;
                    tracker.emit(true);
                }
            }
            _ => return Err("Only ZIP and RAR archives are supported.".to_string()),
        }
        wait_for_transfer_job(control)?;
        Ok(())
    })();

    match result {
        Ok(()) => {
            tracker.current_item.clear();
            tracker.current_file_bytes = 0;
            tracker.current_file_total = 0;
            tracker.emit(true);
            NativeOperationResult {
                completed_paths: transfer_safety::extracted_roots(&created_files, &created_directories),
                failures: Vec::new(),
            }
        }
        Err(error) => {
            let cleanup_error = cleanup_archive_extraction_artifacts(&created_files, &created_directories).err();
            let error = cleanup_error.map_or(error.clone(), |cleanup| {
                format!("{error} Partial extraction cleanup failed: {cleanup}")
            });
            archive_failure(archive_path, error)
        }
    }
}

fn start_native_archive_extraction_operation(
    app: tauri::AppHandle,
    archive_path: String,
    target_path: String,
    job_id: String,
    extraction_mode: ArchiveExtractionMode,
    password: Option<String>,
) -> Result<(), String> {
    let control = Arc::new(TransferJobControl {
        state: Mutex::new(TransferJobState::default()),
        changed: Condvar::new(),
    });
    {
        let mut jobs = transfer_jobs()
            .lock()
            .map_err(|_| "File operation queue is unavailable.".to_string())?;
        if jobs.contains_key(&job_id) {
            return Err("A file operation with this identifier already exists.".to_string());
        }
        jobs.insert(job_id.clone(), Arc::clone(&control));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = extract_archive_with_progress(
            app.clone(),
            &archive_path,
            &target_path,
            &job_id,
            extraction_mode,
            password,
            &control,
        );
        if let Ok(mut jobs) = transfer_jobs().lock() {
            jobs.remove(&job_id);
        }
        let _ = app.emit(
            "transfer-operation-finished",
            TransferOperationFinished { job_id, result, decisions: Default::default() },
        );
    });
    Ok(())
}

#[tauri::command]
fn start_archive_extraction(
    app: tauri::AppHandle,
    archive_path: String,
    target_path: String,
    job_id: String,
    extraction_mode: ArchiveExtractionMode,
    password: Option<String>,
) -> Result<(), String> {
    start_native_archive_extraction_operation(app, archive_path, target_path, job_id, extraction_mode, password)
}

fn start_native_zip_compression_operation(
    app: tauri::AppHandle,
    paths: Vec<String>,
    target_path: String,
    archive_name: String,
    job_id: String,
) -> Result<(), String> {
    let control = Arc::new(TransferJobControl {
        state: Mutex::new(TransferJobState::default()),
        changed: Condvar::new(),
    });
    {
        let mut jobs = transfer_jobs()
            .lock()
            .map_err(|_| "File operation queue is unavailable.".to_string())?;
        if jobs.contains_key(&job_id) {
            return Err("A file operation with this identifier already exists.".to_string());
        }
        jobs.insert(job_id.clone(), Arc::clone(&control));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let result = create_zip_with_progress(
            app.clone(),
            paths,
            &target_path,
            &archive_name,
            &job_id,
            &control,
        );
        if let Ok(mut jobs) = transfer_jobs().lock() {
            jobs.remove(&job_id);
        }
        let _ = app.emit(
            "transfer-operation-finished",
            TransferOperationFinished { job_id, result, decisions: Default::default() },
        );
    });
    Ok(())
}

#[tauri::command]
fn start_zip_compression(
    app: tauri::AppHandle,
    paths: Vec<String>,
    target_path: String,
    archive_name: String,
    job_id: String,
) -> Result<(), String> {
    start_native_zip_compression_operation(app, paths, target_path, archive_name, job_id)
}

/// Decode a text preview the way Windows editors actually write files: UTF-8 (with or
/// without a BOM), UTF-16 LE/BE with a BOM, and a Latin-1 fallback for the legacy ANSI
/// files that would otherwise fail the UTF-8 check.
fn decode_text_preview(bytes: Vec<u8>) -> String {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        return String::from_utf8_lossy(&bytes[3..]).into_owned();
    }
    if bytes.starts_with(&[0xFF, 0xFE]) {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if bytes.starts_with(&[0xFE, 0xFF]) {
        let units: Vec<u16> = bytes[2..]
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    match String::from_utf8(bytes) {
        Ok(text) => text,
        // Latin-1 maps every byte to a code point, so a legacy Windows file shows its
        // text instead of the old "not valid UTF-8" error.
        Err(error) => error.into_bytes().iter().map(|&byte| byte as char).collect(),
    }
}

#[tauri::command]
async fn read_text_preview(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file_path = Path::new(&path);
        if !is_text_preview_extension_allowed(file_path) {
            return Err("This file type is not supported for text preview.".to_string());
        }
        if windows_portable_devices::is_portable_path(&path) {
            let bytes =
                windows_portable_devices::read_portable_file_bytes(&path, MAX_TEXT_PREVIEW_BYTES)?;
            return Ok(decode_text_preview(bytes));
        }
        let metadata = fs::symlink_metadata(file_path)
            .map_err(|error| format!("Cannot inspect preview file: {error}"))?;
        if metadata.file_type().is_symlink() || !metadata.is_file() {
            return Err("Only regular files can be previewed.".to_string());
        }
        if metadata.len() > MAX_TEXT_PREVIEW_BYTES {
            return Err("The file is too large to preview.".to_string());
        }

        let mut bytes = Vec::with_capacity(metadata.len() as usize);
        fs::File::open(file_path)
            .map_err(|error| format!("Cannot open preview file: {error}"))?
            .take(MAX_TEXT_PREVIEW_BYTES + 1)
            .read_to_end(&mut bytes)
            .map_err(|error| format!("Cannot read preview file: {error}"))?;
        if bytes.len() as u64 > MAX_TEXT_PREVIEW_BYTES {
            return Err("The file is too large to preview.".to_string());
        }
        Ok(decode_text_preview(bytes))
    })
    .await
    .map_err(|error| format!("Text preview worker failed: {error}"))?
}

const MAX_MEDIA_PREVIEW_BYTES: u64 = 1024 * 1024 * 1024;
const PORTABLE_MEDIA_PREVIEW_BYTES: u64 = 256 * 1024 * 1024;
const MAX_PREVIEW_CACHE_ENTRIES: usize = 128;
const MAX_PREVIEW_CACHE_BYTES: u64 = 4 * 1024 * 1024 * 1024;
static PREVIEW_STAGING_COUNTER: AtomicU64 = AtomicU64::new(0);

fn preview_staging_root() -> PathBuf {
    std::env::temp_dir().join("CyberFiles").join("preview-cache")
}

fn prune_preview_staging_cache(cache_dir: &Path) {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return;
    };
    struct CacheEntry {
        path: PathBuf,
        size: u64,
        modified: std::time::SystemTime,
    }
    let mut dirs: Vec<CacheEntry> = Vec::new();
    let mut total_size = 0u64;
    for entry in entries.flatten() {
        let entry_path = entry.path();
        let Ok(dir_metadata) = fs::symlink_metadata(&entry_path) else {
            continue;
        };
        if !dir_metadata.is_dir() || dir_metadata.file_type().is_symlink() {
            continue;
        }
        let Ok(children) = fs::read_dir(&entry_path) else {
            continue;
        };
        let mut dir_size = 0u64;
        for child in children.flatten() {
            if let Ok(meta) = child.metadata() {
                dir_size = dir_size.saturating_add(meta.len());
            }
        }
        total_size = total_size.saturating_add(dir_size);
        let modified = dir_metadata
            .modified()
            .unwrap_or(std::time::SystemTime::UNIX_EPOCH);
        dirs.push(CacheEntry {
            path: entry_path,
            size: dir_size,
            modified,
        });
    }
    if dirs.len() <= MAX_PREVIEW_CACHE_ENTRIES && total_size <= MAX_PREVIEW_CACHE_BYTES {
        return;
    }
    dirs.sort_by_key(|entry| entry.modified);
    let mut remaining_count = dirs.len();
    for dir in dirs {
        if remaining_count <= MAX_PREVIEW_CACHE_ENTRIES && total_size <= MAX_PREVIEW_CACHE_BYTES {
            break;
        }
        if fs::remove_dir_all(&dir.path).is_ok() {
            remaining_count = remaining_count.saturating_sub(1);
            total_size = total_size.saturating_sub(dir.size);
        }
    }
}

fn create_unique_preview_dir(root: &Path) -> Result<PathBuf, String> {
    let pid = std::process::id();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    for _ in 0..16 {
        let counter = PREVIEW_STAGING_COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = root.join(format!("preview-{pid}-{nanos}-{counter}"));
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => {
                return Err(format!("Could not create preview cache folder: {error}"))
            }
        }
    }
    Err("Could not allocate a unique preview cache folder.".to_string())
}

/// Stages a private snapshot of a preview source into the per-request cache
/// directory. The asset-protocol scope grants only this staged path, so a
/// preview never authorizes the user's original file path.
fn stage_preview_file(source: &Path, extension: &str, max_bytes: u64) -> Result<PathBuf, String> {
    let metadata = fs::symlink_metadata(source)
        .map_err(|error| format!("Cannot inspect preview file: {error}"))?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err("Only regular files can be previewed.".to_string());
    }
    if metadata.len() > max_bytes {
        return Err("The file is too large to preview.".to_string());
    }
    let mut reader = fs::File::open(source)
        .map_err(|error| format!("Cannot open preview file: {error}"))?;
    let opened_metadata = reader
        .metadata()
        .map_err(|error| format!("Cannot inspect preview file: {error}"))?;
    if !opened_metadata.is_file() {
        return Err("Only regular files can be previewed.".to_string());
    }
    if opened_metadata.len() > max_bytes {
        return Err("The file is too large to preview.".to_string());
    }
    let cache_root = preview_staging_root();
    fs::create_dir_all(&cache_root)
        .map_err(|error| format!("Could not create preview cache: {error}"))?;
    prune_preview_staging_cache(&cache_root);
    let entry_dir = create_unique_preview_dir(&cache_root)?;
    let staged_path = entry_dir.join(format!("preview.{extension}"));
    let result = (|| -> Result<(), String> {
        // Always copy from the already-opened handle: a hard link would share the
        // original file's data and could race with a path replacement after the
        // size check above.
        let mut output = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&staged_path)
            .map_err(|error| format!("Could not create preview copy: {error}"))?;
        let mut limited = (&mut reader).take(max_bytes.saturating_add(1));
        let copied = io::copy(&mut limited, &mut output)
            .map_err(|error| format!("Could not copy preview file: {error}"))?;
        if copied > max_bytes {
            return Err("The file is too large to preview.".to_string());
        }
        output.sync_data().ok();
        Ok(())
    })();
    if let Err(error) = result {
        let _ = fs::remove_file(&staged_path);
        let _ = fs::remove_dir(&entry_dir);
        return Err(error);
    }
    Ok(staged_path)
}

fn resolve_preview_cache_path(path: &Path) -> Option<PathBuf> {
    let cache_root = preview_staging_root().canonicalize().ok()?;
    let resolved = match path.canonicalize() {
        Ok(resolved) => resolved,
        Err(_) => {
            let parent = path.parent()?.canonicalize().ok()?;
            let name = path.file_name()?;
            parent.join(name)
        }
    };
    if !resolved.starts_with(&cache_root) {
        return None;
    }
    let relative = resolved.strip_prefix(&cache_root).ok()?;
    let mut components = relative.components();
    let std::path::Component::Normal(_entry_dir) = components.next()? else {
        return None;
    };
    let std::path::Component::Normal(_file_name) = components.next()? else {
        return None;
    };
    if components.next().is_some() {
        return None;
    }
    Some(resolved)
}

#[tauri::command]
async fn release_preview_file(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let requested = Path::new(&path);
    if !requested.is_absolute() {
        return Err("Preview release requires an absolute path.".to_string());
    }
    let Some(resolved) = resolve_preview_cache_path(requested) else {
        return Err("The preview path is outside the preview cache.".to_string());
    };
    app.asset_protocol_scope()
        .forbid_file(&resolved)
        .map_err(|error| format!("Could not revoke preview file access: {error}"))?;
    let _ = fs::remove_file(&resolved);
    if let Some(parent) = resolved.parent() {
        let _ = fs::remove_dir(parent);
    }
    Ok(())
}

fn authorize_staged_preview_file(
    app: &tauri::AppHandle,
    staged: &Path,
    kind: &str,
) -> Result<String, String> {
    let resolved = staged
        .canonicalize()
        .map_err(|error| format!("Could not resolve {kind} preview file: {error}"))?;
    if let Err(error) = app.asset_protocol_scope().allow_file(&resolved) {
        let _ = fs::remove_file(&resolved);
        if let Some(parent) = resolved.parent() {
            let _ = fs::remove_dir(parent);
        }
        return Err(format!("Could not authorize {kind} preview file: {error}"));
    }
    Ok(resolved.to_string_lossy().into_owned())
}

#[tauri::command]
async fn prepare_pdf_preview(app: tauri::AppHandle, path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let source = Path::new(&path);
        if source
            .extension()
            .and_then(|value| value.to_str())
            .map_or(true, |extension| !extension.eq_ignore_ascii_case("pdf"))
        {
            return Err("Only PDF files can be previewed here.".to_string());
        }
        let staged = if windows_portable_devices::is_portable_path(&path) {
            let portable_staged = windows_portable_devices::stage_portable_file_to_temp(
                &path,
                Some(MAX_PDF_PREVIEW_BYTES),
            )?;
            stage_preview_file(&portable_staged, "pdf", MAX_PDF_PREVIEW_BYTES)?
        } else {
            if !source.is_absolute() {
                return Err("Only fully qualified PDF paths can be previewed.".to_string());
            }
            let metadata = fs::symlink_metadata(source)
                .map_err(|error| format!("Cannot inspect PDF preview file: {error}"))?;
            if metadata.file_type().is_symlink() || !metadata.is_file() {
                return Err("Only regular PDF files can be previewed.".to_string());
            }
            if metadata.len() > MAX_PDF_PREVIEW_BYTES {
                return Err("The PDF is too large to preview.".to_string());
            }
            stage_preview_file(source, "pdf", MAX_PDF_PREVIEW_BYTES)?
        };
        authorize_staged_preview_file(&app, &staged, "PDF")
    })
    .await
    .map_err(|error| format!("PDF preview worker failed: {error}"))?
}
/// Raster formats the `image` crate can decode with the features enabled in Cargo.toml.
/// Keep in step with that feature list and with `detectFileType` in `src/utils/fileSystem.ts`.
///
/// `avif`, `heic` and `heif` are deliberately absent: the crate can only read AVIF through
/// `avif-native`, which needs a vendored dav1d build, and it cannot read HEIF at all. They are
/// still classified as images on the frontend, so the preview area says the format is
/// unsupported instead of silently showing the wrong thing. The way to cover them is a
/// Windows shell thumbnail fallback (`IShellItemImageFactory`), which would also pick up any
/// other format the OS has a thumbnail provider for.
const RASTER_IMAGE_EXTENSIONS: &[&str] = &[
    "apng", "bmp", "cur", "gif", "ico", "jfif", "jpe", "jpeg", "jpg", "png", "tif", "tiff", "webp",
];

/// SVG is not raster, so it is handed to the webview untouched; everything else is decoded.
const MAX_SVG_PREVIEW_BYTES: u64 = 512 * 1024;
const MAX_IMAGE_PREVIEW_BYTES: u64 = 64 * 1024 * 1024;
const THUMBNAIL_MAX_WIDTH: u32 = 256;
const THUMBNAIL_MAX_HEIGHT: u32 = 176;

/// An SVG is served as a data URL instead of being rasterised: the webview already knows how
/// to draw it, and inside an `<img>` it runs in secure static mode, so scripts and external
/// references stay disabled. That gives a real vector preview with no rasteriser dependency.
fn svg_thumbnail_data_url(file_path: &Path) -> Option<String> {
    let metadata = fs::metadata(file_path).ok()?;
    if metadata.len() == 0 || metadata.len() > MAX_SVG_PREVIEW_BYTES {
        return None;
    }
    let bytes = fs::read(file_path).ok()?;
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_ascii_lowercase();
    if !head.contains("<svg") {
        return None;
    }
    Some(format!(
        "data:image/svg+xml;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(&bytes)
    ))
}

#[tauri::command]
async fn prepare_media_preview(app: tauri::AppHandle, path: String) -> Result<String, String> {
    /// Audio/video containers the webview or the installed codecs can usually play.
    const MEDIA_PREVIEW_EXTENSIONS: &[&str] = &[
        "mp3", "wav", "flac", "ogg", "aac", "m4a", "opus", "wma", "aif", "aiff", "alac", "ape",
        "mp4", "mkv", "mov", "avi", "webm", "wmv", "mpeg", "mpg", "m4v", "flv", "3gp", "ogv",
    ];
    tauri::async_runtime::spawn_blocking(move || {
        let source = Path::new(&path);
        let extension = source
            .extension()
            .and_then(|value| value.to_str())
            .filter(|extension| {
                MEDIA_PREVIEW_EXTENSIONS
                    .iter()
                    .any(|allowed| extension.eq_ignore_ascii_case(allowed))
            })
            .ok_or_else(|| "Only audio and video files can be previewed here.".to_string())?
            .to_ascii_lowercase();
        let staged = if windows_portable_devices::is_portable_path(&path) {
            let portable_staged = windows_portable_devices::stage_portable_file_to_temp(
                &path,
                Some(PORTABLE_MEDIA_PREVIEW_BYTES),
            )?;
            stage_preview_file(&portable_staged, &extension, PORTABLE_MEDIA_PREVIEW_BYTES)?
        } else {
            if !source.is_absolute() {
                return Err("Only fully qualified media paths can be previewed.".to_string());
            }
            let metadata = fs::symlink_metadata(source)
                .map_err(|error| format!("Cannot inspect media preview file: {error}"))?;
            if metadata.file_type().is_symlink() || !metadata.is_file() {
                return Err("Only regular media files can be previewed.".to_string());
            }
            if metadata.len() > MAX_MEDIA_PREVIEW_BYTES {
                return Err("The file is too large to preview.".to_string());
            }
            stage_preview_file(source, &extension, MAX_MEDIA_PREVIEW_BYTES)?
        };
        authorize_staged_preview_file(&app, &staged, "media")
    })
    .await
    .map_err(|error| format!("Media preview worker failed: {error}"))?
}

#[tauri::command]
async fn image_thumbnail(path: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file_path = Path::new(&path);
        let extension = file_path
            .extension()?
            .to_string_lossy()
            .to_ascii_lowercase();

        if windows_portable_devices::is_portable_path(&path) {
            if extension == "svg" {
                let bytes = windows_portable_devices::read_portable_file_bytes(
                    &path,
                    MAX_SVG_PREVIEW_BYTES,
                )
                .ok()?;
                if bytes.is_empty() {
                    return None;
                }
                let head =
                    String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_ascii_lowercase();
                if !head.contains("<svg") {
                    return None;
                }
                return Some(format!(
                    "data:image/svg+xml;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(&bytes)
                ));
            }
            if !RASTER_IMAGE_EXTENSIONS.contains(&extension.as_str()) {
                return None;
            }
            if let Some(thumb) = windows_portable_devices::get_portable_thumbnail(&path, 256) {
                return Some(thumb);
            }
            let bytes =
                windows_portable_devices::read_portable_file_bytes(&path, MAX_IMAGE_PREVIEW_BYTES)
                    .ok()?;
            let mut reader = image::ImageReader::new(Cursor::new(bytes))
                .with_guessed_format()
                .ok()?;
            if extension == "cur" {
                reader.set_format(image::ImageFormat::Ico);
            }
            let mut limits = image::Limits::default();
            limits.max_image_width = Some(12_000);
            limits.max_image_height = Some(12_000);
            limits.max_alloc = Some(64 * 1024 * 1024);
            reader.limits(limits);
            let decoded = reader.decode().ok()?;
            let thumbnail = if decoded.width() > THUMBNAIL_MAX_WIDTH
                || decoded.height() > THUMBNAIL_MAX_HEIGHT
            {
                decoded.thumbnail(THUMBNAIL_MAX_WIDTH, THUMBNAIL_MAX_HEIGHT)
            } else {
                decoded
            };
            let mut png = Cursor::new(Vec::new());
            thumbnail.write_to(&mut png, image::ImageFormat::Png).ok()?;
            return Some(format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(png.into_inner())
            ));
        }

        if extension == "svg" {
            return svg_thumbnail_data_url(file_path);
        }
        if !RASTER_IMAGE_EXTENSIONS.contains(&extension.as_str()) {
            return None;
        }
        if fs::metadata(file_path).ok()?.len() > MAX_IMAGE_PREVIEW_BYTES {
            return None;
        }

        let mut reader = image::ImageReader::open(file_path)
            .ok()?
            .with_guessed_format()
            .ok()?;
        // Cursor files reuse the ICO container but carry their own magic bytes, which the
        // format guesser does not know; the extension is the only reliable hint.
        if extension == "cur" {
            reader.set_format(image::ImageFormat::Ico);
        }
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(12_000);
        limits.max_image_height = Some(12_000);
        limits.max_alloc = Some(64 * 1024 * 1024);
        reader.limits(limits);

        let decoded = reader.decode().ok()?;
        // Never upscale. An ICO usually only carries 16-48px entries, and blowing those up
        // with the nearest-neighbour resampler turns them into mush; the browser scales the
        // real pixels far more gently when it draws them.
        let thumbnail = if decoded.width() > THUMBNAIL_MAX_WIDTH
            || decoded.height() > THUMBNAIL_MAX_HEIGHT
        {
            decoded.thumbnail(THUMBNAIL_MAX_WIDTH, THUMBNAIL_MAX_HEIGHT)
        } else {
            decoded
        };
        let mut png = Cursor::new(Vec::new());
        thumbnail.write_to(&mut png, image::ImageFormat::Png).ok()?;
        Some(format!(
            "data:image/png;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(png.into_inner())
        ))
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
async fn get_file_icons(
    items: Vec<NativeFileIconRequest>,
    size: windows_file_icons::ShellIconSize,
) -> Result<Vec<NativeFileIconGroup>, String> {
    const MAX_ICON_BATCH_SIZE: usize = 48;
    if items.len() > MAX_ICON_BATCH_SIZE {
        return Err("Too many file icons were requested at once.".to_string());
    }

    tauri::async_runtime::spawn_blocking(move || {
        let Some(_shell_apartment) = windows_file_icons::ShellApartment::initialize() else {
            return Ok(Vec::new());
        };
        let mut grouped_icons: HashMap<String, Vec<String>> = HashMap::new();
        for item in items {
            if item.path.len() > 32_767 || item.id.len() > 32_767 {
                continue;
            }
            if let Some(data_url) = windows_file_icons::get_associated_file_icon(&item.path, size) {
                grouped_icons.entry(data_url).or_default().push(item.id);
            }
        }
        Ok(grouped_icons
            .into_iter()
            .map(|(data_url, item_ids)| NativeFileIconGroup { item_ids, data_url })
            .collect())
    })
    .await
    .map_err(|error| format!("File icon worker failed: {error}"))?
}

#[tauri::command]
async fn get_thumbnails(
    items: Vec<NativeFileIconRequest>,
    size: u32,
) -> Result<Vec<NativeFileIconGroup>, String> {
    const MAX_THUMBNAIL_BATCH_SIZE: usize = 48;
    if items.len() > MAX_THUMBNAIL_BATCH_SIZE {
        return Err("Too many thumbnails were requested at once.".to_string());
    }
    // Matched to the preview cell the frontend draws today; larger views ask for a larger square.
    let size = size.clamp(32, 512);

    tauri::async_runtime::spawn_blocking(move || {
        // Fresh files have no entry in Windows' thumbnail cache, so each lookup may mean a
        // real frame extraction; eight workers at a time keep a never-seen folder from
        // crawling through 48 decodes one by one. Every worker initializes its own COM
        // apartment on its own thread.
        const PARALLEL_THUMBNAIL_WORKERS: usize = 8;
        let valid: Vec<&NativeFileIconRequest> = items
            .iter()
            .filter(|item| item.path.len() <= 32_767 && item.id.len() <= 32_767)
            .collect();
        let (portable_items, local_items): (Vec<&NativeFileIconRequest>, Vec<&NativeFileIconRequest>) =
            valid
                .into_iter()
                .partition(|item| windows_portable_devices::is_portable_path(&item.path));
        let mut groups: Vec<NativeFileIconGroup> = Vec::new();
        for chunk in local_items.chunks(PARALLEL_THUMBNAIL_WORKERS) {
            let results: Vec<Option<String>> = std::thread::scope(|scope| {
                chunk
                    .iter()
                    .map(|item| {
                        scope.spawn(move || {
                            let _shell_apartment = windows_file_icons::ShellApartment::initialize_background();
                            windows_thumbnails::get_shell_thumbnail(&item.path, size)
                        })
                    })
                    .collect::<Vec<_>>()
                    .into_iter()
                    .map(|handle| handle.join().unwrap_or(None))
                    .collect()
            });
            for (thumbnail, item) in results.into_iter().zip(chunk) {
                if let Some(data_url) = thumbnail {
                    groups.push(NativeFileIconGroup { item_ids: vec![item.id.clone()], data_url });
                }
            }
        }
        // Portable devices share one USB MTP transport, so fetch thumbnails sequentially.
        for item in portable_items {
            if let Some(data_url) = windows_portable_devices::get_portable_thumbnail(&item.path, size) {
                groups.push(NativeFileIconGroup {
                    item_ids: vec![item.id.clone()],
                    data_url,
                });
            }
        }
        Ok(groups)
    })
    .await
    .map_err(|error| format!("Thumbnail worker failed: {error}"))?
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct StoredWindowState {
    monitor_name: Option<String>,
    monitor_x: i32,
    monitor_y: i32,
    monitor_width: u32,
    monitor_height: u32,
    width: u32,
    height: u32,
    #[serde(default)]
    maximized: bool,
    /* Display scale the size was measured under. `width` and `height` are
       physical pixels, so a file copied between a 100% and a 150% display
       looks wrong until it is divided by this. Files written before the
       field existed assume 1.0, which is how they were read anyway. */
    #[serde(default = "default_scale_factor")]
    scale_factor: f64,
}

fn default_scale_factor() -> f64 {
    1.0
}

const DEFAULT_WINDOW_WIDTH_LOGICAL: f64 = 1200.0;
const DEFAULT_WINDOW_HEIGHT_LOGICAL: f64 = 760.0;
const MIN_WINDOW_WIDTH_LOGICAL: f64 = 500.0;
const MIN_WINDOW_HEIGHT_LOGICAL: f64 = 480.0;
const DEFAULT_WINDOW_WORK_AREA_RATIO: f64 = 0.85;

/// Where a restored window lands on its monitor.
#[derive(Debug, PartialEq)]
struct WindowPlacement {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    /// The saved size did not fit the monitor, so it was replaced by the default.
    oversized: bool,
}

/// Decides the rectangle a restored window uses.
///
/// The saved coordinates are deliberately ignored: a state file written on a
/// monitor that has since been unplugged, resized or moved would otherwise
/// place the window where the user cannot reach it. Only the saved size
/// survives, and even that is discarded when it no longer fits the monitor.
/// The result is always inside the monitor's work area, so restoring can never
/// hide the window.
///
/// `saved_scale` is the display scale the saved size was measured under. A
/// size carried from a 100% display to a 150% one would cover half again as
/// much, so it is converted through logical units to keep the window looking
/// the same size. A missing or nonsense saved scale means "same as now".
fn plan_window_placement(
    saved_width: u32,
    saved_height: u32,
    saved_scale: f64,
    work_x: i32,
    work_y: i32,
    work_width: u32,
    work_height: u32,
    monitor_width: u32,
    monitor_height: u32,
    scale: f64,
    frame_width: u32,
    frame_height: u32,
) -> WindowPlacement {
    if work_width == 0 || work_height == 0 {
        // A degenerate work area cannot be reasoned about; the caller leaves
        // the window untouched in that case.
        return WindowPlacement { x: work_x, y: work_y, width: 0, height: 0, oversized: false };
    }

    // Convert the saved physical size into the current display's pixels. Both
    // sides must be sane: a zero or NaN scale would produce a zero-size window.
    let same_scale = !saved_scale.is_finite()
        || saved_scale <= 0.0
        || scale <= 0.0
        || (saved_scale - scale).abs() < f64::EPSILON;
    let effective_saved_scale = if same_scale { scale } else { saved_scale };
    let scaled_saved_width = if same_scale {
        saved_width
    } else {
        ((saved_width as f64 / effective_saved_scale) * scale).round() as u32
    };
    let scaled_saved_height = if same_scale {
        saved_height
    } else {
        ((saved_height as f64 / effective_saved_scale) * scale).round() as u32
    };

    let default_width = ((DEFAULT_WINDOW_WIDTH_LOGICAL * scale).round() as u32)
        .saturating_add(frame_width)
        .min(((work_width as f64) * DEFAULT_WINDOW_WORK_AREA_RATIO).round() as u32)
        .min(work_width);
    let default_height = ((DEFAULT_WINDOW_HEIGHT_LOGICAL * scale).round() as u32)
        .saturating_add(frame_height)
        .min(((work_height as f64) * DEFAULT_WINDOW_WORK_AREA_RATIO).round() as u32)
        .min(work_height);
    let oversized =
        scaled_saved_width > monitor_width || scaled_saved_height > monitor_height;
    let requested_width = if oversized { default_width } else { scaled_saved_width };
    let requested_height = if oversized { default_height } else { scaled_saved_height };
    let minimum_width = (((MIN_WINDOW_WIDTH_LOGICAL * scale).round() as u32)
        .saturating_add(frame_width))
    .min(work_width)
    .max(1);
    let minimum_height = (((MIN_WINDOW_HEIGHT_LOGICAL * scale).round() as u32)
        .saturating_add(frame_height))
    .min(work_height)
    .max(1);
    let width = requested_width.clamp(minimum_width, work_width);
    let height = requested_height.clamp(minimum_height, work_height);

    // Center within the work area. The saved coordinates are not used on
    // purpose: they are the part that goes stale across monitor changes.
    let x = work_x.saturating_add(work_width.saturating_sub(width) as i32 / 2);
    let y = work_y.saturating_add(work_height.saturating_sub(height) as i32 / 2);
    WindowPlacement { x, y, width, height, oversized }
}

/// The state written back after a restore, with the chosen monitor and the
/// final size in it.
///
/// Restoring rewrites the file so the next launch starts from what was really
/// applied, not from the stale values that were just corrected. The monitor is
/// refreshed because the window may now live on a different display, and a
/// restored size that replaced an oversized one is remembered as maximized so
/// Windows does not reuse the old rectangle.
fn normalize_restored_state(
    state: StoredWindowState,
    monitor_name: Option<String>,
    monitor_x: i32,
    monitor_y: i32,
    monitor_width: u32,
    monitor_height: u32,
    width: u32,
    height: u32,
    scale_factor: f64,
    oversized: bool,
) -> StoredWindowState {
    StoredWindowState {
        monitor_name,
        monitor_x,
        monitor_y,
        monitor_width,
        monitor_height,
        width,
        height,
        maximized: state.maximized || oversized,
        scale_factor,
    }
}

fn window_state_path<R: tauri::Runtime, M: Manager<R>>(app: &M) -> Result<PathBuf, String> {
    app_config_directory(app)
        .map(|directory| directory.join("cyberfiles-window.json"))
}

fn write_window_state(path: &PathBuf, state: &StoredWindowState) -> Result<(), String> {
    let encoded = serde_json::to_vec(state).map_err(|error| error.to_string())?;
    atomic_write_file(path, &encoded)
}

fn load_window_state(path: &Path) -> Option<StoredWindowState> {
    let contents = fs::read(path).ok()?;
    serde_json::from_slice(&contents).ok().or_else(|| {
        preserve_corrupt_file(path, &contents);
        None
    })
}

fn default_window_state(
    monitor: &tauri::Monitor,
    frame_width: u32,
    frame_height: u32,
) -> StoredWindowState {
    let monitor_position = monitor.position();
    let monitor_size = monitor.size();
    let work_area = monitor.work_area();
    let work_size = if work_area.size.width > 0 && work_area.size.height > 0 {
        work_area.size
    } else {
        *monitor_size
    };
    let scale = monitor.scale_factor();
    let max_default_width = ((work_size.width as f64) * DEFAULT_WINDOW_WORK_AREA_RATIO)
        .round()
        .max(1.0) as u32;
    let max_default_height = ((work_size.height as f64) * DEFAULT_WINDOW_WORK_AREA_RATIO)
        .round()
        .max(1.0) as u32;
    let width = ((DEFAULT_WINDOW_WIDTH_LOGICAL * scale).round() as u32)
        .saturating_add(frame_width)
        .min(max_default_width)
        .min(work_size.width);
    let height = ((DEFAULT_WINDOW_HEIGHT_LOGICAL * scale).round() as u32)
        .saturating_add(frame_height)
        .min(max_default_height)
        .min(work_size.height);

    StoredWindowState {
        monitor_name: monitor.name().cloned(),
        monitor_x: monitor_position.x,
        monitor_y: monitor_position.y,
        monitor_width: monitor_size.width,
        monitor_height: monitor_size.height,
        width,
        height,
        maximized: false,
        scale_factor: scale,
    }
}

/// What saving the window state should write.
#[derive(Debug, Clone, Copy)]
struct WindowStateSave {
    width: u32,
    height: u32,
    maximized: bool,
    /// True when the previous file is kept instead of the live window bounds.
    keeps_previous: bool,
}

/// Decides the state written when the window closes or hides.
///
/// A maximized window reports the whole monitor as its outer size, so writing
/// those bounds would make the next unmaximize restore an oversized rectangle.
/// A minimized window reports a parked position for the same reason. In both
/// cases the last normal size is kept and only the monitor it lives on is
/// refreshed. Everything else writes the live bounds.
fn plan_saved_window_state(
    live_width: u32,
    live_height: u32,
    maximized: bool,
    minimized: bool,
    has_previous: bool,
    work_width: u32,
    work_height: u32,
) -> WindowStateSave {
    if has_previous && (maximized || minimized) {
        return WindowStateSave { width: 0, height: 0, maximized, keeps_previous: true };
    }
    if maximized {
        // No previous file to fall back on: record a normal-size rectangle
        // that fits the monitor, so unmaximizing still lands somewhere sane.
        return WindowStateSave {
            width: 1440.min(work_width),
            height: 900.min(work_height),
            maximized: true,
            keeps_previous: false,
        };
    }
    WindowStateSave {
        width: live_width,
        height: live_height,
        maximized: false,
        keeps_previous: false,
    }
}

fn save_window_state(window: &tauri::WebviewWindow, path: &PathBuf) -> Result<(), String> {
    let monitor = window
        .current_monitor()
        .map_err(|error| error.to_string())?
        .or(window
            .primary_monitor()
            .map_err(|error| error.to_string())?);
    let size = window.outer_size().map_err(|error| error.to_string())?;
    let monitor = monitor.ok_or("No monitor is available to save window state")?;
    let monitor_position = monitor.position();
    let monitor_size = monitor.size();
    let maximized = window.is_maximized().map_err(|error| error.to_string())?;
    let minimized = window.is_minimized().map_err(|error| error.to_string())?;
    let previous_state = load_window_state(path);
    let work_size = monitor.work_area().size;
    let save = plan_saved_window_state(
        size.width,
        size.height,
        maximized,
        minimized,
        previous_state.is_some(),
        work_size.width,
        work_size.height,
    );

    if save.keeps_previous {
        let mut state = previous_state.expect("keeps_previous implies a previous state");
        if maximized {
            state.monitor_name = monitor.name().cloned();
            state.monitor_x = monitor_position.x;
            state.monitor_y = monitor_position.y;
            state.monitor_width = monitor_size.width;
            state.monitor_height = monitor_size.height;
            state.scale_factor = monitor.scale_factor();
            state.maximized = true;
        }
        return write_window_state(path, &state);
    }

    let state = StoredWindowState {
        monitor_name: monitor.name().cloned(),
        monitor_x: monitor_position.x,
        monitor_y: monitor_position.y,
        monitor_width: monitor_size.width,
        monitor_height: monitor_size.height,
        width: save.width,
        height: save.height,
        maximized: save.maximized,
        scale_factor: monitor.scale_factor(),
    };
    write_window_state(path, &state)
}

/// The parts of a monitor that choosing one depends on, so the choice can be
/// tested without a window or a display attached.
#[derive(Debug, Clone, PartialEq)]
struct MonitorDescriptor {
    name: Option<String>,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

/// Which monitor a restored window belongs on.
///
/// Matched by name first, because that survives a resolution change. When the
/// saved display is gone, the closest one by position and size wins, which
/// keeps a two-monitor setup feeling the same after one is unplugged. The
/// primary monitor is the fallback when there is no saved state, and the first
/// monitor covers a file whose saved display no longer resembles any of them.
fn choose_monitor_index(
    monitors: &[MonitorDescriptor],
    saved_name: Option<&str>,
    saved_rect: Option<(i32, i32, u32, u32)>,
    primary_index: Option<usize>,
) -> Option<usize> {
    if monitors.is_empty() {
        return None;
    }
    if let Some(name) = saved_name {
        if let Some(index) = monitors
            .iter()
            .position(|monitor| monitor.name.as_deref() == Some(name))
        {
            return Some(index);
        }
    }
    if let Some((saved_x, saved_y, saved_width, saved_height)) = saved_rect {
        let closest = monitors
            .iter()
            .enumerate()
            .min_by_key(|(_, monitor)| {
                i64::from(monitor.x.saturating_sub(saved_x)).abs()
                    + i64::from(monitor.y.saturating_sub(saved_y)).abs()
                    + i64::from(monitor.width.abs_diff(saved_width))
                    + i64::from(monitor.height.abs_diff(saved_height))
            })
            .map(|(index, _)| index);
        if closest.is_some() {
            return closest;
        }
    }
    primary_index.or(Some(0))
}

fn restore_window_state(window: &tauri::WebviewWindow, path: &PathBuf) -> Result<(), String> {
    let mut saved_state = load_window_state(path);
    let monitors = window
        .available_monitors()
        .map_err(|error| error.to_string())?;
    if monitors.is_empty() {
        return Ok(());
    }

    let primary_index = window.primary_monitor().ok().flatten().and_then(|primary| {
        monitors
            .iter()
            .position(|monitor| monitor.name() == primary.name())
    });
    let descriptors: Vec<MonitorDescriptor> = monitors
        .iter()
        .map(|monitor| {
            let position = monitor.position();
            let size = monitor.size();
            MonitorDescriptor {
                name: monitor.name().cloned(),
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect();
    let chosen = choose_monitor_index(
        &descriptors,
        saved_state.as_ref().and_then(|state| state.monitor_name.as_deref()),
        saved_state.as_ref().map(|state| {
            (state.monitor_x, state.monitor_y, state.monitor_width, state.monitor_height)
        }),
        primary_index,
    )
    .ok_or("No monitor is available to restore window state")?;
    let monitor = monitors
        .get(chosen)
        .cloned()
        .ok_or("The chosen monitor is no longer available")?;

    let work_area = monitor.work_area();
    let work_position = work_area.position;
    let work_size = work_area.size;
    if work_size.width == 0 || work_size.height == 0 {
        return Ok(());
    }
    let monitor_size = monitor.size();

    // Stored bounds and monitor work areas are physical pixels. Tauri's
    // configured minimum size is in logical pixels, so translate it using the
    // destination monitor's DPI and include the non-client frame.
    let current_scale = window.scale_factor().map_err(|error| error.to_string())?;
    let scale_ratio = monitor.scale_factor() / current_scale.max(f64::EPSILON);
    let current_outer_size = window.outer_size().map_err(|error| error.to_string())?;
    let current_inner_size = window.inner_size().map_err(|error| error.to_string())?;
    let frame_width = (current_outer_size
        .width
        .saturating_sub(current_inner_size.width) as f64
        * scale_ratio)
        .round() as u32;
    let frame_height = (current_outer_size
        .height
        .saturating_sub(current_inner_size.height) as f64
        * scale_ratio)
        .round() as u32;

    if saved_state.is_none() {
        saved_state = Some(default_window_state(&monitor, frame_width, frame_height));
    }
    let fallback = default_window_state(&monitor, frame_width, frame_height);
    let decision = decide_restore(
        saved_state,
        fallback,
        monitor.name().cloned(),
        monitor.position().x,
        monitor.position().y,
        monitor_size.width,
        monitor_size.height,
        work_position.x,
        work_position.y,
        work_size.width,
        work_size.height,
        monitor.scale_factor(),
        frame_width,
        frame_height,
    );
    let Some(RestoreDecision { state, x, y, inner_width, inner_height }) = decision else {
        return Ok(());
    };
    write_window_state(path, &state)?;

    window
        .set_size(PhysicalSize::new(inner_width, inner_height))
        .map_err(|error| error.to_string())?;
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|error| error.to_string())?;
    Ok(())
}

/// The result of a restore: what to persist and where to put the window.
#[derive(Debug)]
struct RestoreDecision {
    state: StoredWindowState,
    x: i32,
    y: i32,
    inner_width: u32,
    inner_height: u32,
}

/// Everything a restore decides, computed from plain values so it can be
/// tested without a window, a display or a file.
///
/// A degenerate work area and an unreadable saved size both mean "leave the
/// window alone", reported as `None`.
#[allow(clippy::too_many_arguments)]
fn decide_restore(
    saved: Option<StoredWindowState>,
    fallback: StoredWindowState,
    monitor_name: Option<String>,
    monitor_x: i32,
    monitor_y: i32,
    monitor_width: u32,
    monitor_height: u32,
    work_x: i32,
    work_y: i32,
    work_width: u32,
    work_height: u32,
    scale: f64,
    frame_width: u32,
    frame_height: u32,
) -> Option<RestoreDecision> {
    let state = saved.unwrap_or(fallback);
    let placement = plan_window_placement(
        state.width,
        state.height,
        state.scale_factor,
        work_x,
        work_y,
        work_width,
        work_height,
        monitor_width,
        monitor_height,
        scale,
        frame_width,
        frame_height,
    );
    if placement.width == 0 || placement.height == 0 {
        return None;
    }
    let WindowPlacement { x, y, width, height, oversized } = placement;

    // Normalize saved bounds even when launching maximized. Older state files
    // could retain an oversized restore rectangle, which Windows would reuse
    // when the user unmaximized the window.
    let normalized = normalize_restored_state(
        state,
        monitor_name,
        monitor_x,
        monitor_y,
        monitor_width,
        monitor_height,
        width,
        height,
        scale,
        oversized,
    );

    // set_size changes the client area, while stored bounds describe the full
    // decorated window. Convert the desired outer size to its client size.
    Some(RestoreDecision {
        state: normalized,
        x,
        y,
        inner_width: width.saturating_sub(frame_width).max(1),
        inner_height: height.saturating_sub(frame_height).max(1),
    })
}

fn clamp_tray_tooltip(text: String) -> String {
    if text.chars().count() > 63 {
        format!("{}…", text.chars().take(62).collect::<String>())
    } else {
        text
    }
}

fn format_tray_tooltip(shortcut: Option<&str>) -> String {
    let clean = shortcut.unwrap_or("").trim();
    let text = if clean.is_empty() {
        "CyberFiles".to_string()
    } else {
        format!("CyberFiles · {clean}")
    };
    clamp_tray_tooltip(text)
}

#[cfg(target_os = "windows")]
fn re_register_windows_tray_icon_window() {
    use windows_sys::Win32::{
        System::Threading::GetCurrentProcessId,
        UI::WindowsAndMessaging::{
            FindWindowExW, GetWindowThreadProcessId, RegisterWindowMessageW, SendMessageW,
        },
    };

    let class_name: Vec<u16> = "tray_icon_app".encode_utf16().chain(Some(0)).collect();
    let msg_name: Vec<u16> = "TaskbarCreated".encode_utf16().chain(Some(0)).collect();
    let taskbar_created_msg = unsafe { RegisterWindowMessageW(msg_name.as_ptr()) };
    if taskbar_created_msg == 0 {
        return;
    }

    let current_pid = unsafe { GetCurrentProcessId() };
    let mut hwnd = std::ptr::null_mut();
    loop {
        hwnd = unsafe {
            FindWindowExW(
                std::ptr::null_mut(),
                hwnd,
                class_name.as_ptr(),
                std::ptr::null(),
            )
        };
        if hwnd.is_null() {
            break;
        }
        let mut window_pid = 0u32;
        unsafe {
            GetWindowThreadProcessId(hwnd, &mut window_pid);
        }
        if window_pid == current_pid {
            unsafe {
                SendMessageW(hwnd, taskbar_created_msg, 0, 0);
            }
        }
    }
}

/// Verifies that the tray icon is registered with the OS notification area and
/// visible. When Windows boots and launches CyberFiles via `--startup`, Explorer
/// can time out `Shell_NotifyIconW(NIM_ADD)` after `TaskbarCreated` has already
/// been broadcast; `tray-icon` ignores that initial failure and never retries on
/// its own. Probing `set_tooltip` (`NIM_MODIFY`) detects an unregistered icon and
/// triggers the tray window's `TaskbarCreated` handler to re-add it.
fn ensure_tray_icon_registered(app: &tauri::AppHandle) -> bool {
    let Some(state) = app.try_state::<TrayMenuState>() else {
        return false;
    };
    let tooltip = state
        .shortcut_hint
        .lock()
        .ok()
        .map(|hint| format_tray_tooltip(hint.as_deref()))
        .unwrap_or_else(|| "CyberFiles".to_string());
    let Some(tray) = state.tray.lock().ok().and_then(|guard| guard.clone()) else {
        return false;
    };

    let _ = tray.set_visible(true);
    if tray.set_tooltip(Some(tooltip.clone())).is_ok() {
        return true;
    }

    #[cfg(target_os = "windows")]
    {
        re_register_windows_tray_icon_window();
        let _ = tray.set_visible(true);
        if tray.set_tooltip(Some(tooltip)).is_ok() {
            return true;
        }
    }

    false
}

#[cfg(target_os = "windows")]
fn schedule_tray_icon_registration_retries(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        for delay_ms in [500u64, 1500, 3000, 6000, 12000, 25000] {
            std::thread::sleep(std::time::Duration::from_millis(delay_ms));
            if ensure_tray_icon_registered(&app) {
                break;
            }
        }
    });
}

fn update_tray_hotkey_hint(app: &tauri::AppHandle, shortcut: Option<&str>) -> Result<(), String> {
    let Some(state) = app.try_state::<TrayMenuState>() else {
        return Ok(());
    };
    *state
        .shortcut_hint
        .lock()
        .map_err(|error| error.to_string())? = shortcut.map(str::to_string);

    let _ = ensure_tray_icon_registered(app);
    Ok(())
}

fn toggle_main_window(app: &tauri::AppHandle) {
    let _ = ensure_tray_icon_registered(app);
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false) {
        if let Ok(path) = window_state_path(app) {
            let _ = save_window_state(&window, &path);
        }
        let _ = window.hide();
    } else {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// The language the operating system is set to, resolved against the shipped
/// registry. The frontend asks once, on the first run, when no language has
/// been chosen yet. A locale the app does not ship resolves to the default.
#[tauri::command]
fn detect_system_language() -> String {
    let locale = sys_locale::get_locale().unwrap_or_default();
    languages::resolve_locale(&locale).to_string()
}

#[tauri::command]
fn set_tray_language(language: String, app: tauri::AppHandle) -> Result<(), String> {
    if let Some(state) = app.try_state::<TrayMenuState>() {
        let resolved = languages::resolve_locale(&language).to_string();
        *state.language.lock().map_err(|error| error.to_string())? = resolved;
    }
    Ok(())
}

// ── Custom tray menu window ────────────────────────────────────────────
// The menu is its own transparent window so it can carry the CyberGems suite
// look instead of the plain native popup.

const TRAY_MENU_EST_WIDTH: f64 = 292.0;
const TRAY_MENU_EST_HEIGHT: f64 = 284.0;
/// Logical width of the side-by-side flyout slot plus the gap between cards (360 + 4).
const TRAY_MENU_FLYOUT_EXTRA_WIDTH: f64 = 364.0;
const TRAY_MENU_CANVAS_EST_HEIGHT: f64 = 424.0;
/// Transparent padding around the card, reserved for its drop shadow.
const TRAY_MENU_SHADOW_PAD: f64 = 12.0;
static TRAY_MENU_PENDING_SHOW: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn monitor_contains(monitor: &tauri::Monitor, x: i32, y: i32) -> bool {
    let position = monitor.position();
    let size = monitor.size();
    x >= position.x
        && x < position.x + size.width as i32
        && y >= position.y
        && y < position.y + size.height as i32
}

#[cfg(target_os = "windows")]
fn tray_monitor_work_area_and_scale(anchor_x: i32, anchor_y: i32) -> Option<(i32, i32, i32, i32, f64)> {
    use windows::Win32::Foundation::POINT;
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };

    #[link(name = "shcore")]
    extern "system" {
        fn GetDpiForMonitor(
            hmonitor: HMONITOR,
            dpi_type: i32,
            dpi_x: *mut u32,
            dpi_y: *mut u32,
        ) -> i32;
    }

    let monitor = unsafe {
        MonitorFromPoint(
            POINT {
                x: anchor_x,
                y: anchor_y,
            },
            MONITOR_DEFAULTTONEAREST,
        )
    };
    if monitor.is_invalid() {
        return None;
    }
    let mut info = MONITORINFO {
        cbSize: std::mem::size_of::<MONITORINFO>() as u32,
        ..Default::default()
    };
    if !unsafe { GetMonitorInfoW(monitor, &mut info) }.as_bool() {
        return None;
    }
    let mut dpi_x: u32 = 0;
    let mut dpi_y: u32 = 0;
    let hr = unsafe { GetDpiForMonitor(monitor, 0, &mut dpi_x, &mut dpi_y) };
    let scale = if hr == 0 && dpi_x > 0 {
        dpi_x as f64 / 96.0
    } else {
        0.0
    };
    Some((
        info.rcWork.left,
        info.rcWork.top,
        info.rcWork.right,
        info.rcWork.bottom,
        scale,
    ))
}

#[cfg(target_os = "windows")]
fn disable_tray_window_transitions(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmSetWindowAttribute(
            hwnd: *mut std::ffi::c_void,
            dw_attribute: u32,
            pv_attribute: *const std::ffi::c_void,
            cb_attribute: u32,
        ) -> i32;
    }
    const DWMWA_TRANSITIONS_FORCEDISABLED: u32 = 3;
    let disabled: i32 = 1;
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd.0,
            DWMWA_TRANSITIONS_FORCEDISABLED,
            &disabled as *const i32 as *const std::ffi::c_void,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

#[cfg(target_os = "windows")]
fn set_tray_window_rect_atomic(
    window: &tauri::WebviewWindow,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
) -> bool {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOP, SWP_NOACTIVATE, SWP_NOZORDER,
    };

    let Ok(hwnd) = window.hwnd() else {
        return false;
    };
    let _ = unsafe {
        SetWindowPos(
            HWND(hwnd.0),
            Some(HWND_TOP),
            x,
            y,
            w as i32,
            h as i32,
            SWP_NOZORDER | SWP_NOACTIVATE,
        )
    };
    true
}

fn apply_tray_window_rect(window: &tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) {
    #[cfg(target_os = "windows")]
    if set_tray_window_rect_atomic(window, x, y, w, h) {
        let pos_mismatch = window
            .outer_position()
            .map(|p| p.x != x || p.y != y)
            .unwrap_or(true);
        let size_mismatch = window
            .outer_size()
            .map(|s| s.width != w || s.height != h)
            .unwrap_or(true);
        if pos_mismatch || size_mismatch {
            let _ = set_tray_window_rect_atomic(window, x, y, w, h);
        }
        return;
    }
    let _ = window.set_size(PhysicalSize::new(w, h));
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

fn tray_menu_monitor_bounds(
    window: &tauri::WebviewWindow,
    anchor_x: i32,
    anchor_y: i32,
) -> (f64, (i32, i32, i32, i32)) {
    let monitor = window
        .available_monitors()
        .unwrap_or_default()
        .into_iter()
        .find(|monitor| monitor_contains(monitor, anchor_x, anchor_y))
        .or_else(|| window.primary_monitor().ok().flatten())
        .or_else(|| window.current_monitor().ok().flatten());

    #[cfg(target_os = "windows")]
    if let Some((min_x, min_y, max_x, max_y, dpi_scale)) =
        tray_monitor_work_area_and_scale(anchor_x, anchor_y)
    {
        let scale = if dpi_scale > 0.0 {
            dpi_scale
        } else {
            monitor
                .as_ref()
                .map(|m| m.scale_factor())
                .unwrap_or_else(|| window.scale_factor().unwrap_or(1.0))
        };
        return (scale, (min_x, min_y, max_x, max_y));
    }

    if let Some(monitor) = monitor {
        let position = monitor.position();
        let size = monitor.size();
        (
            monitor.scale_factor(),
            (
                position.x,
                position.y,
                position.x + size.width as i32,
                position.y + size.height as i32,
            ),
        )
    } else {
        (window.scale_factor().unwrap_or(1.0), (0, 0, 1920, 1080))
    }
}

/// Physical placement math, split from the window so the rounding at fractional
/// display scaling can be unit tested. `bounds` is (min_x, min_y, max_x, max_y).
fn tray_menu_bounds(
    scale: f64,
    bounds: (i32, i32, i32, i32),
    anchor_x: i32,
    anchor_y: i32,
    logical_w: f64,
    logical_h: f64,
) -> (i32, i32, u32, u32) {
    let width_px = (logical_w * scale).round() as i32;
    let height_px = (logical_h * scale).round() as i32;
    let (min_x, min_y, max_x, max_y) = bounds;

    let gap = (4.0 * scale).round() as i32;
    let shadow_pad = (TRAY_MENU_SHADOW_PAD * scale).round() as i32;

    let max_card_h = (max_y - min_y - 2 * gap).max(200);
    let card_w = (width_px - 2 * shadow_pad).max(1);
    let card_h = (height_px - 2 * shadow_pad).min(max_card_h).max(1);

    // A vertical taskbar docked to the left or right edge puts the icon outside
    // the work area; open beside it vertically centered instead of above/below.
    let anchor_in_left_strip = anchor_x < min_x;
    let anchor_in_right_strip = anchor_x >= max_x;
    let (mut card_x, mut card_y);
    if anchor_in_left_strip {
        card_x = anchor_x + gap;
        card_y = anchor_y - card_h / 2;
    } else if anchor_in_right_strip {
        card_x = anchor_x - card_w - gap;
        card_y = anchor_y - card_h / 2;
    } else {
        card_x = anchor_x - card_w / 2;
        if anchor_y < (min_y + max_y) / 2 {
            card_y = anchor_y + gap;
        } else {
            card_y = (anchor_y - card_h - gap).max(min_y);
        }
    }

    card_x = card_x.clamp(min_x, (max_x - card_w).max(min_x));
    card_y = card_y.clamp(min_y, (max_y - card_h).max(min_y));

    (
        card_x - shadow_pad,
        card_y - shadow_pad,
        (card_w + 2 * shadow_pad) as u32,
        (card_h + 2 * shadow_pad) as u32,
    )
}

/// Computes the transparent canvas bounds that keep the main tray card anchored at
/// its exact physical screen position while reserving a side-by-side slot on the
/// left or right for flyout submenus (Help, More from CyberGems).
fn tray_menu_flyout_canvas_bounds(
    scale: f64,
    bounds: (i32, i32, i32, i32),
    anchor_x: i32,
    anchor_y: i32,
    main_logical_w: f64,
    main_logical_h: f64,
    flyout_extra_logical_w: f64,
    canvas_logical_h: f64,
) -> (i32, i32, u32, u32, &'static str, &'static str) {
    let (main_win_x, main_win_y, main_win_w, main_win_h) =
        tray_menu_bounds(scale, bounds, anchor_x, anchor_y, main_logical_w, main_logical_h);
    let (min_x, min_y, max_x, max_y) = bounds;
    let shadow_pad = (TRAY_MENU_SHADOW_PAD * scale).round() as i32;
    let extra_w_px = (flyout_extra_logical_w.max(0.0) * scale).round() as i32;
    let max_canvas_h = (max_y - min_y).max(240);
    let canvas_h_px = (((canvas_logical_h.max(main_logical_h)) * scale).round() as i32)
        .clamp(main_win_h as i32, max_canvas_h.max(main_win_h as i32));

    let main_card_left = main_win_x + shadow_pad;
    let main_card_right = main_win_x + main_win_w as i32 - shadow_pad;
    let space_left = main_card_left - min_x;
    let space_right = max_x - main_card_right;

    let flyout_side = if space_left >= extra_w_px && space_right < extra_w_px {
        "left"
    } else if space_right >= extra_w_px && space_left < extra_w_px {
        "right"
    } else if anchor_x >= (min_x + max_x) / 2 {
        "left"
    } else {
        "right"
    };

    let canvas_x = if flyout_side == "left" {
        main_win_x - extra_w_px
    } else {
        main_win_x
    };

    let vertical_align = if anchor_y < (min_y + max_y) / 2 {
        "top"
    } else {
        "bottom"
    };

    let min_canvas_y = min_y - shadow_pad;
    let max_canvas_y = (max_y + shadow_pad - canvas_h_px).max(min_canvas_y);
    let canvas_y = if vertical_align == "top" {
        main_win_y.clamp(min_canvas_y, max_canvas_y)
    } else {
        (main_win_y + main_win_h as i32 - canvas_h_px).clamp(min_canvas_y, max_canvas_y)
    };

    (
        canvas_x,
        canvas_y,
        (main_win_w as i32 + extra_w_px) as u32,
        canvas_h_px as u32,
        flyout_side,
        vertical_align,
    )
}

fn read_tray_menu_cached_sizes(app: &tauri::AppHandle) -> ((f64, f64), (f64, f64)) {
    let mut main_size = (TRAY_MENU_EST_WIDTH, TRAY_MENU_EST_HEIGHT);
    let mut canvas_size = (TRAY_MENU_FLYOUT_EXTRA_WIDTH, TRAY_MENU_CANVAS_EST_HEIGHT);
    if let Some(sizes_state) = app.try_state::<TrayMenuSizes>() {
        if let Ok(sizes) = sizes_state.0.lock() {
            if let Some(saved_main) = sizes.get("main").copied() {
                main_size = saved_main;
            }
            if let Some(saved_canvas) = sizes.get("canvas").copied() {
                canvas_size = saved_canvas;
            }
        }
    }
    (main_size, canvas_size)
}

fn apply_tray_menu_geometry(app: &tauri::AppHandle) -> (&'static str, &'static str) {
    let Some(window) = app.get_webview_window("tray_menu") else {
        return ("left", "bottom");
    };
    let anchor = app
        .try_state::<TrayMenuAnchor>()
        .and_then(|state| state.0.lock().ok().and_then(|value| *value));
    let Some((anchor_x, anchor_y)) = anchor else {
        return ("left", "bottom");
    };
    let ((main_w, main_h), (flyout_extra_w, canvas_h)) = read_tray_menu_cached_sizes(app);
    let (scale, bounds) = tray_menu_monitor_bounds(&window, anchor_x, anchor_y);
    let (x, y, width_px, height_px, flyout_side, vertical_align) = tray_menu_flyout_canvas_bounds(
        scale,
        bounds,
        anchor_x,
        anchor_y,
        main_w,
        main_h,
        flyout_extra_w,
        canvas_h,
    );
    apply_tray_window_rect(&window, x, y, width_px, height_px);
    (flyout_side, vertical_align)
}

/// Hides the tray menu and tells the page to fall back to the main view while
/// it is invisible, so the next opening always starts from the same state.
fn hide_tray_menu_window(app: &tauri::AppHandle) {
    TRAY_MENU_PENDING_SHOW.store(false, std::sync::atomic::Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("tray_menu") {
        let _ = window.hide();
        let _ = app.emit("tray-menu-hide", ());
    }
}

fn show_tray_menu_at(app: tauri::AppHandle, anchor_x: i32, anchor_y: i32) {
    let Some(window) = app.get_webview_window("tray_menu") else {
        return;
    };
    // A second right click while the menu is open closes it, like a native menu.
    if window.is_visible().unwrap_or(false) {
        hide_tray_menu_window(&app);
        return;
    }
    if let Some(anchor_state) = app.try_state::<TrayMenuAnchor>() {
        if let Ok(mut anchor) = anchor_state.0.lock() {
            *anchor = Some((anchor_x, anchor_y));
        }
    }
    #[cfg(target_os = "windows")]
    disable_tray_window_transitions(&window);
    // Stage the hidden window on the target monitor first so WebView2 adopts its DPI
    // and paints the updated flyout orientation before `tray_menu_ready` reveals it.
    apply_tray_menu_geometry(&app);
    TRAY_MENU_PENDING_SHOW.store(true, std::sync::atomic::Ordering::SeqCst);
    let _ = app.emit("tray-menu-show", ());

    let app_fallback = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(120));
        if TRAY_MENU_PENDING_SHOW.swap(false, std::sync::atomic::Ordering::SeqCst) {
            if let Some(win) = app_fallback.get_webview_window("tray_menu") {
                apply_tray_menu_geometry(&app_fallback);
                let _ = win.show();
                let _ = win.set_focus();
            }
        }
    });
}

fn reveal_main_window(app: &tauri::AppHandle) {
    let _ = ensure_tray_icon_registered(app);
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let was_hidden = !window.is_visible().unwrap_or(true);
    let was_minimized = window.is_minimized().unwrap_or(false);
    if was_minimized {
        let _ = window.unminimize();
    }
    if was_hidden {
        ensure_main_window_styles(&window);
        let state_path = window_state_path(app).ok();
        let restore_maximized = state_path
            .as_ref()
            .and_then(|path| fs::read(path).ok())
            .and_then(|encoded| serde_json::from_slice::<StoredWindowState>(&encoded).ok())
            .is_some_and(|state| state.maximized);
        let _ = window.show();
        if let Some(path) = state_path.as_ref() {
            let _ = restore_window_state(&window, path);
        }
        if restore_maximized {
            let _ = window.maximize();
        }
    } else {
        let _ = window.show();
    }
    let _ = window.set_focus();
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            BringWindowToTop, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
        };
        if let Ok(hwnd) = window.hwnd() {
            let raw = hwnd.0 as _;
            let focused = unsafe {
                if IsIconic(raw) != 0 {
                    ShowWindow(raw, SW_RESTORE);
                }
                BringWindowToTop(raw);
                SetForegroundWindow(raw) != 0
            };
            if !focused {
                let _ = window.set_always_on_top(true);
                let _ = window.set_focus();
                unsafe {
                    let _ = SetForegroundWindow(raw);
                }
                let _ = window.set_always_on_top(false);
            }
        }
    }
}

#[tauri::command]
fn bring_main_window_to_front(app: tauri::AppHandle) -> Result<(), String> {
    reveal_main_window(&app);
    Ok(())
}

#[tauri::command]
fn tray_menu_ready(app: tauri::AppHandle, width: f64, height: f64, view: String) {
    let is_canvas = view == "canvas";
    if let Some(sizes_state) = app.try_state::<TrayMenuSizes>() {
        if let Ok(mut sizes) = sizes_state.0.lock() {
            if view == "main" || is_canvas {
                sizes.insert(view, (width, height));
            } else {
                let current_canvas = sizes
                    .get("canvas")
                    .copied()
                    .unwrap_or((TRAY_MENU_FLYOUT_EXTRA_WIDTH, TRAY_MENU_CANVAS_EST_HEIGHT));
                sizes.insert("canvas".to_string(), (current_canvas.0, current_canvas.1.max(height)));
            }
        }
    }
    apply_tray_menu_geometry(&app);
    if is_canvas && TRAY_MENU_PENDING_SHOW.swap(false, std::sync::atomic::Ordering::SeqCst) {
        if let Some(window) = app.get_webview_window("tray_menu") {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
}

#[tauri::command]
fn hide_tray_menu(app: tauri::AppHandle) {
    hide_tray_menu_window(&app);
}

#[tauri::command]
fn show_tray_pin_tip(app: tauri::AppHandle) {
    show_tray_pin_tip_window(&app, false);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TrayPinTipStatePayload {
    automatic: bool,
    language: String,
}

fn notification_area_center() -> Option<(i32, i32)> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{FindWindowExW, FindWindowW, GetWindowRect};
    use std::ptr::null_mut;
    // The overflow icon can have an empty or stale rectangle. Use the shell's
    // notification area, independent of the mouse and the main app window.
    unsafe {
        let bar = FindWindowW(windows_sys::w!("Shell_TrayWnd"), std::ptr::null());
        if bar.is_null() {
            return None;
        }
        let tray = FindWindowExW(bar, null_mut(), windows_sys::w!("TrayNotifyWnd"), std::ptr::null());
        let mut rect = windows_sys::Win32::Foundation::RECT::default();
        if tray.is_null() || GetWindowRect(tray, &mut rect) == 0
            || rect.right <= rect.left || rect.bottom <= rect.top {
            return None;
        }
        Some((rect.left + (rect.right - rect.left) / 2, rect.top + (rect.bottom - rect.top) / 2))
    }
}

fn tray_tip_bounds(
    work: (i32, i32, u32, u32), scale: f64, logical_height: f64, anchor: Option<(i32, i32)>,
) -> (i32, i32, u32, u32) {
    let (left, top, width, height) = work;
    // 444 logical px = 356px card + 44px transparent bleed per side for its shadow
    // (matches SHELL_PADDING in TrayPinTip.tsx and the .pin-root padding).
    let w = ((444.0 * scale).round() as u32).min(width).max(1);
    let h = ((logical_height.clamp(120.0, 528.0) * scale).round() as u32).min(height).max(1);
    let right = left + width.saturating_sub(w) as i32;
    let bottom = top + height.saturating_sub(h) as i32;
    let (x, y) = match anchor {
        Some((x, y)) if x < left || x >= left + width as i32 =>
            (if x < left { left } else { right }, (y - h as i32 / 2).clamp(top, bottom)),
        Some((x, y)) => ((x - w as i32 / 2).clamp(left, right), if y < top { top } else { bottom }),
        None => (right, bottom),
    };
    (x, y, w, h)
}

fn position_tray_pin_tip(window: &tauri::WebviewWindow, logical_height: f64) {
    let app = window.app_handle();
    let placement = notification_area_center()
        .and_then(|(x,y)| app.monitor_from_point(x as f64, y as f64).ok().flatten()
            .map(|monitor| (monitor, Some((x,y)))))
        .or_else(|| app.primary_monitor().ok().flatten().map(|monitor| (monitor, None)));
    if let Some((monitor, anchor)) = placement {
        let area = monitor.work_area();
        let (x, y, w, h) = tray_tip_bounds(
            (area.position.x, area.position.y, area.size.width, area.size.height),
            monitor.scale_factor(), logical_height, anchor,
        );
        let _ = window.set_position(PhysicalPosition::new(x, y));
        let _ = window.set_size(PhysicalSize::new(w, h));
        #[cfg(debug_assertions)]
        if window.is_visible().unwrap_or(false) || anchor.is_some() {
            eprintln!("Tray tip: area={anchor:?}, monitor={:?}, work={area:?}, position={:?}, size={:?}",
                monitor.position(), window.outer_position(), window.outer_size());
        }
    }
}

#[test]
fn tray_tip_respects_notification_monitor_edges_and_dpi() {
    assert_eq!(tray_tip_bounds((0, 0, 1920, 1040), 1.5, 300.0, Some((1840, 1060))), (1254, 590, 666, 450));
    assert_eq!(tray_tip_bounds((-1920, 40, 1920, 1040), 1.0, 300.0, Some((-75, 20))), (-444, 40, 444, 300));
    assert_eq!(tray_tip_bounds((50, 0, 1230, 720), 1.0, 300.0, Some((25, 700))), (50, 420, 444, 300));
    assert_eq!(tray_tip_bounds((0, 0, 1280, 720), 1.0, 400.0, None), (836, 320, 444, 400));
}

fn should_show_automatic_tray_pin_tip() -> bool {
    let state = read_onboarding_state();
    state.completed && !state.has_seen_tray_pin_tip
}

fn schedule_tray_pin_tip_automatically(app: &tauri::AppHandle, delay_ms: u64) {
    if !should_show_automatic_tray_pin_tip() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(delay_ms));
        if should_show_automatic_tray_pin_tip() {
            show_tray_pin_tip_window(&app, true);
        }
    });
}

/// Shows the tip without taking focus away from the app the user is using.
fn reveal_tray_pin_tip(window: &tauri::WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_SHOWNOACTIVATE};
        unsafe {
            ShowWindow(hwnd.0 as _, SW_SHOWNOACTIVATE);
        }
        return;
    }
    let _ = window.show();
}

/// The tip is revealed through Win32 so showing it never steals focus. Tauri's
/// own VISIBLE flag therefore stays false, and `window.hide()` becomes a no-op
/// (tao's apply_diff returns early when nothing changed). Hide it through the
/// same Win32 path so the buttons actually dismiss the window.
fn conceal_tray_pin_tip(window: &tauri::WebviewWindow) {
    if let Ok(hwnd) = window.hwnd() {
        use windows_sys::Win32::UI::WindowsAndMessaging::{ShowWindow, SW_HIDE};
        unsafe {
            ShowWindow(hwnd.0 as _, SW_HIDE);
        }
        return;
    }
    let _ = window.hide();
}

/// The window keeps 44 px of transparent bleed for the card shadow. Windows
/// hit-tests the whole window, so the bleed would block the tray icons below
/// the card. Watch the cursor while the tip is visible: inside the card the
/// tip takes the mouse, outside clicks pass through to the windows below.
#[cfg(target_os = "windows")]
fn start_tray_pin_tip_hover_watch(app: &tauri::AppHandle, win: &tauri::WebviewWindow) {
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows_sys::Win32::Foundation::{HWND, POINT, RECT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetCursorPos, GetWindowRect, IsWindow, IsWindowVisible,
    };
    static PIN_TIP_HOVER_GEN: AtomicU64 = AtomicU64::new(0);
    let Ok(hwnd) = win.hwnd() else { return };
    let hwnd_raw = hwnd.0 as isize;
    let pad = (44.0 * win.scale_factor().unwrap_or(1.0)).round() as i32;
    let generation = PIN_TIP_HOVER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    let _ = win.set_ignore_cursor_events(true);
    let app = app.clone();
    std::thread::spawn(move || {
        let mut interactive = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(60));
            if PIN_TIP_HOVER_GEN.load(Ordering::SeqCst) != generation {
                break;
            }
            let hwnd = hwnd_raw as HWND;
            let inside = unsafe {
                if IsWindow(hwnd) == 0 {
                    break;
                }
                if IsWindowVisible(hwnd) == 0 {
                    continue;
                }
                let mut rect: RECT = std::mem::zeroed();
                let mut pt: POINT = std::mem::zeroed();
                if GetWindowRect(hwnd, &mut rect) == 0 || GetCursorPos(&mut pt) == 0 {
                    continue;
                }
                pt.x >= rect.left + pad
                    && pt.x <= rect.right - pad
                    && pt.y >= rect.top + pad
                    && pt.y <= rect.bottom - pad
            };
            if inside == interactive {
                continue;
            }
            interactive = inside;
            if let Some(tip) = app.get_webview_window("tray_pin_tip") {
                let _ = tip.set_ignore_cursor_events(!inside);
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn start_tray_pin_tip_hover_watch(_app: &tauri::AppHandle, _win: &tauri::WebviewWindow) {}

fn show_tray_pin_tip_window(app: &tauri::AppHandle, automatic: bool) {
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (app, automatic);
        return;
    }
    #[cfg(target_os = "windows")]
    {
        if automatic && !should_show_automatic_tray_pin_tip() {
            return;
        }
        if let Some(window) = app.get_webview_window("tray_pin_tip") {
            suppress_window_border(&window);
            let language = app.try_state::<TrayMenuState>()
                .and_then(|state| state.language.lock().ok().map(|language| language.clone()))
                .unwrap_or_else(detect_system_language);
            let _ = app.emit_to("tray_pin_tip", "tray-pin-tip-state", TrayPinTipStatePayload { automatic, language });
            position_tray_pin_tip(&window, 400.0);
            start_tray_pin_tip_hover_watch(app, &window);
            reveal_tray_pin_tip(&window);
        }
    }
}

#[tauri::command]
fn resize_tray_pin_tip(app: tauri::AppHandle, height: f64) {
    if let Some(window) = app.get_webview_window("tray_pin_tip") {
        position_tray_pin_tip(&window, height);
    }
}

#[tauri::command]
fn hide_tray_pin_tip(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("tray_pin_tip") {
        conceal_tray_pin_tip(&window);
    }
}

#[tauri::command]
fn open_tray_pin_settings(app: tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("tray_pin_tip") {
        conceal_tray_pin_tip(&window);
    }
    #[cfg(target_os = "windows")]
    {
        windows_notification_area::open_icon_settings();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = tauri_plugin_opener::OpenerExt::opener(&app).open_url("ms-settings:taskbar", None::<&str>);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TrayMenuSnapshot {
    /// One of "visible", "minimized" or "hidden".
    window_state: &'static str,
    hotkey: Option<String>,
    language: String,
    version: &'static str,
    flyout_side: &'static str,
    vertical_align: &'static str,
    /// Whether the tray "More from CyberGems" suite entry and flyout are shown.
    show_suite_recommendations: bool,
}

#[tauri::command]
fn get_tray_menu_state(app: tauri::AppHandle) -> TrayMenuSnapshot {
    let (language, hotkey) = if let Some(state) = app.try_state::<TrayMenuState>() {
        let language = state
            .language
            .lock()
            .map(|value| value.clone())
            .unwrap_or_else(|_| languages::DEFAULT_LANGUAGE.to_string());
        let hotkey = state
            .shortcut_hint
            .lock()
            .ok()
            .and_then(|value| value.clone());
        (language, hotkey)
    } else {
        (languages::DEFAULT_LANGUAGE.to_string(), None)
    };
    let window_state = match app.get_webview_window("main") {
        Some(window) if window.is_minimized().unwrap_or(false) => "minimized",
        Some(window) if window.is_visible().unwrap_or(true) => "visible",
        _ => "hidden",
    };
    let (flyout_side, vertical_align) = apply_tray_menu_geometry(&app);
    let show_suite_recommendations = match app.try_state::<SuitePreferencesState>() {
        Some(state) => state
            .preferences
            .lock()
            .map(|preferences| preferences.show_suite_recommendations)
            .unwrap_or(true),
        None => true,
    };
    TrayMenuSnapshot {
        window_state,
        hotkey,
        language,
        version: env!("CARGO_PKG_VERSION"),
        flyout_side,
        vertical_align,
        show_suite_recommendations,
    }
}

#[tauri::command]
fn tray_menu_action(app: tauri::AppHandle, action: String) {
    hide_tray_menu_window(&app);
    if let Some(target_path) = action.strip_prefix("open:") {
        if !target_path.is_empty() {
            if let Ok(mut paths) = PENDING_OPEN_PATHS.lock() {
                paths.push(target_path.to_string());
            }
            reveal_main_window(&app);
            let _ = app.emit("open-path", ());
        }
        return;
    }
    match action.as_str() {
        "toggle" => toggle_main_window(&app),
        "settings" => {
            reveal_main_window(&app);
            let _ = app.emit("tray-open-settings", ());
        }
        "about" => {
            reveal_main_window(&app);
            let _ = app.emit("tray-open-about", ());
        }
        "shortcuts" => {
            reveal_main_window(&app);
            let _ = app.emit("tray-open-shortcuts", ());
        }
        "check-updates" => {
            reveal_main_window(&app);
            let _ = app.emit("tray-check-updates", ());
        }
        "pin-tray" => {
            show_tray_pin_tip_window(&app, false);
        }
        "quit" => {
            let _ = app.emit("tray-quit-requested", ());
        }
        _ => {}
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeDrive {
    id: String,
    letter: String,
    label: String,
    total_bytes: u64,
    used_bytes: u64,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    root_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    device_subtype: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    device_type_label: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeDriveCapacity {
    letter: String,
    total_bytes: u64,
    used_bytes: u64,
}

fn normalize_drive_letter_root(letter: &str) -> Option<(String, String)> {
    let trimmed = letter.trim();
    let trimmed = trimmed
        .strip_suffix(":\\")
        .or_else(|| trimmed.strip_suffix(":/"))
        .or_else(|| trimmed.strip_suffix(':'))
        .unwrap_or(trimmed);
    let mut chars = trimmed.chars();
    let first = chars.next()?;
    if chars.next().is_some() || !first.is_ascii_alphabetic() {
        return None;
    }
    let upper = first.to_ascii_uppercase();
    Some((format!("{upper}:"), format!("{upper}:\\")))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeLocation {
    id: String,
    path: String,
}

#[cfg(target_os = "windows")]
fn system_drives() -> Vec<NativeDrive> {
    use windows_sys::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
    };

    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();

    for index in 0..26 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = format!("{}:", (b'A' + index as u8) as char);
        let root = format!("{letter}\\");
        let root_wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
        let mut total_bytes = 0_u64;
        let mut free_bytes = 0_u64;
        let has_space = unsafe {
            GetDiskFreeSpaceExW(
                root_wide.as_ptr(),
                std::ptr::null_mut(),
                &mut total_bytes,
                &mut free_bytes,
            ) != 0
        };
        let kind = match unsafe { GetDriveTypeW(root_wide.as_ptr()) } {
            2 => "removable",
            4 => "network",
            5 => "optical",
            3 => "fixed",
            _ => "unknown",
        };
        let mut volume_label = [0_u16; 261];
        let has_label = unsafe {
            GetVolumeInformationW(
                root_wide.as_ptr(),
                volume_label.as_mut_ptr(),
                volume_label.len() as u32,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
            ) != 0
        };
        if kind != "network" && !has_space && !has_label {
            continue;
        }
        let label = if has_label {
            let length = volume_label
                .iter()
                .position(|character| *character == 0)
                .unwrap_or(volume_label.len());
            let name = String::from_utf16_lossy(&volume_label[..length]);
            if name.trim().is_empty() {
                letter.clone()
            } else {
                name
            }
        } else {
            letter.clone()
        };
        drives.push(NativeDrive {
            id: letter.clone(),
            letter: letter.clone(),
            label,
            total_bytes: if has_space { total_bytes } else { 0 },
            used_bytes: if has_space {
                total_bytes.saturating_sub(free_bytes)
            } else {
                0
            },
            kind: kind.to_string(),
            root_path: None,
            device_subtype: None,
            device_type_label: None,
        });
    }
    for device in windows_portable_devices::list_portable_devices() {
        drives.push(NativeDrive {
            id: device.id,
            letter: String::new(),
            label: device.label,
            total_bytes: device.total_bytes,
            used_bytes: device.used_bytes,
            kind: "portable".to_string(),
            root_path: Some(device.root_path),
            device_subtype: Some(device.device_subtype),
            device_type_label: device.device_type_label,
        });
    }
    drives
}

#[cfg(not(target_os = "windows"))]
fn system_drives() -> Vec<NativeDrive> {
    Vec::new()
}

#[cfg(target_os = "windows")]
fn logical_drive_capacities(letters: Vec<String>) -> Vec<NativeDriveCapacity> {
    use std::collections::HashSet;
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;

    let mut seen = HashSet::new();
    let mut capacities = Vec::new();
    for raw in letters {
        let Some((letter, root)) = normalize_drive_letter_root(&raw) else {
            continue;
        };
        if !seen.insert(letter.clone()) {
            continue;
        }
        let root_wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
        let mut total_bytes = 0_u64;
        let mut free_bytes = 0_u64;
        let has_space = unsafe {
            GetDiskFreeSpaceExW(
                root_wide.as_ptr(),
                std::ptr::null_mut(),
                &mut total_bytes,
                &mut free_bytes,
            ) != 0
        };
        if has_space {
            capacities.push(NativeDriveCapacity {
                letter,
                total_bytes,
                used_bytes: total_bytes.saturating_sub(free_bytes),
            });
        }
    }
    capacities
}

#[cfg(not(target_os = "windows"))]
fn logical_drive_capacities(letters: Vec<String>) -> Vec<NativeDriveCapacity> {
    let _ = letters;
    Vec::new()
}

#[tauri::command]
async fn list_drives() -> Result<Vec<NativeDrive>, String> {
    tauri::async_runtime::spawn_blocking(system_drives)
        .await
        .map_err(|error| format!("Drive listing worker failed: {error}"))
}

#[tauri::command]
async fn get_drive_capacities(letters: Vec<String>) -> Result<Vec<NativeDriveCapacity>, String> {
    tauri::async_runtime::spawn_blocking(move || logical_drive_capacities(letters))
        .await
        .map_err(|error| format!("Drive capacity worker failed: {error}"))
}

fn canonicalize_watch_targets(paths: Vec<String>) -> Vec<String> {
    use std::collections::HashSet;

    let mut seen = HashSet::new();
    let mut result = Vec::new();
    for raw in paths {
        let trimmed = raw.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("::")
            || windows_portable_devices::is_portable_path(trimmed)
            || is_unc_server_root(trimmed).is_some()
        {
            continue;
        }
        let normalized = if let Some((_letter, root)) = normalize_drive_letter_root(trimmed) {
            root
        } else {
            let stripped = trimmed.trim_end_matches(['\\', '/']);
            if stripped.is_empty() {
                continue;
            }
            stripped.to_string()
        };
        let key = normalized.to_ascii_lowercase();
        if !seen.insert(key) {
            continue;
        }
        result.push(normalized);
        if result.len() >= 4 {
            break;
        }
    }
    result
}

#[cfg(target_os = "windows")]
static DIRECTORY_WATCHER: OnceLock<Mutex<HashMap<String, usize>>> = OnceLock::new();

#[cfg(target_os = "windows")]
fn update_watched_directories(app: tauri::AppHandle, paths: Vec<String>) {
    use std::collections::HashSet;
    use std::time::{Duration, Instant};
    use windows_sys::Win32::Foundation::{
        CloseHandle, HANDLE, INVALID_HANDLE_VALUE, WAIT_OBJECT_0, WAIT_TIMEOUT,
    };
    use windows_sys::Win32::Storage::FileSystem::{
        FindCloseChangeNotification, FindFirstChangeNotificationW, FindNextChangeNotification,
        FILE_NOTIFY_CHANGE_ATTRIBUTES, FILE_NOTIFY_CHANGE_DIR_NAME, FILE_NOTIFY_CHANGE_FILE_NAME,
        FILE_NOTIFY_CHANGE_LAST_WRITE, FILE_NOTIFY_CHANGE_SIZE,
    };
    use windows_sys::Win32::System::Threading::{
        CreateEventW, SetEvent, WaitForMultipleObjects, INFINITE,
    };

    let targets = canonicalize_watch_targets(paths);
    let target_map: HashMap<String, String> = targets
        .into_iter()
        .map(|path| (path.to_ascii_lowercase(), path))
        .collect();
    let target_keys: HashSet<String> = target_map.keys().cloned().collect();

    let registry = DIRECTORY_WATCHER.get_or_init(|| Mutex::new(HashMap::new()));
    let mut new_entries: Vec<(String, String, usize)> = Vec::new();
    let mut handles_to_stop: Vec<usize> = Vec::new();

    {
        let Ok(mut map) = registry.lock() else {
            return;
        };
        let keys_to_remove: Vec<String> = map
            .keys()
            .filter(|key| !target_keys.contains(*key))
            .cloned()
            .collect();
        for key in keys_to_remove {
            if let Some(stop_val) = map.remove(&key) {
                handles_to_stop.push(stop_val);
            }
        }
        for (key, watch_path) in target_map {
            if map.contains_key(&key) {
                continue;
            }
            let stop_handle = unsafe { CreateEventW(std::ptr::null(), 1, 0, std::ptr::null()) };
            if stop_handle.is_null() {
                continue;
            }
            let stop_val = stop_handle as usize;
            map.insert(key.clone(), stop_val);
            new_entries.push((key, watch_path, stop_val));
        }
    }

    for stop_val in handles_to_stop {
        unsafe {
            SetEvent(stop_val as HANDLE);
        }
    }

    let notify_filter = FILE_NOTIFY_CHANGE_FILE_NAME
        | FILE_NOTIFY_CHANGE_DIR_NAME
        | FILE_NOTIFY_CHANGE_ATTRIBUTES
        | FILE_NOTIFY_CHANGE_SIZE
        | FILE_NOTIFY_CHANGE_LAST_WRITE;

    for (key, watch_path, stop_val) in new_entries {
        let app_handle = app.clone();
        let thread_key = key.clone();
        let spawn_result = std::thread::Builder::new()
            .name("dir-watch".to_string())
            .spawn(move || {
                let stop_handle = stop_val as HANDLE;
                let wide: Vec<u16> = watch_path.encode_utf16().chain(Some(0)).collect();
                let change_handle =
                    unsafe { FindFirstChangeNotificationW(wide.as_ptr(), 0, notify_filter) };
                if change_handle.is_null() || change_handle == INVALID_HANDLE_VALUE {
                    if let Ok(mut map) = DIRECTORY_WATCHER
                        .get_or_init(|| Mutex::new(HashMap::new()))
                        .lock()
                    {
                        if map.get(&thread_key).copied() == Some(stop_val) {
                            map.remove(&thread_key);
                        }
                    }
                    unsafe {
                        CloseHandle(stop_handle);
                    }
                    return;
                }

                let handles = [stop_handle, change_handle];
                loop {
                    let wait = unsafe {
                        WaitForMultipleObjects(handles.len() as u32, handles.as_ptr(), 0, INFINITE)
                    };
                    if wait == WAIT_OBJECT_0 + 1 {
                        if unsafe { FindNextChangeNotification(change_handle) } == 0 {
                            break;
                        }
                        let mut stopped = false;
                        let burst_start = Instant::now();
                        while burst_start.elapsed() < Duration::from_millis(750) {
                            let burst_wait = unsafe {
                                WaitForMultipleObjects(handles.len() as u32, handles.as_ptr(), 0, 250)
                            };
                            if burst_wait == WAIT_OBJECT_0 {
                                stopped = true;
                                break;
                            } else if burst_wait == WAIT_OBJECT_0 + 1 {
                                if unsafe { FindNextChangeNotification(change_handle) } == 0 {
                                    stopped = true;
                                    break;
                                }
                            } else if burst_wait == WAIT_TIMEOUT {
                                break;
                            } else {
                                stopped = true;
                                break;
                            }
                        }
                        if stopped {
                            break;
                        }
                        let _ = app_handle.emit("watched-directories-changed", vec![watch_path.clone()]);
                    } else {
                        break;
                    }
                }

                unsafe {
                    FindCloseChangeNotification(change_handle);
                }
                if let Ok(mut map) = DIRECTORY_WATCHER
                    .get_or_init(|| Mutex::new(HashMap::new()))
                    .lock()
                {
                    if map.get(&thread_key).copied() == Some(stop_val) {
                        map.remove(&thread_key);
                    }
                }
                unsafe {
                    CloseHandle(stop_handle);
                }
            });
        if spawn_result.is_err() {
            if let Ok(mut map) = registry.lock() {
                if map.get(&key).copied() == Some(stop_val) {
                    map.remove(&key);
                }
            }
            unsafe {
                CloseHandle(stop_val as HANDLE);
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
fn update_watched_directories(_app: tauri::AppHandle, _paths: Vec<String>) {}

#[tauri::command]
fn set_watched_directories(app: tauri::AppHandle, paths: Vec<String>) {
    update_watched_directories(app, paths);
}

/// Computes a bitmask of logical drives that currently have a mounted, ready
/// volume. Checking readiness in addition to `GetLogicalDrives` catches drives
/// that are ejected or dismounted while keeping their assigned drive letter.
#[cfg(target_os = "windows")]
fn active_drives_mask() -> u32 {
    use windows_sys::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW,
    };

    let mask = unsafe { GetLogicalDrives() };
    let mut active = 0_u32;
    for index in 0..26 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = (b'A' + index as u8) as char;
        let root = [letter as u16, b':' as u16, b'\\' as u16, 0];
        let drive_type = unsafe { GetDriveTypeW(root.as_ptr()) };
        if drive_type == 4 {
            active |= 1 << index;
            continue;
        }
        let mut total_bytes = 0_u64;
        let mut free_bytes = 0_u64;
        let has_space = unsafe {
            GetDiskFreeSpaceExW(
                root.as_ptr(),
                std::ptr::null_mut(),
                &mut total_bytes,
                &mut free_bytes,
            ) != 0
        };
        if has_space {
            active |= 1 << index;
            continue;
        }
        let has_label = unsafe {
            GetVolumeInformationW(
                root.as_ptr(),
                std::ptr::null_mut(),
                0,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                0,
            ) != 0
        };
        if has_label {
            active |= 1 << index;
        }
    }
    active
}

/// Polls the active drive bitmask and notifies the UI when a volume appears
/// or disappears (USB drives, card readers, network mappings). Windows does not
/// deliver WM_DEVICECHANGE to this window reliably, so a fast poll of mounted
/// logical drives is the most robust cross-setup signal.
#[cfg(target_os = "windows")]
fn start_drive_change_watcher(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let _shell_apartment = windows_file_icons::ShellApartment::initialize_background();
        let mut last_mask = active_drives_mask();
        let mut last_portable_signature = windows_portable_devices::portable_devices_signature();
        let mut tick = 0u8;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(400));
            tick = tick.wrapping_add(1);
            let mask = active_drives_mask();
            let mut changed = mask != last_mask;
            last_mask = mask;
            if tick % 3 == 0 {
                let portable_sig = windows_portable_devices::portable_devices_signature();
                if portable_sig != last_portable_signature {
                    last_portable_signature = portable_sig;
                    changed = true;
                }
            }
            if changed {
                let _ = app.emit("drives-changed", ());
            }
        }
    });
}

#[cfg(not(target_os = "windows"))]
fn start_drive_change_watcher(_app: tauri::AppHandle) {}

#[tauri::command]
fn list_system_locations(app: tauri::AppHandle) -> Vec<NativeLocation> {
    let resolver = app.path();
    [
        ("desktop", resolver.desktop_dir()),
        ("documents", resolver.document_dir()),
        ("downloads", resolver.download_dir()),
        ("pictures", resolver.picture_dir()),
        ("music", resolver.audio_dir()),
        ("videos", resolver.video_dir()),
    ]
    .into_iter()
    .filter_map(|(id, path)| {
        path.ok()
            .filter(|path| path.is_dir())
            .map(|path| NativeLocation {
                id: id.to_string(),
                path: path.to_string_lossy().into_owned(),
            })
    })
    .collect()
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct NativeNetworkResource {
    id: String,
    name: String,
    path: String,
    kind: String,
    comment: Option<String>,
    drive_letter: Option<String>,
}

#[cfg(target_os = "windows")]
fn extract_unc_host_root(path: &str) -> Option<(String, String)> {
    let normalized = path.trim().replace('/', "\\");
    if !normalized.starts_with("\\\\") || normalized.starts_with("\\\\?\\") {
        return None;
    }
    let host = normalized[2..]
        .split('\\')
        .find(|segment| !segment.is_empty())?;
    Some((host.to_string(), format!("\\\\{host}")))
}

#[cfg(target_os = "windows")]
fn resolve_network_shortcut_target(path: &Path) -> Option<String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::System::Com::IBindCtx;
    use windows::Win32::UI::Shell::{IShellItem, IShellItem2, SHCreateItemFromParsingName};

    let target_key = recycle_bin_property_key("System.Link.TargetParsingPath").ok()?;
    let candidate = if path.is_dir() && path.join("target.lnk").is_file() {
        path.join("target.lnk")
    } else {
        path.to_path_buf()
    };
    let wide: Vec<u16> = candidate.as_os_str().encode_wide().chain(Some(0)).collect();
    let item: IShellItem =
        unsafe { SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None::<&IBindCtx>) }.ok()?;
    let item2: IShellItem2 = item.cast().ok()?;
    let raw = unsafe { item2.GetString(&target_key) }.ok()?;
    let resolved = unsafe { take_shell_string(raw) }.ok()?;
    let trimmed = resolved.trim().to_string();
    if trimmed.starts_with("\\\\") || Path::new(&trimmed).is_absolute() {
        Some(trimmed)
    } else {
        None
    }
}

#[cfg(target_os = "windows")]
fn enumerate_wnet_global_hosts(
    container: Option<&NetResourceW>,
    depth: usize,
    sender: &std::sync::mpsc::Sender<NativeNetworkResource>,
) {
    if depth > 3 {
        return;
    }
    let mut handle: isize = 0;
    let container_ptr = container.map_or(std::ptr::null(), |value| value as *const NetResourceW);
    let status = unsafe { WNetOpenEnumW(2, 0, 0, container_ptr, &mut handle) };
    if status != 0 {
        return;
    }
    let mut buffer = vec![0u8; 32 * 1024];
    loop {
        let mut count: u32 = u32::MAX;
        let mut buffer_size = buffer.len() as u32;
        let enum_status =
            unsafe { WNetEnumResourceW(handle, &mut count, buffer.as_mut_ptr(), &mut buffer_size) };
        if enum_status != 0 || count == 0 {
            break;
        }
        let items = unsafe {
            std::slice::from_raw_parts(buffer.as_ptr() as *const NetResourceW, count as usize)
        };
        for item in items {
            let remote = unsafe { wide_ptr_to_string(item.lp_remote_name) };
            let comment = unsafe { wide_ptr_to_string(item.lp_comment) };
            if item.dw_display_type == 2 {
                // RESOURCEDISPLAYTYPE_SERVER
                if let Some((host, host_path)) = extract_unc_host_root(&remote) {
                    let _ = sender.send(NativeNetworkResource {
                        id: format!("host:{}", host_path.to_ascii_lowercase()),
                        name: host,
                        path: host_path,
                        kind: "host".to_string(),
                        comment: (!comment.trim().is_empty()).then(|| comment.trim().to_string()),
                        drive_letter: None,
                    });
                }
            } else if (item.dw_usage & 0x2) != 0 {
                // RESOURCEUSAGE_CONTAINER (network provider / domain / workgroup)
                enumerate_wnet_global_hosts(Some(item), depth + 1, sender);
            }
        }
    }
    unsafe {
        WNetCloseEnum(handle);
    }
}

#[cfg(target_os = "windows")]
fn enumerate_shell_network_places(sender: &std::sync::mpsc::Sender<NativeNetworkResource>) {
    use windows::core::{w, Interface};
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, IBindCtx, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, IShellItem2, SHCreateItemFromParsingName,
        SIGDN_DESKTOPABSOLUTEPARSING,
    };

    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if initialized.is_err() {
        return;
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let Ok(network_folder) =
        (unsafe { SHCreateItemFromParsingName::<_, _, IShellItem>(w!("shell:NetworkPlacesFolder"), None::<&IBindCtx>) })
    else {
        return;
    };
    let Ok(enumeration) = (unsafe {
        network_folder.BindToHandler::<_, IEnumShellItems>(None::<&IBindCtx>, &BHID_EnumItems)
    }) else {
        return;
    };

    loop {
        let mut fetched = 0_u32;
        let mut next_item: [Option<IShellItem>; 1] = [None];
        if unsafe { enumeration.Next(&mut next_item, Some(&mut fetched)) }.is_err() || fetched == 0
        {
            break;
        }
        let Some(shell_item) = next_item[0].take() else {
            continue;
        };
        let Ok(shell_item2) = shell_item.cast::<IShellItem2>() else {
            continue;
        };
        let Ok(parsing_ptr) = (unsafe { shell_item2.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING) })
        else {
            continue;
        };
        let Ok(parsing_name) = (unsafe { take_shell_string(parsing_ptr) }) else {
            continue;
        };
        if let Some((host, host_path)) = extract_unc_host_root(&parsing_name) {
            let _ = sender.send(NativeNetworkResource {
                id: format!("host:{}", host_path.to_ascii_lowercase()),
                name: host,
                path: host_path,
                kind: "host".to_string(),
                comment: None,
                drive_letter: None,
            });
        }
    }
}

#[cfg(target_os = "windows")]
fn discover_network_resources_blocking() -> Vec<NativeNetworkResource> {
    use std::collections::HashSet;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};

    let mut results: Vec<NativeNetworkResource> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_resource = |resource: NativeNetworkResource| {
        let key = format!(
            "{}:{}",
            resource.kind,
            resource.path.trim_end_matches('\\').to_ascii_lowercase()
        );
        if seen.insert(key) {
            results.push(resource);
        }
    };

    // 1. Local machine SMB host
    if let Ok(computer_name) = std::env::var("COMPUTERNAME") {
        let trimmed = computer_name.trim();
        if !trimmed.is_empty() {
            let host_path = format!("\\\\{trimmed}");
            push_resource(NativeNetworkResource {
                id: format!("host:{}", host_path.to_ascii_lowercase()),
                name: trimmed.to_string(),
                path: host_path,
                kind: "host".to_string(),
                comment: None,
                drive_letter: None,
            });
        }
    }

    // 2. Mapped network drives (GetLogicalDrives + GetDriveTypeW == DRIVE_REMOTE + WNetGetConnectionW)
    let mask = unsafe { GetLogicalDrives() };
    for index in 0..26 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = format!("{}:", (b'A' + index as u8) as char);
        let root = format!("{letter}\\");
        let root_wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
        if unsafe { GetDriveTypeW(root_wide.as_ptr()) } != 4 {
            continue;
        }
        let local_wide: Vec<u16> = letter.encode_utf16().chain(Some(0)).collect();
        let mut remote_buf = vec![0u16; 1024];
        let mut remote_len = remote_buf.len() as u32;
        let remote_path = if unsafe {
            WNetGetConnectionW(
                local_wide.as_ptr(),
                remote_buf.as_mut_ptr(),
                &mut remote_len,
            )
        } == 0
        {
            Some(unsafe { wide_ptr_to_string(remote_buf.as_ptr()) })
                .filter(|value| !value.trim().is_empty())
        } else {
            None
        };

        if let Some(ref unc) = remote_path {
            if let Some((host, host_path)) = extract_unc_host_root(unc) {
                push_resource(NativeNetworkResource {
                    id: format!("host:{}", host_path.to_ascii_lowercase()),
                    name: host,
                    path: host_path,
                    kind: "host".to_string(),
                    comment: None,
                    drive_letter: None,
                });
            }
        }

        let display_name = match &remote_path {
            Some(unc) => {
                let share_label = unc
                    .trim_start_matches('\\')
                    .split('\\')
                    .nth(1)
                    .unwrap_or(unc.as_str());
                format!("{share_label} ({letter})")
            }
            None => letter.clone(),
        };
        push_resource(NativeNetworkResource {
            id: format!("mapped:{}", letter.to_ascii_lowercase()),
            name: display_name,
            path: remote_path.clone().unwrap_or(root),
            kind: "mapped-drive".to_string(),
            comment: remote_path,
            drive_letter: Some(letter),
        });
    }

    // 3. Connected (1) and Remembered (3) SMB disk shares via WNetOpenEnumW
    for scope in [1u32, 3u32] {
        let mut handle: isize = 0;
        if unsafe { WNetOpenEnumW(scope, 1, 0, std::ptr::null(), &mut handle) } != 0 {
            continue;
        }
        let mut buffer = vec![0u8; 32 * 1024];
        loop {
            let mut count: u32 = u32::MAX;
            let mut buffer_size = buffer.len() as u32;
            let enum_status = unsafe {
                WNetEnumResourceW(handle, &mut count, buffer.as_mut_ptr(), &mut buffer_size)
            };
            if enum_status != 0 || count == 0 {
                break;
            }
            let items = unsafe {
                std::slice::from_raw_parts(buffer.as_ptr() as *const NetResourceW, count as usize)
            };
            for item in items {
                let remote = unsafe { wide_ptr_to_string(item.lp_remote_name) };
                let comment = unsafe { wide_ptr_to_string(item.lp_comment) };
                if !remote.starts_with("\\\\") {
                    continue;
                }
                if let Some((host, host_path)) = extract_unc_host_root(&remote) {
                    push_resource(NativeNetworkResource {
                        id: format!("host:{}", host_path.to_ascii_lowercase()),
                        name: host.clone(),
                        path: host_path,
                        kind: "host".to_string(),
                        comment: None,
                        drive_letter: None,
                    });
                    let segments: Vec<&str> = remote[2..]
                        .split('\\')
                        .filter(|segment| !segment.is_empty())
                        .collect();
                    if segments.len() >= 2 {
                        let share_name = segments[1];
                        let share_path = format!("\\\\{}\\{}", segments[0], share_name);
                        push_resource(NativeNetworkResource {
                            id: format!("share:{}", share_path.to_ascii_lowercase()),
                            name: format!("{share_name} ({host})"),
                            path: share_path,
                            kind: "share".to_string(),
                            comment: (!comment.trim().is_empty())
                                .then(|| comment.trim().to_string())
                                .or_else(|| Some(format!("\\\\{host}"))),
                            drive_letter: None,
                        });
                    }
                }
            }
        }
        unsafe {
            WNetCloseEnum(handle);
        }
    }

    // 4. Windows Network Shortcuts (%APPDATA%\Microsoft\Windows\Network Shortcuts)
    if let Ok(appdata) = std::env::var("APPDATA") {
        let shortcuts_dir = Path::new(&appdata)
            .join("Microsoft")
            .join("Windows")
            .join("Network Shortcuts");
        if shortcuts_dir.is_dir() {
            let com_init = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
            if let Ok(entries) = fs::read_dir(&shortcuts_dir) {
                for entry in entries.flatten() {
                    let entry_path = entry.path();
                    let raw_name = entry.file_name().to_string_lossy().to_string();
                    if raw_name.eq_ignore_ascii_case("desktop.ini") {
                        continue;
                    }
                    let clean_name = raw_name
                        .strip_suffix(".lnk")
                        .or_else(|| raw_name.strip_suffix(".LNK"))
                        .unwrap_or(&raw_name)
                        .to_string();
                    let resolved = if com_init.is_ok() {
                        resolve_network_shortcut_target(&entry_path)
                    } else {
                        None
                    };
                    if let Some(ref target) = resolved {
                        if let Some((host, host_path)) = extract_unc_host_root(target) {
                            push_resource(NativeNetworkResource {
                                id: format!("host:{}", host_path.to_ascii_lowercase()),
                                name: host,
                                path: host_path,
                                kind: "host".to_string(),
                                comment: None,
                                drive_letter: None,
                            });
                        }
                    }
                    let target_path = resolved
                        .clone()
                        .unwrap_or_else(|| display_path(&entry_path));
                    push_resource(NativeNetworkResource {
                        id: format!("shortcut:{}", target_path.to_ascii_lowercase()),
                        name: clean_name,
                        path: target_path,
                        kind: "shortcut".to_string(),
                        comment: resolved,
                        drive_letter: None,
                    });
                }
            }
            if com_init.is_ok() {
                unsafe {
                    CoUninitialize();
                }
            }
        }
    }

    // 5. Bounded-timeout LAN host discovery (shell:NetworkPlacesFolder + WNet RESOURCE_GLOBALNET)
    let (tx, rx) = std::sync::mpsc::channel::<NativeNetworkResource>();
    let tx_shell = tx.clone();
    std::thread::spawn(move || {
        enumerate_shell_network_places(&tx_shell);
    });
    std::thread::spawn(move || {
        enumerate_wnet_global_hosts(None, 0, &tx);
    });

    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(1400);
    loop {
        let Some(remaining) = deadline.checked_duration_since(std::time::Instant::now()) else {
            break;
        };
        match rx.recv_timeout(remaining) {
            Ok(resource) => push_resource(resource),
            Err(_) => break,
        }
    }

    results
}

#[cfg(not(target_os = "windows"))]
fn discover_network_resources_blocking() -> Vec<NativeNetworkResource> {
    Vec::new()
}

#[tauri::command]
async fn list_network_resources() -> Result<Vec<NativeNetworkResource>, String> {
    tauri::async_runtime::spawn_blocking(discover_network_resources_blocking)
        .await
        .map_err(|error| format!("Network discovery worker failed: {error}"))
}

fn wipe_secret_bytes(bytes: &mut [u8]) {
    for byte in bytes.iter_mut() {
        unsafe {
            std::ptr::write_volatile(byte, 0);
        }
    }
    std::sync::atomic::compiler_fence(Ordering::SeqCst);
}

fn wipe_secret_wide(units: &mut [u16]) {
    for unit in units.iter_mut() {
        unsafe {
            std::ptr::write_volatile(unit, 0);
        }
    }
    std::sync::atomic::compiler_fence(Ordering::SeqCst);
}

fn wipe_secret_string(value: &mut String) {
    // SAFETY: replacing bytes with NUL keeps the buffer valid UTF-8.
    unsafe {
        wipe_secret_bytes(value.as_mut_vec());
    }
}

#[cfg(target_os = "windows")]
fn save_windows_domain_credential(
    target: &str,
    username: &str,
    password: &str,
) -> Result<(), String> {
    let mut target_wide: Vec<u16> = target.encode_utf16().chain(Some(0)).collect();
    let mut user_wide: Vec<u16> = username.encode_utf16().chain(Some(0)).collect();
    let mut password_bytes: Vec<u8> = password
        .encode_utf16()
        .flat_map(|unit| unit.to_le_bytes())
        .collect();
    let cred = CredentialW {
        flags: 0,
        cred_type: 2, // CRED_TYPE_DOMAIN_PASSWORD
        target_name: target_wide.as_mut_ptr(),
        comment: std::ptr::null_mut(),
        last_written_low: 0,
        last_written_high: 0,
        credential_blob_size: password_bytes.len() as u32,
        credential_blob: if password_bytes.is_empty() {
            std::ptr::null_mut()
        } else {
            password_bytes.as_mut_ptr()
        },
        persist: 2, // CRED_PERSIST_LOCAL_MACHINE
        attribute_count: 0,
        attributes: std::ptr::null_mut(),
        target_alias: std::ptr::null_mut(),
        user_name: user_wide.as_mut_ptr(),
    };
    let written = unsafe { CredWriteW(&cred, 0) };
    let error_code = if written == 0 {
        io::Error::last_os_error().raw_os_error().unwrap_or(0)
    } else {
        0
    };
    wipe_secret_bytes(&mut password_bytes);
    if written != 0 {
        Ok(())
    } else {
        Err(format!(
            "Could not save network credentials for {target} (Windows error {error_code})."
        ))
    }
}

#[cfg(target_os = "windows")]
fn add_wnet_connection(
    remote_target: &str,
    res_type: u32,
    username: &str,
    password: &str,
    flags: u32,
) -> u32 {
    let mut remote_wide: Vec<u16> = remote_target.encode_utf16().chain(Some(0)).collect();
    let user_wide: Vec<u16> = username.encode_utf16().chain(Some(0)).collect();
    let mut pass_wide: Vec<u16> = password.encode_utf16().chain(Some(0)).collect();
    let resource = NetResourceW {
        dw_scope: 0,
        dw_type: res_type,
        dw_display_type: 0,
        dw_usage: 0,
        lp_local_name: std::ptr::null_mut(),
        lp_remote_name: remote_wide.as_mut_ptr(),
        lp_comment: std::ptr::null_mut(),
        lp_provider: std::ptr::null_mut(),
    };
    let user_ptr = if username.trim().is_empty() {
        std::ptr::null()
    } else {
        user_wide.as_ptr()
    };
    let mut status = unsafe { WNetAddConnection2W(&resource, pass_wide.as_ptr(), user_ptr, flags) };
    if status == 87 && flags != 0 {
        status = unsafe { WNetAddConnection2W(&resource, pass_wide.as_ptr(), user_ptr, 0) };
    }
    wipe_secret_wide(&mut pass_wide);
    status
}

#[cfg(target_os = "windows")]
fn cancel_conflicting_unc_connections(host: &str, share: Option<&str>) {
    let mut targets = vec![format!("\\\\{host}\\IPC$"), format!("\\\\{host}")];
    if let Some(share_name) = share {
        targets.insert(0, format!("\\\\{host}\\{share_name}"));
    }
    for target in targets {
        let wide: Vec<u16> = target.encode_utf16().chain(Some(0)).collect();
        unsafe {
            WNetCancelConnection2W(wide.as_ptr(), 0, 1);
        }
    }
}

#[cfg(target_os = "windows")]
fn authenticate_network_resource_blocking(
    path: &str,
    username: &str,
    password: &str,
    remember_credentials: bool,
) -> Result<(), String> {
    let normalized = path.trim().replace('/', "\\");
    if !normalized.starts_with("\\\\") || normalized.starts_with("\\\\?\\") {
        return Err("The target must be a valid UNC network path.".to_string());
    }
    let segments: Vec<&str> = normalized[2..]
        .split('\\')
        .filter(|segment| !segment.is_empty())
        .collect();
    let Some(&host) = segments.first() else {
        return Err("The target must include a network server or host name.".to_string());
    };
    let share = segments.get(1).copied();
    let flags = if remember_credentials { 0x0000_1000 } else { 0 }; // CONNECT_CMD_SAVECRED

    let credential_target = match share {
        Some(share_name) => format!("\\\\{host}\\{share_name}"),
        None => format!("\\\\{host}"),
    };
    let candidates: Vec<(String, u32)> = match share {
        Some(share_name) => vec![
            (format!("\\\\{host}\\{share_name}"), 1), // RESOURCETYPE_DISK
            (format!("\\\\{host}\\IPC$"), 0),         // RESOURCETYPE_ANY
            (format!("\\\\{host}"), 0),
        ],
        None => vec![
            (format!("\\\\{host}\\IPC$"), 0), // RESOURCETYPE_ANY
            (format!("\\\\{host}"), 0),
        ],
    };

    let mut last_status = 0u32;
    for (target, res_type) in &candidates {
        let mut status = add_wnet_connection(target, *res_type, username, password, flags);
        if status == 1219 || status == 85 {
            // ERROR_SESSION_CREDENTIAL_CONFLICT or ERROR_ALREADY_ASSIGNED
            cancel_conflicting_unc_connections(host, share);
            status = add_wnet_connection(target, *res_type, username, password, flags);
        }
        if status == 0 {
            if remember_credentials && !username.trim().is_empty() {
                save_windows_domain_credential(
                    &credential_target,
                    username.trim(),
                    password,
                )?;
            }
            return Ok(());
        }
        last_status = status;
        // Try the next target representation only when the target format was rejected (67 / 87 / 50).
        if !matches!(status, 50 | 67 | 87) {
            break;
        }
    }

    Err(format!(
        "NETWORK_AUTH_FAILED:{last_status}:Could not authenticate with \\\\{host} (Windows error {last_status})."
    ))
}

#[cfg(not(target_os = "windows"))]
fn authenticate_network_resource_blocking(
    _path: &str,
    _username: &str,
    _password: &str,
    _remember_credentials: bool,
) -> Result<(), String> {
    Err("SMB authentication is available only on Windows.".to_string())
}

#[tauri::command]
async fn authenticate_network_resource(
    path: String,
    username: String,
    mut password: String,
    remember_credentials: bool,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result =
            authenticate_network_resource_blocking(&path, &username, &password, remember_credentials);
        wipe_secret_string(&mut password);
        result
    })
    .await
    .map_err(|error| format!("Network authentication worker failed: {error}"))?
}

fn normalize_drive_letter_param(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches(['\\', '/']);
    let cleaned = trimmed.strip_suffix(':').unwrap_or(trimmed).trim();
    let mut chars = cleaned.chars();
    let Some(letter) = chars.next() else {
        return Err("Invalid drive letter.".to_string());
    };
    if chars.next().is_some() || !letter.is_ascii_alphabetic() {
        return Err("Invalid drive letter.".to_string());
    }
    Ok(format!("{}:", letter.to_ascii_uppercase()))
}

#[cfg(target_os = "windows")]
fn map_network_drive_blocking(
    remote_path: &str,
    drive_letter: &str,
    reconnect_at_sign_in: bool,
    username: Option<&str>,
    password: Option<&str>,
    remember_credentials: bool,
) -> Result<String, String> {
    let local_drive = normalize_drive_letter_param(drive_letter)?;
    let normalized = remote_path
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_string();
    if !normalized.starts_with("\\\\") || normalized.starts_with("\\\\?\\") {
        return Err("NETWORK_MAP_FAILED:67:The folder must be a valid UNC path (\\\\server\\share).".to_string());
    }
    let segments: Vec<&str> = normalized[2..]
        .split('\\')
        .filter(|segment| !segment.is_empty())
        .collect();
    if segments.len() < 2 {
        return Err("NETWORK_MAP_FAILED:67:The folder must include both a server name and a shared folder (\\\\server\\share).".to_string());
    }
    let host = segments[0];
    let share = segments[1];

    let mut local_wide: Vec<u16> = local_drive.encode_utf16().chain(Some(0)).collect();
    let mut remote_wide: Vec<u16> = normalized.encode_utf16().chain(Some(0)).collect();
    let user_trimmed = username.map(str::trim).filter(|u| !u.is_empty());
    let user_wide: Vec<u16> = user_trimmed
        .unwrap_or_default()
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let mut pass_wide: Vec<u16> = password
        .unwrap_or_default()
        .encode_utf16()
        .chain(Some(0))
        .collect();

    let resource = NetResourceW {
        dw_scope: 0,
        dw_type: 1, // RESOURCETYPE_DISK
        dw_display_type: 0,
        dw_usage: 0,
        lp_local_name: local_wide.as_mut_ptr(),
        lp_remote_name: remote_wide.as_mut_ptr(),
        lp_comment: std::ptr::null_mut(),
        lp_provider: std::ptr::null_mut(),
    };

    let (user_ptr, pass_ptr) = if user_trimmed.is_some() {
        (user_wide.as_ptr(), pass_wide.as_ptr())
    } else {
        (std::ptr::null(), std::ptr::null())
    };

    let mut flags = if reconnect_at_sign_in { 0x0000_0001 } else { 0 }; // CONNECT_UPDATE_PROFILE
    if remember_credentials && user_trimmed.is_some() {
        flags |= 0x0000_1000; // CONNECT_CMD_SAVECRED
    }

    let mut status = unsafe { WNetAddConnection2W(&resource, pass_ptr, user_ptr, flags) };
    if status == 87 && (flags & 0x0000_1000) != 0 {
        let fallback_flags = flags & !0x0000_1000;
        status = unsafe { WNetAddConnection2W(&resource, pass_ptr, user_ptr, fallback_flags) };
    }
    if status == 1219 && user_trimmed.is_some() {
        cancel_conflicting_unc_connections(host, Some(share));
        status = unsafe { WNetAddConnection2W(&resource, pass_ptr, user_ptr, flags & !0x0000_1000) };
    }
    wipe_secret_wide(&mut pass_wide);

    if status == 0 {
        if remember_credentials {
            if let Some(user_value) = user_trimmed {
                let credential_target = format!("\\\\{host}\\{share}");
                save_windows_domain_credential(
                    &credential_target,
                    user_value,
                    password.unwrap_or_default(),
                )?;
            }
        }
        Ok(format!("{local_drive}\\"))
    } else {
        Err(format!(
            "NETWORK_MAP_FAILED:{status}:Could not map {local_drive} to {normalized} (Windows error {status})."
        ))
    }
}

#[cfg(not(target_os = "windows"))]
fn map_network_drive_blocking(
    _remote_path: &str,
    _drive_letter: &str,
    _reconnect_at_sign_in: bool,
    _username: Option<&str>,
    _password: Option<&str>,
    _remember_credentials: bool,
) -> Result<String, String> {
    Err("Network drive mapping is available only on Windows.".to_string())
}

#[tauri::command]
async fn map_network_drive(
    remote_path: String,
    drive_letter: String,
    reconnect_at_sign_in: bool,
    username: Option<String>,
    mut password: Option<String>,
    remember_credentials: bool,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result = map_network_drive_blocking(
            &remote_path,
            &drive_letter,
            reconnect_at_sign_in,
            username.as_deref(),
            password.as_deref(),
            remember_credentials,
        );
        if let Some(value) = password.as_mut() {
            wipe_secret_string(value);
        }
        result
    })
    .await
    .map_err(|error| format!("Map network drive worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
fn disconnect_network_drive_blocking(drive_letter: &str, force: bool) -> Result<(), String> {
    let local_drive = normalize_drive_letter_param(drive_letter)?;
    let wide: Vec<u16> = local_drive.encode_utf16().chain(Some(0)).collect();
    let force_flag = if force { 1 } else { 0 };
    // Try removing both persistent profile mapping (CONNECT_UPDATE_PROFILE = 1) and active session mapping.
    let mut status = unsafe { WNetCancelConnection2W(wide.as_ptr(), 0x0000_0001, force_flag) };
    if status != 0 {
        status = unsafe { WNetCancelConnection2W(wide.as_ptr(), 0, force_flag) };
    }
    if (status == 2401 || status == 2404) && !force {
        // Retry with force when open handles or cached directory handles are held
        status = unsafe { WNetCancelConnection2W(wide.as_ptr(), 0x0000_0001, 1) };
        if status != 0 {
            status = unsafe { WNetCancelConnection2W(wide.as_ptr(), 0, 1) };
        }
    }
    if status == 0 {
        Ok(())
    } else {
        Err(format!(
            "NETWORK_DISCONNECT_FAILED:{status}:Could not disconnect {local_drive} (Windows error {status})."
        ))
    }
}

#[cfg(not(target_os = "windows"))]
fn disconnect_network_drive_blocking(_drive_letter: &str, _force: bool) -> Result<(), String> {
    Err("Network drive disconnection is available only on Windows.".to_string())
}

#[tauri::command]
async fn disconnect_network_drive(drive_letter: String, force: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || disconnect_network_drive_blocking(&drive_letter, force))
        .await
        .map_err(|error| format!("Disconnect network drive worker failed: {error}"))?
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NetworkHostStatus {
    path: String,
    online: bool,
    latency_ms: Option<u64>,
}

fn probe_single_network_host(raw_path: &str) -> Option<NetworkHostStatus> {
    use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
    use std::time::{Duration, Instant};

    let (host, normalized_path) = extract_unc_host_root(raw_path)?;
    let started = Instant::now();
    let Ok(addrs_iter) = (host.as_str(), 445u16).to_socket_addrs() else {
        return Some(NetworkHostStatus {
            path: normalized_path,
            online: false,
            latency_ms: None,
        });
    };
    let mut addrs: Vec<SocketAddr> = addrs_iter.collect();
    addrs.sort_by_key(|addr| if addr.is_ipv4() { 0 } else { 1 });

    for addr in addrs.into_iter().take(3) {
        if TcpStream::connect_timeout(&addr, Duration::from_millis(650)).is_ok() {
            let elapsed = started.elapsed().as_millis() as u64;
            return Some(NetworkHostStatus {
                path: normalized_path,
                online: true,
                latency_ms: Some(elapsed.max(1)),
            });
        }
        let netbios_addr = SocketAddr::new(addr.ip(), 139);
        if TcpStream::connect_timeout(&netbios_addr, Duration::from_millis(350)).is_ok() {
            let elapsed = started.elapsed().as_millis() as u64;
            return Some(NetworkHostStatus {
                path: normalized_path,
                online: true,
                latency_ms: Some(elapsed.max(1)),
            });
        }
    }

    Some(NetworkHostStatus {
        path: normalized_path,
        online: false,
        latency_ms: None,
    })
}

fn probe_network_hosts_blocking(hosts: Vec<String>) -> Vec<NetworkHostStatus> {
    let mut unique_hosts = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for raw in hosts {
        if let Some((_, normalized)) = extract_unc_host_root(&raw) {
            let key = normalized.to_ascii_lowercase();
            if seen.insert(key) {
                unique_hosts.push(normalized);
                if unique_hosts.len() >= 32 {
                    break;
                }
            }
        }
    }
    if unique_hosts.is_empty() {
        return Vec::new();
    }

    let (tx, rx) = std::sync::mpsc::channel::<NetworkHostStatus>();
    let total = unique_hosts.len();
    for host_path in unique_hosts {
        let tx_clone = tx.clone();
        std::thread::spawn(move || {
            if let Some(status) = probe_single_network_host(&host_path) {
                let _ = tx_clone.send(status);
            }
        });
    }
    drop(tx);

    let deadline = std::time::Instant::now() + std::time::Duration::from_millis(1500);
    let mut results = Vec::with_capacity(total);
    for _ in 0..total {
        let Some(remaining) = deadline.checked_duration_since(std::time::Instant::now()) else {
            break;
        };
        match rx.recv_timeout(remaining) {
            Ok(status) => results.push(status),
            Err(_) => break,
        }
    }
    results
}

#[tauri::command]
async fn probe_network_hosts(hosts: Vec<String>) -> Result<Vec<NetworkHostStatus>, String> {
    tauri::async_runtime::spawn_blocking(move || probe_network_hosts_blocking(hosts))
        .await
        .map_err(|error| format!("Network host probe worker failed: {error}"))
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct RecycleBinStatus {
    available: bool,
    item_count: u64,
    total_bytes: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RecycleBinEntry {
    id: String,
    name: String,
    original_path: Option<String>,
    is_folder: bool,
    size: u64,
    deleted_at_ms: Option<u64>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct LoadedRecycleBin {
    entries: Vec<RecycleBinEntry>,
    has_more: bool,
    next_offset: usize,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct RecycleBinRestoreResult {
    restored_ids: Vec<String>,
    failures: Vec<RecycleBinFailure>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecycleBinRestoreRequest {
    id: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RecycleBinFailure {
    path: String,
    error: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RecycleBinRecycled {
    path: String,
    id: String,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct RecycleBinDeleteResult {
    recycled_paths: Vec<String>,
    /* Where each item landed, reported by Windows itself. The undo entry needs these
       identifiers, and looking them up afterwards is not an option: see RecycleProgressSink. */
    recycled: Vec<RecycleBinRecycled>,
    failures: Vec<RecycleBinFailure>,
}

#[cfg(target_os = "windows")]
const CLSID_FILE_OPERATION: windows::core::GUID =
    windows::core::GUID::from_u128(0x3ad0557588574850927711b85bdb8e09);

#[cfg(target_os = "windows")]
const RECYCLE_BIN_PAGE_SIZE: usize = 400;

#[cfg(target_os = "windows")]
fn recycle_bin_property_key(name: &str) -> Result<windows::Win32::Foundation::PROPERTYKEY, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::UI::Shell::PropertiesSystem::PSGetPropertyKeyFromName;

    let wide_name: Vec<u16> = std::ffi::OsStr::new(name)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut key: PROPERTYKEY = unsafe { std::mem::zeroed() };
    unsafe { PSGetPropertyKeyFromName(PCWSTR(wide_name.as_ptr()), &mut key) }
        .map_err(|error| format!("Could not resolve Windows property {name}: {error}"))?;
    Ok(key)
}

#[cfg(target_os = "windows")]
unsafe fn take_shell_string(value: windows::core::PWSTR) -> Result<String, String> {
    use windows::Win32::System::Com::CoTaskMemFree;

    let pointer = value.0;
    if pointer.is_null() {
        return Err("Windows returned an empty Shell string.".to_string());
    }
    let mut length = 0;
    while unsafe { *pointer.add(length) } != 0 {
        length += 1;
    }
    let text = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(pointer, length) });
    unsafe { CoTaskMemFree(Some(pointer.cast())) };
    Ok(text)
}

#[cfg(target_os = "windows")]
fn filetime_to_unix_millis(filetime: windows::Win32::Foundation::FILETIME) -> Option<u64> {
    const WINDOWS_TO_UNIX_EPOCH_100NS: u64 = 116_444_736_000_000_000;
    let ticks = (u64::from(filetime.dwHighDateTime) << 32) | u64::from(filetime.dwLowDateTime);
    ticks
        .checked_sub(WINDOWS_TO_UNIX_EPOCH_100NS)
        .map(|unix_ticks| unix_ticks / 10_000)
}

#[cfg(target_os = "windows")]
fn list_windows_recycle_bin(offset: usize) -> Result<LoadedRecycleBin, String> {
    use windows::core::{w, Interface};
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, IBindCtx, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::System::SystemServices::SFGAO_FOLDER;
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, IShellItem2, SHCreateItemFromParsingName,
        SIGDN_DESKTOPABSOLUTEPARSING,
    };

    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if initialized.is_err() {
        return Err(format!(
            "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
            initialized.0 as u32
        ));
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let recycle_bin: IShellItem =
        unsafe { SHCreateItemFromParsingName(w!("shell:RecycleBinFolder"), None::<&IBindCtx>) }
            .map_err(|error| {
                format!("Could not open the Windows Recycle Bin namespace: {error}")
            })?;
    let enumeration: IEnumShellItems = unsafe {
        recycle_bin.BindToHandler::<_, IEnumShellItems>(None::<&IBindCtx>, &BHID_EnumItems)
    }
    .map_err(|error| format!("Could not enumerate Windows Recycle Bin items: {error}"))?;

    let name_key = recycle_bin_property_key("System.ItemNameDisplay")?;
    let original_location_key = recycle_bin_property_key("System.Recycle.DeletedFrom")?;
    let size_key = recycle_bin_property_key("System.Size")?;
    let deleted_date_key = recycle_bin_property_key("System.Recycle.DateDeleted")?;
    let mut result = LoadedRecycleBin::default();
    let mut skipped = 0_usize;

    loop {
        let mut fetched = 0_u32;
        let mut next_item: [Option<IShellItem>; 1] = [None];
        unsafe { enumeration.Next(&mut next_item, Some(&mut fetched)) }
            .map_err(|error| format!("Could not read Recycle Bin entries: {error}"))?;
        if fetched == 0 {
            break;
        }
        if skipped < offset {
            skipped += 1;
            continue;
        }
        if result.entries.len() == RECYCLE_BIN_PAGE_SIZE {
            result.has_more = true;
            break;
        }

        let shell_item = next_item[0]
            .take()
            .ok_or_else(|| "Windows returned an empty Recycle Bin entry.".to_string())?;
        let shell_item2: IShellItem2 = shell_item
            .cast()
            .map_err(|error| format!("Could not inspect a Recycle Bin entry: {error}"))?;

        let name = unsafe { shell_item2.GetString(&name_key) }
            .map_err(|error| format!("Could not read a Recycle Bin item name: {error}"))?;
        let name = unsafe { take_shell_string(name) }?;
        let parsing_name = unsafe { shell_item2.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING) }
            .map_err(|error| format!("Could not identify a Recycle Bin item: {error}"))?;
        let id = unsafe { take_shell_string(parsing_name) }?;
        let original_location = unsafe { shell_item2.GetString(&original_location_key) }
            .ok()
            .and_then(|value| unsafe { take_shell_string(value) }.ok());
        let original_path = original_location.map(|location| {
            Path::new(&location)
                .join(&name)
                .to_string_lossy()
                .into_owned()
        });
        let is_folder = unsafe { shell_item2.GetAttributes(SFGAO_FOLDER) }
            .map(|attributes| attributes.0 & SFGAO_FOLDER.0 != 0)
            .unwrap_or(false);
        let size = unsafe { shell_item2.GetUInt64(&size_key) }.unwrap_or(0);
        let deleted_at_ms = unsafe { shell_item2.GetFileTime(&deleted_date_key) }
            .ok()
            .and_then(filetime_to_unix_millis);

        result.entries.push(RecycleBinEntry {
            id,
            name,
            original_path,
            is_folder,
            size,
            deleted_at_ms,
        });
    }

    result.next_offset = offset + result.entries.len();
    Ok(result)
}

#[cfg(not(target_os = "windows"))]
fn list_windows_recycle_bin(_offset: usize) -> Result<LoadedRecycleBin, String> {
    Err("The Windows Recycle Bin is available only in the Windows desktop app.".to_string())
}

#[cfg(target_os = "windows")]
fn restore_windows_recycle_bin_item(id: &str) -> Result<(), String> {
    use windows::core::{w, PCSTR, PCWSTR};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CoInitializeEx, CoTaskMemFree, CoUninitialize, IBindCtx, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        Common::ITEMIDLIST, IContextMenu, IShellFolder, IShellItem, IShellItem2, BHID_SFObject,
        CMF_NORMAL, CMINVOKECOMMANDINFO, SHCreateItemFromParsingName, SHCreateItemWithParent,
    };
    use windows::Win32::UI::WindowsAndMessaging::{CreatePopupMenu, DestroyMenu};

    if id.trim().is_empty() || id.len() > 32_768 {
        return Err("The selected Recycle Bin item identifier is invalid.".to_string());
    }

    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if initialized.is_err() {
        return Err(format!(
            "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
            initialized.0 as u32
        ));
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let recycle_bin: IShellItem =
        unsafe { SHCreateItemFromParsingName(w!("shell:RecycleBinFolder"), None::<&IBindCtx>) }
            .map_err(|error| format!("Could not open the Windows Recycle Bin: {error}"))?;
    /* The identifier *is* the desktop parsing name of the item, so the bin folder can resolve it
       directly. Walking the enumeration instead meant reading every entry until the match turned
       up: minutes on a bin with tens of thousands of items, which made undo look frozen. */
    let bin_folder: IShellFolder = unsafe {
        recycle_bin.BindToHandler::<_, IShellFolder>(None::<&IBindCtx>, &BHID_SFObject)
    }
    .map_err(|error| format!("Could not open the Windows Recycle Bin folder: {error}"))?;
    let wide_id: Vec<u16> = id.encode_utf16().chain(Some(0)).collect();
    let mut eaten = 0_u32;
    let mut resolved_pidl: *mut ITEMIDLIST = std::ptr::null_mut();
    unsafe {
        bin_folder.ParseDisplayName(
            HWND::default(),
            None::<&IBindCtx>,
            PCWSTR(wide_id.as_ptr()),
            Some(&mut eaten),
            &mut resolved_pidl,
            std::ptr::null_mut(),
        )
    }
    .map_err(|_| "The Recycle Bin item is no longer available.".to_string())?;
    struct OwnedItemIdList(*mut ITEMIDLIST);
    impl Drop for OwnedItemIdList {
        fn drop(&mut self) {
            unsafe { CoTaskMemFree(Some(self.0.cast())) };
        }
    }
    let child_pidl = OwnedItemIdList(resolved_pidl);
    if child_pidl.0.is_null() {
        return Err("Windows returned an empty Recycle Bin item identifier.".to_string());
    }
    let source_metadata: IShellItem2 =
        unsafe { SHCreateItemWithParent(None, &bin_folder, child_pidl.0.cast_const()) }
            .map_err(|error| format!("Could not inspect the Recycle Bin item: {error}"))?;
    let original_location_key = recycle_bin_property_key("System.Recycle.DeletedFrom")?;
    let name_key = recycle_bin_property_key("System.ItemNameDisplay")?;
    let original_location = unsafe { source_metadata.GetString(&original_location_key) }
        .map_err(|error| format!("The original folder could not be read: {error}"))?;
    let original_location = unsafe { take_shell_string(original_location) }?;
    let item_name = unsafe { source_metadata.GetString(&name_key) }
        .map_err(|error| format!("The original item name could not be read: {error}"))?;
    let item_name = unsafe { take_shell_string(item_name) }?;
    let destination = Path::new(&original_location).join(&item_name);
    validate_recycle_source(&destination)?;
    if destination.exists() {
        return Err("The original location already contains an item with that name.".to_string());
    }
    if !destination.parent().is_some_and(|path| path.is_dir()) {
        return Err("The original folder is no longer available.".to_string());
    }
    let context_menu: IContextMenu = unsafe {
        bin_folder.GetUIObjectOf(HWND::default(), &[child_pidl.0.cast_const()], None)
    }
    .map_err(|error| format!("Could not access the Windows restore command: {error}"))?;
    let menu = unsafe { CreatePopupMenu() }
        .map_err(|error| format!("Could not prepare the Windows restore command: {error}"))?;
    let invoke_result = unsafe {
        let query_result = context_menu.QueryContextMenu(menu, 0, 1, 0x7fff, CMF_NORMAL);
        if query_result.is_err() {
            Err(format!(
                "Could not load the Windows restore command: {query_result}"
            ))
        } else {
            let mut command = CMINVOKECOMMANDINFO::default();
            command.cbSize = std::mem::size_of::<CMINVOKECOMMANDINFO>() as u32;
            command.lpVerb = PCSTR(b"undelete\0".as_ptr());
            command.nShow = 1;
            context_menu
                .InvokeCommand(&command)
                .map_err(|error| format!("Windows could not restore the item: {error}"))
        }
    };
    unsafe {
        let _ = DestroyMenu(menu);
    }
    invoke_result?;
    if !destination.exists() {
        return Err("Windows reported success, but the item was not restored.".to_string());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn restore_windows_recycle_bin_item(_id: &str) -> Result<(), String> {
    Err("The Windows Recycle Bin is available only in the Windows desktop app.".to_string())
}

#[cfg(target_os = "windows")]
fn query_windows_recycle_bin() -> Result<RecycleBinStatus, String> {
    use windows_sys::Win32::UI::Shell::{SHQueryRecycleBinW, SHQUERYRBINFO};

    let mut info = SHQUERYRBINFO {
        cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
        ..Default::default()
    };
    let result = unsafe { SHQueryRecycleBinW(std::ptr::null(), &mut info) };
    if result < 0 {
        return Err(format!(
            "Windows could not query Recycle Bin status (HRESULT 0x{:08X}).",
            result as u32
        ));
    }

    Ok(RecycleBinStatus {
        available: true,
        item_count: info.i64NumItems.max(0) as u64,
        total_bytes: info.i64Size.max(0) as u64,
    })
}

#[cfg(not(target_os = "windows"))]
fn query_windows_recycle_bin() -> Result<RecycleBinStatus, String> {
    Err("The Windows Recycle Bin is available only in the Windows desktop app.".to_string())
}

fn validate_recycle_source(source: &Path) -> Result<(), String> {
    if !source.is_absolute() {
        return Err("Only fully qualified paths can be sent to the Recycle Bin.".to_string());
    }
    if source.components().any(|component| {
        matches!(
            component,
            std::path::Component::Prefix(prefix)
                if matches!(
                    prefix.kind(),
                    std::path::Prefix::UNC(..) | std::path::Prefix::VerbatimUNC(..)
                )
        )
    }) {
        return Err("Network shares cannot be safely sent to the Windows Recycle Bin.".to_string());
    }
    let mut depth = 0_i64;
    for component in source.components() {
        match component {
            std::path::Component::Normal(_) => depth += 1,
            std::path::Component::ParentDir => depth -= 1,
            _ => {}
        }
        if depth < 0 {
            return Err("The path traverses above a filesystem root.".to_string());
        }
    }
    if depth == 0 {
        return Err("A filesystem root cannot be sent to the Recycle Bin.".to_string());
    }
    Ok(())
}

#[tauri::command]
async fn get_recycle_bin_status() -> Result<RecycleBinStatus, String> {
    tauri::async_runtime::spawn_blocking(query_windows_recycle_bin)
        .await
        .map_err(|error| format!("Recycle Bin status worker failed: {error}"))?
}

#[tauri::command]
async fn list_recycle_bin(offset: usize) -> Result<LoadedRecycleBin, String> {
    tauri::async_runtime::spawn_blocking(move || list_windows_recycle_bin(offset))
        .await
        .map_err(|error| format!("Recycle Bin listing worker failed: {error}"))?
}

#[tauri::command]
async fn restore_recycle_bin_items(
    items: Vec<RecycleBinRestoreRequest>,
) -> Result<RecycleBinRestoreResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut result = RecycleBinRestoreResult::default();
        let mut seen = std::collections::HashSet::new();
        for item in items {
            if !seen.insert(item.id.clone()) {
                continue;
            }
            match restore_windows_recycle_bin_item(&item.id) {
                Ok(()) => result.restored_ids.push(item.id),
                Err(error) => {
                    eprintln!("CyberFiles Recycle Bin restore failed: {error}");
                    result.failures.push(RecycleBinFailure {
                        path: item.id,
                        error,
                    });
                }
            }
        }
        Ok(result)
    })
    .await
    .map_err(|error| format!("Recycle Bin restore worker failed: {error}"))?
}

/* Windows tells the caller where each deleted item landed through the IFileOperation progress
   sink, and that is the only affordable way to learn a recycled item's Recycle Bin identifier.
   Reading it back afterwards means enumerating the bin, which walks a Shell page of 400 entries
   reading four properties each — seconds on a bin with tens of thousands of items — and a fresh
   entry lands wherever the enumeration happens to put it, so the lookup usually found nothing
   at all and the undo entry never became usable. */
#[cfg(target_os = "windows")]
#[windows::core::implement(windows::Win32::UI::Shell::IFileOperationProgressSink)]
#[derive(Clone)]
struct RecycleProgressSink {
    /* Shared, because handing the interface to `DeleteItem` consumes the wrapper: the caller
       keeps its own copy to read the results once the operation finishes. */
    recycled: std::sync::Arc<std::sync::Mutex<Vec<(String, String)>>>,
}

#[cfg(target_os = "windows")]
impl RecycleProgressSink {
    fn new() -> Self {
        Self {
            recycled: std::sync::Arc::new(std::sync::Mutex::new(Vec::new())),
        }
    }

    /* Source path paired with the Recycle Bin identifier, in the order Windows reports them. */
    fn take(&self) -> Vec<(String, String)> {
        self.recycled
            .lock()
            .map(|entries| entries.clone())
            .unwrap_or_default()
    }

    fn record(
        &self,
        source: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        created: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) {
        use windows::Win32::UI::Shell::{IShellItem, SIGDN_DESKTOPABSOLUTEPARSING};

        fn parsing_name(item: &IShellItem) -> Option<String> {
            unsafe { item.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING) }
                .ok()
                .and_then(|value| unsafe { take_shell_string(value) }.ok())
        }

        let (Some(source), Some(created)) = (source.as_ref(), created.as_ref()) else {
            return;
        };
        let (Some(source_name), Some(recycled_id)) = (parsing_name(source), parsing_name(created))
        else {
            return;
        };
        if let Ok(mut entries) = self.recycled.lock() {
            entries.push((source_name, recycled_id));
        }
    }
}

#[cfg(target_os = "windows")]
impl windows::Win32::UI::Shell::IFileOperationProgressSink_Impl for RecycleProgressSink_Impl {
    fn StartOperations(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn FinishOperations(&self, _hrresult: windows::core::HRESULT) -> windows::core::Result<()> {
        Ok(())
    }

    fn PreRenameItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PostRenameItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
        _hrrename: windows::core::HRESULT,
        _psinewlycreated: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PreMoveItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psidestinationfolder: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PostMoveItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psidestinationfolder: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
        _hrmove: windows::core::HRESULT,
        _psinewlycreated: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PreCopyItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psidestinationfolder: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PostCopyItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psidestinationfolder: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
        _hrcopy: windows::core::HRESULT,
        _psinewlycreated: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PreDeleteItem(
        &self,
        _dwflags: u32,
        _psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PostDeleteItem(
        &self,
        _dwflags: u32,
        psiitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _hrdelete: windows::core::HRESULT,
        psinewlycreated: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        self.record(psiitem, psinewlycreated);
        Ok(())
    }

    fn PreNewItem(
        &self,
        _dwflags: u32,
        _psidestinationfolder: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PostNewItem(
        &self,
        _dwflags: u32,
        _psidestinationfolder: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _psznewname: &windows::core::PCWSTR,
        _psztemplatename: &windows::core::PCWSTR,
        _dwfileattributes: u32,
        _hrnew: windows::core::HRESULT,
        _psinewitem: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn UpdateProgress(&self, _iworktotal: u32, _iworksofar: u32) -> windows::core::Result<()> {
        Ok(())
    }

    fn ResetTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn PauseTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn ResumeTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn same_shell_path(left: &str, right: &str) -> bool {
    left.replace('/', "\\").eq_ignore_ascii_case(&right.replace('/', "\\"))
}

#[cfg(target_os = "windows")]
fn recycle_path(path: &str) -> Result<Option<String>, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{IUnknown, PCWSTR};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IBindCtx, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        IFileOperation, IFileOperationProgressSink, IShellItem, SHCreateItemFromParsingName,
        FOFX_RECYCLEONDELETE, FOF_NO_UI,
    };

    let source = Path::new(path);
    validate_recycle_source(source)?;
    let metadata = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
    if archive_metadata_is_link_like(&metadata) {
        return Err("Symbolic links are not supported for Recycle Bin operations.".to_string());
    }

    let resolved = source.canonicalize().map_err(|error| error.to_string())?;
    validate_recycle_source(&resolved)?;
    let shell_path = display_path(&resolved);
    let path_bytes = shell_path.as_bytes();
    if path_bytes.len() < 3 || path_bytes[1] != b':' || path_bytes[2] != b'\\' {
        return Err(
            "Only local drive-letter paths can be safely sent to the Recycle Bin.".to_string(),
        );
    }
    let root = format!("{}:\\", path_bytes[0] as char);
    let root_wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
    let drive_type =
        unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(root_wide.as_ptr()) };
    if drive_type != windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED
        && drive_type != windows_sys::Win32::System::WindowsProgramming::DRIVE_REMOVABLE
    {
        return Err(
            "This drive type cannot be safely sent to the Windows Recycle Bin.".to_string(),
        );
    }

    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if initialized.is_err() {
        return Err(format!(
            "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
            initialized.0 as u32
        ));
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let wide_path: Vec<u16> = std::ffi::OsStr::new(&shell_path)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let shell_item: IShellItem =
        unsafe { SHCreateItemFromParsingName(PCWSTR(wide_path.as_ptr()), None::<&IBindCtx>) }
            .map_err(|error| format!("Could not open the selected Shell item: {error}"))?;
    let operation: IFileOperation = unsafe {
        CoCreateInstance(
            &CLSID_FILE_OPERATION,
            None::<&IUnknown>,
            CLSCTX_INPROC_SERVER,
        )
    }
    .map_err(|error| format!("Could not start the Windows file operation: {error}"))?;
    let sink = RecycleProgressSink::new();
    let sink_interface: IFileOperationProgressSink = sink.clone().into();
    unsafe {
        operation
            .SetOperationFlags(FOF_NO_UI | FOFX_RECYCLEONDELETE)
            .map_err(|error| format!("Could not configure Recycle Bin deletion: {error}"))?;
        operation
            .DeleteItem(&shell_item, &sink_interface)
            .map_err(|error| format!("Could not queue Recycle Bin deletion: {error}"))?;
        operation.PerformOperations().map_err(|error| {
            format!("Windows could not move the item to the Recycle Bin: {error}")
        })?;
        if operation
            .GetAnyOperationsAborted()
            .map_err(|error| format!("Could not verify the Recycle Bin operation: {error}"))?
            .as_bool()
        {
            return Err("Windows aborted the Recycle Bin operation.".to_string());
        }
    }
    if resolved.exists() {
        return Err("Windows reported success but the selected item still exists.".to_string());
    }
    Ok(sink
        .take()
        .into_iter()
        .find(|(source, _)| same_shell_path(source, &shell_path))
        .map(|(_, id)| id))
}

#[cfg(not(target_os = "windows"))]
fn recycle_path(_path: &str) -> Result<Option<String>, String> {
    Err("The Windows Recycle Bin is available only in the Windows desktop app.".to_string())
}

#[cfg(target_os = "windows")]
fn push_recycled(
    result: &mut RecycleBinDeleteResult,
    path: String,
    shell_path: &str,
    reported: &[(String, String)],
) {
    result.recycled_paths.push(path.clone());
    if let Some((_, id)) = reported
        .iter()
        .find(|(source, _)| same_shell_path(source, shell_path))
    {
        result.recycled.push(RecycleBinRecycled {
            path,
            id: id.clone(),
        });
    }
}

#[cfg(target_os = "windows")]
fn recycle_paths(paths: Vec<String>) -> RecycleBinDeleteResult {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{IUnknown, PCWSTR};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, IBindCtx, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        IFileOperation, IFileOperationProgressSink, IShellItem, SHCreateItemFromParsingName,
        FOFX_RECYCLEONDELETE, FOF_NO_UI,
    };

    if paths.len() == 1 {
        let path = &paths[0];
        return match recycle_path(path) {
            Ok(recycled_id) => RecycleBinDeleteResult {
                recycled_paths: vec![path.clone()],
                recycled: recycled_id
                    .map(|id| RecycleBinRecycled {
                        path: path.clone(),
                        id,
                    })
                    .into_iter()
                    .collect(),
                failures: Vec::new(),
            },
            Err(error) => RecycleBinDeleteResult {
                recycled_paths: Vec::new(),
                recycled: Vec::new(),
                failures: vec![RecycleBinFailure {
                    path: path.clone(),
                    error,
                }],
            },
        };
    }

    let mut result = RecycleBinDeleteResult::default();
    let mut seen = std::collections::HashSet::new();
    let mut candidates = Vec::new();
    for path in paths {
        if !seen.insert(path.replace('/', "\\").to_lowercase()) {
            continue;
        }
        if windows_portable_devices::is_portable_path(&path) {
            result.failures.push(RecycleBinFailure {
                path,
                error: "Portable devices do not support the Windows Recycle Bin. Use permanent delete instead.".to_string(),
            });
            continue;
        }
        let source = Path::new(&path);
        let prepared = (|| -> Result<(PathBuf, String), String> {
            validate_recycle_source(source)?;
            let metadata = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
            if archive_metadata_is_link_like(&metadata) {
                return Err(
                    "Symbolic links are not supported for Recycle Bin operations.".to_string(),
                );
            }
            let resolved = source.canonicalize().map_err(|error| error.to_string())?;
            validate_recycle_source(&resolved)?;
            let shell_path = display_path(&resolved);
            let path_bytes = shell_path.as_bytes();
            if path_bytes.len() < 3 || path_bytes[1] != b':' || path_bytes[2] != b'\\' {
                return Err(
                    "Only local drive-letter paths can be safely sent to the Recycle Bin."
                        .to_string(),
                );
            }
            let root = format!("{}:\\", path_bytes[0] as char);
            let root_wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
            let drive_type = unsafe {
                windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(root_wide.as_ptr())
            };
            if drive_type != windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED
                && drive_type != windows_sys::Win32::System::WindowsProgramming::DRIVE_REMOVABLE
            {
                return Err(
                    "This drive type cannot be safely sent to the Windows Recycle Bin.".to_string(),
                );
            }
            Ok((resolved, shell_path))
        })();
        match prepared {
            Ok((resolved, shell_path)) => candidates.push((path, resolved, shell_path)),
            Err(error) => result.failures.push(RecycleBinFailure { path, error }),
        }
    }
    if candidates.is_empty() {
        return result;
    }

    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if initialized.is_err() {
        let error = format!(
            "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
            initialized.0 as u32
        );
        result.failures.extend(
            candidates
                .into_iter()
                .map(|(path, _, _)| RecycleBinFailure {
                    path,
                    error: error.clone(),
                }),
        );
        return result;
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let operation: IFileOperation = match unsafe {
        CoCreateInstance(
            &CLSID_FILE_OPERATION,
            None::<&IUnknown>,
            CLSCTX_INPROC_SERVER,
        )
    } {
        Ok(operation) => operation,
        Err(error) => {
            let message = format!("Could not start the Windows file operation: {error}");
            result.failures.extend(
                candidates
                    .into_iter()
                    .map(|(path, _, _)| RecycleBinFailure {
                        path,
                        error: message.clone(),
                    }),
            );
            return result;
        }
    };
    if let Err(error) = unsafe { operation.SetOperationFlags(FOF_NO_UI | FOFX_RECYCLEONDELETE) } {
        let message = format!("Could not configure Recycle Bin deletion: {error}");
        result.failures.extend(
            candidates
                .into_iter()
                .map(|(path, _, _)| RecycleBinFailure {
                    path,
                    error: message.clone(),
                }),
        );
        return result;
    }

    let mut queued = Vec::new();
    let sink = RecycleProgressSink::new();
    let sink_interface: IFileOperationProgressSink = sink.clone().into();
    for (path, resolved, shell_path) in candidates {
        let wide_path: Vec<u16> = std::ffi::OsStr::new(&shell_path)
            .encode_wide()
            .chain(Some(0))
            .collect();
        let shell_item: IShellItem = match unsafe {
            SHCreateItemFromParsingName(PCWSTR(wide_path.as_ptr()), None::<&IBindCtx>)
        } {
            Ok(item) => item,
            Err(error) => {
                result.failures.push(RecycleBinFailure {
                    path,
                    error: format!("Could not open the selected Shell item: {error}"),
                });
                continue;
            }
        };
        match unsafe { operation.DeleteItem(&shell_item, &sink_interface) } {
            Ok(()) => queued.push((path, resolved, shell_path)),
            Err(error) => result.failures.push(RecycleBinFailure {
                path,
                error: format!("Could not queue Recycle Bin deletion: {error}"),
            }),
        }
    }
    if queued.is_empty() {
        return result;
    }

    let operation_error = unsafe { operation.PerformOperations() }
        .err()
        .map(|error| format!("Windows could not move the item to the Recycle Bin: {error}"));
    /* Windows has already reported every item it created by now, whether or not the operation
       as a whole returned an error. */
    let reported = sink.take();
    let aborted = match unsafe { operation.GetAnyOperationsAborted() } {
        Ok(value) => value.as_bool(),
        Err(error) => {
            let message = format!("Could not verify the Recycle Bin operation: {error}");
            for (path, resolved, shell_path) in queued {
                if resolved.exists() {
                    result.failures.push(RecycleBinFailure {
                        path,
                        error: message.clone(),
                    });
                } else {
                    push_recycled(&mut result, path, &shell_path, &reported);
                }
            }
            return result;
        }
    };
    for (path, resolved, shell_path) in queued {
        if !resolved.exists() {
            push_recycled(&mut result, path, &shell_path, &reported);
        } else {
            let error = operation_error.clone().unwrap_or_else(|| {
                if aborted {
                    "Windows aborted the Recycle Bin operation.".to_string()
                } else {
                    "Windows reported success but the selected item still exists.".to_string()
                }
            });
            result.failures.push(RecycleBinFailure { path, error });
        }
    }
    result
}

#[cfg(not(target_os = "windows"))]
fn recycle_paths(paths: Vec<String>) -> RecycleBinDeleteResult {
    RecycleBinDeleteResult {
        recycled_paths: Vec::new(),
        recycled: Vec::new(),
        failures: paths
            .into_iter()
            .map(|path| RecycleBinFailure {
                path,
                error: "The Windows Recycle Bin is available only in the Windows desktop app."
                    .to_string(),
            })
            .collect(),
    }
}

#[tauri::command]
async fn move_to_recycle_bin(paths: Vec<String>) -> Result<RecycleBinDeleteResult, String> {
    Ok(
        tauri::async_runtime::spawn_blocking(move || recycle_paths(paths))
            .await
            .map_err(|error| format!("Recycle Bin worker failed: {error}"))?,
    )
}

fn validate_permanent_delete_source(source: &Path) -> Result<(), String> {
    if !source.is_absolute() {
        return Err("Only fully qualified paths can be permanently deleted.".to_string());
    }
    if source.components().any(|component| {
        matches!(
            component,
            std::path::Component::Prefix(prefix)
                if matches!(
                    prefix.kind(),
                    std::path::Prefix::UNC(..) | std::path::Prefix::VerbatimUNC(..)
                )
        )
    }) {
        return Err("Network shares cannot be permanently deleted through this operation.".to_string());
    }
    let mut depth = 0_i64;
    for component in source.components() {
        match component {
            std::path::Component::Normal(_) => depth += 1,
            std::path::Component::ParentDir => depth -= 1,
            _ => {}
        }
        if depth < 0 {
            return Err("The path traverses above a filesystem root.".to_string());
        }
    }
    if depth == 0 {
        return Err("A filesystem root cannot be permanently deleted.".to_string());
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn permanently_delete_path(path: &str) -> Result<(), String> {
    if windows_portable_devices::is_portable_path(path) {
        return windows_portable_devices::delete_portable_item(path);
    }
    let source = Path::new(path);
    validate_permanent_delete_source(source)?;
    let metadata = fs::symlink_metadata(source).map_err(|error| error.to_string())?;
    if archive_metadata_is_link_like(&metadata) {
        return Err("Symbolic links cannot be permanently deleted through this operation.".to_string());
    }

    let resolved = source.canonicalize().map_err(|error| error.to_string())?;
    validate_permanent_delete_source(&resolved)?;
    let shell_path = display_path(&resolved);
    let bytes = shell_path.as_bytes();
    if bytes.len() < 3 || !bytes[0].is_ascii_alphabetic() || bytes[1] != b':' || bytes[2] != b'\\' {
        return Err("Network shares cannot be permanently deleted through this operation.".to_string());
    }
    let drive: Vec<u16> = shell_path[..3].encode_utf16().chain(Some(0)).collect();
    let kind = unsafe { windows_sys::Win32::Storage::FileSystem::GetDriveTypeW(drive.as_ptr()) };
    if kind != windows_sys::Win32::System::WindowsProgramming::DRIVE_FIXED
        && kind != windows_sys::Win32::System::WindowsProgramming::DRIVE_REMOVABLE
    {
        return Err("Network shares cannot be permanently deleted through this operation.".to_string());
    }
    remove_path_without_following_links(&resolved)?;
    if resolved.exists() {
        return Err("The selected item still exists after deletion.".to_string());
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn permanently_delete_path(_path: &str) -> Result<(), String> {
    Err("Permanent deletion is available only in the Windows desktop app.".to_string())
}

fn permanently_delete_paths(paths: Vec<String>) -> NativeOperationResult {
    let mut result = NativeOperationResult {
        completed_paths: Vec::new(),
        failures: Vec::new(),
    };
    let mut seen = std::collections::HashSet::new();
    for path in paths {
        if !seen.insert(path.to_lowercase()) {
            continue;
        }
        match permanently_delete_path(&path) {
            Ok(()) => result.completed_paths.push(path),
            Err(error) => result.failures.push(NativeOperationFailure { path, error }),
        }
    }
    result
}

#[tauri::command]
async fn permanently_delete_items(paths: Vec<String>) -> Result<NativeOperationResult, String> {
    tauri::async_runtime::spawn_blocking(move || permanently_delete_paths(paths))
        .await
        .map_err(|error| format!("Permanent deletion worker failed: {error}"))
}
#[cfg(target_os = "windows")]
fn empty_windows_recycle_bin() -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{
        SHEmptyRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI, SHERB_NOSOUND,
    };

    let result = unsafe {
        SHEmptyRecycleBinW(
            std::ptr::null_mut(),
            std::ptr::null(),
            SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
        )
    };
    if result < 0 {
        return Err(format!(
            "Windows could not empty the Recycle Bin (HRESULT 0x{:08X}).",
            result as u32
        ));
    }
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn empty_windows_recycle_bin() -> Result<(), String> {
    Err("The Windows Recycle Bin is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn empty_recycle_bin() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(empty_windows_recycle_bin)
        .await
        .map_err(|error| format!("Recycle Bin worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
fn show_windows_file_properties(path: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{SHObjectProperties, SHOP_FILEPATH};

    if windows_portable_devices::is_portable_path(path) {
        return windows_portable_devices::show_portable_properties(path);
    }
    let item_path = Path::new(path);
    if !item_path.is_absolute() {
        return Err("Windows Properties requires a fully qualified filesystem path.".to_string());
    }
    if !item_path.exists() {
        return Err("The selected item no longer exists.".to_string());
    }

    let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    if initialized.is_err() {
        return Err(format!(
            "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
            initialized.0 as u32
        ));
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let wide_path: Vec<u16> = std::ffi::OsStr::new(path)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let opened = unsafe {
        SHObjectProperties(
            None,
            SHOP_FILEPATH,
            PCWSTR(wide_path.as_ptr()),
            PCWSTR::null(),
        )
    };
    if opened.as_bool() {
        Ok(())
    } else {
        Err("Windows could not open the selected item's Properties dialog.".to_string())
    }
}

#[cfg(not(target_os = "windows"))]
fn show_windows_file_properties(_path: &str) -> Result<(), String> {
    Err("Windows Properties is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn open_windows_file_properties(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || show_windows_file_properties(&path))
        .await
        .map_err(|error| format!("Windows Properties worker failed: {error}"))?
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeFileMetadataSnapshot {
    path: String,
    is_folder: bool,
    created_ms: Option<u64>,
    modified_ms: Option<u64>,
    accessed_ms: Option<u64>,
    read_only: bool,
    hidden: bool,
    system: bool,
    raw_attributes: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileMetadataCopyTimeSpec {
    from: String,
    to_created: bool,
    to_modified: bool,
    to_accessed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileMetadataTimeOffsetSpec {
    amount: i64,
    unit: String,
    apply_created: bool,
    apply_modified: bool,
    apply_accessed: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileMetadataUpdateRequest {
    paths: Vec<String>,
    subfolder_depth: Option<u32>,
    include_files: bool,
    include_folders: bool,
    created_ms: Option<u64>,
    modified_ms: Option<u64>,
    accessed_ms: Option<u64>,
    copy_time: Option<FileMetadataCopyTimeSpec>,
    #[serde(default)]
    time_offset: Option<FileMetadataTimeOffsetSpec>,
    read_only: String,
    hidden: String,
    system: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NativeFileMetadataRestoreEntry {
    path: String,
    created_ms: Option<u64>,
    modified_ms: Option<u64>,
    accessed_ms: Option<u64>,
    raw_attributes: u32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileMetadataUpdateResult {
    updated_paths: Vec<String>,
    failures: Vec<NativeOperationFailure>,
    previous_snapshots: Vec<NativeFileMetadataRestoreEntry>,
}

const FILETIME_UNIX_EPOCH_TICKS: u64 = 116_444_736_000_000_000;
const ATTR_READ_ONLY: u32 = 0x1;
const ATTR_HIDDEN: u32 = 0x2;
const ATTR_SYSTEM: u32 = 0x4;
const MAX_METADATA_BATCH_TARGETS: usize = 50_000;

fn unix_millis_to_filetime_parts(ms: u64) -> (u32, u32) {
    let ticks = FILETIME_UNIX_EPOCH_TICKS.saturating_add(ms.saturating_mul(10_000));
    ((ticks & 0xFFFF_FFFF) as u32, (ticks >> 32) as u32)
}

fn filetime_parts_to_unix_millis(low: u32, high: u32) -> Option<u64> {
    let ticks = (u64::from(high) << 32) | u64::from(low);
    ticks
        .checked_sub(FILETIME_UNIX_EPOCH_TICKS)
        .map(|unix_ticks| unix_ticks / 10_000)
}

fn apply_attribute_action(current: u32, bit: u32, action: &str) -> u32 {
    match action {
        "on" => current | bit,
        "off" => current & !bit,
        "toggle" => current ^ bit,
        _ => current,
    }
}

fn compute_updated_file_attributes(current: u32, read_only: &str, hidden: &str, system: &str) -> u32 {
    let mut next = current;
    next = apply_attribute_action(next, ATTR_READ_ONLY, read_only);
    next = apply_attribute_action(next, ATTR_HIDDEN, hidden);
    next = apply_attribute_action(next, ATTR_SYSTEM, system);
    next
}

fn apply_time_offset_ms(base_ms: Option<u64>, amount: i64, unit: &str) -> Option<u64> {
    if amount == 0 {
        return base_ms;
    }
    let unit_ms: i128 = match unit {
        "seconds" => 1_000,
        "minutes" => 60_000,
        "hours" => 3_600_000,
        "days" => 86_400_000,
        _ => return base_ms,
    };
    let ms = base_ms?;
    let delta = i128::from(amount).saturating_mul(unit_ms);
    let shifted = i128::from(ms).saturating_add(delta).clamp(0, i128::from(u64::MAX));
    Some(shifted as u64)
}

fn collect_metadata_target_paths(
    roots: &[String],
    subfolder_depth: Option<u32>,
    include_files: bool,
    include_folders: bool,
) -> Vec<PathBuf> {
    use std::collections::HashSet;

    fn push_unique_target(targets: &mut Vec<PathBuf>, seen: &mut HashSet<String>, path: PathBuf) {
        if targets.len() >= MAX_METADATA_BATCH_TARGETS {
            return;
        }
        let key = display_path(&path).to_ascii_lowercase();
        if seen.insert(key) {
            targets.push(path);
        }
    }

    let mut targets = Vec::new();
    let mut seen = HashSet::new();

    let mut walk_dirs: Vec<(PathBuf, u32)> = Vec::new();
    for raw in roots {
        let expanded = expand_windows_environment_path(raw);
        if expanded.is_empty()
            || expanded.starts_with("::")
            || windows_portable_devices::is_portable_path(&expanded)
            || is_unc_server_root(&expanded).is_some()
        {
            continue;
        }
        let candidate = PathBuf::from(&expanded);
        let Ok(metadata) = fs::symlink_metadata(&candidate) else {
            continue;
        };
        let is_dir = metadata.is_dir();
        if subfolder_depth.is_none() {
            push_unique_target(&mut targets, &mut seen, candidate);
            continue;
        }
        if is_dir {
            if include_folders {
                push_unique_target(&mut targets, &mut seen, candidate.clone());
            }
            walk_dirs.push((candidate, 1));
        } else if include_files {
            push_unique_target(&mut targets, &mut seen, candidate);
        }
    }

    let Some(max_depth) = subfolder_depth else {
        return targets;
    };

    while let Some((dir, depth)) = walk_dirs.pop() {
        if targets.len() >= MAX_METADATA_BATCH_TARGETS {
            break;
        }
        let Ok(children) = fs::read_dir(&dir) else {
            continue;
        };
        for child in children.flatten() {
            if targets.len() >= MAX_METADATA_BATCH_TARGETS {
                break;
            }
            let entry_path = child.path();
            let Ok(metadata) = fs::symlink_metadata(&entry_path) else {
                continue;
            };
            if metadata.file_type().is_symlink() {
                continue;
            }
            #[cfg(target_os = "windows")]
            {
                use std::os::windows::fs::MetadataExt;
                if metadata.file_attributes() & 0x400 != 0 {
                    continue;
                }
            }
            if metadata.is_dir() {
                if include_folders {
                    push_unique_target(&mut targets, &mut seen, entry_path.clone());
                }
                if max_depth == 0 || depth < max_depth {
                    walk_dirs.push((entry_path, depth + 1));
                }
            } else if include_files {
                push_unique_target(&mut targets, &mut seen, entry_path);
            }
        }
    }

    targets
}

#[cfg(target_os = "windows")]
fn read_native_file_metadata(path: &Path) -> Result<NativeFileMetadataSnapshot, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, GetFileAttributesW, GetFileTime, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, INVALID_FILE_ATTRIBUTES,
        OPEN_EXISTING,
    };

    const FILE_READ_ATTRIBUTES_ACCESS: u32 = 0x0080;
    const ATTR_DIRECTORY: u32 = 0x10;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let raw_attributes = unsafe { GetFileAttributesW(wide.as_ptr()) };
    if raw_attributes == INVALID_FILE_ATTRIBUTES {
        return Err(format!("Cannot read attributes: {}", io::Error::last_os_error()));
    }

    let handle = unsafe {
        CreateFileW(
            wide.as_ptr(),
            FILE_READ_ATTRIBUTES_ACCESS,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            std::ptr::null(),
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS,
            std::ptr::null_mut(),
        )
    };
    if handle.is_null() || handle == INVALID_HANDLE_VALUE {
        return Err(format!("Cannot open handle: {}", io::Error::last_os_error()));
    }

    let mut created = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let mut accessed = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let mut modified = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let time_ok = unsafe { GetFileTime(handle, &mut created, &mut accessed, &mut modified) != 0 };
    unsafe {
        CloseHandle(handle);
    }
    if !time_ok {
        return Err(format!("Cannot read file times: {}", io::Error::last_os_error()));
    }

    Ok(NativeFileMetadataSnapshot {
        path: display_path(path),
        is_folder: raw_attributes & ATTR_DIRECTORY != 0,
        created_ms: filetime_parts_to_unix_millis(created.dwLowDateTime, created.dwHighDateTime),
        modified_ms: filetime_parts_to_unix_millis(modified.dwLowDateTime, modified.dwHighDateTime),
        accessed_ms: filetime_parts_to_unix_millis(accessed.dwLowDateTime, accessed.dwHighDateTime),
        read_only: raw_attributes & ATTR_READ_ONLY != 0,
        hidden: raw_attributes & ATTR_HIDDEN != 0,
        system: raw_attributes & ATTR_SYSTEM != 0,
        raw_attributes,
    })
}

#[cfg(not(target_os = "windows"))]
fn read_native_file_metadata(_path: &Path) -> Result<NativeFileMetadataSnapshot, String> {
    Err("File metadata editing is available only in the Windows desktop app.".to_string())
}

#[cfg(target_os = "windows")]
fn write_native_file_metadata(
    path: &Path,
    created_ms: Option<u64>,
    modified_ms: Option<u64>,
    accessed_ms: Option<u64>,
    target_attrs: u32,
    current_attrs: u32,
) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, SetFileAttributesW, SetFileTime, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };

    const FILE_WRITE_ATTRIBUTES_ACCESS: u32 = 0x0100;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let has_time_update = created_ms.is_some() || modified_ms.is_some() || accessed_ms.is_some();
    let mut temporarily_cleared_readonly = false;

    if has_time_update && (current_attrs & ATTR_READ_ONLY != 0) {
        let cleared = current_attrs & !ATTR_READ_ONLY;
        if unsafe { SetFileAttributesW(wide.as_ptr(), cleared) == 0 } {
            return Err(format!("Cannot clear Read-Only attribute: {}", io::Error::last_os_error()));
        }
        temporarily_cleared_readonly = true;
    }

    if has_time_update {
        let handle = unsafe {
            CreateFileW(
                wide.as_ptr(),
                FILE_WRITE_ATTRIBUTES_ACCESS,
                FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_FLAG_BACKUP_SEMANTICS,
                std::ptr::null_mut(),
            )
        };
        if handle.is_null() || handle == INVALID_HANDLE_VALUE {
            let err = io::Error::last_os_error();
            if temporarily_cleared_readonly {
                unsafe {
                    SetFileAttributesW(wide.as_ptr(), current_attrs);
                }
            }
            return Err(format!("Cannot open handle for time update: {err}"));
        }

        let to_filetime = |ms: u64| {
            let (low, high) = unix_millis_to_filetime_parts(ms);
            FILETIME {
                dwLowDateTime: low,
                dwHighDateTime: high,
            }
        };
        let created_ft = created_ms.map(to_filetime);
        let accessed_ft = accessed_ms.map(to_filetime);
        let modified_ft = modified_ms.map(to_filetime);
        let created_ptr = created_ft.as_ref().map_or(std::ptr::null(), |ft| ft as *const FILETIME);
        let accessed_ptr = accessed_ft.as_ref().map_or(std::ptr::null(), |ft| ft as *const FILETIME);
        let modified_ptr = modified_ft.as_ref().map_or(std::ptr::null(), |ft| ft as *const FILETIME);
        let time_ok = unsafe { SetFileTime(handle, created_ptr, accessed_ptr, modified_ptr) != 0 };
        let time_err = if time_ok { None } else { Some(io::Error::last_os_error()) };
        unsafe {
            CloseHandle(handle);
        }
        if let Some(err) = time_err {
            if temporarily_cleared_readonly {
                unsafe {
                    SetFileAttributesW(wide.as_ptr(), current_attrs);
                }
            }
            return Err(format!("Cannot update file timestamps: {err}"));
        }
    }

    if target_attrs != current_attrs || temporarily_cleared_readonly {
        if unsafe { SetFileAttributesW(wide.as_ptr(), target_attrs) == 0 } {
            return Err(format!("Cannot update file attributes: {}", io::Error::last_os_error()));
        }
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn write_native_file_metadata(
    _path: &Path,
    _created_ms: Option<u64>,
    _modified_ms: Option<u64>,
    _accessed_ms: Option<u64>,
    _target_attrs: u32,
    _current_attrs: u32,
) -> Result<(), String> {
    Err("File metadata editing is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn inspect_file_metadata_batch(paths: Vec<String>) -> Result<Vec<NativeFileMetadataSnapshot>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let targets = collect_metadata_target_paths(&paths, None, true, true);
        let mut snapshots = Vec::with_capacity(targets.len());
        for target in targets {
            if let Ok(snapshot) = read_native_file_metadata(&target) {
                snapshots.push(snapshot);
            }
        }
        snapshots
    })
    .await
    .map_err(|error| format!("Metadata inspection worker failed: {error}"))
}

#[tauri::command]
async fn update_file_metadata_batch(request: FileMetadataUpdateRequest) -> Result<FileMetadataUpdateResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let targets = collect_metadata_target_paths(
            &request.paths,
            request.subfolder_depth,
            request.include_files,
            request.include_folders,
        );
        let mut updated_paths = Vec::new();
        let mut failures = Vec::new();
        let mut previous_snapshots = Vec::new();

        for target in targets {
            let shown_path = display_path(&target);
            let snapshot = match read_native_file_metadata(&target) {
                Ok(snapshot) => snapshot,
                Err(error) => {
                    failures.push(NativeOperationFailure { path: shown_path, error });
                    continue;
                }
            };

            let (mut desired_created, mut desired_modified, mut desired_accessed) = if let Some(copy_spec) = &request.copy_time {
                let source_ms = match copy_spec.from.as_str() {
                    "created" => snapshot.created_ms,
                    "modified" => snapshot.modified_ms,
                    "accessed" => snapshot.accessed_ms,
                    _ => None,
                };
                (
                    if copy_spec.to_created { source_ms } else { request.created_ms },
                    if copy_spec.to_modified { source_ms } else { request.modified_ms },
                    if copy_spec.to_accessed { source_ms } else { request.accessed_ms },
                )
            } else {
                (request.created_ms, request.modified_ms, request.accessed_ms)
            };

            if let Some(offset) = &request.time_offset {
                if offset.amount != 0 {
                    if offset.apply_created {
                        desired_created = apply_time_offset_ms(desired_created.or(snapshot.created_ms), offset.amount, &offset.unit);
                    }
                    if offset.apply_modified {
                        desired_modified = apply_time_offset_ms(desired_modified.or(snapshot.modified_ms), offset.amount, &offset.unit);
                    }
                    if offset.apply_accessed {
                        desired_accessed = apply_time_offset_ms(desired_accessed.or(snapshot.accessed_ms), offset.amount, &offset.unit);
                    }
                }
            }

            let write_created = desired_created.filter(|ms| Some(*ms) != snapshot.created_ms);
            let write_modified = desired_modified.filter(|ms| Some(*ms) != snapshot.modified_ms);
            let write_accessed = desired_accessed.filter(|ms| Some(*ms) != snapshot.accessed_ms);
            let next_attrs = compute_updated_file_attributes(
                snapshot.raw_attributes,
                &request.read_only,
                &request.hidden,
                &request.system,
            );

            if write_created.is_none()
                && write_modified.is_none()
                && write_accessed.is_none()
                && next_attrs == snapshot.raw_attributes
            {
                updated_paths.push(snapshot.path);
                continue;
            }

            match write_native_file_metadata(
                &target,
                write_created,
                write_modified,
                write_accessed,
                next_attrs,
                snapshot.raw_attributes,
            ) {
                Ok(()) => {
                    updated_paths.push(snapshot.path.clone());
                    previous_snapshots.push(NativeFileMetadataRestoreEntry {
                        path: snapshot.path,
                        created_ms: snapshot.created_ms,
                        modified_ms: snapshot.modified_ms,
                        accessed_ms: snapshot.accessed_ms,
                        raw_attributes: snapshot.raw_attributes,
                    });
                }
                Err(error) => failures.push(NativeOperationFailure { path: shown_path, error }),
            }
        }

        FileMetadataUpdateResult {
            updated_paths,
            failures,
            previous_snapshots,
        }
    })
    .await
    .map_err(|error| format!("Metadata update worker failed: {error}"))
}

#[tauri::command]
async fn restore_file_metadata_batch(
    entries: Vec<NativeFileMetadataRestoreEntry>,
) -> Result<FileMetadataUpdateResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut updated_paths = Vec::new();
        let mut failures = Vec::new();
        let previous_snapshots = Vec::new();

        for entry in entries {
            let expanded = expand_windows_environment_path(&entry.path);
            let target = PathBuf::from(&expanded);
            let shown_path = display_path(&target);
            let current = match read_native_file_metadata(&target) {
                Ok(snapshot) => snapshot,
                Err(error) => {
                    failures.push(NativeOperationFailure { path: shown_path, error });
                    continue;
                }
            };
            match write_native_file_metadata(
                &target,
                entry.created_ms,
                entry.modified_ms,
                entry.accessed_ms,
                entry.raw_attributes,
                current.raw_attributes,
            ) {
                Ok(()) => updated_paths.push(shown_path),
                Err(error) => failures.push(NativeOperationFailure { path: shown_path, error }),
            }
        }

        FileMetadataUpdateResult {
            updated_paths,
            failures,
            previous_snapshots,
        }
    })
    .await
    .map_err(|error| format!("Metadata restore worker failed: {error}"))
}

#[cfg(target_os = "windows")]
fn open_file_using_windows_default_app(path: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let resolved = if windows_portable_devices::is_portable_path(path) {
        windows_portable_devices::stage_portable_file_to_temp(path, None)?
    } else {
        let source = Path::new(path);
        if !source.is_absolute() {
            return Err("Only fully qualified file paths can be opened.".to_string());
        }
        let resolved = source
            .canonicalize()
            .map_err(|error| format!("Could not resolve the selected file: {error}"))?;
        if !resolved.is_file() {
            return Err("The selected file is no longer available.".to_string());
        }
        resolved
    };
    let initialized =
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
    if initialized.is_err() {
        return Err(format!(
            "Could not initialize the Windows Shell apartment (HRESULT 0x{:08X}).",
            initialized.0 as u32
        ));
    }
    struct ComApartment;
    impl Drop for ComApartment {
        fn drop(&mut self) {
            unsafe { CoUninitialize() };
        }
    }
    let _apartment = ComApartment;

    let verb: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
    let wide_path: Vec<u16> = resolved.as_os_str().encode_wide().chain(Some(0)).collect();
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(wide_path.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    let result_code = result.0 as isize;
    if result_code > 32 {
        Ok(())
    } else {
        Err(format!(
            "Windows could not open the file with its default app (ShellExecute error {result_code})."
        ))
    }
}

#[cfg(not(target_os = "windows"))]
fn open_file_using_windows_default_app(_path: &str) -> Result<(), String> {
    Err(
        "Opening files with a Windows default app is available only in the Windows desktop app."
            .to_string(),
    )
}

#[tauri::command]
async fn open_file_with_default_app(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || open_file_using_windows_default_app(&path))
        .await
        .map_err(|error| format!("Windows file-open worker failed: {error}"))?
}

/// What a typed address points at, so the renderer can decide between opening
/// a file with its default app and navigating into a folder.
///
/// The address bar used to send everything through navigation, so pasting an
/// absolute file path only produced "The selected location is not a folder".
/// The suffix is not enough to tell them apart (`report.final` is a file,
/// a folder may contain dots), so the decision is made from the filesystem
/// metadata here and the renderer only receives the answer.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AddressTargetInfo {
    kind: String,
    /// Canonical path when the item exists; the raw path otherwise.
    resolved_path: String,
    /// True when the typed path exists but is not a folder or a regular file.
    is_other: bool,
}

/// The classification itself, separated from the Tauri command so it can be
/// tested without an application handle.
fn classify_address_target(path: &str) -> Result<AddressTargetInfo, String> {
    let expanded = expand_windows_environment_path(path);
    if windows_portable_devices::is_portable_path(&expanded) {
        /* A portable device has no filesystem path to stat, so the last
           segment decides: a name with an extension is a file and is opened
           with its default app, anything else is a storage folder and
           navigates. */
        let looks_like_file = Path::new(&expanded)
            .extension()
            .and_then(|value| value.to_str())
            .is_some_and(|extension| !extension.is_empty());
        return Ok(AddressTargetInfo {
            kind: if looks_like_file { "file".to_string() } else { "folder".to_string() },
            resolved_path: expanded,
            is_other: false,
        });
    }
    let requested = Path::new(&expanded);
    if !requested.is_absolute() {
        return Err("Only fully qualified paths can be opened from the address bar.".to_string());
    }
    let metadata =
        fs::symlink_metadata(requested).map_err(|error| format!("Cannot inspect the address: {error}"))?;
    if metadata.file_type().is_symlink() {
        return Err("Symbolic links are not opened from the address bar.".to_string());
    }
    let resolved = fs::canonicalize(requested).unwrap_or_else(|_| requested.to_path_buf());
    let resolved_path = resolved.to_string_lossy().into_owned();
    if resolved.is_dir() {
        return Ok(AddressTargetInfo { kind: "folder".to_string(), resolved_path, is_other: false });
    }
    if resolved.is_file() {
        return Ok(AddressTargetInfo { kind: "file".to_string(), resolved_path, is_other: false });
    }
    Ok(AddressTargetInfo { kind: "other".to_string(), resolved_path, is_other: true })
}

#[tauri::command]
async fn describe_address_target(path: String) -> Result<AddressTargetInfo, String> {
    tauri::async_runtime::spawn_blocking(move || classify_address_target(&path))
        .await
        .map_err(|error| format!("Address inspection worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
fn launch_recycle_bin_in_explorer() -> Result<(), String> {
    std::process::Command::new("explorer.exe")
        .arg("shell:RecycleBinFolder")
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open the Windows Recycle Bin: {error}"))
}

#[cfg(not(target_os = "windows"))]
fn launch_recycle_bin_in_explorer() -> Result<(), String> {
    Err("The Windows Recycle Bin is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn open_recycle_bin_in_explorer() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(launch_recycle_bin_in_explorer)
        .await
        .map_err(|error| format!("Recycle Bin launch worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
fn reveal_folder_in_explorer(path: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::{w, PCWSTR};
    use windows::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_CLASSNAME, SHELLEXECUTEINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    if windows_portable_devices::is_portable_path(path) {
        return windows_portable_devices::open_portable_in_windows_explorer(path);
    }
    let folder = resolve_accessible_directory(path)?;
    let clean_folder = display_path(&folder);
    let initialized =
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) };
    struct ComApartment(bool);
    impl Drop for ComApartment {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }
    let _apartment = ComApartment(initialized.is_ok());

    // Invoke the "open" verb on the "Folder" class (`HKCR\Folder\shell\open`) rather than
    // spawning `explorer.exe <path>`, which would delegate to `Directory\shell`'s default verb
    // and loop back into CyberFiles when CyberFiles is the default folder handler.
    let wide_path: Vec<u16> = std::ffi::OsStr::new(&clean_folder)
        .encode_wide()
        .chain(Some(0))
        .collect();
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_CLASSNAME,
        lpVerb: w!("open"),
        lpFile: PCWSTR(wide_path.as_ptr()),
        lpClass: w!("Folder"),
        nShow: SW_SHOWNORMAL.0,
        ..Default::default()
    };
    if unsafe { ShellExecuteExW(&mut info) }.is_ok() {
        return Ok(());
    }
    std::process::Command::new("explorer.exe")
        .arg(&clean_folder)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open Windows File Explorer: {error}"))
}

#[cfg(not(target_os = "windows"))]
fn reveal_folder_in_explorer(_path: &str) -> Result<(), String> {
    Err("Windows File Explorer is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn open_folder_in_windows_explorer(path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || reveal_folder_in_explorer(&path))
        .await
        .map_err(|error| format!("Explorer launch worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
fn launch_terminal_in_folder(path: &str, terminal: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let folder = Path::new(path)
        .canonicalize()
        .map_err(|error| format!("Could not resolve the current folder: {error}"))?;
    if !folder.is_dir() {
        return Err("The active location is not an available folder.".to_string());
    }
    if !terminal_directory_was_listed(&folder) {
        return Err("Open the folder in CyberFiles before launching a terminal there.".to_string());
    }
    let (executable, elevated) = match terminal {
        "cmd" => ("cmd.exe", false),
        "cmd-admin" => ("cmd.exe", true),
        "powershell" => ("powershell.exe", false),
        "powershell-admin" => ("powershell.exe", true),
        _ => return Err("The selected terminal option is invalid.".to_string()),
    };

    if elevated {
        let clean_folder = display_path(&folder);
        let parameters = if terminal == "cmd-admin" {
            let escaped = clean_folder.replace('"', "\"\"");
            format!("/s /k \"cd /d \"{escaped}\"\"")
        } else {
            let escaped = clean_folder.replace('\'', "''");
            format!("-NoExit -Command \"Set-Location -LiteralPath '{escaped}'\"")
        };
        let verb: Vec<u16> = "runas".encode_utf16().chain(Some(0)).collect();
        let parameters_wide: Vec<u16> = parameters.encode_utf16().chain(Some(0)).collect();
        let folder_wide: Vec<u16> = std::ffi::OsStr::new(&clean_folder).encode_wide().chain(Some(0)).collect();
        let executable_wide: Vec<u16> = executable.encode_utf16().chain(Some(0)).collect();

        let result = unsafe {
            ShellExecuteW(
                None,
                PCWSTR(verb.as_ptr()),
                PCWSTR(executable_wide.as_ptr()),
                PCWSTR(parameters_wide.as_ptr()),
                PCWSTR(folder_wide.as_ptr()),
                SW_SHOWNORMAL,
            )
        };
        let result_code = result.0 as isize;
        if result_code > 32 {
            return Ok(());
        }
        return Err(format!(
            "Windows could not start the elevated terminal (ShellExecute error {result_code})."
        ));
    }

    use std::os::windows::process::CommandExt;
    std::process::Command::new(executable)
        .current_dir(display_path(&folder))
        .creation_flags(0x00000010)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Could not open the terminal here: {error}"))
}

#[cfg(not(target_os = "windows"))]
fn launch_terminal_in_folder(_path: &str, _terminal: &str) -> Result<(), String> {
    Err("Windows terminals are available only in the Windows desktop app.".to_string())
}

fn require_main_window(window: &tauri::WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("This action is available only from the main CyberFiles window.".to_string())
    }
}

#[tauri::command]
async fn open_terminal_here(
    window: tauri::WebviewWindow,
    path: String,
    terminal: String,
) -> Result<(), String> {
    require_main_window(&window)?;
    tauri::async_runtime::spawn_blocking(move || launch_terminal_in_folder(&path, &terminal))
        .await
        .map_err(|error| format!("Terminal launch worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
fn list_windows_special_folders_native() -> Vec<WindowsSpecialFolder> {
    let windows_dir = std::env::var_os("WINDIR")
        .or_else(|| std::env::var_os("SystemRoot"))
        .map(PathBuf::from);
    let app_data = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .and_then(|path| path.parent().map(Path::to_path_buf))
        .or_else(|| {
            std::env::var_os("USERPROFILE").map(|path| PathBuf::from(path).join("AppData"))
        });
    let mut candidates: Vec<(&str, Option<PathBuf>)> = vec![
        (
            "programFilesX86",
            std::env::var_os("ProgramFiles(x86)").map(PathBuf::from),
        ),
        (
            "programFiles",
            std::env::var_os("ProgramW6432")
                .or_else(|| std::env::var_os("ProgramFiles"))
                .map(PathBuf::from),
        ),
        ("appData", app_data),
        (
            "programData",
            std::env::var_os("ProgramData").map(PathBuf::from),
        ),
        (
            "system32",
            windows_dir.as_ref().map(|path| path.join("System32")),
        ),
        ("windows", windows_dir.clone()),
    ];
    let mut folders = Vec::new();
    for (id, path) in candidates.drain(..) {
        let Some(path) = path.filter(|path| path.is_dir()) else {
            continue;
        };
        let display = display_path(&path);
        if folders
            .iter()
            .any(|folder: &WindowsSpecialFolder| folder.path.eq_ignore_ascii_case(&display))
        {
            continue;
        }
        folders.push(WindowsSpecialFolder {
            id: id.to_string(),
            path: display,
            is_file: false,
        });
    }
    if let Some(hosts) = windows_dir
        .map(|path| {
            path.join("System32")
                .join("drivers")
                .join("etc")
                .join("hosts")
        })
        .filter(|path| path.is_file())
    {
        folders.push(WindowsSpecialFolder {
            id: "editHosts".to_string(),
            path: display_path(&hosts),
            is_file: true,
        });
    }
    folders
}

#[cfg(not(target_os = "windows"))]
fn list_windows_special_folders_native() -> Vec<WindowsSpecialFolder> {
    Vec::new()
}

#[tauri::command]
async fn list_windows_special_folders() -> Result<Vec<WindowsSpecialFolder>, String> {
    tauri::async_runtime::spawn_blocking(list_windows_special_folders_native)
        .await
        .map_err(|error| format!("Windows locations worker failed: {error}"))
}

#[cfg(target_os = "windows")]
fn edit_windows_hosts_file() -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let windows_dir = std::env::var_os("WINDIR")
        .or_else(|| std::env::var_os("SystemRoot"))
        .map(PathBuf::from)
        .ok_or_else(|| "Could not find the Windows folder.".to_string())?;
    let hosts = windows_dir
        .join("System32")
        .join("drivers")
        .join("etc")
        .join("hosts");
    if !hosts.is_file() {
        return Err("The Windows hosts file is not available.".to_string());
    }
    let verb: Vec<u16> = "runas".encode_utf16().chain(Some(0)).collect();
    let executable: Vec<u16> = "notepad.exe".encode_utf16().chain(Some(0)).collect();
    let arguments: Vec<u16> = format!("\"{}\"", hosts.to_string_lossy())
        .encode_utf16()
        .chain(Some(0))
        .collect();
    let working_dir: Vec<u16> = hosts
        .parent()
        .unwrap_or(&windows_dir)
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect();
    let result = unsafe {
        ShellExecuteW(
            None,
            PCWSTR(verb.as_ptr()),
            PCWSTR(executable.as_ptr()),
            PCWSTR(arguments.as_ptr()),
            PCWSTR(working_dir.as_ptr()),
            SW_SHOWNORMAL,
        )
    };
    let result_code = result.0 as isize;
    if result_code > 32 {
        Ok(())
    } else {
        Err(format!("Windows could not open the hosts file as administrator (ShellExecute error {result_code})."))
    }
}

#[cfg(not(target_os = "windows"))]
fn edit_windows_hosts_file() -> Result<(), String> {
    Err("Editing the Windows hosts file is available only in the Windows desktop app.".to_string())
}

#[tauri::command]
async fn edit_hosts_file(window: tauri::WebviewWindow) -> Result<(), String> {
    require_main_window(&window)?;
    tauri::async_runtime::spawn_blocking(edit_windows_hosts_file)
        .await
        .map_err(|error| format!("Hosts file worker failed: {error}"))?
}

// ─── Windows integration: launch context, autostart and Explorer menu ──────
//
// The remembered values live in the registry, which is also the source of
// truth the Settings toggles read back, so a reinstall or a manual registry
// edit can never leave the UI disagreeing with what Windows will actually do.

/// How this process was launched. `--startup` is only ever present in the
/// Windows Run entry, so the session can tell a boot launch apart from a
/// manual one. A directory argument comes from the Windows shell or the CLI.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct LaunchContext {
    startup: bool,
    win_e: bool,
    target_path: Option<String>,
}

static LAUNCH_CONTEXT: OnceLock<LaunchContext> = OnceLock::new();

const AUTOSTART_RUN_KEY: &str = "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run";
const AUTOSTART_RUN_VALUE: &str = "CyberFiles";
const EXPLORER_MENU_DIRECTORY_KEY: &str =
    "HKCU\\Software\\Classes\\Directory\\shell\\OpenInCyberFiles";
const EXPLORER_MENU_BACKGROUND_KEY: &str =
    "HKCU\\Software\\Classes\\Directory\\Background\\shell\\OpenInCyberFiles";
const EXPLORER_MENU_LABEL: &str = "Open in CyberFiles";

fn clean_path_argument(raw: &str) -> Option<String> {
    let trimmed = raw.trim().trim_matches('"');
    if trimmed.is_empty() {
        return None;
    }
    // A late shortcut can arrive with literal `%VAR%` tokens (e.g. a .lnk target
    // style path or a custom protocol line); expand them the same way dialogs
    // and the address bar do, before the existence checks.
    let trimmed = expand_windows_environment_path(trimmed);
    let path = Path::new(&trimmed);
    if path.is_dir() {
        return Some(trimmed.to_string());
    }
    let stripped = trimmed.trim_end_matches(['"', '\\', '/']);
    if !stripped.is_empty() {
        let p = Path::new(stripped);
        if p.is_dir() {
            return Some(p.to_string_lossy().to_string());
        }
    }
    if stripped.len() == 2 && stripped.ends_with(':') {
        let with_slash = format!("{}\\", stripped);
        if Path::new(&with_slash).is_dir() {
            return Some(with_slash);
        }
    }
    None
}

fn parse_launch_context() -> LaunchContext {
    let mut arguments = std::env::args_os().skip(1).peekable();
    #[cfg(target_os = "windows")]
    if arguments.peek().is_some_and(|argument| argument == "--shell-folder") {
        return LaunchContext {
            startup: false,
            win_e: false,
            target_path: arguments.nth(1).and_then(|argument| {
                windows_folder_handler::shell_folder_argument(&argument.to_string_lossy())
            }),
        };
    }
    let mut startup = false;
    let mut win_e = false;
    let mut target_path: Option<String> = None;
    for argument in arguments {
        let argument = argument.to_string_lossy().to_string();
        if argument == "--startup" {
            startup = true;
            continue;
        }
        if argument == "--win-e" {
            win_e = true;
            continue;
        }
        if argument.starts_with('-') || target_path.is_some() {
            continue;
        }
        if let Some(valid_path) = clean_path_argument(&argument) {
            target_path = Some(valid_path);
        }
    }
    LaunchContext {
        startup,
        win_e,
        target_path,
    }
}

#[cfg(target_os = "windows")]
fn run_reg_command(arguments: &[&str]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let output = Command::new("reg")
        .args(arguments)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("reg.exe failed: {error}"))?;
    if output.status.success() {
        Ok(())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).trim().to_string())
    }
}

#[cfg(not(target_os = "windows"))]
fn run_reg_command(arguments: &[&str]) -> Result<(), String> {
    let _ = arguments;
    Err("Registry integration is only available on Windows.".to_string())
}

#[cfg(target_os = "windows")]
fn query_reg_value(key: &str, value_name: Option<&str>) -> bool {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let mut arguments = vec!["query", key];
    match value_name {
        Some(name) => arguments.extend(["/v", name]),
        None => arguments.push("/ve"),
    }
    Command::new("reg")
        .args(&arguments)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map(|output| output.status.success())
        .unwrap_or(false)
}

#[cfg(not(target_os = "windows"))]
fn query_reg_value(key: &str, value_name: Option<&str>) -> bool {
    let _ = (key, value_name);
    false
}

fn explorer_menu_keys() -> [&'static str; 2] {
    [EXPLORER_MENU_DIRECTORY_KEY, EXPLORER_MENU_BACKGROUND_KEY]
}

fn autostart_command_value() -> Result<String, String> {
    let exe = std::env::current_exe()
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|error| format!("Could not resolve the CyberFiles executable: {error}"))?;
    Ok(format!("\"{exe}\" --startup"))
}

fn explorer_menu_command_value() -> Result<String, String> {
    let exe = std::env::current_exe()
        .map(|path| path.to_string_lossy().to_string())
        .map_err(|error| format!("Could not resolve the CyberFiles executable: {error}"))?;
    Ok(format!("\"{exe}\" \"%V\""))
}

#[tauri::command]
fn get_launch_context() -> LaunchContext {
    LAUNCH_CONTEXT
        .get()
        .cloned()
        .unwrap_or(LaunchContext {
            startup: false,
            win_e: false,
            target_path: None,
        })
}

#[tauri::command]
async fn get_autostart_status() -> bool {
    tauri::async_runtime::spawn_blocking(|| {
        query_reg_value(AUTOSTART_RUN_KEY, Some(AUTOSTART_RUN_VALUE))
    })
    .await
    .unwrap_or(false)
}

#[tauri::command]
async fn set_autostart(enabled: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if enabled {
            let value = autostart_command_value()?;
            run_reg_command(&[
                "add", AUTOSTART_RUN_KEY, "/v", AUTOSTART_RUN_VALUE, "/d", &value, "/f",
            ])?;
        } else {
            run_reg_command(&["delete", AUTOSTART_RUN_KEY, "/v", AUTOSTART_RUN_VALUE, "/f"])?;
        }
        Ok(query_reg_value(AUTOSTART_RUN_KEY, Some(AUTOSTART_RUN_VALUE)))
    })
    .await
    .map_err(|error| format!("Autostart worker failed: {error}"))?
}

#[tauri::command]
async fn get_explorer_integration_status() -> bool {
    tauri::async_runtime::spawn_blocking(|| query_reg_value(EXPLORER_MENU_DIRECTORY_KEY, None))
        .await
        .unwrap_or(false)
}

#[tauri::command]
async fn set_explorer_integration(enabled: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if enabled {
            let command = explorer_menu_command_value()?;
            let exe = std::env::current_exe()
                .map(|path| path.to_string_lossy().to_string())
                .map_err(|error| format!("Could not resolve the CyberFiles executable: {error}"))?;
            for key in explorer_menu_keys() {
                let command_key = format!("{key}\\command");
                run_reg_command(&["add", key, "/ve", "/d", EXPLORER_MENU_LABEL, "/f"])?;
                run_reg_command(&["add", key, "/v", "Icon", "/d", &exe, "/f"])?;
                run_reg_command(&["add", &command_key, "/ve", "/d", &command, "/f"])?;
            }
        } else {
            for key in explorer_menu_keys() {
                run_reg_command(&["delete", key, "/f"])?;
            }
        }
        Ok(query_reg_value(EXPLORER_MENU_DIRECTORY_KEY, None))
    })
    .await
    .map_err(|error| format!("Explorer integration worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
const FOLDER_HANDLER_EXCEPTIONS_FILE: &str = "cyberfiles-folder-handler-exceptions.json";

#[cfg(target_os = "windows")]
fn folder_handler_exceptions_path() -> Result<PathBuf, String> {
    resolve_app_config_directory().map(|dir| dir.join(FOLDER_HANDLER_EXCEPTIONS_FILE))
}

#[cfg(target_os = "windows")]
fn load_folder_handler_exceptions() -> Vec<windows_folder_handler::FolderHandlerException> {
    let Ok(path) = folder_handler_exceptions_path() else {
        return Vec::new();
    };
    let Ok(contents) = fs::read(&path) else {
        return Vec::new();
    };
    let Ok(entries) =
        serde_json::from_slice::<Vec<windows_folder_handler::FolderHandlerException>>(&contents)
    else {
        preserve_corrupt_file(&path, &contents);
        return Vec::new();
    };
    windows_folder_handler::sanitize_exceptions(entries)
}

#[cfg(target_os = "windows")]
fn save_folder_handler_exceptions(
    exceptions: Vec<windows_folder_handler::FolderHandlerException>,
) -> Result<Vec<windows_folder_handler::FolderHandlerException>, String> {
    let sanitized = windows_folder_handler::sanitize_exceptions(exceptions);
    let path = folder_handler_exceptions_path()?;
    let encoded = serde_json::to_vec_pretty(&sanitized).map_err(|error| error.to_string())?;
    atomic_write_file(&path, &encoded)?;
    Ok(sanitized)
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn get_windows_folder_handler() -> Result<windows_folder_handler::Status, String> {
    tauri::async_runtime::spawn_blocking(|| {
        windows_folder_handler::status().map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("Folder handler worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn set_windows_folder_handler(
    enabled: bool,
) -> Result<windows_folder_handler::Status, String> {
    tauri::async_runtime::spawn_blocking(move || {
        windows_folder_handler::set_enabled(enabled).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("Folder handler worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn get_windows_folder_handler_exceptions(
) -> Result<Vec<windows_folder_handler::FolderHandlerException>, String> {
    tauri::async_runtime::spawn_blocking(|| Ok(load_folder_handler_exceptions()))
        .await
        .map_err(|error| format!("Folder handler worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn set_windows_folder_handler_exceptions(
    exceptions: Vec<windows_folder_handler::FolderHandlerException>,
) -> Result<Vec<windows_folder_handler::FolderHandlerException>, String> {
    tauri::async_runtime::spawn_blocking(move || save_folder_handler_exceptions(exceptions))
        .await
        .map_err(|error| format!("Folder handler worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn get_windows_win_e_handler() -> Result<windows_folder_handler::Status, String> {
    tauri::async_runtime::spawn_blocking(|| {
        windows_folder_handler::win_e_status().map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("Folder handler worker failed: {error}"))?
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn set_windows_win_e_handler(
    enabled: bool,
) -> Result<windows_folder_handler::Status, String> {
    tauri::async_runtime::spawn_blocking(move || {
        windows_folder_handler::set_win_e_enabled(enabled).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| format!("Folder handler worker failed: {error}"))?
}

#[cfg(all(debug_assertions, target_os = "windows"))]
fn ensure_vite_dev_server_for_cold_debug_launch() {
    use std::net::{IpAddr, Ipv4Addr, SocketAddr, TcpStream};
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let dev_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), 1421);
    if TcpStream::connect_timeout(&dev_addr, Duration::from_millis(120)).is_ok() {
        return;
    }

    let Some(workspace_root) = Path::new(env!("CARGO_MANIFEST_DIR")).parent() else {
        return;
    };
    let helper_script = workspace_root.join("scripts").join("ensure-vite-dev.mjs");
    if !helper_script.is_file() {
        return;
    }

    let spawned = Command::new("node")
        .arg(&helper_script)
        .current_dir(workspace_root)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();

    if spawned.is_err() {
        return;
    }

    let deadline = Instant::now() + Duration::from_millis(6_000);
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&dev_addr, Duration::from_millis(120)).is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(80));
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExternalFileDragPayload {
    kind: &'static str,
    paths: Vec<String>,
    x: f64,
    y: f64,
    scale_factor: f64,
    ctrl_key: bool,
    shift_key: bool,
    alt_key: bool,
}

#[cfg(target_os = "windows")]
fn current_windows_modifier_keys() -> (bool, bool, bool) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_MENU, VK_SHIFT,
    };
    unsafe {
        let ctrl = GetAsyncKeyState(i32::from(VK_CONTROL)) < 0;
        let shift = GetAsyncKeyState(i32::from(VK_SHIFT)) < 0;
        let alt = GetAsyncKeyState(i32::from(VK_MENU)) < 0;
        (ctrl, shift, alt)
    }
}

#[cfg(not(target_os = "windows"))]
fn current_windows_modifier_keys() -> (bool, bool, bool) {
    (false, false, false)
}

fn normalize_external_drop_paths(paths: &[PathBuf]) -> Vec<String> {
    paths
        .iter()
        .map(|path| display_path(path))
        .filter(|path| !path.trim().is_empty())
        .collect()
}

#[tauri::command]
async fn start_outbound_file_drag(
    window: tauri::WebviewWindow,
    paths: Vec<String>,
) -> Result<windows_outbound_drag::OutboundFileDragResult, String> {
    let prepared = tauri::async_runtime::spawn_blocking(move || {
        windows_outbound_drag::prepare_outbound_drag_items(paths)
    })
    .await
    .map_err(|error| format!("Drag preparation worker failed: {error}"))??;

    let (tx, rx) = std::sync::mpsc::channel();
    window
        .run_on_main_thread(move || {
            let result = windows_outbound_drag::run_outbound_drag_on_ui_thread(prepared);
            let _ = tx.send(result);
        })
        .map_err(|error| format!("Could not start system drag on window thread: {error}"))?;

    tauri::async_runtime::spawn_blocking(move || {
        rx.recv()
            .map_err(|_| "System drag-and-drop did not return a result.".to_string())?
    })
    .await
    .map_err(|error| format!("System drag worker failed: {error}"))?
}

#[tauri::command]
async fn show_shell_context_menu(
    window: tauri::WebviewWindow,
    paths: Vec<String>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    /* The frontend reports CSS pixels inside the webview; TrackPopupMenu needs
       absolute screen coordinates, so translate through the window position. */
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let origin = window.outer_position().map_err(|error| error.to_string())?;
    let screen_x = origin.x + (x * scale).round() as i32;
    let screen_y = origin.y + (y * scale).round() as i32;
    tauri::async_runtime::spawn_blocking(move || {
        windows_shell_menu::show_shell_context_menu(&paths, screen_x, screen_y)?;
        Ok(())
    })
    .await
    .map_err(|error| format!("Shell menu worker failed: {error}"))?
}

#[tauri::command]
async fn eject_portable_device(root_path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        windows_portable_devices::eject_portable_device(&root_path)
    })
    .await
    .map_err(|error| format!("Device eject worker failed: {error}"))?
}

#[tauri::command]
async fn build_shell_context_menu(
    window: tauri::WebviewWindow,
    paths: Vec<String>,
    x: f64,
    y: f64,
) -> Result<crate::windows_shell_menu::BuiltShellMenuPayload, String> {
    /* The frontend reports CSS pixels inside the webview; the Shell menu is
       positioned in absolute screen coordinates, so translate through the window. */
    let scale = window.scale_factor().map_err(|error| error.to_string())?;
    let origin = window.outer_position().map_err(|error| error.to_string())?;
    let screen_x = origin.x + (x * scale).round() as i32;
    let screen_y = origin.y + (y * scale).round() as i32;
    tauri::async_runtime::spawn_blocking(move || {
        windows_shell_menu::build_shell_context_menu(&paths, screen_x, screen_y)
    })
    .await
    .map_err(|error| format!("Shell menu worker failed: {error}"))?
}

#[tauri::command]
async fn invoke_shell_context_menu_verb(token: u32, verb_id: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        windows_shell_menu::invoke_shell_context_menu_verb(token, verb_id)
    })
    .await
    .map_err(|error| format!("Shell menu worker failed: {error}"))?
}

#[tauri::command]
async fn drop_shell_context_menu(token: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        windows_shell_menu::drop_shell_context_menu(token);
        Ok(())
    })
    .await
    .map_err(|error| format!("Shell menu worker failed: {error}"))?
}

fn main() {
    #[cfg(target_os = "windows")]
    if std::env::args_os().nth(1).is_some_and(|argument| argument == "--unregister-folder-handler") {
        if let Err(error) = windows_folder_handler::unregister_for_uninstall() {
            eprintln!("Could not restore the Windows folder association: {error}");
            std::process::exit(1);
        }
        return;
    }

    #[cfg(target_os = "windows")]
    if std::env::args_os().nth(1).is_some_and(|argument| argument == "--shell-folder") {
        if let Some(raw_arg) = std::env::args_os().nth(2) {
            if let Some(folder_path) =
                windows_folder_handler::shell_folder_argument(&raw_arg.to_string_lossy())
            {
                let exceptions = load_folder_handler_exceptions();
                if windows_folder_handler::matches_folder_exception(&folder_path, &exceptions) {
                    let _ = reveal_folder_in_explorer(&folder_path);
                    return;
                }
            }
        }
    }

    let _ = LAUNCH_CONTEXT.set(parse_launch_context());
    #[cfg(target_os = "windows")]
    configure_portable_webview_data_directory();

    let fallback_config_file = |file_name: &str| {
        std::env::temp_dir().join(APP_IDENTIFIER).join(file_name)
    };
    let instance_config_path = startup_instance_preferences_path().unwrap_or_else(|error| {
        eprintln!("Could not locate CyberFiles instance preferences ({error}); using the temporary directory");
        fallback_config_file(INSTANCE_PREFERENCES_FILE)
    });
    let instance_preferences = load_instance_preferences(&instance_config_path);

    #[cfg(target_os = "windows")]
    let _single_instance_guard = {
        if instance_preferences.allow_multiple_instances {
            None
        } else {
            let portable = portable_data_directory_from_executable().is_some();
            match acquire_single_instance_guard(portable) {
                Ok(Some(guard)) => Some(guard),
                Ok(None) => {
                    let launch_ctx = LAUNCH_CONTEXT.get().cloned();
                    let target = launch_ctx.as_ref().and_then(|c| c.target_path.as_deref());
                    if launch_ctx.as_ref().is_some_and(|context| context.startup) && target.is_none() {
                        // A logon launch that finds the app already running hands off silently.
                        // The normal handoff restores and focuses the existing window, which would
                        // defeat "start minimized" on a boot where the user has the app in the tray.
                        return;
                    }
                    let message = if let Some(target) = target {
                        target
                    } else if launch_ctx.as_ref().is_some_and(|context| context.win_e) {
                        "__WIN_E__"
                    } else {
                        "__FOCUS__"
                    };
                    send_message_to_existing_instance(portable, message);
                    focus_existing_main_window();
                    return;
                }
                Err(error) => {
                    eprintln!("Could not enforce CyberFiles single-instance mode: {error}");
                    None
                }
            }
        }
    };

    #[cfg(all(debug_assertions, target_os = "windows"))]
    ensure_vite_dev_server_for_cold_debug_launch();

    let shortcut_config_path = startup_global_shortcut_config_path().unwrap_or_else(|error| {
        eprintln!("Could not locate CyberFiles global shortcut configuration ({error}); using the temporary directory");
        fallback_config_file("cyberfiles-global-shortcut.json")
    });
    let shortcut_preferences = load_global_shortcut_preferences(&shortcut_config_path);
    let shortcut_preferences_for_setup = shortcut_preferences.clone();

    let suite_config_path = startup_suite_preferences_path().unwrap_or_else(|error| {
        eprintln!("Could not locate CyberFiles suite preferences ({error}); using the temporary directory");
        fallback_config_file(SUITE_PREFERENCES_FILE)
    });
    let suite_preferences = load_suite_preferences(&suite_config_path);

    let shell_result = tauri::Builder::default()
        .manage(InstancePreferencesState {
            preferences: Mutex::new(instance_preferences),
            config_path: instance_config_path,
        })
        .manage(GlobalShortcutState {
            preferences: Mutex::new(shortcut_preferences),
            registered: Mutex::new(None),
            config_path: shortcut_config_path,
        })
        .manage(SuitePreferencesState {
            preferences: Mutex::new(suite_preferences),
            config_path: suite_config_path,
        })
        .manage(TrayMenuState {
            // The tray can open before the main window has mounted, so it starts
            // from the system language and the frontend updates it afterwards.
            language: Mutex::new(
                languages::resolve_locale(&sys_locale::get_locale().unwrap_or_default()).to_string(),
            ),
            shortcut_hint: Mutex::new(None),
            tray: Mutex::new(None),
        })
        .manage(update_download::UpdateDownload::default())
        .manage(TrayMenuAnchor(Mutex::new(None)))
        .manage(TrayMenuSizes(Mutex::new(HashMap::new())))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            #[cfg(windows)]
            install_console_exit_handler(app.handle().clone());

            #[cfg(target_os = "windows")]
            {
                let portable = portable_data_directory_from_executable().is_some();
                start_single_instance_listener(app.handle().clone(), portable);
                start_drive_change_watcher(app.handle().clone());
            }

            let mut initial_shortcut_hint: Option<String> = None;
            if shortcut_preferences_for_setup.enabled {
                match app
                    .global_shortcut()
                    .register(shortcut_preferences_for_setup.shortcut.as_str())
                {
                    Ok(()) => {
                        if let Some(shortcut_state) = app.try_state::<GlobalShortcutState>() {
                            if let Ok(mut registered) = shortcut_state.registered.lock() {
                                *registered = Some(shortcut_preferences_for_setup.shortcut.clone());
                            }
                        }
                        initial_shortcut_hint = Some(shortcut_preferences_for_setup.shortcut.clone());
                    }
                    Err(error) => {
                        eprintln!("Could not register the saved global shortcut: {error}");
                    }
                }
            }

            let initial_tooltip = format_tray_tooltip(initial_shortcut_hint.as_deref());
            let tray_icon_image = app
                .default_window_icon()
                .ok_or("CyberFiles tray icon is missing")?
                .clone();
            #[cfg(debug_assertions)]
            let tray_icon_image = dev_tray_badge::apply(tray_icon_image);
            let tray_icon = TrayIconBuilder::with_id("cyberfiles-tray")
                .icon(tray_icon_image)
                .tooltip(&initial_tooltip)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(move |tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } => toggle_main_window(tray.app_handle()),
                    TrayIconEvent::Click {
                        button: MouseButton::Right,
                        button_state: MouseButtonState::Up,
                        position,
                        ..
                    } => show_tray_menu_at(
                        tray.app_handle().clone(),
                        position.x as i32,
                        position.y as i32,
                    ),
                    _ => {}
                })
                .build(app)?;
            if let Some(tray_state) = app.try_state::<TrayMenuState>() {
                if let Ok(mut hint) = tray_state.shortcut_hint.lock() {
                    *hint = initial_shortcut_hint;
                }
                if let Ok(mut tray) = tray_state.tray.lock() {
                    *tray = Some(tray_icon);
                }
            }

            let _ = ensure_tray_icon_registered(app.handle());
            #[cfg(target_os = "windows")]
            schedule_tray_icon_registration_retries(app.handle().clone());
            schedule_tray_pin_tip_automatically(app.handle(), 2000);

            let main_window = app
                .get_webview_window("main")
                .ok_or("CyberFiles main window is missing")?;
            ensure_main_window_styles(&main_window);
            main_window
                .set_theme(Some(tauri::Theme::Dark))
                .map_err(|error| error.to_string())?;
            let state_path = window_state_path(app)?;
            restore_window_state(&main_window, &state_path)?;
            let window_for_close = main_window.clone();
            let app_for_window_event = app.handle().clone();
            main_window.on_window_event(move |event| match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    let _ = ensure_tray_icon_registered(&app_for_window_event);
                    let _ = save_window_state(&window_for_close, &state_path);
                    // Alt+F4 is the Windows quit gesture. The webview usually receives
                    // the key first; when Windows closes the window natively instead,
                    // forward it so the renderer still runs the guarded quit path. The
                    // renderer folds both arrivals of one gesture into a single quit.
                    if current_windows_modifier_keys().2 {
                        api.prevent_close();
                        let _ = window_for_close.emit("main:alt-f4", ());
                    }
                }
                tauri::WindowEvent::Resized(_) => {
                    if window_for_close.is_minimized().unwrap_or(false) {
                        let _ = ensure_tray_icon_registered(&app_for_window_event);
                    }
                }
                tauri::WindowEvent::DragDrop(drag_event) => {
                    let scale_factor = window_for_close.scale_factor().unwrap_or(1.0);
                    let (ctrl_key, shift_key, alt_key) = current_windows_modifier_keys();
                    let payload = match drag_event {
                        tauri::DragDropEvent::Enter { paths, position } => Some(ExternalFileDragPayload {
                            kind: "enter",
                            paths: normalize_external_drop_paths(paths),
                            x: position.x,
                            y: position.y,
                            scale_factor,
                            ctrl_key,
                            shift_key,
                            alt_key,
                        }),
                        tauri::DragDropEvent::Over { position } => Some(ExternalFileDragPayload {
                            kind: "over",
                            paths: Vec::new(),
                            x: position.x,
                            y: position.y,
                            scale_factor,
                            ctrl_key,
                            shift_key,
                            alt_key,
                        }),
                        tauri::DragDropEvent::Drop { paths, position } => Some(ExternalFileDragPayload {
                            kind: "drop",
                            paths: normalize_external_drop_paths(paths),
                            x: position.x,
                            y: position.y,
                            scale_factor,
                            ctrl_key,
                            shift_key,
                            alt_key,
                        }),
                        tauri::DragDropEvent::Leave => Some(ExternalFileDragPayload {
                            kind: "leave",
                            paths: Vec::new(),
                            x: 0.0,
                            y: 0.0,
                            scale_factor,
                            ctrl_key: false,
                            shift_key: false,
                            alt_key: false,
                        }),
                        _ => None,
                    };
                    if let Some(payload) = payload {
                        let _ = window_for_close.emit("external-file-drag", payload);
                    }
                }
                _ => {}
            });

            // The custom tray menu closes as soon as it loses focus, the same
            // way a native popup menu does.
            if let Some(tray_window) = app.get_webview_window("tray_menu") {
                suppress_window_border(&tray_window);
                let tray_window_for_blur = tray_window.clone();
                let app_for_blur = app.handle().clone();
                tray_window.on_window_event(move |event| {
                    if let WindowEvent::Focused(false) = event {
                        let _ = tray_window_for_blur.hide();
                        let _ = app_for_blur.emit("tray-menu-hide", ());
                    }
                });
            }
            if let Some(pin_window) = app.get_webview_window("tray_pin_tip") {
                suppress_window_border(&pin_window);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            github_star::star_repository,
            runtime_info,
            is_portable_build,
            detect_system_language,
            update_download::download_update_package,
            update_download::cancel_update_download,
            update_download::apply_update_package,
            show_main_window,
            bring_main_window_to_front,
            hide_main_window,
            set_window_theme,
            minimize_main_window,
            toggle_maximize_main_window,
            quit_app,
            list_directory,
            list_flat_directory,
            expand_environment_path,
            count_hidden_items,
            count_folder_children,
            get_file_icons,
            get_thumbnails,
            calculate_folder_size_bounded,
            start_folder_size_calculation,
            cancel_folder_size_calculation,
            read_text_preview,
            read_archive_preview,
            start_archive_extraction,
            start_zip_compression,
            prepare_pdf_preview,
            prepare_media_preview,
            release_preview_file,
            create_directory,
            create_text_file,
            create_shortcut,
            rename_item,
            start_copy_operation,
            start_move_operation,
            start_outbound_file_drag,
            show_shell_context_menu,
            build_shell_context_menu,
            invoke_shell_context_menu_verb,
            drop_shell_context_menu,
            eject_portable_device,
            pause_transfer_operation,
            resume_transfer_operation,
            cancel_transfer_operation,
            transfer_conflict,
            answer_transfer_conflict,
            recovery_items,
            resolve_recovery_item,
            set_file_clipboard,
            get_file_clipboard,
            clear_file_clipboard,
            read_clipboard_text,
            paste_clipboard_image,
            image_thumbnail,
            list_drives,
            get_drive_capacities,
            set_watched_directories,
            list_system_locations,
            list_network_resources,
            authenticate_network_resource,
            map_network_drive,
            disconnect_network_drive,
            probe_network_hosts,
            get_recycle_bin_status,
            list_recycle_bin,
            restore_recycle_bin_items,
            move_to_recycle_bin,
            permanently_delete_items,
            empty_recycle_bin,
            open_windows_file_properties,
            inspect_file_metadata_batch,
            update_file_metadata_batch,
            restore_file_metadata_batch,
            open_file_with_default_app,
            describe_address_target,
            open_recycle_bin_in_explorer,
            open_folder_in_windows_explorer,
            open_terminal_here,
            list_windows_special_folders,
            edit_hosts_file,
            set_tray_language,
            get_tray_menu_state,
            tray_menu_action,
            tray_menu_ready,
            hide_tray_menu,
            show_tray_pin_tip,
            resize_tray_pin_tip,
            hide_tray_pin_tip,
            open_tray_pin_settings,
            get_global_shortcut_settings,
            set_global_shortcut_settings,
            get_instance_preferences,
            set_instance_preferences,
            get_suite_preferences,
            set_suite_preferences,
            open_suite_url,
            get_onboarding_completed,
            set_onboarding_completed,
            mark_tray_pin_tip_seen,
            write_recovery_snapshot,
            read_recovery_snapshot,
            clear_recovery_snapshot,
            claim_webview_boot,
            get_launch_context,
            take_pending_open_paths,
            get_autostart_status,
            set_autostart,
            get_explorer_integration_status,
            set_explorer_integration,
            #[cfg(target_os = "windows")]
            get_windows_folder_handler,
            #[cfg(target_os = "windows")]
            set_windows_folder_handler,
            #[cfg(target_os = "windows")]
            get_windows_folder_handler_exceptions,
            #[cfg(target_os = "windows")]
            set_windows_folder_handler_exceptions,
            #[cfg(target_os = "windows")]
            get_windows_win_e_handler,
            #[cfg(target_os = "windows")]
            set_windows_win_e_handler,
            reset_app_preferences,
        ])
        .run(tauri::generate_context!());
    if let Err(error) = shell_result {
        eprintln!("CyberFiles desktop shell failed to start: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::{
        canonical_directory, choose_monitor_index, classify_address_target, decide_restore,
        load_instance_preferences, pipe_open_path_is_valid, preserve_corrupt_file,
        expand_windows_environment_path, normalize_external_drop_paths, plan_saved_window_state, plan_window_placement, read_view_state_mode, runtime_info,
        terminal_directory_is_listed, terminal_directory_key,
        single_instance_mutex_name,
        tray_menu_bounds, tray_menu_flyout_canvas_bounds, validate_recycle_source,
        MonitorDescriptor, StoredWindowState, TRAY_MENU_FLYOUT_EXTRA_WIDTH,
    };
    use std::path::{Path, PathBuf};

    #[test]
    fn pipe_messages_require_an_existing_absolute_path() {
        let existing = std::env::temp_dir();
        assert!(pipe_open_path_is_valid(&existing.to_string_lossy()));
        assert!(!pipe_open_path_is_valid("relative\\path"));
        assert!(!pipe_open_path_is_valid("__WIN_E__"));
        assert!(!pipe_open_path_is_valid("__FOCUS__"));
        assert!(!pipe_open_path_is_valid(r"C:\cyberfiles-definitely-missing-path-xyz"));
    }

    #[test]
    fn terminal_folders_must_match_a_listed_directory_case_insensitively() {
        let folder = Path::new(r"C:\Users\Example\Docs");
        let listed = vec![terminal_directory_key(Path::new(r"\\?\c:\users\example\docs\"))];
        assert_eq!(listed, vec![r"c:\users\example\docs".to_string()]);
        assert!(terminal_directory_is_listed(folder, &listed));
        assert!(!terminal_directory_is_listed(Path::new(r"C:\Users\Example\Other"), &listed));
        assert!(!terminal_directory_is_listed(folder, &[]));
    }

    #[test]
    fn the_single_instance_mutex_covers_all_sessions_of_the_user() {
        let installed = single_instance_mutex_name(false);
        let portable = single_instance_mutex_name(true);
        assert!(installed.starts_with(r"Global\"));
        assert!(portable.starts_with(r"Global\"));
        assert_ne!(installed, portable);
    }

    #[test]
    fn corrupt_instance_preferences_are_backed_up_before_defaulting() {
        let directory = std::env::temp_dir().join(format!(
            "cyberfiles-corrupt-prefs-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&directory).unwrap();
        let path = directory.join("cyberfiles-instance-preferences.json");
        let corrupt = b"{not json";
        std::fs::write(&path, corrupt).unwrap();
        let preferences = load_instance_preferences(&path);
        assert!(!preferences.allow_multiple_instances);
        let mut backup_name = path.as_os_str().to_owned();
        backup_name.push(".bak");
        let backup = std::path::PathBuf::from(backup_name);
        assert_eq!(std::fs::read(&backup).unwrap(), corrupt);
        preserve_corrupt_file(&path, b"");
        assert_eq!(std::fs::read(&backup).unwrap(), corrupt);
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn a_restored_window_lands_inside_its_monitor() {
        // A monitor on the left of the primary one, like a secondary display:
        // negative x is normal and must not be mistaken for off-screen.
        let placement = plan_window_placement(
            1400, 800, // saved size
            1.0, // saved scale
            -1920, 0, 1920, 1040, // work area (taskbar takes 40px)
            1920, 1080, // full monitor
            1.0, 16, 40, // scale and frame
        );
        assert!(!placement.oversized);
        assert!(placement.x >= -1920, "x {} is left of the work area", placement.x);
        assert!(placement.x + placement.width as i32 <= 0, "window crosses into the other monitor");
        assert!(placement.y >= 0);
        assert!(placement.y + placement.height as i32 <= 1040);
    }

    #[test]
    fn a_size_saved_on_a_bigger_monitor_is_replaced() {
        // The user unplugged a 2560x1440 display and the window state still
        // asks for that size. It must be replaced, not clamped into a corner.
        let placement = plan_window_placement(
            2560, 1440, 1.0, 0, 0, 1280, 680, 1280, 720, 1.0, 0, 0,
        );
        assert!(placement.oversized);
        assert!(placement.width <= 1280);
        assert!(placement.height <= 680);
        assert!(placement.x >= 0 && placement.x + placement.width as i32 <= 1280);
        assert!(placement.y >= 0 && placement.y + placement.height as i32 <= 680);
    }

    #[test]
    fn a_window_never_shrinks_below_the_minimum() {
        // A tiny saved size is raised to the app minimum, which is capped by
        // the work area so a small screen still shows the whole window.
        let placement = plan_window_placement(120, 80, 1.0, 0, 0, 800, 600, 800, 640, 1.0, 16, 40);
        assert!(placement.width >= 500 + 16);
        assert!(placement.height >= 480 + 40);
        assert!(placement.x + placement.width as i32 <= 800);
        assert!(placement.y + placement.height as i32 <= 600);

        // On a screen smaller than the minimum, the window fills the work area
        // instead of overflowing it.
        let tiny = plan_window_placement(120, 80, 1.0, 0, 0, 400, 300, 400, 340, 1.0, 16, 40);
        assert_eq!((tiny.width, tiny.height), (400, 300));
        assert_eq!((tiny.x, tiny.y), (0, 0));
    }

    #[test]
    fn a_size_carried_to_another_display_scale_keeps_its_apparent_size() {
        // Saved on a 100% display as 1200x760. Opened on a 150% display, the
        // same apparent window is 1800x1140 physical pixels.
        let placement = plan_window_placement(
            1200, 760, 1.0, 0, 0, 2560, 1400, 2560, 1440, 1.5, 0, 0,
        );
        assert!(!placement.oversized);
        assert_eq!((placement.width, placement.height), (1800, 1140));

        // The reverse trip shrinks it back: 1800 physical on a 150% display is
        // 1200 on a 100% one.
        let back = plan_window_placement(
            1800, 1140, 1.5, 0, 0, 1920, 1040, 1920, 1080, 1.0, 0, 0,
        );
        assert_eq!((back.width, back.height), (1200, 760));
    }

    #[test]
    fn an_unusable_saved_scale_is_treated_as_the_current_one() {
        // Legacy files default to 1.0, which is a real value. A zero, NaN or
        // negative scale never should be, and must not produce a zero window.
        for bad in [0.0, f64::NAN, -1.5] {
            let placement =
                plan_window_placement(1200, 760, bad, 0, 0, 1920, 1040, 1920, 1080, 1.0, 0, 0);
            assert_eq!((placement.width, placement.height), (1200, 760), "scale {bad}");
        }
    }

    #[test]
    fn a_degenerate_work_area_leaves_the_window_alone() {        // Some remote-session and display-change moments report a zero-sized
        // work area. Placement must report that instead of dividing by it.
        let placement = plan_window_placement(1200, 760, 1.0, 0, 0, 0, 0, 1920, 1080, 1.0, 16, 40);
        assert_eq!((placement.width, placement.height), (0, 0));
    }

    #[test]
    fn saving_a_normal_window_keeps_its_live_bounds() {
        let save = plan_saved_window_state(1200, 760, false, false, true, 1920, 1040);
        assert!(!save.keeps_previous);
        assert!(!save.maximized);
        assert_eq!((save.width, save.height), (1200, 760));
    }

    #[test]
    fn saving_a_maximized_window_keeps_the_last_normal_size() {
        // A maximized window reports the whole monitor as its outer size. The
        // live bounds must be ignored so unmaximizing after relaunch does not
        // restore that oversized rectangle.
        let save = plan_saved_window_state(1920, 1040, true, false, true, 1920, 1040);
        assert!(save.keeps_previous);
        assert!(save.maximized);
    }

    #[test]
    fn saving_a_minimized_window_keeps_the_last_normal_size() {
        // A minimized window reports the parked position and an empty size.
        let save = plan_saved_window_state(160, 28, false, true, true, 1920, 1040);
        assert!(save.keeps_previous);
        assert!(!save.maximized);
    }

    #[test]
    fn saving_a_maximized_window_without_a_previous_file_records_a_fitting_size() {
        // First close while maximized: there is no normal size to keep, so a
        // rectangle that fits the monitor is recorded instead.
        let save = plan_saved_window_state(1920, 1040, true, false, false, 1920, 1040);
        assert!(!save.keeps_previous);
        assert!(save.maximized);
        assert_eq!((save.width, save.height), (1440, 900));

        // A small monitor still bounds it.
        let small = plan_saved_window_state(1024, 600, true, false, false, 1024, 600);
        assert_eq!((small.width, small.height), (1024, 600));
    }

    #[test]
    fn a_saved_monitor_name_wins_even_after_a_resolution_change() {
        // The display kept its name but changed size. The name is the part
        // that survives, so it must be preferred over a size match.
        let monitors = [
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY1".into()), x: -1536, y: 0, width: 1280, height: 720 },
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY2".into()), x: 0, y: 0, width: 1920, height: 1080 },
        ];
        assert_eq!(
            choose_monitor_index(&monitors, Some("\\\\.\\DISPLAY1"), Some((0, 0, 1920, 1080)), Some(1)),
            Some(0),
        );
    }

    #[test]
    fn an_unplugged_display_falls_back_to_the_closest_one() {
        // Saved on a display at (-1920, 0) that is now gone. The remaining
        // left display sits at (-1536, 0) and is the closest by position.
        let monitors = [
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY1".into()), x: -1536, y: 0, width: 1280, height: 720 },
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY2".into()), x: 0, y: 0, width: 1920, height: 1080 },
        ];
        assert_eq!(
            choose_monitor_index(&monitors, Some("\\\\.\\DISPLAY9"), Some((-1920, 0, 1920, 1080)), Some(1)),
            Some(0),
        );
    }

    #[test]
    fn a_size_match_breaks_a_tie_between_displays_at_the_same_origin() {
        // Cloned displays can report the same origin. The size decides.
        let monitors = [
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY1".into()), x: 0, y: 0, width: 1280, height: 720 },
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY2".into()), x: 0, y: 0, width: 1920, height: 1080 },
        ];
        assert_eq!(
            choose_monitor_index(&monitors, None, Some((0, 0, 1920, 1080)), Some(0)),
            Some(1),
        );
    }

    #[test]
    fn no_saved_state_uses_the_primary_monitor() {
        let monitors = [
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY1".into()), x: -1536, y: 0, width: 1280, height: 720 },
            MonitorDescriptor { name: Some("\\\\.\\DISPLAY2".into()), x: 0, y: 0, width: 1920, height: 1080 },
        ];
        assert_eq!(choose_monitor_index(&monitors, None, None, Some(1)), Some(1));
        // No primary reported either: the first monitor is better than nothing.
        assert_eq!(choose_monitor_index(&monitors, None, None, None), Some(0));
        // No monitors at all is reported, not guessed.
        assert_eq!(choose_monitor_index(&[], None, None, None), None);
    }

    #[test]
    fn a_restore_from_a_state_file_ends_to_end() {
        // The whole path in one call: a file saved on a 150% display reopened
        // on a 125% one. The decision must convert the size, center the window
        // and persist the new scale.
        let saved = StoredWindowState {
            monitor_name: Some("\\\\.\\DISPLAY2".into()),
            monitor_x: 0,
            monitor_y: 0,
            monitor_width: 1920,
            monitor_height: 1080,
            width: 1980,
            height: 1260,
            maximized: false,
            scale_factor: 1.5,
        };
        let fallback = StoredWindowState {
            width: 1500,
            height: 886,
            scale_factor: 1.25,
            ..saved.clone()
        };
        let decision = decide_restore(
            Some(saved),
            fallback,
            Some("\\\\.\\DISPLAY2".into()),
            0,
            0,
            1920,
            1080,
            0,
            0,
            1920,
            1040,
            1.25,
            16,
            40,
        )
        .expect("a normal display always places the window");

        assert_eq!((decision.state.width, decision.state.height), (1650, 1040));
        assert_eq!(decision.state.scale_factor, 1.25);
        assert_eq!(decision.state.monitor_name.as_deref(), Some("\\\\.\\DISPLAY2"));
        assert!(!decision.state.maximized);
        // Centered in the work area: (1920 - 1650) / 2 = 135.
        assert_eq!(decision.x, 135);
        assert_eq!(decision.y, 0);
        // Client size removes the frame.
        assert_eq!((decision.inner_width, decision.inner_height), (1634, 1000));
    }

    #[test]
    fn a_restore_without_a_file_uses_the_defaults() {
        let fallback = StoredWindowState {
            monitor_name: Some("\\\\.\\DISPLAY2".into()),
            monitor_x: 0,
            monitor_y: 0,
            monitor_width: 1920,
            monitor_height: 1080,
            width: 1500,
            height: 886,
            maximized: false,
            scale_factor: 1.25,
        };
        let decision = decide_restore(
            None,
            fallback.clone(),
            fallback.monitor_name.clone(),
            0,
            0,
            1920,
            1080,
            0,
            0,
            1920,
            1040,
            1.25,
            16,
            40,
        )
        .expect("the default state still places the window");
        assert_eq!((decision.state.width, decision.state.height), (1500, 886));
        assert_eq!(decision.state.scale_factor, 1.25);
    }

    #[test]
    fn a_restore_on_a_degenerate_work_area_does_nothing() {
        let state = StoredWindowState {
            monitor_name: None,
            monitor_x: 0,
            monitor_y: 0,
            monitor_width: 1920,
            monitor_height: 1080,
            width: 1500,
            height: 886,
            maximized: false,
            scale_factor: 1.0,
        };
        assert!(decide_restore(
            Some(state.clone()),
            state,
            None,
            0,
            0,
            1920,
            1080,
            0,
            0,
            0,
            0,
            1.0,
            16,
            40,
        )
        .is_none());
    }

    #[test]
    fn a_state_file_with_saved_coordinates_still_loads() {
        // Files written before the coordinates were dropped still carry them.
        // Serde must ignore the extra keys instead of failing to parse, or an
        // upgrading user would lose their size and maximized flag.
        let legacy = br#"{"monitorName":"\\\\.\\DISPLAY2","monitorX":0,"monitorY":0,"monitorWidth":1536,"monitorHeight":864,"x":175,"y":113,"width":1303,"height":771,"maximized":true}"#;
        let state: super::StoredWindowState =
            serde_json::from_slice(legacy).expect("a legacy state file must parse");
        assert_eq!(state.width, 1303);
        assert_eq!(state.height, 771);
        assert!(state.maximized);
        assert_eq!(state.monitor_name.as_deref(), Some("\\\\.\\DISPLAY2"));
        // The field did not exist then; a file without it assumes 100%.
        assert_eq!(state.scale_factor, 1.0);
    }

    #[test]
    fn normalizing_a_restored_state_records_the_monitor_that_was_used() {
        // The saved file pointed at a display that is gone. The written state
        // must describe the display the window actually landed on, not the
        // stale one, so the next launch starts from the truth.
        let saved = super::StoredWindowState {
            monitor_name: Some("\\\\.\\DISPLAY9".into()),
            monitor_x: -1920,
            monitor_y: 0,
            monitor_width: 1920,
            monitor_height: 1080,
            width: 1500,
            height: 900,
            maximized: false,
            scale_factor: 1.0,
        };
        let normalized = super::normalize_restored_state(
            saved,
            Some("\\\\.\\DISPLAY2".into()),
            0,
            0,
            1920,
            1080,
            1389,
            833,
            1.25,
            false,
        );
        assert_eq!(normalized.monitor_name.as_deref(), Some("\\\\.\\DISPLAY2"));
        assert_eq!((normalized.monitor_x, normalized.monitor_y), (0, 0));
        assert_eq!((normalized.width, normalized.height), (1389, 833));
        assert_eq!(normalized.scale_factor, 1.25);
        assert!(!normalized.maximized);
    }

    #[test]
    fn normalizing_an_oversized_restore_remembers_it_as_maximized() {
        // An oversized saved rectangle is replaced. Marking the state as
        // maximized stops Windows reusing the old rectangle on unmaximize.
        let saved = super::StoredWindowState {
            monitor_name: None,
            monitor_x: 0,
            monitor_y: 0,
            monitor_width: 2560,
            monitor_height: 1440,
            width: 2560,
            height: 1440,
            maximized: false,
            scale_factor: 1.0,
        };
        let normalized = super::normalize_restored_state(
            saved,
            Some("\\\\.\\DISPLAY2".into()),
            0,
            0,
            1920,
            1080,
            1632,
            890,
            1.0,
            true,
        );
        assert!(normalized.maximized);
        assert_eq!((normalized.width, normalized.height), (1632, 890));
        // A state that was already maximized stays maximized.
        let already = super::StoredWindowState { maximized: true, ..normalized };
        let again = super::normalize_restored_state(
            already,
            Some("\\\\.\\DISPLAY2".into()),
            0,
            0,
            1920,
            1080,
            1632,
            890,
            1.0,
            false,
        );
        assert!(again.maximized);
    }

    #[test]
    fn the_scale_factor_round_trips_through_the_state_file() {
        let state = super::StoredWindowState {
            monitor_name: Some("\\\\.\\DISPLAY2".into()),
            monitor_x: 0,
            monitor_y: 0,
            monitor_width: 1920,
            monitor_height: 1080,
            width: 1389,
            height: 833,
            maximized: false,
            scale_factor: 1.25,
        };
        let encoded = serde_json::to_vec(&state).expect("state should serialize");
        let decoded: super::StoredWindowState =
            serde_json::from_slice(&encoded).expect("state should parse");
        assert_eq!(decoded.scale_factor, 1.25);
        assert_eq!((decoded.width, decoded.height), (1389, 833));
    }

    #[test]
    fn reads_view_state_mode_from_desktop_ini() {
        let dir = std::env::temp_dir().join(format!("cyberfiles-view-state-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("temp folder should create");
        let ini = dir.join("desktop.ini");
        // Explorer writes desktop.ini as UTF-16 LE with a BOM.
        let mut utf16_bytes = vec![0xFF_u8, 0xFE];
        for unit in "[ViewState]\r\nMode=Pictures\r\n".encode_utf16() {
            utf16_bytes.extend_from_slice(&unit.to_le_bytes());
        }
        std::fs::write(&ini, &utf16_bytes).expect("utf16 desktop.ini should write");
        assert_eq!(read_view_state_mode(&dir).as_deref(), Some("Pictures"));

        std::fs::write(&ini, "[ViewState]\r\nMode=Documents\r\n").expect("utf8 desktop.ini should write");
        assert_eq!(read_view_state_mode(&dir).as_deref(), Some("Documents"));

        // A Mode outside the [ViewState] section is not a view state signal.
        std::fs::write(&ini, "[Generic]\r\nMode=Pictures\r\n").expect("generic desktop.ini should write");
        assert_eq!(read_view_state_mode(&dir), None);

        // Section and key matching is case-insensitive; empty values mean no signal.
        std::fs::write(&ini, "[viewstate]\r\nmode=Videos\r\n").expect("lowercase desktop.ini should write");
        assert_eq!(read_view_state_mode(&dir).as_deref(), Some("Videos"));
        std::fs::write(&ini, "[ViewState]\r\nMode=\r\n").expect("empty mode desktop.ini should write");
        assert_eq!(read_view_state_mode(&dir), None);

        let _ = std::fs::remove_file(&ini);
        let _ = std::fs::remove_dir(&dir);
    }

    #[test]
    fn leaves_tokens_that_are_not_environment_variables_untouched() {
        assert_eq!(expand_windows_environment_path(r"C:\plain\path"), r"C:\plain\path");
        assert_eq!(expand_windows_environment_path(r"%CYBERFILES_MISSING_VAR_123%\logs"), r"%CYBERFILES_MISSING_VAR_123%\logs");
        assert_eq!(expand_windows_environment_path("%%"), "%%");
        assert_eq!(expand_windows_environment_path(r"%UNTERMINATED\logs"), r"%UNTERMINATED\logs");
        assert_eq!(expand_windows_environment_path("trailing % text"), "trailing % text");
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn expands_windows_environment_variables_in_paths() {
        let roaming = std::env::var("APPDATA").expect("APPDATA should exist on Windows");
        assert_eq!(
            expand_windows_environment_path(r"%APPDATA%\CyberSnap\logs"),
            format!(r"{roaming}\CyberSnap\logs")
        );
        // Variable names resolve case-insensitively, like the Windows command parser.
        assert_eq!(
            expand_windows_environment_path(r"%appdata%\logs"),
            format!(r"{roaming}\logs")
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn canonicalizes_env_var_folder_paths_without_absolute_expansion() {
        let roaming = std::env::var("APPDATA").expect("APPDATA should exist on Windows");
        let expanded = canonical_directory(r"%APPDATA%").expect("APPDATA should canonicalize");
        let expected = std::fs::canonicalize(&roaming).expect("APPDATA folder should exist");
        assert_eq!(expanded, expected);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn classifies_an_address_bar_path_as_folder_file_or_missing() {
        let root = std::env::temp_dir().join(format!("cyberfiles-address-{}", std::process::id()));
        let folder = root.join("Reports.2026");
        let file = folder.join("summary.txt");
        std::fs::create_dir_all(&folder).expect("temp folder should create");
        std::fs::write(&file, b"data").expect("temp file should write");

        // A folder whose name contains dots is still a folder.
        let folder_info = classify_address_target(&folder.to_string_lossy()).expect("folder classifies");
        assert_eq!(folder_info.kind, "folder");
        assert!(!folder_info.is_other);

        // A file with an extension is a file, not a folder.
        let file_info = classify_address_target(&file.to_string_lossy()).expect("file classifies");
        assert_eq!(file_info.kind, "file");
        assert!(file_info.resolved_path.ends_with("summary.txt"));

        // A path that does not exist is reported, so the renderer can say so.
        let missing = folder.join("nope.txt");
        let error = classify_address_target(&missing.to_string_lossy()).expect_err("missing path errors");
        assert!(error.contains("Cannot inspect the address"), "{error}");

        // Relative input is refused before it reaches the filesystem.
        let relative = classify_address_target("summary.txt").expect_err("relative path errors");
        assert!(relative.contains("fully qualified"), "{relative}");

        let _ = std::fs::remove_file(&file);
        let _ = std::fs::remove_dir(&folder);
        let _ = std::fs::remove_dir(&root);
    }

    #[test]
    fn exposes_development_runtime_metadata() {
        let info = runtime_info();

        assert_eq!(info.app_name, "CyberFiles");
        assert_eq!(info.mode, "development");
        assert!(!info.version.is_empty());
    }

    #[test]
    fn rejects_drive_and_unc_roots_for_recycle_bin_operations() {
        assert!(validate_recycle_source(Path::new(r"C:\")).is_err());
        assert!(validate_recycle_source(Path::new(r"\\server\share")).is_err());
    }

    #[test]
    fn rejects_paths_that_traverse_above_a_filesystem_root() {
        assert!(validate_recycle_source(Path::new(r"C:\folder\..")).is_err());
        assert!(validate_recycle_source(Path::new(r"C:\..\folder")).is_err());
    }

    #[test]
    fn accepts_fully_qualified_paths_below_a_root() {
        assert!(validate_recycle_source(Path::new(r"C:\folder\file.txt")).is_ok());
        assert!(validate_recycle_source(Path::new(r"\\server\share\folder")).is_err());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn reads_recycle_bin_status_without_mutating_files() {
        assert!(super::query_windows_recycle_bin().is_ok());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn enumerates_the_recycle_bin_without_mutating_files() {
        let page =
            super::list_windows_recycle_bin(0).expect("Recycle Bin enumeration should succeed");
        assert!(page.entries.len() <= super::RECYCLE_BIN_PAGE_SIZE);
        assert_eq!(page.next_offset, page.entries.len());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn configures_recycle_on_delete_without_performing_an_operation() {
        use super::CLSID_FILE_OPERATION;
        use windows::core::IUnknown;
        use windows::Win32::System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_APARTMENTTHREADED,
        };
        use windows::Win32::UI::Shell::{IFileOperation, FOFX_RECYCLEONDELETE, FOF_NO_UI};

        assert!(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok());
        struct ComApartment;
        impl Drop for ComApartment {
            fn drop(&mut self) {
                unsafe { CoUninitialize() };
            }
        }
        let _apartment = ComApartment;
        let operation: IFileOperation = unsafe {
            CoCreateInstance(
                &CLSID_FILE_OPERATION,
                None::<&IUnknown>,
                CLSCTX_INPROC_SERVER,
            )
        }
        .expect("Windows should create its IFileOperation shell object");
        unsafe {
            operation
                .SetOperationFlags(FOF_NO_UI | FOFX_RECYCLEONDELETE)
                .expect("Windows should accept recycle-on-delete flags");
        }
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn expands_env_vars_in_launch_path_arguments() {
        assert!(super::clean_path_argument(r"%TEMP%").is_some());
        assert!(super::clean_path_argument(r"%TEMP%\").is_some());
        assert!(super::clean_path_argument(r"%CYBERFILES_MISSING_VAR_123%\logs").is_none());
    }

    #[test]
    fn cleans_and_resolves_launch_directory_paths() {
        let temp_dir = std::env::temp_dir();
        let path_str = temp_dir.to_str().expect("valid utf8 temp dir");
        assert!(super::clean_path_argument(path_str).is_some());
        let quoted = format!("\"{path_str}\"");
        assert!(super::clean_path_argument(&quoted).is_some());
        let escaped_quote = format!("{path_str}\"");
        assert!(super::clean_path_argument(&escaped_quote).is_some());
        assert!(super::clean_path_argument(r"C:\non_existent_folder_xyz_12345").is_none());
    }

    #[test]
    fn rounds_the_tray_window_to_physical_pixels_at_125_percent() {
        // 292 x 307 logical is the measured main view: 383.75 rounds up to 384 and the
        // shadow padding scales from 12 to 15 on both sides.
        let (_, _, width, height) = tray_menu_bounds(1.25, (0, 0, 1920, 1080), 1805, 1000, 292.0, 307.0);
        assert_eq!((width, height), (365, 384));
    }

    #[test]
    fn rounds_the_tray_window_to_physical_pixels_at_150_percent() {
        // The same view at 150%: 438 exact, while 460.5 rounds up to 461.
        let (_, _, width, height) = tray_menu_bounds(1.5, (0, 0, 1920, 1080), 1805, 1000, 292.0, 307.0);
        assert_eq!((width, height), (438, 461));
    }

    #[test]
    fn anchors_main_tray_card_while_opening_flyout_to_left_or_right() {
        let bounds = (0, 0, 1920, 1080);
        let (main_x, main_y, main_w, main_h) = tray_menu_bounds(1.0, bounds, 1805, 1000, 292.0, 284.0);
        let (canvas_x, canvas_y, canvas_w, canvas_h, side, v_align) =
            tray_menu_flyout_canvas_bounds(1.0, bounds, 1805, 1000, 292.0, 284.0, 268.0, 424.0);
        assert_eq!(side, "left");
        assert_eq!(v_align, "bottom");
        assert_eq!(canvas_x + canvas_w as i32, main_x + main_w as i32);
        assert_eq!(canvas_y + canvas_h as i32, main_y + main_h as i32);

        let (left_main_x, left_main_y, _, _) = tray_menu_bounds(1.0, bounds, 60, 40, 292.0, 284.0);
        let (left_canvas_x, left_canvas_y, _, _, left_side, left_v_align) =
            tray_menu_flyout_canvas_bounds(1.0, bounds, 60, 40, 292.0, 284.0, 264.0, 424.0);
        assert_eq!(left_side, "right");
        assert_eq!(left_v_align, "top");
        assert_eq!(left_canvas_x, left_main_x);
        assert_eq!(left_canvas_y, left_main_y);
    }

    #[test]
    fn reserves_the_wide_help_flyout_slot_without_moving_the_main_card() {
        let bounds = (0, 0, 1920, 1080);
        let (main_x, main_y, main_w, main_h) = tray_menu_bounds(1.0, bounds, 1805, 1000, 292.0, 284.0);
        let (canvas_x, canvas_y, canvas_w, canvas_h, side, v_align) =
            tray_menu_flyout_canvas_bounds(
                1.0,
                bounds,
                1805,
                1000,
                292.0,
                284.0,
                TRAY_MENU_FLYOUT_EXTRA_WIDTH,
                424.0,
            );
        assert_eq!(side, "left");
        assert_eq!(v_align, "bottom");
        assert_eq!(TRAY_MENU_FLYOUT_EXTRA_WIDTH, 364.0);
        assert_eq!(canvas_w as i32, main_w as i32 + 364);
        assert_eq!(canvas_x + canvas_w as i32, main_x + main_w as i32);
        assert_eq!(canvas_y + canvas_h as i32, main_y + main_h as i32);
    }

    #[test]
    fn centers_beside_left_and_right_vertical_taskbars_at_mixed_dpi() {
        // Left monitor at 150% with a left vertical taskbar strip (-1920..-1811)
        let left_work = (-1811, 0, 0, 1080);
        let (lx, ly, lw, lh, l_side, l_align) =
            tray_menu_flyout_canvas_bounds(1.5, left_work, -1880, 900, 292.0, 284.0, 264.0, 424.0);
        assert_eq!(l_side, "right");
        assert_eq!(l_align, "bottom");
        assert_eq!(lx, -1811 - 18); // flush with left work edge minus scaled shadow pad (12 * 1.5 = 18)
        assert!(ly >= -18);
        assert!(ly + lh as i32 <= 1080 + 18);
        assert!(lw > 438);

        // Right monitor at 125% with a right vertical taskbar strip (1840..1920)
        let right_work = (0, 0, 1840, 1080);
        let (rx, ry, rw, rh, r_side, r_align) =
            tray_menu_flyout_canvas_bounds(1.25, right_work, 1895, 850, 292.0, 284.0, 264.0, 424.0);
        assert_eq!(r_side, "left");
        assert_eq!(r_align, "bottom");
        assert_eq!(rx + rw as i32, 1840 + 15); // flush with right work edge plus scaled shadow pad (12 * 1.25 = 15)
        assert!(ry >= -15);
        assert!(ry + rh as i32 <= 1080 + 15);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn normalizes_external_drag_drop_paths() {
        let raw = vec![
            PathBuf::from(r"\\?\C:\Users\Carlos\Desktop\report.pdf"),
            PathBuf::from(r"\\?\UNC\NAS01\Share\photo.jpg"),
            PathBuf::from("   "),
        ];
        assert_eq!(
            normalize_external_drop_paths(&raw),
            vec![
                r"C:\Users\Carlos\Desktop\report.pdf".to_string(),
                r"\\NAS01\Share\photo.jpg".to_string(),
            ]
        );
    }
}

#[cfg(test)]
mod tray_tooltip_tests {
    use super::*;

    #[test]
    fn tray_tooltip_uses_the_suite_format() {
        assert_eq!(
            format_tray_tooltip(Some("Alt+Shift+F")),
            "CyberFiles · Alt+Shift+F"
        );
    }

    #[test]
    fn tray_tooltip_without_shortcut_is_the_app_name() {
        assert_eq!(format_tray_tooltip(None), "CyberFiles");
        assert_eq!(format_tray_tooltip(Some("")), "CyberFiles");
        assert_eq!(format_tray_tooltip(Some("   ")), "CyberFiles");
    }

    #[test]
    fn tray_tooltip_is_capped_at_63_chars_with_an_ellipsis() {
        let tooltip = format_tray_tooltip(Some(&"X".repeat(80)));
        assert_eq!(tooltip.chars().count(), 63);
        assert!(tooltip.ends_with('…'));
        assert!(tooltip.starts_with("CyberFiles · "));
    }
}

#[cfg(test)]
mod folder_scan_cancellation_tests {
    use super::*;

    #[test]
    fn cancelling_before_registration_prevents_job_from_starting() {
        let job_id = format!("pre-cancel-test-{}", std::process::id());
        cancel_folder_scan_job(&job_id).expect("pre-cancel should succeed");
        let token = register_folder_scan_job(&job_id).expect("register check should succeed");
        assert!(token.is_none());
    }

    #[test]
    fn walk_stops_immediately_when_cancelled_flag_is_set() {
        let temp_dir = std::env::temp_dir().join(format!("cyberfiles-scan-test-{}", std::process::id()));
        let nested_dir = temp_dir.join("nested");
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&nested_dir).expect("create temp dir");
        fs::write(temp_dir.join("a.bin"), vec![1u8; 32]).expect("write file");
        fs::write(nested_dir.join("b.bin"), vec![2u8; 64]).expect("write nested file");

        let cancelled = AtomicBool::new(true);
        let outcome = walk_directory_size_cancellable(&temp_dir, &cancelled, |_, _| {})
            .expect("walk should not error when cancelled");
        assert_eq!(outcome, CancellableSizeOutcome::Cancelled);

        let not_cancelled = AtomicBool::new(false);
        let outcome = walk_directory_size_cancellable(&temp_dir, &not_cancelled, |_, _| {})
            .expect("walk should complete when not cancelled");
        assert_eq!(
            outcome,
            CancellableSizeOutcome::Completed {
                size: 96,
                complete: true,
            }
        );

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn bounded_size_calculation_stops_immediately_when_cancelled() {
        let temp_dir = std::env::temp_dir().join(format!("cyberfiles-bounded-scan-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).expect("create temp dir");
        fs::write(temp_dir.join("sample.bin"), vec![7u8; 48]).expect("write file");

        let cancelled = AtomicBool::new(true);
        let result = calculate_directory_size(&temp_dir, Some(100), Some(&cancelled));
        assert!(result.is_err());

        let not_cancelled = AtomicBool::new(false);
        let result = calculate_directory_size(&temp_dir, Some(100), Some(&not_cancelled))
            .expect("bounded scan should complete when not cancelled");
        assert_eq!(result.size, 48);
        assert!(result.complete);

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn archive_preview_member_collection_stops_when_cancelled() {
        let temp_dir = std::env::temp_dir().join(format!("cyberfiles-archive-cancel-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).expect("create temp dir");
        let zip_path = temp_dir.join("sample.zip");
        {
            let file = fs::File::create(&zip_path).expect("create zip file");
            let mut writer = ZipWriter::new(file);
            writer
                .start_file("hello.txt", SimpleFileOptions::default())
                .expect("start zip entry");
            writer.write_all(b"hello").expect("write zip entry");
            writer.finish().expect("finish zip file");
        }

        let cancelled = AtomicBool::new(true);
        let result = collect_archive_members(&zip_path, None, Some(&cancelled));
        assert!(result.is_err());

        let not_cancelled = AtomicBool::new(false);
        let members = collect_archive_members(&zip_path, None, Some(&not_cancelled))
            .expect("archive listing should succeed when not cancelled");
        assert_eq!(members.len(), 1);
        assert_eq!(members[0].name, "hello.txt");

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn normalize_drive_letter_root_accepts_letters_and_rejects_other_paths() {
        assert_eq!(
            normalize_drive_letter_root("c"),
            Some(("C:".to_string(), "C:\\".to_string()))
        );
        assert_eq!(
            normalize_drive_letter_root("D:"),
            Some(("D:".to_string(), "D:\\".to_string()))
        );
        assert_eq!(
            normalize_drive_letter_root("e:\\"),
            Some(("E:".to_string(), "E:\\".to_string()))
        );
        assert_eq!(
            normalize_drive_letter_root(" f:/ "),
            Some(("F:".to_string(), "F:\\".to_string()))
        );
        assert_eq!(normalize_drive_letter_root(""), None);
        assert_eq!(normalize_drive_letter_root("\\\\server\\share"), None);
        assert_eq!(normalize_drive_letter_root("portable:abc"), None);
        assert_eq!(normalize_drive_letter_root("CD:"), None);
        assert_eq!(normalize_drive_letter_root("1:"), None);
    }

    #[test]
    fn canonicalize_watch_targets_filters_dedups_and_caps() {
        let inputs = vec![
            "".to_string(),
            "   ".to_string(),
            "::system-home::".to_string(),
            "mtp:\\device-1\\Storage".to_string(),
            "\\\\server".to_string(),
            "c:".to_string(),
            "C:\\".to_string(),
            "D:\\Projects\\CyberFiles\\".to_string(),
            "d:\\projects\\cyberfiles".to_string(),
            "E:\\Media/".to_string(),
            "F:\\Backups\\".to_string(),
            "G:\\Overflow".to_string(),
        ];
        assert_eq!(
            canonicalize_watch_targets(inputs),
            vec![
                "C:\\".to_string(),
                "D:\\Projects\\CyberFiles".to_string(),
                "E:\\Media".to_string(),
                "F:\\Backups".to_string(),
            ]
        );
    }

    #[test]
    fn metadata_filetime_and_attribute_helpers_round_trip() {
        let sample_ms = 1_732_540_000_123_u64;
        let (low, high) = unix_millis_to_filetime_parts(sample_ms);
        assert_eq!(filetime_parts_to_unix_millis(low, high), Some(sample_ms));

        let initial = 0x20 | ATTR_READ_ONLY; // Archive + Read-Only
        assert_eq!(
            compute_updated_file_attributes(initial, "off", "on", "unchanged"),
            0x20 | ATTR_HIDDEN
        );
        assert_eq!(
            compute_updated_file_attributes(initial, "toggle", "toggle", "on"),
            0x20 | ATTR_HIDDEN | ATTR_SYSTEM
        );
    }

    #[test]
    fn metadata_target_collection_respects_subfolder_depth_and_filters() {
        let root = std::env::temp_dir().join(format!("cyberfiles-meta-walk-{}", std::process::id()));
        let sub = root.join("sub");
        let deep = sub.join("deep");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&deep).expect("create nested dirs");
        fs::write(root.join("root.txt"), b"r").expect("write root file");
        fs::write(sub.join("sub.txt"), b"s").expect("write sub file");
        fs::write(deep.join("deep.txt"), b"d").expect("write deep file");

        let inputs = vec![root.to_string_lossy().to_string()];
        let no_scan = collect_metadata_target_paths(&inputs, None, true, true);
        assert_eq!(no_scan.len(), 1);

        let depth_one_files_only = collect_metadata_target_paths(&inputs, Some(1), true, false);
        assert_eq!(depth_one_files_only, vec![root.join("root.txt")]);

        let infinite_all = collect_metadata_target_paths(&inputs, Some(0), true, true);
        assert_eq!(infinite_all.len(), 6);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn metadata_read_basic_file_flags_detects_readonly() {
        let root = std::env::temp_dir().join(format!("cyberfiles-flags-{}", std::process::id()));
        let file = root.join("sample.txt");
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).expect("create temp dir");
        fs::write(&file, b"ok").expect("write temp file");

        let meta_rw = fs::symlink_metadata(&file).expect("stat rw");
        assert_eq!(read_basic_file_flags(&meta_rw).0, false);

        let mut perms = meta_rw.permissions();
        perms.set_readonly(true);
        fs::set_permissions(&file, perms).expect("set readonly");
        let meta_ro = fs::symlink_metadata(&file).expect("stat ro");
        assert_eq!(read_basic_file_flags(&meta_ro).0, true);

        let mut perms = meta_ro.permissions();
        perms.set_readonly(false);
        let _ = fs::set_permissions(&file, perms);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn metadata_time_offset_handles_units_signs_and_clamping() {
        let base = Some(1_700_000_000_000_u64);
        assert_eq!(apply_time_offset_ms(base, 5, "seconds"), Some(1_700_000_005_000));
        assert_eq!(apply_time_offset_ms(base, -2, "minutes"), Some(1_699_999_880_000));
        assert_eq!(apply_time_offset_ms(base, 3, "hours"), Some(1_700_010_800_000));
        assert_eq!(apply_time_offset_ms(base, -1, "days"), Some(1_699_913_600_000));
        assert_eq!(apply_time_offset_ms(base, 0, "hours"), base);
        assert_eq!(apply_time_offset_ms(Some(1_000), -5, "seconds"), Some(0));
        assert_eq!(apply_time_offset_ms(None, 5, "hours"), None);
    }
}

#[cfg(test)]
mod language_registry_tests {
    use super::languages;

    #[test]
    fn the_default_language_is_one_the_app_ships() {
        assert!(languages::LANGUAGES
            .iter()
            .any(|entry| entry.code == languages::DEFAULT_LANGUAGE));
    }

    #[test]
    fn locales_resolve_to_a_shipped_code() {
        assert_eq!(languages::resolve_locale("es-ES"), "es");
        assert_eq!(languages::resolve_locale("es_MX"), "es");
        assert_eq!(languages::resolve_locale("ES"), "es");
        assert_eq!(languages::resolve_locale("en-US"), "en");
        assert_eq!(languages::resolve_locale(""), languages::DEFAULT_LANGUAGE);
        assert_eq!(languages::resolve_locale("ja-JP"), languages::DEFAULT_LANGUAGE);
    }

    #[test]
    fn the_platform_reports_a_locale_the_registry_can_resolve() {
        let locale = sys_locale::get_locale().expect("the platform should report a locale");
        let resolved = languages::resolve_locale(&locale);
        assert!(languages::LANGUAGES.iter().any(|entry| entry.code == resolved));
    }
}

#[cfg(test)]
mod tray_language_tests {
    use super::{languages, TrayMenuSnapshot};

    /// The tray window reads `language` from this payload. It used to read a
    /// boolean `english`, which could not name a third language.
    #[test]
    fn the_snapshot_reports_a_language_code() {
        let snapshot = TrayMenuSnapshot {
            window_state: "hidden",
            hotkey: None,
            language: languages::DEFAULT_LANGUAGE.to_string(),
            version: "0.0.0",
            flyout_side: "left",
            vertical_align: "bottom",
            show_suite_recommendations: true,
        };
        let json = serde_json::to_value(&snapshot).expect("the snapshot serializes");
        assert_eq!(json["language"], languages::DEFAULT_LANGUAGE);
        assert!(json.get("english").is_none());
    }
}

#[cfg(test)]
mod onboarding_state_tests {
    use super::parse_onboarding_completed;

    #[test]
    fn a_completed_state_round_trips_and_bad_files_read_as_pending() {
        assert!(parse_onboarding_completed(br#"{"completed":true}"#));
        assert!(!parse_onboarding_completed(br#"{"completed":false}"#));
        assert!(!parse_onboarding_completed(b""));
        assert!(!parse_onboarding_completed(b"not json"));
    }
}

#[cfg(test)]
mod transfer_job_command_tests {
    use super::{
        cancel_transfer_operation, pause_transfer_operation, resume_transfer_operation,
        TRANSFER_JOB_NOT_FOUND_ERROR,
    };

    #[test]
    fn job_controls_reject_an_unknown_transfer_identifier() {
        let missing = "cyberfiles-test-missing-job".to_string();
        assert_eq!(
            pause_transfer_operation(missing.clone()),
            Err(TRANSFER_JOB_NOT_FOUND_ERROR.to_string())
        );
        assert_eq!(
            resume_transfer_operation(missing.clone()),
            Err(TRANSFER_JOB_NOT_FOUND_ERROR.to_string())
        );
        assert_eq!(
            cancel_transfer_operation(missing),
            Err(TRANSFER_JOB_NOT_FOUND_ERROR.to_string())
        );
    }
}
