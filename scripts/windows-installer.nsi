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
  nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /FI "PID ne $2" /IM "chrome_crashpad_handler.exe"'
  Pop $0
  Pop $1
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$t=''$INSTDIR''; if($$t){ $$p=$$t.TrimEnd(''\'')+''\''; Get-Process -EA 0 | ? { $$_.Id -ne $2 -and $$_.Path -and $$_.Path.StartsWith($$p,[StringComparison]::OrdinalIgnoreCase) } | % { Stop-Process -Id $$_.Id -Force -EA 0; Wait-Process -Id $$_.Id -Timeout 4 -EA 0 } }"'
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
  SetOutPath "$TEMP"
  Sleep 450

  System::Call 'kernel32::GetCurrentProcessId()i .r2'
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$roots=@(''$INSTDIR'',(Join-Path $$env:USERPROFILE ''.huynhhao-server''),(Join-Path $$env:USERPROFILE ''.bug-codex''),(Join-Path $$env:USERPROFILE ''.codex-official-connector'')); $$ids=@{}; Get-Process -EA 0 | % { try{ if($$_.Id -ne $2 -and $$_.Path){ foreach($$r in $$roots){ if($$r -and $$_.Path.StartsWith($$r.TrimEnd(''\'')+''\'',[StringComparison]::OrdinalIgnoreCase)){ $$ids[$$_.Id]=1 } } } }catch{} }; Get-CimInstance Win32_Process -EA 0 | % { if($$_.ProcessId -ne $2){ foreach($$r in $$roots){ if($$r -and (($$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$r.TrimEnd(''\'')+''\'',[StringComparison]::OrdinalIgnoreCase)) -or ($$_.CommandLine -and $$_.CommandLine -like (''*''+(Join-Path $$r ''connector.mjs'')+''*'')))){ $$ids[$$_.ProcessId]=1 } } } }; foreach($$id in $$ids.Keys){ Stop-Process -Id $$id -Force -EA 0; Wait-Process -Id $$id -Timeout 4 -EA 0 }; $$cd=Join-Path $$env:USERPROFILE ''.codex''; $$cf=Join-Path $$cd ''config.toml''; $$ok=$$false; foreach($$b in @(''config.toml.huynhhao-server.bak'',''config.toml.bug-codex.bak'')){ $$bp=Join-Path $$cd $$b; if(Test-Path -LiteralPath $$bp){ $$bt=[IO.File]::ReadAllText($$bp,[Text.Encoding]::UTF8); if(!$$ok -and $$bt -notmatch ''(?m)^[ \t]*model_provider[ \t]*=[ \t]*[\x22\x27](?:huynhhao-server|bug-codex|local-proxy)[\x22\x27]''){ [IO.File]::WriteAllText($$cf,$$bt,(New-Object Text.UTF8Encoding($$false))); $$ok=$$true }; Remove-Item -LiteralPath $$bp -Force -EA 0 } }; if(!$$ok -and (Test-Path -LiteralPath $$cf)){ $$rc=[IO.File]::ReadAllText($$cf,[Text.Encoding]::UTF8); if($$rc -match ''(?m)^[ \t]*model_provider[ \t]*=[ \t]*[\x22\x27](?:huynhhao-server|bug-codex|local-proxy)[\x22\x27]''){ $$cc=($$rc -replace ''(?m)^[ \t]*(?:model_provider|openai_base_url|chatgpt_base_url)[ \t]*=.*\r?\n?'','''' -replace ''(?ms)^[ \t]*\[model_providers\.[^\]]+\].*?(?=^[ \t]*\[(?![ \t]*\[)|\z)'','''').Trim(); [IO.File]::WriteAllText($$cf,$$(if($$cc){$$cc+[char]10}else{''''}),(New-Object Text.UTF8Encoding($$false))) } }"'
  Pop $0
  Pop $1
  Sleep 350

  Delete "$SMSTARTUP\huynhhao-server-daemon.cmd"
  Delete "$SMSTARTUP\bug-codex-daemon.cmd"
  Delete "$SMSTARTUP\BugCodexConnector.vbs"
  Delete "$SMSTARTUP\CodexShareConnector.vbs"

  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}.lnk"

  RMDir /r "$APPDATA\Codex Dashboard"
  RMDir /r "$LOCALAPPDATA\HuynhHaoServerVault"
  RMDir /r "$LOCALAPPDATA\BugCodexVault"
  RMDir /r "$PROFILE\.huynhhao-server"
  RMDir /r "$PROFILE\.bug-codex"
  RMDir /r "$PROFILE\.codex-official-connector"

  StrCpy $R0 0
  retry_instdir:
    IfFileExists "$INSTDIR\*.*" 0 done_instdir
    RMDir /r "$INSTDIR"
    IfFileExists "$INSTDIR\*.*" 0 done_instdir
    IntOp $R0 $R0 + 1
    IntCmp $R0 10 done_instdir 0 done_instdir
    Sleep 400
    Goto retry_instdir
  done_instdir:

  DeleteRegKey HKCU "${UNINSTALL_REG_KEY}"
SectionEnd
