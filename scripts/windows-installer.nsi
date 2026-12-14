Unicode True
SetCompressor zlib

!ifndef APP_VERSION
  !define APP_VERSION "0.4.1"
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
!define PUBLISHER_NAME "Huynh Hảo"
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
VIAddVersionKey "LegalCopyright" "Copyright (C) 2026 Huynh Hảo"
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
  ; Extract the version and launcher before committing the current pointer.
  ; A blocked file may be retried by the user. Never terminate another program.
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r /x current.json "${PAYLOAD_DIR}/*"
  IfFileExists "$INSTDIR\app-${APP_VERSION}\resources\app.asar" +2
    Abort "Không tìm thấy gói ứng dụng."
  IfFileExists "$INSTDIR\app-${APP_VERSION}\${PRODUCT_NAME}.exe" +2
    Abort "Không tìm thấy ứng dụng."
  File /oname=current.json.next "${PAYLOAD_DIR}/current.json"
  StrCpy $1 0
  commit_pointer:
    System::Call 'kernel32::MoveFileExW(w "$INSTDIR\current.json.next", w "$INSTDIR\current.json", i 9)i .r0'
    StrCmp $0 0 0 committed
    IntOp $1 $1 + 1
    IntCmp $1 20 busy_pointer 0 busy_pointer
    Sleep 150
    Goto commit_pointer
  busy_pointer:
    Delete "$INSTDIR\current.json.next"
    Abort "Chưa chuyển được phiên bản. Hãy đóng ứng dụng và thử lại."
  committed:

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_NAME}.exe" "" "$INSTDIR\${PRODUCT_NAME}.exe" 0
  CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_NAME}.exe" "" "$INSTDIR\${PRODUCT_NAME}.exe" 0

  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "Publisher" "${PUBLISHER_NAME}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "DisplayIcon" "$INSTDIR\${PRODUCT_NAME}.exe"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_REG_KEY}" "UninstallString" '"$INSTDIR\${PRODUCT_NAME}.exe" --uninstall'
  DeleteRegValue HKCU "${UNINSTALL_REG_KEY}" "QuietUninstallString"
  WriteRegDWORD HKCU "${UNINSTALL_REG_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_REG_KEY}" "NoRepair" 1
  SetOutPath "$INSTDIR"
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetOutPath "$TEMP"
  ; All entry points must use the same confirmation and restore-before-stop flow.
  ClearErrors
  Exec '"$INSTDIR\${PRODUCT_NAME}.exe" --uninstall'
  IfErrors 0 +2
    Abort "Không thể mở ứng dụng để xác nhận gỡ cài đặt."
SectionEnd
