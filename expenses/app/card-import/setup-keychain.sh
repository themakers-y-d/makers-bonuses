#!/usr/bin/env bash
# setup-keychain.sh — the owner runs this himself, in Terminal, once:
#   bash setup-keychain.sh
# It asks five questions (passwords hidden), stores two items in the Mac
# Keychain, and reads them back. Nothing is written to a file, and nothing is
# typed into the chat with the agent.
set -euo pipefail
[ "$(uname -s)" = "Darwin" ] || { echo "Mac only. On Windows run setup-windows.ps1 in PowerShell."; exit 1; }
command -v node >/dev/null || { echo "node is missing. Ask the agent to install it, then run this again."; exit 1; }

echo "1) The Isracard website login (not your bank password; it cannot move money)"
read -r -p "   ID number (תעודת זהות): " ID
read -r -p "   The 6 card digits the website asks for: " CARD6
read -r -s -p "   Your Isracard website password (hidden as you type): " PW; echo
echo
echo "2) Your login to the expenses app (the same one you use on the phone)"
read -r -p "   Email: " AEMAIL
read -r -s -p "   Password (hidden as you type): " APW; echo
echo

[ -n "$ID" ] && [ -n "$CARD6" ] && [ -n "$PW" ] && [ -n "$AEMAIL" ] && [ -n "$APW" ] || { echo "All five are needed. Nothing was stored."; exit 1; }
printf '%s' "$CARD6" | grep -qE '^[0-9]{6}$' || { echo "The card digits must be exactly 6 numbers. Nothing was stored."; exit 1; }

# JSON is built by node from environment variables, so quotes in a password are safe
# and no value ever appears on a command line or in the shell history.
J1="$(ID="$ID" C="$CARD6" P="$PW" node -e 'process.stdout.write(JSON.stringify({id:process.env.ID,card6:process.env.C,password:process.env.P}))')"
J2="$(E="$AEMAIL" P="$APW" node -e 'process.stdout.write(JSON.stringify({email:process.env.E,password:process.env.P}))')"
security add-generic-password -U -s hotzaot-isracard -a owner -w "$J1"
security add-generic-password -U -s hotzaot-app -a owner -w "$J2"
unset PW APW J1 J2

for s in hotzaot-isracard hotzaot-app; do
  security find-generic-password -s "$s" -a owner -w >/dev/null 2>&1 && echo "Stored: $s" || { echo "Could not read back $s."; exit 1; }
done
echo
echo "Done. Go back to the chat and tell the agent it is stored."
