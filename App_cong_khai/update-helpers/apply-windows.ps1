param([int]$ParentPid,[string]$Staged,[string]$Destination,[string]$Backup,[string]$Result,[string]$Version,[int]$Restart,[string]$ExeName)
$ErrorActionPreference='Stop'
if ($Version -notmatch '^\d+\.\d+\.\d+$' -or $ExeName -ne [IO.Path]::GetFileName($ExeName)) { exit 2 }
if ((Test-Path -LiteralPath $Backup) -or !(Test-Path -LiteralPath $Staged)) { exit 2 }
try {
 $process=Get-Process -Id $ParentPid -ErrorAction SilentlyContinue
 if ($process) { Wait-Process -Id $ParentPid -Timeout 120 -ErrorAction Stop }
 $exe=Join-Path $Staged $ExeName
 if (!(Test-Path -LiteralPath $exe) -or (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne $Version) { throw 'Unexpected executable version' }
 Move-Item -LiteralPath $Destination -Destination $Backup
 try { Move-Item -LiteralPath $Staged -Destination $Destination }
 catch { Move-Item -LiteralPath $Backup -Destination $Destination; throw }
 @{status='installed';version=$Version} | ConvertTo-Json -Compress | Set-Content -LiteralPath $Result -Encoding UTF8
 if ($Restart -eq 1) { Start-Process -FilePath (Join-Path $Destination $ExeName) }
} catch {
 @{status='failed';version=$Version} | ConvertTo-Json -Compress | Set-Content -LiteralPath $Result -Encoding UTF8
 exit 1
}
