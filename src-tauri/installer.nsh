; CyberFiles - NSIS installer hooks
;
; The Tauri NSIS template remembers the last install folder as the default
; value of ${MANUPRODUCTKEY} so a reinstall lands in the same place. It clears
; that value only when the uninstaller's "Delete app data" checkbox is ticked
; AND only under the uninstaller's own shell context (SHCTX), so a plain
; uninstall leaves it behind in both hives. A stale value then overrides the
; install-mode choice on every later run: picking "only for me" can still be
; forced to Program Files. Clear it in both hives here; the /ifempty pass drops
; the key only when nothing else remains in it. Updates are skipped, matching
; the template, so an update keeps the current folder.

!ifndef CYBERFILES_INSTALLER_NSH
!define CYBERFILES_INSTALLER_NSH

!include LogicLib.nsh
!include nsDialogs.nsh

; Test harnesses may predefine these keys to keep their registry writes
; isolated; the defaults are the real HKCU Run entry and Explorer menu keys.
!ifndef CYBERFILES_RUN_KEY
!define CYBERFILES_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!endif
!ifndef CYBERFILES_RUN_VALUE
!define CYBERFILES_RUN_VALUE "CyberFiles"
!endif
!ifndef CYBERFILES_DIRECTORY_SHELL_KEY
!define CYBERFILES_DIRECTORY_SHELL_KEY "Software\Classes\Directory\shell\OpenInCyberFiles"
!endif
!ifndef CYBERFILES_BACKGROUND_SHELL_KEY
!define CYBERFILES_BACKGROUND_SHELL_KEY "Software\Classes\Directory\Background\shell\OpenInCyberFiles"
!endif

; Localized installer texts. NSIS language IDs: 1033 = English, 1034 = Spanish,
; 1031 = German, 1036 = French, 1040 = Italian, 1046 = Portuguese (Brazil).
; These are the names listed in tauri.conf.json's nsis.languages, so an
; installer language is added here, never chosen with an `$LANGUAGE` branch.
LangString CYBERFILES_FOLDER_HANDLER_ERROR 1033 "Could not restore Windows folder handling. Turn off the setting in CyberFiles and run the uninstaller again."
LangString CYBERFILES_FOLDER_HANDLER_ERROR 1034 "No se pudo restaurar la apertura de carpetas de Windows. Desactiva el ajuste en CyberFiles y vuelve a desinstalar."
LangString CYBERFILES_FOLDER_HANDLER_ERROR 1031 "Die Ordnerbehandlung von Windows konnte nicht wiederhergestellt werden. Schalte die Einstellung in CyberFiles aus und führe den Deinstaller erneut aus."
LangString CYBERFILES_FOLDER_HANDLER_ERROR 1036 "Impossible de restaurer la gestion des dossiers Windows. Désactivez le réglage dans CyberFiles et relancez le désinstalleur."
LangString CYBERFILES_FOLDER_HANDLER_ERROR 1040 "Impossibile ripristinare la gestione delle cartelle di Windows. Disattiva l'impostazione in CyberFiles e avvia di nuovo il disinstallatore."
LangString CYBERFILES_FOLDER_HANDLER_ERROR 1046 "Não foi possível restaurar a abertura de pastas do Windows. Desative o ajuste no CyberFiles e execute o desinstalador novamente."

; The dialog title is a fixed literal, not a LangString: NSIS resolves
; `$(Name)` once when the installer starts and caches it, so a translated
; title would keep the launch language even after a choice in this dialog.
!define MUI_LANGDLL_WINDOWTITLE "CyberFiles"

LangString CYBERFILES_LANGDLL_INFO 1033 "Select the installer language.$\r$\nIt applies to the installer only."
LangString CYBERFILES_LANGDLL_INFO 1034 "Selecciona el idioma del instalador.$\r$\nSolo se aplica al instalador."
LangString CYBERFILES_LANGDLL_INFO 1031 "Wählen Sie die Sprache des Installers.$\r$\nSie gilt nur für den Installer."
LangString CYBERFILES_LANGDLL_INFO 1036 "Choisissez la langue de l'installateur.$\r$\nElle s'applique uniquement à l'installateur."
LangString CYBERFILES_LANGDLL_INFO 1040 "Scegli la lingua del programma di installazione.$\r$\nVale solo per il programma di installazione."
LangString CYBERFILES_LANGDLL_INFO 1046 "Selecione o idioma do instalador.$\r$\nAplica-se apenas ao instalador."
!define MUI_LANGDLL_INFO "$(CYBERFILES_LANGDLL_INFO)"

