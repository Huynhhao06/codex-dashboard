$ErrorActionPreference='Stop'
$base=$env:CODEX_UNINSTALL_HOME
$roots=@((Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
$startup=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'
foreach($name in @('bug-codex-daemon.cmd','BugCodexConnector.vbs','CodexShareConnector.vbs')) {
 $file=Join-Path $startup $name
 if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}
}
Get-CimInstance Win32_Process | Where-Object {
 $command=$_.CommandLine; $owned=$false
 foreach($root in $roots){if($command -and $command.IndexOf((Join-Path $root 'connector.mjs'),[StringComparison]::OrdinalIgnoreCase) -ge 0){$owned=$true}}
 $owned -and $_.ProcessId -ne $PID
} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Wait-Process -Id $_.ProcessId -Timeout 10 -ErrorAction SilentlyContinue }
