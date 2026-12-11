# WhatsApp group bridge (maintainers)

Lets the owner talk to their MAKERS system from a private WhatsApp group on their phone.

The business number is connected to Flow (flowapi.pro, Green-API compatible). The owner creates a group from their personal phone with that number in it. `wa-group.mjs` runs on the owner's computer. About once a minute it reads the group with `getChatHistory` (read only) and picks the new messages written by the owner's personal number. It runs `claude -p` headless inside the MAKERS folder, resuming one saved session, and sends the answer back with `sendMessage`.

It never calls `receiveNotification`. The webhook queue of the Flow number belongs to the sales bot.

Node 18 or newer. Zero dependencies. One file.

## Env file

Lives outside any repo:

- Mac or Linux: `~/.config/makers-wa-group/env`, mode 600
- Windows: `%USERPROFILE%\.config\makers-wa-group\env`

```
FLOW_INSTANCE_ID=0000000000
FLOW_API_TOKEN=paste-the-token-here
GROUP_CHAT_ID=000000000000000000@g.us
OWNER_ID=972XXXXXXXXX@c.us
SYSTEM_DIR=/absolute/path/to/the/makers/folder
CLAUDE_BIN=/absolute/path/to/claude
MAX_MINUTES=30
```

`OWNER_ID` is the owner's personal number in international form, with no plus sign and no leading zero. `CLAUDE_BIN` is resolved once at install time (`command -v claude`, or `where claude` on Windows). `MAX_MINUTES` is optional and defaults to 30. `FLOW_API_BASE` is optional and defaults to `https://flowapi.pro`.

The values stay inside the script. They are never put in the environment of the Claude run, and the token is never printed or logged.

## Modes

| command | what it does |
|---|---|
| `node wa-group.mjs --find-group` | Lists the `@g.us` chat ids the owner wrote in during the last 15 minutes. The owner first sends "שלום" in the new group. |
| `node wa-group.mjs --check` | Validates the env file, its permissions, the keys, the system folder, the Claude binary, the Flow connection and the group's visibility. Prints `בדיקה: N מתוך 6`, then one line for each failed part. Exits 1 on any failure. |
| `node wa-group.mjs --once` | Runs one tick. |
| `node wa-group.mjs --loop` | Runs a tick every 60 seconds. Only one instance works at a time; a second copy waits quietly. This is what the schedulers start. |
| `node wa-group.mjs --install-mac` | Writes `~/Library/LaunchAgents/com.makers.wa-group.plist` (RunAtLoad and KeepAlive, absolute node path, log paths). It prints the `launchctl bootstrap` line but does not run it. |
| `node wa-group.mjs --install-windows` | Writes `%LOCALAPPDATA%\makers-wa-group\start-wa-group.vbs`, a hidden-window launcher. It prints the `schtasks /Create /SC ONLOGON` line but does not run it. |
| `--uninstall-mac`, `--uninstall-windows` | Print the undo lines. They do not run them. |

## What a tick does

The first run marks the whole existing history as read, so nothing old is replayed. Changing `GROUP_CHAT_ID` does the same for the new group.

Only messages from `OWNER_ID` in `GROUP_CHAT_ID` count. Strangers in the group and the bridge's own replies are marked read and logged. Other chats are never read.

These words work as commands only when they are the whole message:

- `שיחה חדשה` starts a new session.
- `עצור`, `תעצור`, `תפסיק` or `די` kills the running worker, and no partial reply is sent after it.
- `סטטוס` says whether a task is running.

Anything else gets a reply of `קיבלתי`. A detached worker then runs Claude, so the tick never blocks and the stop command keeps working. One lock means one worker. A message that arrives while a worker runs gets one "seen" line and is run on the next free tick. A run past `MAX_MINUTES` is killed and the group is told `נעצר בתקרת זמן`.

Replies are sent in parts of up to 3,500 characters. A reply that cannot be sent waits in `outbox/` and goes out on the next tick.

Before it is sent, every reply is masked for API keys, tokens, JWTs, private keys, valid card numbers (the last 4 digits are kept) and the env secret values. Phones and emails are not masked, because the owner may ask for one by name.

The state lives in `~/.config/makers-wa-group/`: `state.json` (seen ids, session id), `control.json`, `health.json`, `outbox/`, `replies/` and the locks. The log is at `~/Library/Logs/makers-wa-group.log` on Mac, `%LOCALAPPDATA%\makers-wa-group\log.txt` on Windows, and `~/.local/state/makers-wa-group/log.txt` on Linux. On Mac, launchd's own crash output goes to `makers-wa-group.launchd.log` next to it.

## Safety default

