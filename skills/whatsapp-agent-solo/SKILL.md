---
name: whatsapp-agent
description: The owner's WhatsApp agent for the business (a sales agent, a service agent or both), installed with Claude Code from the MAKERS guide at themakers.co.il/whatsapp-bot, and the two upgrades that may sit on it (their own Vercel server with a brain of up to 100,000 characters, and the private group "אני והסוכנים" where they write to Claude Code from the phone). Use this whenever the owner says "הסוכן בוואטסאפ", "הבוט בוואטסאפ", "תוסיף לסוכן תשובה על משלוחים", "תעדכן את הסוכן במחיר החדש", "תעלה את השינוי בסוכן", "תכבה את הסוכן עד יום ראשון", "תדליק את הסוכן", "תבדוק למה הסוכן לא ענה ללקוחה", "הסוכן ענה פעמיים", "הקבוצה לא עונה", "תמשיך את התקנת סוכן הוואטסאפ", "תעביר את הסוכן לשרת", "תחבר לי את קבוצת הסוכנים", "the WhatsApp agent", "update the bot", or asks to change, stop, fix or extend it. Always use this instead of answering from memory, because it holds where each part lives, which of the three setups this owner has, and the order that keeps a lead from getting two answers or none.
---

# WhatsApp agent

Everything the owner reads is Hebrew, in plain words: no "terminal", "deploy", "env", "webhook" or "token" without a half-sentence saying what it is. Address the owner in the masculine, or in the feminine when they write about themselves that way. Never send a WhatsApp message to a lead or a customer yourself, and never ask the owner to paste a key or a token into this chat.

## Where things are

The file `~/.whatsapp-agent` holds one line: the project folder. Read it first, then the newest dated `*-what-is-live.md` in that folder. It says which setup is live, the role (מכירות, שירות or שניהם), the number (last three digits), and how to turn each part off. Never search the disk and never ask the owner where things are.

1) Base. Flow's built-in AI auto-reply answers, with the instructions saved in Flow. The local copy of those instructions is `brain.txt` in the project folder, capped at 7,800 characters, because Flow cuts at 8,000 without a warning.

2) Server. Flow sends every message to the owner's Vercel project `whatsapp-agent`, and the built-in auto-reply is off. The code is the `server` folder inside the project folder, and the brain is `server/brain/rules.md` plus `server/brain/knowledge.md`, up to 100,000 characters together. Its `README.md` (English) lists every setting.

3) Group. `~/.makers-wa-group/wa-group.mjs` runs in the background, with its settings in `~/.config/makers-wa-group/env` (holds the Flow token: never print it, never open it into the chat) and its log in `~/Library/Logs/makers-wa-group.log` on a Mac or `%LOCALAPPDATA%\makers-wa-group\log.txt` on Windows. Claude runs there inside the project folder (SYSTEM_DIR), with read, edit and web search only.

If `~/.whatsapp-agent` does not exist, it was never installed: download `https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/main/whatsapp-agent/INSTALL-claude-code.md` with curl (curl.exe on Windows) to `~/whatsapp-agent-INSTALL.md` and follow it from step 0. If `_process/install-in-progress.md` exists in the project folder, an install stopped half way: download the same file, read it, and continue from the step the progress file names. To add an upgrade later, the same file holds it, step 10 for the server and step 11 for the group. The group never works when the agent runs on the owner's existing number; step 11 says so first.

If Node was installed privately, every command block starts with:
`for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done`

## Changing what the agent knows or says

Facts come only from what the owner says now, from their website or files they point to, and from what is already in the brain. Never invent a price, a customer story or a quote.

Base: edit `brain.txt`, count with `LC_ALL=en_US.UTF-8 wc -m` (at most 7,800), open it for the owner to read, and after their yes put it on the clipboard (`pbcopy <` on a Mac, `Set-Clipboard` through PowerShell on Windows). The owner pastes it in Flow, AI auto-reply, Instructions, Save, and checks the last sentence is there. If it no longer fits, say once that the server upgrade holds up to 100,000 characters.

Server: edit `server/brain/rules.md` or `server/brain/knowledge.md`. The line that starts with `משפט העברה:` stays in `rules.md`, exactly once, because the server uses it to alert the owner. Count both files together (at most 100,000), run `node --test` in the `server` folder (fail 0), commit with the changed paths named, `npx vercel deploy --prod --yes`, and check `/api/health` on the live address shows the new character count.

A change the owner asked for from the phone group is already in the files but not in the agent: the group cannot run commands. When the owner says "תעלה את השינוי בסוכן", read what changed (`git -C server diff` for the server, or compare `brain.txt` with what the owner says is in Flow), say it in one line, and then do the Base or Server steps above.

Then one real question from the owner's test phone, and the answer they get on WhatsApp. That is done; a saved file or a green deploy is not.

## Turning it off and on

Base: Flow, AI auto-reply, Turn off or Turn on. Server, fastest without a computer: in Flow, Settings, clear Webhook URL and save. From the computer: set `BOT_ENABLED` to `false` in Vercel and deploy again. Never turn on Flow's AI auto-reply while a Webhook URL is set: every lead would get two answers. "Until Sunday" means you write the date in the `what-is-live` file and remind the owner the next time they open you; nothing turns it back on by itself.

Group: "עצור" in the group stops the running task only. Full stop on a Mac: `launchctl bootout gui/$(id -u)/com.makers.wa-group`. On Windows: remove `makers-wa-group.vbs` from the Startup folder and stop the process with the line `node ~/.makers-wa-group/wa-group.mjs --uninstall-windows` prints.

## When it did not answer

Ask which chat and roughly when, then check in this order, reading only:

1) Was it on? Base: AI auto-reply on in Flow. Server: `/api/health` returns `"ok":true`, and Vercel's logs for that minute.

2) Did the owner answer that chat in the last 30 minutes? Then silence is correct: the agent steps back when a person answers.

3) Server only: is the number allowed (`ALLOWED_CHAT_IDS` is `*` plus the test phone, `DENY_CHAT_IDS` empty), and did that person pass 25 answers today?

4) Two answers to one message: the built-in auto-reply and the server are both on. Turn the built-in one off.

For the group: run `node ~/.makers-wa-group/wa-group.mjs --check` (expect `בדיקה: 6 מתוך 6`) and read the last 20 lines of the log. On a Mac, a line about the folder being blocked means Full Disk Access for node is missing or was lost after a Node update.

## Where it breaks

It breaks when the brain is edited and never pasted into Flow, so the owner believes the agent knows something it does not. It breaks when both the built-in reply and the server are on, and every lead gets two answers. It breaks when the Flow token is regenerated for the group and the server's `FLOW_API_TOKEN` is not updated, so the server goes silent. It breaks when a change is tested in Flow's Try it only, which never sends on WhatsApp. And it breaks when the Claude key expires: a new key goes into Flow (base) or into Vercel's `ANTHROPIC_API_KEY` (server).

## What this skill does not know

It cannot see Flow's screens or the lead's chat: what happened in a conversation comes from the owner, from the server's logs, or from the group log. It does not check that a fact in the brain is still true; the owner does. And it has never been tried on a number that was connected to Flow through another provider first.

## The signal you see

Before any change, one line naming which setup is live and the file you are about to change. After it, the answer the owner got on their test phone.

## Delete test

Delete this skill and "תוסיף לסוכן תשובה על משלוחים" meets a Claude that edits a file Flow never reads, or turns on a second bot beside the first.
