$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
$base=$env:CODEX_UNINSTALL_HOME
if(!$base){exit 2}
$roots=@((Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
$startup=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
foreach($name in @('huynhhao-server-daemon.cmd','bug-codex-daemon.cmd','BugCodexConnector.vbs','CodexShareConnector.vbs')) {
 $file=Join-Path $startup $name
 if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue}
}
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
 $command=$_.CommandLine; $exePath=$_.ExecutablePath; $owned=$false
 foreach($root in $roots){
  $prefix=$root.TrimEnd('\')+'\'
  if($command -and $command.IndexOf((Join-Path $root 'connector.mjs'),[StringComparison]::OrdinalIgnoreCase) -ge 0){$owned=$true}
  if($exePath -and $exePath.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)){$owned=$true}
 }
 $owned -and $_.ProcessId -ne $PID
} | ForEach-Object {
 Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
 Wait-Process -Id $_.ProcessId -Timeout 8 -ErrorAction SilentlyContinue
}
