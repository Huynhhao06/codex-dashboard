$ErrorActionPreference='Continue'
$base=$env:CODEX_UNINSTALL_HOME
if(!$base){exit 2}
$roots=@((Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
if($env:APPDATA){
 $startup=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
 foreach($name in @('huynhhao-server-daemon.cmd','bug-codex-daemon.cmd','BugCodexConnector.vbs','CodexShareConnector.vbs')) {
  $file=Join-Path $startup $name
  if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue}
 }
}
$pids=@{}
Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
 try {
  $p=$_.Path
  if($p -and $_.Id -ne $PID){
   foreach($root in $roots){
    $prefix=$root.TrimEnd('\')+'\'
    if($p -like ($prefix+'*')){$pids[[int]$_.Id]=$true}
   }
  }
 } catch {}
}
try {
 Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object {
  $command=$_.CommandLine; $exePath=$_.ExecutablePath; $owned=$false
  foreach($root in $roots){
   $prefix=$root.TrimEnd('\')+'\'
   $conn=Join-Path $root 'connector.mjs'
   if($command -and $command -like ('*'+$conn+'*')){$owned=$true}
   if($exePath -and $exePath -like ($prefix+'*')){$owned=$true}
  }
  if($owned -and $_.ProcessId -ne $PID){$pids[[int]$_.ProcessId]=$true}
 }
} catch {}
foreach($procId in $pids.Keys){
 Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
 Wait-Process -Id $procId -Timeout 5 -ErrorAction SilentlyContinue
}
exit 0