The phone surface is narrower than the desktop, on purpose. The worker runs:

```
claude -p --output-format json --permission-mode acceptEdits \
  --allowedTools "Read(./**),Edit(./**),Write(./**),WebSearch,WebFetch" \
  --disallowedTools "Bash,NotebookEdit,Read(~/.config/makers-wa-group/**),..." \
  --strict-mcp-config --append-system-prompt "<Hebrew surface note>" [--resume <sid>]
```

The prompt goes in on stdin, so a message that starts with `-` is never read as a flag. The working folder is `SYSTEM_DIR`.

Writes to the files that steer Claude Code itself are denied by name: `.claude/**` (settings, hooks, skills), `.git/**` (git hooks), `.mcp.json` and every `CLAUDE.md`. This narrows what a fetched page that injects instructions could plant for a later session. It does not close it: any note in the folder is read later by a session that has Bash. That is the remaining cost of web access from the phone, and the reason to drop `WebFetch` for an owner who does not need it.

The worker can read, write and edit files inside the system folder, and can search and fetch the web. It cannot use Bash, cannot load MCP servers, and cannot read outside the folder. A headless run cannot ask for approval, so everything else is denied. The reply then says, in one line, that the action waits for the computer, and the bridge appends the names of the denied tools.

The surface note asks for plain, short Hebrew with no markdown, and says passwords, keys and full customer lists never go out: a summary and a file name instead. This was checked with Claude Code 2.1.335: Bash was absent, a write in the folder worked, and a read of a file in home was denied and reported.

WebFetch can still send data out to a URL if a page or file injects instructions. That is the cost of having web access. Remove `WebFetch` from `ALLOWED_TOOLS` if an owner does not need it.

### Widening the default, consciously

Edit `ALLOWED_TOOLS` and `disallowedTools()` in `wa-group.mjs`. Do it for one owner who asked for it, never in the shared template. Some examples:

- Specific shell commands: add `Bash(git status:*)`-style rules to `ALLOWED_TOOLS`, and take `Bash` out of the disallowed list. Never allow bare `Bash`: it runs anything, unattended, from a phone.
- An MCP server: drop `--strict-mcp-config`, and add `--mcp-config <file>` that lists only that server, plus its tools by name in `ALLOWED_TOOLS`.
- `--permission-mode auto` (the desktop classifier) is a bigger step. Remember that every reply is stored by the WhatsApp provider.

## macOS: Full Disk Access

A launchd job cannot read `~/Documents`, `~/Desktop`, `~/Downloads` or iCloud Drive unless its binary has Full Disk Access. Without it, the loop runs but cannot open `SYSTEM_DIR`. When that happens, the loop says so once in the group, writes it to `health.json`, and `--check` reports it with the fix.

To give access: System Settings > Privacy & Security > Full Disk Access > + > Cmd+Shift+G. Paste the node path that `--install-mac` printed, then Open and switch it on. After that, unload and load the job again.

A Homebrew upgrade of node changes the real binary, so the step has to be repeated after one. It is not needed when the system folder and the script live outside those protected folders.

## Undo

Mac:

```
launchctl bootout gui/$(id -u)/com.makers.wa-group
rm ~/Library/LaunchAgents/com.makers.wa-group.plist
```

Windows, in Command Prompt:

```
schtasks /Delete /TN "MAKERS WA Group" /F
del "%LOCALAPPDATA%\makers-wa-group\start-wa-group.vbs"
```

A task that is already running is stopped by writing `עצור` in the group, by `pkill -f wa-group.mjs` on Mac, or by the PowerShell line that `--uninstall-windows` prints. Then delete `~/.config/makers-wa-group/` and the log. Nothing is changed on Flow or in the sales bot, so there is nothing to restore there.

## Tests

```
cd whatsapp-agent/group && node --test
```

The tests run offline, with a fake Flow HTTP server (`tests/helpers/fake-flow.mjs`) and a fake `claude` (`tests/helpers/fake-claude.mjs`). No npm install is needed.

## Not proven yet

- `--find-group` uses Flow's `lastIncomingMessages` (the Green-API journal call, `GET .../lastIncomingMessages/{token}?minutes=15`). The rest of the Flow calls (`getChatHistory`, `sendMessage`, `getStateInstance`) and their fields come from a bridge that has been live since November 2026. This one comes from the API docs only.
- Windows (the `.cmd` shim handling, `taskkill`, the `.vbs` launcher and `schtasks ONLOGON`) has been written but not run on a Windows machine. `schtasks /SC ONLOGON` may need an Administrator prompt. Without one, copy the `.vbs` into `shell:startup` instead.
