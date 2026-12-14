$ErrorActionPreference='Stop'
$base=$env:CODEX_UNINSTALL_HOME
$appData=$env:CODEX_UNINSTALL_APPDATA
if(!$base -or !$appData -or ![IO.Path]::IsPathRooted($base) -or ![IO.Path]::IsPathRooted($appData)){exit 2}
$roots=@((Join-Path $base '.huynhhao-server'),(Join-Path $base '.bug-codex'),(Join-Path $base '.codex-official-connector'))
$startup=Join-Path $appData 'Microsoft\Windows\Start Menu\Programs\Startup'
foreach($name in @('huynhhao-server-daemon.cmd','bug-codex-daemon.cmd','BugCodexConnector.vbs','CodexShareConnector.vbs')){
 $file=Join-Path $startup $name
 if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file -Force}
}
function Test-Connector($process){
 if(!$process -or $process.ProcessId -eq $PID){return $false}
 foreach($root in $roots){
  if($process.ExecutablePath -and $process.ExecutablePath.StartsWith(($root+'\'),[StringComparison]::OrdinalIgnoreCase)){return $true}
  # Match an entire script argument, including locations with spaces, % or brackets.
  $script=[regex]::Escape((Join-Path $root 'connector.mjs'))
  if($process.CommandLine -and $process.CommandLine -match ('(?:^|\s)"?'+$script+'"?(?:$|\s)')){return $true}
 }
 return $false
}
function Get-Connectors {
 Get-CimInstance Win32_Process -OperationTimeoutSec 4 -Filter "Name LIKE 'node%.exe' OR Name='bun.exe' OR Name='Quản lí token Codex.exe'" | Where-Object {Test-Connector $_}
}
foreach($proc in @(Get-Connectors)){
 $procId=$proc.ProcessId
 $live=Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -OperationTimeoutSec 3
 if((Test-Connector $live) -and $live.CreationDate -eq $proc.CreationDate){
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $procId -Timeout 4 -ErrorAction SilentlyContinue
 }
}
if(@(Get-Connectors).Count -gt 0){exit 5}
exit 0
