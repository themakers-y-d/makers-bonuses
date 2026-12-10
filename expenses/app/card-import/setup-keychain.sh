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

# The five answers go to node on stdin (printf is built into bash, so no process ever carries them on
# its command line), node builds the JSON, and writeSecret in secrets.mjs hands it to `security -i` on
# stdin too. Nothing lands in the shell history, in a file, or in `ps`.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
printf '%s\n' "$ID" "$CARD6" "$PW" "$AEMAIL" "$APW" | HZ_SECRETS="$HERE/secrets.mjs" node --input-type=module -e '
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [id, card6, password, email, appPassword] = readFileSync(0, "utf8").split("\n");
try {
  const { writeSecret } = await import(pathToFileURL(process.env.HZ_SECRETS).href);
  writeSecret("hotzaot-isracard", JSON.stringify({ id, card6, password }));
  writeSecret("hotzaot-app", JSON.stringify({ email, password: appPassword }));
} catch (e) { console.log(`Storing failed: ${String(e?.message ?? e).slice(0, 200)}`); process.exit(1); }
' || { echo "Nothing more was stored. Run this again."; exit 1; }
unset PW APW

for s in hotzaot-isracard hotzaot-app; do
  security find-generic-password -s "$s" -a owner -w >/dev/null 2>&1 && echo "Stored: $s" || { echo "Could not read back $s."; exit 1; }
done
echo
echo "Done. Go back to the chat and tell the agent it is stored."
