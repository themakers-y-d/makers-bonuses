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

# Both answers go to node on stdin (printf is built into bash, so no process ever carries them on its
# command line), node builds the JSON, and writeSecret in secrets.mjs hands it to `security -i` on
# stdin too, the same as setup-keychain.sh. Nothing lands in the shell history, in a file, or in `ps`.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
printf '%s\n' "$UCODE" "$PW" | HZ_SECRETS="$HERE/secrets.mjs" node --input-type=module -e '
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
const [userCode, password] = readFileSync(0, "utf8").split("\n");
try {
  const { writeSecret } = await import(pathToFileURL(process.env.HZ_SECRETS).href);
  writeSecret("hotzaot-hapoalim", JSON.stringify({ userCode, password }));
} catch (e) { console.log(`Storing failed: ${String(e?.message ?? e).slice(0, 200)}`); process.exit(1); }
' || { echo "Nothing was stored. Run this again."; exit 1; }
unset PW
security find-generic-password -s hotzaot-hapoalim -a owner -w >/dev/null 2>&1 && echo "Stored: hotzaot-hapoalim" || { echo "Could not read back hotzaot-hapoalim."; exit 1; }
echo
echo "Done. Go back to the chat and tell the agent it is stored."
