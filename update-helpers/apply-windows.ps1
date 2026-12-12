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
try { [Console]::OutputEncoding=[Text.Encoding]::UTF8 } catch {}
if (!$ParentPid -and $env:CODEX_UPDATE_ParentPid) { $ParentPid=[int]$env:CODEX_UPDATE_ParentPid }
if (!$PSBoundParameters.ContainsKey('Restart') -and $env:CODEX_UPDATE_Restart) { $Restart=[int]$env:CODEX_UPDATE_Restart }
Set-Location -LiteralPath ([IO.Path]::GetTempPath())
if ($Version -notmatch '^\d+\.\d+\.\d+$' -or !$ExeName -or $ExeName -ne [IO.Path]::GetFileName($ExeName)) { exit 2 }
if (!$Staged -or !$Destination -or !$Backup -or !$Result) { exit 2 }
if (!(Test-Path -LiteralPath $Staged)) { exit 2 }
$utf8NoBom=New-Object System.Text.UTF8Encoding($false)

function Write-UpdateResult([string]$StatusValue,[string]$ErrorMessage='') {
 try {
  $resDir=Split-Path -Parent $Result
  if ($resDir -and !(Test-Path -LiteralPath $resDir)) {
   New-Item -ItemType Directory -Path $resDir -Force | Out-Null
  }
  $payload=@{status=$StatusValue;version=$Version;at=[DateTimeOffset]::UtcNow.ToString('o')}
  if ($ErrorMessage) { $payload['error']=$ErrorMessage }
  [IO.File]::WriteAllText($Result,($payload | ConvertTo-Json -Compress),$utf8NoBom)
 } catch {}
}

function Clear-ReadOnlyRecursive([string]$TargetPath) {
 if (!(Test-Path -LiteralPath $TargetPath)) { return }
 try {
  $rootItem=Get-Item -LiteralPath $TargetPath -Force -ErrorAction SilentlyContinue
  if ($rootItem -and ($rootItem.Attributes -band [IO.FileAttributes]::ReadOnly)) {
   $rootItem.Attributes=$rootItem.Attributes -bxor [IO.FileAttributes]::ReadOnly
  }
  if ($rootItem -and $rootItem.PSIsContainer) {
   Get-ChildItem -LiteralPath $TargetPath -Recurse -Force -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.Attributes -band [IO.FileAttributes]::ReadOnly) {
     try { $_.Attributes=$_.Attributes -bxor [IO.FileAttributes]::ReadOnly } catch {}
    }
   }
  }
 } catch {}
}

