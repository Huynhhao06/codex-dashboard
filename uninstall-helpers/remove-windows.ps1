$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
Set-Location -LiteralPath ([IO.Path]::GetTempPath())
$parentId=[int]$env:CODEX_UNINSTALL_PID
$target=$env:CODEX_UNINSTALL_APP
$data=$env:CODEX_UNINSTALL_DATA
$base=$env:CODEX_UNINSTALL_HOME
if(!$target -or !$data -or !$base){exit 2}
if($data -ne (Join-Path $env:CODEX_UNINSTALL_APPDATA 'Codex Dashboard')){exit 2}
if($parentId -gt 0 -and (Get-Process -Id $parentId -ErrorAction SilentlyContinue)){
 Wait-Process -Id $parentId -Timeout 35 -ErrorAction SilentlyContinue
 if(Get-Process -Id $parentId -ErrorAction SilentlyContinue){
  Stop-Process -Id $parentId -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 350
 }
}
$targets=@($target,$data,(Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
foreach($item in $targets){if((Test-Path -LiteralPath $item) -and ((Get-Item -LiteralPath $item -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){exit 4}}
$hasRootAsar=Test-Path -LiteralPath (Join-Path $target 'resources\app.asar')
$hasVersionedAsar=@(Get-ChildItem -LiteralPath $target -Filter 'app-*' -Directory -ErrorAction SilentlyContinue | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'resources\app.asar') }).Count -gt 0
if(!$hasRootAsar -and !$hasVersionedAsar){exit 3}
$killRoots=@($target,(Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
 $exePath=$_.ExecutablePath; $cmd=$_.CommandLine; $hit=$false
 foreach($r in $killRoots){
  $p=$r.TrimEnd('\')+'\'
  if($exePath -and $exePath.StartsWith($p,[StringComparison]::OrdinalIgnoreCase)){$hit=$true}
  if($cmd -and $cmd.IndexOf((Join-Path $r 'connector.mjs'),[StringComparison]::OrdinalIgnoreCase) -ge 0){$hit=$true}
 }
 $hit -and $_.ProcessId -ne $PID
} | ForEach-Object {
 Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
 Wait-Process -Id $_.ProcessId -Timeout 6 -ErrorAction SilentlyContinue
}
# Delete our named CNG key only; DPAPI master keys belong to Windows and must be preserved.
try {
 $name='CodexPortal-Official-Key-v1'
 $provider=[Security.Cryptography.CngProvider]::new('Microsoft Platform Crypto Provider')
 if([Security.Cryptography.CngKey]::Exists($name,$provider)){
  $key=[Security.Cryptography.CngKey]::Open($name,$provider)
  try { $key.Delete() } finally { $key.Dispose() }
 }
} catch {}
foreach($item in $targets){
 for($try=0; $try -lt 25; $try++){
  if(!(Test-Path -LiteralPath $item)){break}
  try{Remove-Item -LiteralPath $item -Recurse -Force -ErrorAction Stop; break}
  catch{if($try -eq 24){throw}; Start-Sleep -Milliseconds 400}
 }
}
try { Remove-Item -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\CodexDashboard' -Recurse -Force -ErrorAction SilentlyContinue } catch {}
foreach ($special in @('Desktop','Programs')) {
 try {
  $sdir=[Environment]::GetFolderPath($special)
  if ($sdir) {
   $lnk=Join-Path $sdir 'Quản lí token Codex.lnk'
   if (Test-Path -LiteralPath $lnk) { Remove-Item -LiteralPath $lnk -Force -ErrorAction SilentlyContinue }
  }
 } catch {}
}

$helperDir=$env:CODEX_UNINSTALL_HELPER_DIR
if($helperDir -and (Split-Path $helperDir -Leaf).StartsWith('codex-uninstall-') -and (Split-Path $helperDir -Parent).TrimEnd('\') -eq ([IO.Path]::GetTempPath()).TrimEnd('\')){
 Remove-Item -LiteralPath $helperDir -Recurse -Force -ErrorAction SilentlyContinue
}
