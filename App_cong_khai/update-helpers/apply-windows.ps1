param(
 [int]$ParentPid=0,
 [string]$Staged=$env:CODEX_UPDATE_Staged,
 [string]$Destination=$env:CODEX_UPDATE_Destination,
 [string]$Backup=$env:CODEX_UPDATE_Backup,
 [string]$Result=$env:CODEX_UPDATE_Result,
 [string]$Version=$env:CODEX_UPDATE_Version,
 [int]$Restart=0,
 [string]$ExeName=$env:CODEX_UPDATE_ExeName
)
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.Encoding]::UTF8
if (!$ParentPid -and $env:CODEX_UPDATE_ParentPid) { $ParentPid=[int]$env:CODEX_UPDATE_ParentPid }
if (!$PSBoundParameters.ContainsKey('Restart') -and $env:CODEX_UPDATE_Restart) { $Restart=[int]$env:CODEX_UPDATE_Restart }
Set-Location -LiteralPath ([IO.Path]::GetTempPath())
if ($Version -notmatch '^\d+\.\d+\.\d+$' -or !$ExeName -or $ExeName -ne [IO.Path]::GetFileName($ExeName)) { exit 2 }
if (!$Staged -or !$Destination -or !$Backup -or !$Result) { exit 2 }
if ((Test-Path -LiteralPath $Backup) -or !(Test-Path -LiteralPath $Staged)) { exit 2 }
$utf8NoBom=[Text.UTF8Encoding]::new($false)
try {
 if ($ParentPid -gt 0) {
  $process=Get-Process -Id $ParentPid -ErrorAction SilentlyContinue
  if ($process) { Wait-Process -Id $ParentPid -Timeout 35 -ErrorAction SilentlyContinue }
  if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {
   Stop-Process -Id $ParentPid -Force -ErrorAction SilentlyContinue
   Start-Sleep -Milliseconds 350
  }
 }
 $destPrefix=$Destination.TrimEnd('\')+'\'
 Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
  $_.ProcessId -ne $PID -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($destPrefix,[StringComparison]::OrdinalIgnoreCase)
 } | ForEach-Object {
  Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $_.ProcessId -Timeout 5 -ErrorAction SilentlyContinue
 }
 $exe=Join-Path $Staged $ExeName
 if (!(Test-Path -LiteralPath $exe)) {
  $found=Get-ChildItem -LiteralPath $Staged -Filter '*.exe' -File -ErrorAction SilentlyContinue | Where-Object {
   $_.Name -notin @('chrome_crashpad_handler.exe','elevate.exe','squirrel.exe')
  } | Select-Object -First 1
  if (!$found) { throw 'Missing staged executable' }
  $ExeName=$found.Name
  $exe=$found.FullName
 }
 if (!(Test-Path -LiteralPath (Join-Path $Staged 'resources\app.asar'))) { throw 'Missing staged app.asar' }
 for ($try=0; $try -lt 25; $try++) {
  try { Move-Item -LiteralPath $Destination -Destination $Backup -ErrorAction Stop; break }
  catch { if ($try -eq 24) { throw }; Start-Sleep -Milliseconds 400 }
 }
 try { Move-Item -LiteralPath $Staged -Destination $Destination -ErrorAction Stop }
 catch { Move-Item -LiteralPath $Backup -Destination $Destination -ErrorAction SilentlyContinue; throw }
 [IO.File]::WriteAllText($Result,(@{status='installed';version=$Version} | ConvertTo-Json -Compress),$utf8NoBom)
 if ($Restart -eq 1) {
  $launchExe=Join-Path $Destination $ExeName
  if (!(Test-Path -LiteralPath $launchExe)) {
   $alt=Get-ChildItem -LiteralPath $Destination -Filter '*.exe' -File -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -notin @('chrome_crashpad_handler.exe','elevate.exe','squirrel.exe')
   } | Select-Object -First 1
   if ($alt) { $launchExe=$alt.FullName }
  }
  Start-Process -FilePath $launchExe -WorkingDirectory $Destination
 }
 Remove-Item -LiteralPath $Backup -Recurse -Force -ErrorAction SilentlyContinue
} catch {
 try { [IO.File]::WriteAllText($Result,(@{status='failed';version=$Version;error=$_.Exception.Message} | ConvertTo-Json -Compress),$utf8NoBom) } catch {}
 exit 1
}