LangString CYBERFILES_STARTUP_TITLE 1033 "Startup options"
LangString CYBERFILES_STARTUP_TITLE 1034 "Opciones de inicio"
LangString CYBERFILES_STARTUP_TITLE 1031 "Startoptionen"
LangString CYBERFILES_STARTUP_TITLE 1036 "Options de démarrage"
LangString CYBERFILES_STARTUP_TITLE 1040 "Opzioni di avvio"
LangString CYBERFILES_STARTUP_TITLE 1046 "Opções de inicialização"

LangString CYBERFILES_STARTUP_SUBTITLE 1033 "Choose how CyberFiles starts"
LangString CYBERFILES_STARTUP_SUBTITLE 1034 "Elige cómo se inicia CyberFiles"
LangString CYBERFILES_STARTUP_SUBTITLE 1031 "Wähle, wie CyberFiles startet"
LangString CYBERFILES_STARTUP_SUBTITLE 1036 "Choisissez le démarrage de CyberFiles"
LangString CYBERFILES_STARTUP_SUBTITLE 1040 "Scegli come avviare CyberFiles"
LangString CYBERFILES_STARTUP_SUBTITLE 1046 "Escolha como o CyberFiles inicia"

LangString CYBERFILES_START_WITH_WINDOWS 1033 "Start CyberFiles with Windows"
LangString CYBERFILES_START_WITH_WINDOWS 1034 "Iniciar CyberFiles con Windows"
LangString CYBERFILES_START_WITH_WINDOWS 1031 "CyberFiles mit Windows starten"
LangString CYBERFILES_START_WITH_WINDOWS 1036 "Lancer CyberFiles avec Windows"
LangString CYBERFILES_START_WITH_WINDOWS 1040 "Avvia CyberFiles con Windows"
LangString CYBERFILES_START_WITH_WINDOWS 1046 "Iniciar o CyberFiles com o Windows"

LangString CYBERFILES_START_WITH_WINDOWS_DESC 1033 "Launch CyberFiles in the background when you sign in to Windows. You can change this later in Settings."
LangString CYBERFILES_START_WITH_WINDOWS_DESC 1034 "Abre CyberFiles en segundo plano al iniciar sesión en Windows. Puedes cambiar esto más adelante en Configuración."
LangString CYBERFILES_START_WITH_WINDOWS_DESC 1031 "Startet CyberFiles im Hintergrund, wenn du dich bei Windows anmeldest. Du kannst dies später in den Einstellungen ändern."
LangString CYBERFILES_START_WITH_WINDOWS_DESC 1036 "Lance CyberFiles en arrière-plan à l'ouverture de votre session Windows. Vous pourrez modifier ce choix plus tard dans Paramètres."
LangString CYBERFILES_START_WITH_WINDOWS_DESC 1040 "Avvia CyberFiles in background quando accedi a Windows. Puoi modificare questa scelta più tardi in Impostazioni."
LangString CYBERFILES_START_WITH_WINDOWS_DESC 1046 "Inicia o CyberFiles em segundo plano quando você entra no Windows. Você pode alterar isso mais tarde em Configurações."

