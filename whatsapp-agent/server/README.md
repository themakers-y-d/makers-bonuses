# WhatsApp agent server

A small server that runs on the owner's own Vercel account and answers WhatsApp leads with Claude.
Flow (flowapi.pro) delivers each WhatsApp message to `api/flow-webhook.js`; the server reads the chat history
back from Flow, asks Claude with `brain/rules.md` + `brain/knowledge.md` as the system prompt, and answers
through Flow's `sendMessage`.

Why it exists: Flow's built-in AI auto-reply caps its instructions at 8,000 characters. Here the brain can be
up to 100,000 characters (rules and knowledge together), and the knowledge is prompt-cached, so a long brain
costs little per reply.

No database and no npm install on your side. Vercel installs the one package it uses (`@vercel/functions`,
for `waitUntil`) during deploy.

## What it does

- Answers private chats only (`...@c.us`). Groups (`...@g.us`) are ignored completely, because the same number
  may also run an agents group from the owner's computer.
- Never answers `OWNER_CHAT_ID` (the owner's personal number) or anyone in `DENY_CHAT_IDS`.
  Answers nobody until `ALLOWED_CHAT_IDS` lists them; `*` means everyone.
- Sends nothing unless `BOT_ENABLED` is exactly `true`.
- Answers 200 at once; the rest runs in `waitUntil`:
  1. waits `DEBOUNCE_MS`, then reads the chat history from Flow (`getChatHistory`);
  2. a newer lead message with text exists: stops (that message's own run answers the whole burst);
  3. a message typed on the phone in the last `PAUSE_MINUTES`: stays silent (the owner took over);
  4. `PER_CHAT_DAILY` replies already sent in this chat in 24 h: stays silent and alerts the owner once;
  5. builds the conversation from the history (oldest first, last 30 messages, same-side turns merged,
     first turn is the lead's) and asks Claude (35 s timeout, one retry);
  6. reads the history again (the lead or the owner may have written meanwhile), then sends.
- Text, extended text and captions only. Voice notes, images without a caption, stickers etc. get no answer
  (logged as `skipped_type`).
- Handoff: when a reply contains the handoff sentence, the owner gets one WhatsApp line with a `wa.me` link to
  the lead. A refusal or a cut-off answer from Claude is replaced by the handoff sentence.
- Claude fails twice: the lead gets nothing, the owner gets one alert (at most once an hour per lead).
- Logs: event names, the last 4 digits of the number, token counts and cost. Never message text, never the
  Flow URL (it carries the token), never the API key.

### How it remembers without a database

Everything is read back from the chat history in Flow:

- **Ours vs. the phone.** Every text this server sends ends with an invisible character (U+2063). A history
  item is ours if it has that mark or Flow says `sendByApi: true`. An outgoing item with neither is treated as
  typed on the phone, so when unsure the bot stays quiet rather than talk over the owner.
  Limit: a reply typed in Flow's own chat screen (sent via API, no mark) does not pause the bot.
- **Once-per-day alerts.** Before alerting, the server reads the owner's chat history and skips the alert if
  the same alert about the same lead already went out in the window (handoff and cap: 24 h, failure: 1 h).
  If that read fails, the alert is sent anyway (best effort).

## The brain

- `brain/rules.md`: behaviour, the short part. Contains the line `משפט העברה: ...` (the fixed handoff
  sentence); the server reads it from there.
- `brain/knowledge.md`: facts, offers, prices, ready answers.

The brain is bundled into the two functions (`includeFiles`) and is never served as a file. `vercel.json` sets `outputDirectory` to `public/`, which holds one placeholder page, so `/brain/rules.md` returns 404. Keep it that way: without it Vercel serves the project root, brain included.

Both are Hebrew templates with `[placeholders]` and four rules built in: ready answers are sent verbatim even
when longer than the length rule; the first message says it is an AI agent and that the owner sees the chat;
discounts, payments, complaints and anything not written go to a human with the fixed handoff sentence; never
invent a price, date or fact.

Over 100,000 characters together: `/api/health` reports it, and the webhook keeps answering with the first
100,000 (all of rules.md first, then knowledge.md) and logs `brain_over_limit`. A change to either file goes
live with the next deploy.

## Environment variables (Vercel, Production)

| Name | Required | Default | Meaning |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | | Claude API key |
| `FLOW_INSTANCE_ID` | yes | | Flow instance id |
| `FLOW_API_TOKEN` | yes | | Flow API token (goes in the URL, never logged) |
| `FLOW_WEBHOOK_TOKEN` | yes | | Same value as Flow, Settings, Webhook token. Unset = every webhook gets 500 |
| `OWNER_CHAT_ID` | yes | | Owner's personal WhatsApp, `<country code><number>@c.us` (a bare number works). Never answered; gets the alerts |
| `ALLOWED_CHAT_IDS` | yes | nobody | Comma list of chat ids that get answers. `*` = everyone. Testers first |
| `BOT_ENABLED` | yes | off | Must be `true`, or nothing is sent |
| `DENY_CHAT_IDS` | no | | Comma list, never answered (wins over `*`) |
| `BOT_MODEL` | no | `claude-sonnet-5-5` | Claude model id |
| `DEBOUNCE_MS` | no | `6000` | Wait before answering, so a burst gets one reply |
| `PAUSE_MINUTES` | no | `30` | Silence after a message typed on the phone |
| `PER_CHAT_DAILY` | no | `25` | Max replies per chat in 24 h |
| `HANDOFF_MARK` | no | the `משפט העברה:` sentence | Words that mark a handoff in a reply |
| `FLOW_API_BASE` | no | `https://flowapi.pro` | Flow API base URL |

After every env change, redeploy. Check with `https://<project>.vercel.app/api/health`: it shows which names are
set (never values), the brain size and the model.

## Flow settings

In Flow, Settings:

- **Webhook URL**: `https://<project>.vercel.app/api/flow-webhook`
- **Webhook token**: the same value as `FLOW_WEBHOOK_TOKEN`
- Turn on **"Incoming messages"**, **"Messages sent from the phone"** and **"Messages sent via API"** (the setup
  proven in production). The server answers only incoming ones and acknowledges the other two with 200.

## Cutover order

1. Deploy with `BOT_ENABLED=true` and `ALLOWED_CHAT_IDS` = testers only (a second phone, a friend). Not the
   owner's personal number: it is never answered.
2. Set the Flow webhook (above). Write from a tester phone: one reply, after about 6 seconds.
3. From the business phone, answer the tester by hand, then write again from the tester: the bot stays silent
   for `PAUSE_MINUTES`.
4. In Flow, **AI assistant: turn AI auto-reply OFF**. Otherwise every lead gets two answers. Its saved
   instructions stay as the rollback.
5. Only then open it: `ALLOWED_CHAT_IDS=*` (redeploy).

## Rollback

Fastest, no deploy: in Flow, Settings, clear the **Webhook URL** (the server hears nothing), then turn Flow's
**AI auto-reply** back on. Never turn Flow's AI back on while the webhook is set and `BOT_ENABLED=true`: every
lead would get two answers. Slower, through Vercel: `BOT_ENABLED=false` and redeploy.

## Cost

Vercel: the traffic fits the free Hobby plan (functions up to 300 s with fluid compute, per vercel.com/docs, read 10.12.2026). Vercel can pause a Hobby team that goes over its included usage; Pro is $20 a month per seat (vercel.com/pricing, read 10.12.2026). Claude is paid per use. Measured on a live sales bot built
the same way (Sonnet 5.5, brain cached for 1 hour) with about 79,000 characters of rules and knowledge: 136
replies between 20.11 and 10.12.2026 cost $5.56 in total, a median of about $0.01 and an average of about $0.04 per reply
(90th percentile about $0.18). The spread is the cache: a reply that finds the brain in cache pays about a
cent; the first reply after an hour of quiet rewrites the cache at twice the input price, roughly 10 to 20
cents with a brain that size. A full 100,000-character brain costs a bit more per cache write; a short brain
costs less. Hebrew is about 0.45 tokens per character at these sizes. Long chats and long answers add to it.
The server cannot cap spend by itself (it keeps no records): set a monthly spend limit on the API key's
workspace in the Claude Console, and `PER_CHAT_DAILY` stops one chat from running up the bill. Each reply's
tokens and cost are in the Vercel logs (`claude_ok`).

`maxDuration` is 120 s (6 s wait + up to two 35 s Claude attempts + Flow calls). Hobby with fluid compute allows up to 300 s, so 120 fits. If your plan rejects it, use 60
in `vercel.json`: a reply that needs the Claude retry may then be cut off without an alert.

## Tests

Offline (Flow and Claude are faked), Node 18 or later, no install:

```
cd whatsapp-agent/server
node --test        # or: npm test
```
