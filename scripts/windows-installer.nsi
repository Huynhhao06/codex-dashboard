Unicode True
SetCompressor zlib

!ifndef APP_VERSION
  !define APP_VERSION "0.3.8"
!endif
!ifndef PAYLOAD_DIR
  !error "PAYLOAD_DIR is required"
!endif
!ifndef OUT_FILE
  !error "OUT_FILE is required"
!endif
!ifndef ICON_FILE
  !error "ICON_FILE is required"
!endif

!define PRODUCT_NAME "Quản lí token Codex"
!define PUBLISHER_NAME "Huynh Hào"
!define UNINSTALL_REG_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexDashboard"

Name "${PRODUCT_NAME}"
OutFile "${OUT_FILE}"
InstallDir "$LOCALAPPDATA\Programs\CodexDashboard"
RequestExecutionLevel user
ShowInstDetails hide
ShowUnInstDetails hide
AutoCloseWindow false
CRCCheck on

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT_NAME}"
VIAddVersionKey "CompanyName" "${PUBLISHER_NAME}"
VIAddVersionKey "LegalCopyright" "Copyright (C) 2026 Huynh Hào"
VIAddVersionKey "FileDescription" "Bộ cài đặt ${PRODUCT_NAME}"
VIAddVersionKey "FileVersion" "${APP_VERSION}.0"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"
VIAddVersionKey "OriginalFilename" "Codex-Dashboard-windows-x64.exe"

!include "MUI2.nsh"
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PRODUCT_NAME}.exe"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Vietnamese"

Section "Install"
  SetShellVarContext current
  System::Call 'kernel32::GetCurrentProcessId()i .r2'
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /FI "PID ne $2" /IM "${PRODUCT_NAME}.exe"'
  Pop $0
  Pop $1
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "chrome_crashpad_handler.exe"'
  Pop $0
  Pop $1
  Sleep 300

  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD_DIR}/*"
  SetOutPath "$INSTDIR"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_NAME}.exe" "" "$INSTDIR\${PRODUCT_NAME}.exe" 0
  CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_NAME}.exe" "" "$INSTDIR\${PRODUCT_NAME}.exe" 0

  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "Publisher" "${PUBLISHER_NAME}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayIcon" "$INSTDIR\${PRODUCT_NAME}.exe"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "UninstallString" '"$INSTDIR\${PRODUCT_NAME}.exe" --uninstall'
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL_REG_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_REG_KEY}" "NoRepair" 1
  SetOutPath "$INSTDIR"
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Sleep 650

  System::Call 'kernel32::GetCurrentProcessId()i .r2'
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /FI "PID ne $2" /IM "${PRODUCT_NAME}.exe"'
  Pop $0
  Pop $1
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "chrome_crashpad_handler.exe"'
  Pop $0
  Pop $1
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "node-v22.23.5-x64.exe"'
  Pop $0
  Pop $1
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "node-v22.23.5-arm64.exe"'
  Pop $0
  Pop $1
  Sleep 300

  IfFileExists "$PROFILE\.codex\config.toml.huynhhao-server.bak" 0 +4
    CopyFiles /SILENT "$PROFILE\.codex\config.toml.huynhhao-server.bak" "$PROFILE\.codex\config.toml"
    Delete "$PROFILE\.codex\config.toml.huynhhao-server.bak"
    Delete "$PROFILE\.codex\config.toml.bug-codex.bak"
  IfFileExists "$PROFILE\.codex\config.toml.bug-codex.bak" 0 +3
    CopyFiles /SILENT "$PROFILE\.codex\config.toml.bug-codex.bak" "$PROFILE\.codex\config.toml"
    Delete "$PROFILE\.codex\config.toml.bug-codex.bak"

  Delete "$SMSTARTUP\huynhhao-server-daemon.cmd"
  Delete "$SMSTARTUP\bug-codex-daemon.cmd"
  Delete "$SMSTARTUP\BugCodexConnector.vbs"
  Delete "$SMSTARTUP\CodexShareConnector.vbs"

  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}.lnk"
  DeleteRegKey HKCU "${UNINSTALL_REG_KEY}"

  RMDir /r "$APPDATA\Codex Dashboard"
  RMDir /r "$PROFILE\.huynhhao-server"
  RMDir /r "$PROFILE\.bug-codex"
  RMDir /r "$PROFILE\.codex-official-connector"
  RMDir /r "$INSTDIR"
SectionEnd
