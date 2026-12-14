$ErrorActionPreference='Continue'
try { if($env:TEMP -and (Test-Path -LiteralPath $env:TEMP)){Set-Location -LiteralPath $env:TEMP} } catch {}
$parentId=0
if($env:CODEX_UNINSTALL_PID -match '^\d+$'){$parentId=[int]$env:CODEX_UNINSTALL_PID}
$target=$env:CODEX_UNINSTALL_APP
$data=$env:CODEX_UNINSTALL_DATA
$base=$env:CODEX_UNINSTALL_HOME
$appData=$env:CODEX_UNINSTALL_APPDATA
$exe=$env:CODEX_UNINSTALL_EXE
if(!$target -or !$data -or !$base -or !$appData -or !$exe -or $parentId -le 1){exit 2}
if($exe -ne [IO.Path]::GetFileName($exe) -or $exe -notmatch '\.exe$'){exit 2}
foreach($dir in @($target,$base,$data,$appData)){
 if(![IO.Path]::IsPathRooted($dir) -or $dir -ne [IO.Path]::GetFullPath($dir) -or $dir -eq [IO.Path]::GetPathRoot($dir)){exit 2}
}
if($data -ne (Join-Path $appData 'Codex Dashboard') -or $target -in @($base,$appData,$data,$env:LOCALAPPDATA)){exit 2}
# A reused PID does not authorize terminating an arbitrary application.
if(Get-Process -Id $parentId -ErrorAction SilentlyContinue){
 Wait-Process -Id $parentId -Timeout 15 -ErrorAction SilentlyContinue
}
$targets=@($target,$data,(Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
if($env:LOCALAPPDATA){
 $targets+=@((Join-Path $env:LOCALAPPDATA 'HuynhHaoServerVault'),(Join-Path $env:LOCALAPPDATA 'BugCodexVault'))
}
foreach($item in $targets){
 try {
  if((Test-Path -LiteralPath $item) -and ((Get-Item -LiteralPath $item -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){exit 4}
 } catch {exit 4}
}
$appDirs=@($target)
$appDirs+=@(Get-ChildItem -LiteralPath $target -Filter 'app-*' -Directory -ErrorAction Stop | Where-Object {
 $_.Name -match '^app-\d+\.\d+\.\d+$' -and !($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
} | ForEach-Object {$_.FullName})
$verified=@($appDirs | Where-Object {
 (Test-Path -LiteralPath (Join-Path $_ 'resources\app.asar') -PathType Leaf) -and (Test-Path -LiteralPath (Join-Path $_ $exe) -PathType Leaf)
})
if(!$verified.Count){exit 3}

function Stop-OwnedProcesses {
 $prefix=$target.TrimEnd('\')+'\'
 foreach($proc in @(Get-Process -ErrorAction SilentlyContinue)){
  try {$path=$proc.Path} catch {continue}
  if(!$path -or $proc.Id -eq $PID -or !$path.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){continue}
  Stop-Process -InputObject $proc -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $proc.Id -Timeout 4 -ErrorAction SilentlyContinue
 }
}
Stop-OwnedProcesses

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
$regExe=Join-Path $sysRoot 'System32\reg.exe'

foreach($item in $targets){
 for($try=0; $try -lt 30; $try++){
  if(!(Test-Path -LiteralPath $item)){break}
  if((Get-Item -LiteralPath $item -Force -ErrorAction Stop).Attributes -band [IO.FileAttributes]::ReparsePoint){exit 4}
  if($try -eq 3 -or $try -eq 10 -or $try -eq 20){Stop-OwnedProcesses}
  Remove-Item -LiteralPath $item -Recurse -Force -ErrorAction SilentlyContinue
  if(!(Test-Path -LiteralPath $item)){break}
  Start-Sleep -Milliseconds 350
 }
 if(Test-Path -LiteralPath $item){exit 6}
}

try { Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexDashboard' -Recurse -Force -ErrorAction SilentlyContinue } catch {}
try { if(Test-Path -LiteralPath $regExe){& $regExe delete 'HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexDashboard' /f 2>$null | Out-Null} } catch {}

$shortcutDirs=@()
if($env:USERPROFILE){$shortcutDirs+=(Join-Path $env:USERPROFILE 'Desktop')}
if($env:OneDrive){$shortcutDirs+=(Join-Path $env:OneDrive 'Desktop')}
if($env:OneDriveConsumer){$shortcutDirs+=(Join-Path $env:OneDriveConsumer 'Desktop')}
if($env:OneDriveCommercial){$shortcutDirs+=(Join-Path $env:OneDriveCommercial 'Desktop')}
if($appData){
 $shortcutDirs+=(Join-Path $appData 'Microsoft\Windows\Start Menu\Programs')
 $startupDir=Join-Path $appData 'Microsoft\Windows\Start Menu\Programs\Startup'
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
if($helperDir -eq $PSScriptRoot -and [IO.Path]::GetFileName($helperDir) -match '^codex-uninstall-[a-zA-Z0-9]+$'){
 Remove-Item -LiteralPath $helperDir -Recurse -Force -ErrorAction SilentlyContinue
}
exit 0
