# setup-windows.ps1 - the owner runs this himself, once, in a PowerShell window (not in the chat):
#   powershell -NoProfile -ExecutionPolicy Bypass -File "<full path>\card-import\setup-windows.ps1"
# It asks five questions (passwords hidden), encrypts two secrets with Windows DPAPI for this user on
# this computer, writes them to %APPDATA%\hotzaot, and reads them back. Nothing is typed into the chat.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try { [Console]::InputEncoding = [Text.Encoding]::UTF8 } catch {}

function Plain([Security.SecureString]$s) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
# A window: Read-Host, with passwords hidden. Answers piped in (scripts, tests): one line each, nothing shown.
function Ask([string]$prompt, [switch]$secret) {
  if ([Console]::IsInputRedirected) { Write-Host $prompt; return [Console]::In.ReadLine() }
  if ($secret) { return Plain (Read-Host $prompt -AsSecureString) }
  return Read-Host $prompt
}
function Save([string]$name, [hashtable]$obj) {
  $dir = Join-Path $env:APPDATA 'hotzaot'
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $json = ($obj | ConvertTo-Json -Compress)
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $file = Join-Path $dir "$name.dpapi"
  [IO.File]::WriteAllBytes($file, [Security.Cryptography.ProtectedData]::Protect($bytes, $null, 'CurrentUser'))
  $back = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file), $null, 'CurrentUser'))
  if ($back -ne $json) { throw "Could not read back $name." }
  Write-Host "Stored: $name"
}

Write-Host "1) The Isracard website login (not your bank password; it cannot move money)"
$id    = Ask "   ID number"
$card6 = Ask "   The 6 card digits the website asks for"
$pw    = Ask "   Your Isracard website password (hidden as you type)" -secret
Write-Host ""
Write-Host "2) Your login to the expenses app (the same one you use on the phone)"
$email = Ask "   Email"
$apw   = Ask "   Password (hidden as you type)" -secret
Write-Host ""

if (-not $id -or -not $card6 -or -not $pw -or -not $email -or -not $apw) { Write-Host "All five are needed. Nothing was stored."; exit 1 }
if ($card6 -notmatch '^[0-9]{6}$') { Write-Host "The card digits must be exactly 6 numbers. Nothing was stored."; exit 1 }

Save 'hotzaot-isracard' @{ id = $id; card6 = $card6; password = $pw }
Save 'hotzaot-app' @{ email = $email; password = $apw }
$pw = $null; $apw = $null
Write-Host ""
Write-Host "Done. Go back to the chat and tell Claude it is stored."
