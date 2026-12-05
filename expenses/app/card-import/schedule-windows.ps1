# schedule-windows.ps1 - registers the 07:00 morning run for the current Windows user. No admin needed:
# a Limited task for yourself, which runs while you are logged on. A missed morning (PC off) runs when it
# is back, also on battery. conhost --headless keeps the black window from flashing; if an antivirus
# objects to it, run with -Visible and the window shows for a few seconds each morning instead.
#   powershell -NoProfile -ExecutionPolicy Bypass -File "<path>\schedule-windows.ps1" [-Visible] [-Remove]
param([switch]$Visible, [switch]$Remove)
$ErrorActionPreference = 'Stop'
$name = 'hotzaot-card-sync'
if ($Remove) { Unregister-ScheduledTask -TaskName $name -Confirm:$false -ErrorAction SilentlyContinue; Write-Host "Removed: $name"; exit 0 }

$node = $env:HZ_NODE
if (-not $node) { $node = (Get-Command node -ErrorAction Stop).Source }
$script = Join-Path $PSScriptRoot 'run-daily-win.mjs'
if (-not (Test-Path -LiteralPath $script)) { throw "run-daily-win.mjs is missing next to this file." }

if ($Visible) {
  $a = New-ScheduledTaskAction -Execute $node -Argument ('"' + $script + '"') -WorkingDirectory $PSScriptRoot
} else {
  $a = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" -Argument ('--headless "' + $node + '" "' + $script + '"') -WorkingDirectory $PSScriptRoot
}
$t = New-ScheduledTaskTrigger -Daily -At 07:00
$s = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2) -MultipleInstances IgnoreNew
$p = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $name -Action $a -Trigger $t -Settings $s -Principal $p -Force | Out-Null
$i = Get-ScheduledTaskInfo -TaskName $name
Write-Host "Scheduled: $name, next run $($i.NextRunTime)"
