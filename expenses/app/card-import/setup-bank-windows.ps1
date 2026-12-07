# setup-bank-windows.ps1 - the owner runs this himself, once, in a PowerShell window (not in the chat):
#   powershell -NoProfile -ExecutionPolicy Bypass -File "<full path>\card-import\setup-bank-windows.ps1"
# Two questions (the password hidden). Encrypts the Bank Hapoalim login with Windows DPAPI for this
# user on this computer, writes it to %APPDATA%\hotzaot\hotzaot-hapoalim.dpapi, and reads it back.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
[Console]::OutputEncoding = [Text.Encoding]::UTF8
try { [Console]::InputEncoding = [Text.Encoding]::UTF8 } catch {}

function Plain([Security.SecureString]$s) {
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}

Write-Host "Bank Hapoalim, the website login (read only: the importer never moves money)"
$user = Read-Host "   User code (kod mishtamesh)"
$pw   = Plain (Read-Host "   Password (hidden as you type)" -AsSecureString)
Write-Host ""
if (-not $user -or -not $pw) { Write-Host "Both are needed. Nothing was stored."; exit 1 }

# New details: the morning run waits again for one run with a window (bank-ready, written by bank.mjs).
Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $env:LOCALAPPDATA 'hotzaot\bank-ready')
$dir = Join-Path $env:APPDATA 'hotzaot'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$json = (@{ userCode = $user; password = $pw } | ConvertTo-Json -Compress)
$file = Join-Path $dir 'hotzaot-hapoalim.dpapi'
[IO.File]::WriteAllBytes($file, [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($json), $null, 'CurrentUser'))
$back = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file), $null, 'CurrentUser'))
$pw = $null; $json = $null
if (-not $back.Contains('"userCode"')) { throw "Could not read back the bank login." }
$back = $null
Write-Host "Stored: hotzaot-hapoalim"
Write-Host ""
Write-Host "Done. You can close this window and tell Claude it is stored."
