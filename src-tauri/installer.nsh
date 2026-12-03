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

; The installer language dialog. MUI defaults the title to "Installer
; Language" and the text to a single English line, so both are set here
; for every shipped locale. The text uses two lines because LangDLL
; reserves a 140x27 box above the dropdown and draws at its top, which
; leaves a visible gap with one short line.
LangString CYBERFILES_LANGDLL_TITLE 1033 "CyberFiles Setup"
LangString CYBERFILES_LANGDLL_TITLE 1031 "CyberFiles-Installation"
LangString CYBERFILES_LANGDLL_TITLE 1036 "Installation de CyberFiles"
LangString CYBERFILES_LANGDLL_TITLE 1040 "Installazione di CyberFiles"
LangString CYBERFILES_LANGDLL_TITLE 1046 "Instalador do CyberFiles"
LangString CYBERFILES_LANGDLL_TITLE 1034 "Instalador de CyberFiles"
!define MUI_LANGDLL_WINDOWTITLE "$(CYBERFILES_LANGDLL_TITLE)"

LangString CYBERFILES_LANGDLL_INFO 1033 "Select the installer language.$\r$\nIt applies to the installer only."
LangString CYBERFILES_LANGDLL_INFO 1031 "Wählen Sie die Sprache des Installers.$\r$\nSie gilt nur für den Installer."
LangString CYBERFILES_LANGDLL_INFO 1036 "Choisissez la langue de l'installateur.$\r$\nElle s'applique uniquement à l'installateur."
LangString CYBERFILES_LANGDLL_INFO 1040 "Scegli la lingua del programma di installazione.$\r$\nVale solo per il programma di installazione."
LangString CYBERFILES_LANGDLL_INFO 1046 "Selecione o idioma do instalador.$\r$\nAplica-se apenas ao instalador."
LangString CYBERFILES_LANGDLL_INFO 1034 "Selecciona el idioma del instalador.$\r$\nSolo se aplica al instalador."
!define MUI_LANGDLL_INFO "$(CYBERFILES_LANGDLL_INFO)"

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
    DeleteRegKey HKCU "Software\Classes\Directory\shell\OpenInCyberFiles"
    DeleteRegKey HKCU "Software\Classes\Directory\Background\shell\OpenInCyberFiles"
    ; Matches AUTOSTART_RUN_VALUE in src-tauri/src/main.rs ("CyberFiles").
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "CyberFiles"
  ${EndIf}
!macroend

; Add/Remove Programs "Comments": the Tauri NSIS template does not write it.
; Keep this line in sync with description in package.json.
!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "Comments" "A dual-pane file manager for Windows built for keyboard-first file work."
!macroend

!endif ; CYBERFILES_INSTALLER_NSH
