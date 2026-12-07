#!/usr/bin/env bash
# setup-bank-keychain.sh — the owner runs this himself, in Terminal, once:
#   bash setup-bank-keychain.sh
# Two questions (the password hidden). Stores the Bank Hapoalim website login in
# the Mac Keychain as hotzaot-hapoalim and reads it back. Nothing is written to
# a file, and nothing is typed into the chat with the agent.
# Ran on a Mac with a real account (07.12.2026). Storing new details also removes bank-ready, so the
# morning run never tries details nobody has logged in with yet: run bank.mjs --show-browser once after.
set -euo pipefail
[ "$(uname -s)" = "Darwin" ] || { echo "Mac only. On Windows run setup-bank-windows.ps1 in PowerShell."; exit 1; }
rm -f "$HOME/Library/Application Support/hotzaot/bank-ready"
command -v node >/dev/null || { echo "node is missing. Ask the agent to install it, then run this again."; exit 1; }

echo "Bank Hapoalim, the website login (read only: the importer never moves money)"
read -r -p "   User code (קוד משתמש): " UCODE
read -r -s -p "   Password (hidden as you type): " PW; echo
echo
[ -n "$UCODE" ] && [ -n "$PW" ] || { echo "Both are needed. Nothing was stored."; exit 1; }

# JSON is built by node from environment variables, so quotes in a password are
# safe and nothing lands in the shell history. The value is passed to `security`
# as an argument for the fraction of a second it runs, the same as setup-keychain.sh.
J="$(U="$UCODE" P="$PW" node -e 'process.stdout.write(JSON.stringify({userCode:process.env.U,password:process.env.P}))')"
security add-generic-password -U -s hotzaot-hapoalim -a owner -w "$J"
unset PW J
security find-generic-password -s hotzaot-hapoalim -a owner -w >/dev/null 2>&1 && echo "Stored: hotzaot-hapoalim" || { echo "Could not read back hotzaot-hapoalim."; exit 1; }
echo
echo "Done. Go back to the chat and tell the agent it is stored."
