$ErrorActionPreference='Continue'
try { if($env:TEMP -and (Test-Path -LiteralPath $env:TEMP)){Set-Location -LiteralPath $env:TEMP} } catch {}
$parentId=0
if($env:CODEX_UNINSTALL_PID -match '^\d+$'){$parentId=[int]$env:CODEX_UNINSTALL_PID}
$target=$env:CODEX_UNINSTALL_APP
$data=$env:CODEX_UNINSTALL_DATA
$base=$env:CODEX_UNINSTALL_HOME
if(!$target -or !$data -or !$base){exit 2}
if((Split-Path -Leaf $data) -ne 'Codex Dashboard'){exit 2}
if($parentId -gt 0 -and (Get-Process -Id $parentId -ErrorAction SilentlyContinue)){
 Wait-Process -Id $parentId -Timeout 15 -ErrorAction SilentlyContinue
 if(Get-Process -Id $parentId -ErrorAction SilentlyContinue){
  Stop-Process -Id $parentId -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 350
 }
}
$targets=@($target,$data,(Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
if($env:LOCALAPPDATA){
 $targets+=@((Join-Path $env:LOCALAPPDATA 'HuynhHaoServerVault'),(Join-Path $env:LOCALAPPDATA 'BugCodexVault'))
}
foreach($item in $targets){
 try {
  if((Test-Path -LiteralPath $item) -and ((Get-Item -LiteralPath $item -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){exit 4}
 } catch {}
}
$hasRootAsar=Test-Path -LiteralPath (Join-Path $target 'resources\app.asar')
$hasVersionedAsar=@(Get-ChildItem -LiteralPath $target -Filter 'app-*' -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'resources\app.asar') }).Count -gt 0
if(!$hasRootAsar -and !$hasVersionedAsar){exit 3}

$killRoots=@($target,(Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
function Stop-OwnedProcesses {
 $killIds=@{}
 Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
  try {
   $p=$_.Path
   if($p -and $_.Id -ne $PID){
    foreach($r in $killRoots){
     $prefix=$r.TrimEnd('\')+'\'
     if($p -like ($prefix+'*')){$killIds[[int]$_.Id]=$true}
    }
   }
  } catch {}
 }
 try {
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object {
   $exePath=$_.ExecutablePath; $cmd=$_.CommandLine; $hit=$false
   foreach($r in $killRoots){
    $p=$r.TrimEnd('\')+'\'
    $conn=Join-Path $r 'connector.mjs'
    if($exePath -and $exePath -like ($p+'*')){$hit=$true}
    if($cmd -and $cmd -like ('*'+$conn+'*')){$hit=$true}
   }
   if($hit -and $_.ProcessId -ne $PID){$killIds[[int]$_.ProcessId]=$true}
  }
 } catch {}
 foreach($id in $killIds.Keys){
  Stop-Process -Id $id -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $id -Timeout 4 -ErrorAction SilentlyContinue
 }
}
Stop-OwnedProcesses

# Fallback config.toml cleanup in case helper was run standalone without prior restoreConfig
try {
 $codexDir=Join-Path $base '.codex'
 $cfgFile=Join-Path $codexDir 'config.toml'
 $restoredBak=$false
 foreach($bn in @('config.toml.huynhhao-server.bak','config.toml.bug-codex.bak')){
  $bp=Join-Path $codexDir $bn
  if(Test-Path -LiteralPath $bp){
   $btxt=[IO.File]::ReadAllText($bp,[Text.Encoding]::UTF8)
   if(!$restoredBak -and $btxt -notmatch '(?m)^[ \t]*model_provider[ \t]*=[ \t]*["''](?:huynhhao-server|bug-codex|local-proxy)["'']'){
    [IO.File]::WriteAllText($cfgFile,$btxt,(New-Object Text.UTF8Encoding($false)))
    $restoredBak=$true
   }
   Remove-Item -LiteralPath $bp -Force -ErrorAction SilentlyContinue
  }
 }
 if(!$restoredBak -and (Test-Path -LiteralPath $cfgFile)){
  $rawCfg=[IO.File]::ReadAllText($cfgFile,[Text.Encoding]::UTF8)
  if($rawCfg -match '(?m)^[ \t]*model_provider[ \t]*=[ \t]*["''](?:huynhhao-server|bug-codex|local-proxy)["'']'){
   $cleanCfg=($rawCfg -replace '(?m)^[ \t]*(?:model_provider|openai_base_url|chatgpt_base_url)[ \t]*=.*\r?\n?','' -replace '(?ms)^[ \t]*\[model_providers\.["'']?(?:huynhhao-server|bug-codex|local-proxy)["'']?\][^\r\n]*\r?\n.*?(?=^[ \t]*\[(?![ \t]*\[)|\z)','').Trim()
   [IO.File]::WriteAllText($cfgFile,$(if($cleanCfg){$cleanCfg+"`n"}else{''}),(New-Object Text.UTF8Encoding($false)))
  }
 }
} catch {}

# Delete our named CNG key only; DPAPI master keys belong to Windows and must be preserved.
try {
 $name='CodexPortal-Official-Key-v1'
 $provider=[Security.Cryptography.CngProvider]::new('Microsoft Platform Crypto Provider')
 if([Security.Cryptography.CngKey]::Exists($name,$provider)){
  $key=[Security.Cryptography.CngKey]::Open($name,$provider)
  try { $key.Delete() } finally { $key.Dispose() }
 }
} catch {}

$sysRoot=if($env:SystemRoot){$env:SystemRoot}else{'C:\Windows'}
$cmdExe=Join-Path $sysRoot 'System32\cmd.exe'
$regExe=Join-Path $sysRoot 'System32\reg.exe'
$attribExe=Join-Path $sysRoot 'System32\attrib.exe'

foreach($item in $targets){
 for($try=0; $try -lt 30; $try++){
  if(!(Test-Path -LiteralPath $item)){break}
  if($try -eq 3 -or $try -eq 10 -or $try -eq 20){Stop-OwnedProcesses}
  try {
   if(Test-Path -LiteralPath $attribExe){& $attribExe -R "$item\*" /S /D 2>$null | Out-Null; & $attribExe -R "$item" 2>$null | Out-Null}
  } catch {}
  Remove-Item -LiteralPath $item -Recurse -Force -ErrorAction SilentlyContinue
  if((Test-Path -LiteralPath $item) -and (Test-Path -LiteralPath $cmdExe)){
   & $cmdExe /d /c "rmdir /s /q `"$item`"" 2>$null | Out-Null
  }
  if(!(Test-Path -LiteralPath $item)){break}
  Start-Sleep -Milliseconds 350
 }
}

try { Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexDashboard' -Recurse -Force -ErrorAction SilentlyContinue } catch {}
try { if(Test-Path -LiteralPath $regExe){& $regExe delete 'HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexDashboard' /f 2>$null | Out-Null} } catch {}

$shortcutDirs=@()
if($env:USERPROFILE){$shortcutDirs+=(Join-Path $env:USERPROFILE 'Desktop')}
if($env:OneDrive){$shortcutDirs+=(Join-Path $env:OneDrive 'Desktop')}
if($env:OneDriveConsumer){$shortcutDirs+=(Join-Path $env:OneDriveConsumer 'Desktop')}
if($env:OneDriveCommercial){$shortcutDirs+=(Join-Path $env:OneDriveCommercial 'Desktop')}
if($env:APPDATA){
 $shortcutDirs+=(Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
 $startupDir=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
 foreach($stName in @('huynhhao-server-daemon.cmd','bug-codex-daemon.cmd','BugCodexConnector.vbs','CodexShareConnector.vbs')){
  $stPath=Join-Path $startupDir $stName
  if(Test-Path -LiteralPath $stPath){Remove-Item -LiteralPath $stPath -Force -ErrorAction SilentlyContinue}
 }
}
foreach($special in @('Desktop','Programs')) {
 try {
  $sdir=[Environment]::GetFolderPath($special)
  if($sdir){$shortcutDirs+=$sdir}
 } catch {}
}
foreach($sdir in ($shortcutDirs | Select-Object -Unique)){
 if($sdir){
  $lnk=Join-Path $sdir 'Quản lí token Codex.lnk'
  if(Test-Path -LiteralPath $lnk){Remove-Item -LiteralPath $lnk -Force -ErrorAction SilentlyContinue}
 }
}

$helperDir=$env:CODEX_UNINSTALL_HELPER_DIR
if($helperDir -and (Split-Path $helperDir -Leaf) -like 'codex-uninstall-*'){
 Remove-Item -LiteralPath $helperDir -Recurse -Force -ErrorAction SilentlyContinue
}
exit 0