; The installer owns the initial Start with Windows opt-in. The page mirrors
; an existing Run entry on an in-place upgrade, is skipped for passive/update
; installs so updates preserve the current state, and writes the same command
; the app writes in set_autostart. Uninstall removes the entry in
; NSIS_HOOK_POSTUNINSTALL. Inserted by src-tauri/installer.nsi.
!macro CYBERFILES_STARTUP_PAGE
  Var CyberFilesStartWithWindowsCheckbox
  Var CyberFilesStartWithWindowsState
  Var CyberFilesStartupPageShown
  Page custom CyberFilesStartupPage CyberFilesStartupLeave

  Function CyberFilesStartupPage
    StrCpy $CyberFilesStartupPageShown 0
    ${If} $PassiveMode = 1
    ${OrIf} $UpdateMode = 1
      Abort
    ${EndIf}
    StrCpy $CyberFilesStartupPageShown 1
    !insertmacro MUI_HEADER_TEXT "$(CYBERFILES_STARTUP_TITLE)" "$(CYBERFILES_STARTUP_SUBTITLE)"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ReadRegStr $1 HKCU "${CYBERFILES_RUN_KEY}" "${CYBERFILES_RUN_VALUE}"
    ${NSD_CreateCheckbox} 0 0 100% 12u "$(CYBERFILES_START_WITH_WINDOWS)"
    Pop $CyberFilesStartWithWindowsCheckbox
    ${If} $1 != ""
      ${NSD_Check} $CyberFilesStartWithWindowsCheckbox
    ${EndIf}
    ${NSD_CreateLabel} 0 18u 100% 48u "$(CYBERFILES_START_WITH_WINDOWS_DESC)"
    Pop $0
    nsDialogs::Show
  FunctionEnd

  Function CyberFilesStartupLeave
    ${NSD_GetState} $CyberFilesStartWithWindowsCheckbox $CyberFilesStartWithWindowsState
  FunctionEnd
!macroend

; Keep the header layout unchanged (text left, artwork right) now that a
; branded header bitmap replaces the default NSIS header icon control, which
; rendered the app icon distorted at non-default DPI settings.
!define MUI_HEADERIMAGE_RIGHT

!macro NSIS_HOOK_PREUNINSTALL
  ${If} $UpdateMode <> 1
  ${AndIf} ${FileExists} "$INSTDIR\CyberFiles.exe"
    ; The template checks for a running app after this hook. Do it first so
    ; canceling that prompt leaves the folder registration intact.
    !insertmacro CheckIfAppIsRunning "${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    ClearErrors
    ExecWait '"$INSTDIR\CyberFiles.exe" --unregister-folder-handler' $0
    ${If} ${Errors}
    ${OrIf} $0 != 0
      MessageBox MB_OK|MB_ICONSTOP "$(CYBERFILES_FOLDER_HANDLER_ERROR)" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKLM "${MANUPRODUCTKEY}" ""
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" ""
    DeleteRegKey /ifempty HKLM "${MANUPRODUCTKEY}"
    DeleteRegKey /ifempty HKCU "${MANUPRODUCTKEY}"
    ; The Explorer menu entry is an app registration, not user data, so a
    ; plain uninstall always removes it. The autostart Run entry points at the
    ; executable being removed, so it is cleared here too: making the deletion
    ; explicit keeps the uninstall correct no matter what the NSIS template's
    ; own cleanup happens to cover. Updates keep everything, matching the
    ; template's own app-data guard.
    DeleteRegKey HKCU "${CYBERFILES_DIRECTORY_SHELL_KEY}"
    DeleteRegKey HKCU "${CYBERFILES_BACKGROUND_SHELL_KEY}"
    ; Matches AUTOSTART_RUN_VALUE in src-tauri/src/main.rs ("CyberFiles").
    DeleteRegValue HKCU "${CYBERFILES_RUN_KEY}" "${CYBERFILES_RUN_VALUE}"
  ${EndIf}
!macroend

; Add/Remove Programs "Comments": the Tauri NSIS template does not write it.
; Keep this line in sync with description in package.json.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "Comments" "A dual-pane file manager for Windows built for keyboard-first file work."
  ${If} $CyberFilesStartupPageShown = 1
    ${If} $CyberFilesStartWithWindowsState = 1
      WriteRegStr HKCU "${CYBERFILES_RUN_KEY}" "${CYBERFILES_RUN_VALUE}" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" --startup"
    ${Else}
      DeleteRegValue HKCU "${CYBERFILES_RUN_KEY}" "${CYBERFILES_RUN_VALUE}"
    ${EndIf}
  ${EndIf}
!macroend

!endif ; CYBERFILES_INSTALLER_NSH