function Stop-DestinationProcesses([string]$DestDir) {
 $full=[IO.Path]::GetFullPath($DestDir).TrimEnd('\')+'\'
 $pids=New-Object 'System.Collections.Generic.HashSet[int]'
 Get-Process -ErrorAction SilentlyContinue | ForEach-Object {
  try {
   if ($_.Id -ne $PID -and $_.Path -and $_.Path.StartsWith($full,[StringComparison]::OrdinalIgnoreCase)) {
    [void]$pids.Add([int]$_.Id)
   }
  } catch {}
 }
 Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object {
  try {
   if ($_.ProcessId -ne $PID -and $_.ExecutablePath -and $_.ExecutablePath.StartsWith($full,[StringComparison]::OrdinalIgnoreCase)) {
    [void]$pids.Add([int]$_.ProcessId)
   }
  } catch {}
 }
 foreach ($procId in $pids) {
  Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
  Wait-Process -Id $procId -Timeout 5 -ErrorAction SilentlyContinue
 }
}

function Transfer-Entry([string]$From,[string]$To,[bool]$SameVol) {
 if (Test-Path -LiteralPath $To) {
  Clear-ReadOnlyRecursive $To
  Remove-Item -LiteralPath $To -Recurse -Force -ErrorAction Stop
 }
 if ($SameVol) {
  try {
   Move-Item -LiteralPath $From -Destination $To -Force -ErrorAction Stop
   return
  } catch {}
 }
 Copy-Item -LiteralPath $From -Destination $To -Recurse -Force -ErrorAction Stop
 Clear-ReadOnlyRecursive $From
 Remove-Item -LiteralPath $From -Recurse -Force -ErrorAction Stop
}

function Start-Relaunch {
 $launchExe=Join-Path $Destination $ExeName
 if (!(Test-Path -LiteralPath $launchExe)) {
  $alt=Get-ChildItem -LiteralPath $Destination -Filter '*.exe' -File -ErrorAction SilentlyContinue | Where-Object {
   $_.Name -notin @('chrome_crashpad_handler.exe','elevate.exe','squirrel.exe')
  } | Select-Object -First 1
  if ($alt) { $launchExe=$alt.FullName }
 }
 if (!(Test-Path -LiteralPath $launchExe)) { return }
 try {
  Start-Process -FilePath $launchExe -WorkingDirectory $Destination -WindowStyle Normal -ErrorAction Stop | Out-Null
 } catch {
  $sysRoot=if ($env:SystemRoot) { $env:SystemRoot } else { 'C:\Windows' }
  try {
   Start-Process -FilePath (Join-Path $sysRoot 'System32\cmd.exe') -ArgumentList @('/d','/c','start','""',$launchExe) -WorkingDirectory $Destination -WindowStyle Hidden -ErrorAction Stop | Out-Null
  } catch {
   Start-Process -FilePath (Join-Path $sysRoot 'explorer.exe') -ArgumentList ('"'+$launchExe+'"') -ErrorAction SilentlyContinue | Out-Null
  }
 }
}

try {
 if (Test-Path -LiteralPath $Backup) {
  Clear-ReadOnlyRecursive $Backup
  Remove-Item -LiteralPath $Backup -Recurse -Force -ErrorAction SilentlyContinue
 }
 if ($ParentPid -gt 0) {
  $process=Get-Process -Id $ParentPid -ErrorAction SilentlyContinue
  if ($process) { Wait-Process -Id $ParentPid -Timeout 35 -ErrorAction SilentlyContinue }
  if (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue) {
   Stop-Process -Id $ParentPid -Force -ErrorAction SilentlyContinue
   Start-Sleep -Milliseconds 350
  }
 }
 Stop-DestinationProcesses $Destination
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

 $destFull=[IO.Path]::GetFullPath($Destination)
 $destFullTrim=$destFull.TrimEnd('\')
 $destRoot=[IO.Path]::GetPathRoot($destFull)
 $destRootTrim=$destRoot.TrimEnd('\')
 $sameVolBackup=[string]::Equals([IO.Path]::GetPathRoot([IO.Path]::GetFullPath($Backup)),$destRoot,[StringComparison]::OrdinalIgnoreCase)
 $sameVolStaged=[string]::Equals([IO.Path]::GetPathRoot([IO.Path]::GetFullPath($Staged)),$destRoot,[StringComparison]::OrdinalIgnoreCase)

 $swapped=$false
 if ($destFullTrim -ne $destRootTrim -and $sameVolBackup -and $sameVolStaged -and !(Test-Path -LiteralPath $Backup)) {
  for ($quick=0; $quick -lt 2; $quick++) {
   try {
    Move-Item -LiteralPath $Destination -Destination $Backup -ErrorAction Stop
    try {
     Move-Item -LiteralPath $Staged -Destination $Destination -ErrorAction Stop
     $swapped=$true
    } catch {
     Move-Item -LiteralPath $Backup -Destination $Destination -ErrorAction SilentlyContinue
    }
    break
   } catch {
    if ($quick -eq 0) { Start-Sleep -Milliseconds 250 }
   }
  }
 }

 if (!$swapped) {
  if (!(Test-Path -LiteralPath $Destination)) {
   New-Item -ItemType Directory -Path $Destination -Force | Out-Null
  }
  Clear-ReadOnlyRecursive $Destination
  if (Test-Path -LiteralPath $Backup) {
   Clear-ReadOnlyRecursive $Backup
   Remove-Item -LiteralPath $Backup -Recurse -Force -ErrorAction SilentlyContinue
  }
  New-Item -ItemType Directory -Path $Backup -Force | Out-Null

  $movedOut=New-Object 'System.Collections.Generic.List[string]'
  $installedIn=New-Object 'System.Collections.Generic.List[string]'
  try {
   $existing=@(Get-ChildItem -LiteralPath $Destination -Force -ErrorAction Stop | Where-Object { $_.Name -notlike '.codex-update-*' })
   foreach ($item in $existing) {
    $targetBackup=Join-Path $Backup $item.Name
    for ($try=0; $try -lt 30; $try++) {
     try {
      Transfer-Entry -From $item.FullName -To $targetBackup -SameVol $sameVolBackup
      $movedOut.Add($item.Name)
      break
     } catch {
      if ($try -eq 29) { throw }
      Clear-ReadOnlyRecursive $item.FullName
      if (($try % 3) -eq 1) { Stop-DestinationProcesses $Destination }
      Start-Sleep -Milliseconds 400
     }
    }
   }
   $incoming=@(Get-ChildItem -LiteralPath $Staged -Force -ErrorAction Stop)
   foreach ($item in $incoming) {
    $targetDest=Join-Path $Destination $item.Name
    for ($try=0; $try -lt 10; $try++) {
     try {
      Transfer-Entry -From $item.FullName -To $targetDest -SameVol $sameVolStaged
      $installedIn.Add($item.Name)
      break
     } catch {
      if ($try -eq 9) { throw }
      Start-Sleep -Milliseconds 250
     }
    }
   }
   if (!(Test-Path -LiteralPath (Join-Path $Destination 'resources\app.asar'))) {
    throw 'Missing installed app.asar after in-place swap'
   }
  } catch {
   foreach ($name in $installedIn) {
    $partial=Join-Path $Destination $name
    Clear-ReadOnlyRecursive $partial
    Remove-Item -LiteralPath $partial -Recurse -Force -ErrorAction SilentlyContinue
   }
   foreach ($name in $movedOut) {
    $bakItem=Join-Path $Backup $name
    $dstItem=Join-Path $Destination $name
    if (Test-Path -LiteralPath $bakItem) {
     try { Transfer-Entry -From $bakItem -To $dstItem -SameVol $sameVolBackup } catch {}
    }
   }
   throw
  }
 }

 Write-UpdateResult -StatusValue 'installed'
 if ($Restart -eq 1) { Start-Relaunch }
 Clear-ReadOnlyRecursive $Backup
 Remove-Item -LiteralPath $Backup -Recurse -Force -ErrorAction SilentlyContinue
 $jobDir=Split-Path -Parent $Backup
 if ($jobDir -and ((Split-Path -Leaf $jobDir) -like '.codex-update-*')) {
  Remove-Item -LiteralPath $jobDir -Recurse -Force -ErrorAction SilentlyContinue
 }
} catch {
 Write-UpdateResult -StatusValue 'failed' -ErrorMessage $_.Exception.Message
 if ($Restart -eq 1 -and (Test-Path -LiteralPath (Join-Path $Destination 'resources\app.asar'))) {
  Start-Relaunch
 }
 exit 1
}
