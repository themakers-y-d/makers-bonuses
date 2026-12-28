# hotzaot kit: instructions for the agent

Installed through MAKERS? Then `INSTALL-makers.md` (makers-bonuses, folder
`expenses`) already ran Phase 1 in the owner's system, and the `expenses-app`
skill drives every change after it. Read Phase 1 below as reference only, and
skip its step 0: the install already gave this folder its own git history.
Real statements go to `statements/` here, never into the MAKERS vault.

You are setting up and extending a private, single-user expense app for the
person who opened this folder (the owner). The owner speaks Hebrew: answer in
Hebrew, short and plain, and give exact links and clicks whenever they must do a
step themselves. Do every step you can do yourself; stop only where the owner's
own account, login or decision is needed.

What is here: a complete Next.js 16 app (phone first, Hebrew RTL, light and
night mode), the complete database in `supabase/migrations/`, pure logic with
tests in `scripts/`, and the data contract for importers in
`docs/DATA-CONTRACT.md`. What is not here: anything that reads the owner's
credit card or bank. Phase 2 below is how you build it.

There is no data in this kit and none may be added to it. The owner's data
lives only in the owner's own Supabase project.

## Phase 1: install (about 45 to 60 minutes)

Work through the steps in order. After each one, run its check and tell the
owner in one line what passed. If a check fails, fix it before moving on.

### 0. Make the folder the owner's own
This folder arrived as a copy of someone else's private GitHub repository.
Before anything else, cut it loose, so nothing the owner does is ever pushed
back there:
- git must exist. On a Mac without developer tools, the first `git` command
  opens an install window: ask the owner to accept it (or run
  `xcode-select --install`) and wait until it finishes. On Windows, install
  Git from https://git-scm.com/download/win if `git --version` fails.
- Ask the owner now which email they will use for Vercel (step 4). If they will
  sign up to Vercel with GitHub, it is the email of that GitHub account.
- Make the owner the author (Vercel can refuse a deploy whose git author is not
  on the owner's account):
  `git config user.name "<owner name>"`, `git config user.email "<the email the owner will use for Vercel>"`,
  `git commit --amend --reset-author --no-edit`.
  Downloaded as a ZIP (no `.git` folder)? Instead of the amend, run `git init`,
  `git add -A`, `git commit -m "hotzaot"` after the two `git config` lines.
- `git remote -v`. If it shows an `origin`, run `git remote remove origin`.
- If the owner wants it on their own GitHub (recommended, as a backup of their
  changes): `gh repo create hotzaot --private --source . --push` (needs the
  GitHub CLI and `gh auth login`, which the owner runs), or create an empty
  private repo on github.com and push to it.
Check: `git remote -v` shows nothing, or only the owner's own repository.

### 1. Tools on this computer
Need Node.js 22.6 or newer (the tests use `--experimental-strip-types`) and npm.
Check: `node -v`.
- Mac: if missing or older, `brew install node`, or the LTS installer from https://nodejs.org
- Windows: the LTS installer from https://nodejs.org (or `winget install OpenJS.NodeJS.LTS`
  if winget exists). Reopen the terminal afterwards. If PowerShell refuses to run
  `npx` ("running scripts is disabled"), call `npx.cmd` instead, or run the
  commands in Command Prompt.
Then `npm ci` in this folder. Check: it ends without errors.

Commands below are written for Mac/Linux shells. On Windows PowerShell, copying a
file is `Copy-Item a b` instead of `cp a b`.

### 2. The database (Supabase, free)
The owner creates the account and the project; you cannot do it for them.
Dashboard links below use `_` in place of the project id: Supabase opens the
project the owner has selected. Supabase moves screens from time to time; if a
link lands somewhere else, search the dashboard for the setting's name.
1. https://supabase.com/dashboard, sign up, then New project.
2. Name: `hotzaot`. Region: Central EU (Frankfurt), because `vercel.json` runs
   the server in Frankfurt (`fra1`) and every query crosses that gap. If the
   owner picks another region, change `regions` in `vercel.json` to the
   nearest Vercel region (London `lhr1`, US East `iad1`).
3. Data API on: https://supabase.com/dashboard/project/_/integrations/data_api/overview
   shows "Enable Data API"; it must be on. On the settings tab of the same page
   (https://supabase.com/dashboard/project/_/integrations/data_api/settings),
   set "Max rows" to 20000. The default is 1000, and the charts, search and fixed
   charges silently miss rows past it once card and bank imports are in.
   "Automatically expose new tables" may be on or off: the schema grants what
   the app needs itself.
4. Run `supabase/migrations/0001_hotzaot_schema.sql`. If a Supabase MCP server
   or CLI is connected and authorized for this project, apply it yourself.
   Otherwise ask the owner to open SQL Editor
   (https://supabase.com/dashboard/project/_/sql/new), paste the whole file, Run.
   The file is one transaction: if it fails, nothing was created, so fix the
   cause and run it again. Check: `select count(*) from categories` returns 20.
5. Sign-ups off: https://supabase.com/dashboard/project/_/auth/providers, turn
   OFF "Allow new users to sign up". The app is single-user.
6. The owner's user: https://supabase.com/dashboard/project/_/auth/users, Add
   user, Create new user, with the owner's email and a password. If the dialog
   offers "Auto Confirm User", turn it on; otherwise the owner confirms from the
   email Supabase sends. Copy the user's UID from the users list.
7. Run `supabase/migrations/0002_set_owner.sql` with the UID in place of
   `PASTE-YOUR-USER-UID-HERE`: paste it into the SQL Editor and replace the text
   there, so the file in the folder stays unchanged. Check:
   `select owner_uid from app_config` returns the UID.
8. The address and the public key: the project's Connect button
   (https://supabase.com/dashboard/project/_?showConnect=true) shows both. The
   URL is also under Integrations, Data API; the keys under
   https://supabase.com/dashboard/project/_/settings/api-keys. Use the
   publishable key (`sb_publishable_...`) as `NEXT_PUBLIC_SUPABASE_ANON_KEY`;
   the legacy `anon` key also works while Supabase still offers it. Never use,
   copy or store the secret / service_role key. This app does not need it, and
   it bypasses every rule in the database.

### 3. Run it locally
Copy `.env.local.example` to `.env.local` and fill the five values
(`NEXT_PUBLIC_BOOKS_START` = the 1st of this month). Then:
- Tests: run each file, `node --experimental-strip-types scripts/<name>-test.mts`.
  Each prints `ALL PASS` (match-test prints PASS lines and no FAIL). A
  `MODULE_TYPELESS_PACKAGE_JSON` warning is harmless.
- Types: `npx tsc --noEmit` prints nothing.
- `npm run dev`, open http://localhost:3000/preview (fabricated data, dev only)
  and http://localhost:3000/login, and sign in with the owner's email and
  password. Add one test expense, see it on the home screen, delete it.

### 4. Put it online (Vercel, free)
1. The owner signs up at https://vercel.com/signup (GitHub or email).
2. Login is interactive, so the owner runs it: in Claude Code they type
   `! npx vercel login` and finish it in the browser.
3. Git author: done in step 0. If a deploy is refused with a git author error,
   redo the amend from step 0 with the exact email of the Vercel account.
4. In this folder: `npx vercel link --yes --project hotzaot-<six random letters
   and digits>`. Always a new name: `link` connects to an existing project of that
   name without asking, and the next deploy replaces its live site. Already linked
   (`.vercel/project.json` exists)? Keep that link.
5. Set the five variables for Production. The dashboard is the safest way on
   every system: Project, Settings, Environment Variables, one per name, Production.
   From a Mac/Linux shell you may instead pipe the value with no trailing
   newline: `printf %s "<value>" | npx vercel env add <NAME> production`.
   Do not use PowerShell `echo` for this: it adds a line break to the value,
   and a broken URL or key fails every login with 401.
6. `npx vercel deploy --prod`. It prints two addresses: a one-off deployment
   address (long, behind Vercel's own login) and the production domain. From now
   on use only the production domain, the one listed in the Vercel dashboard
   under Project, Settings, Domains (usually <project name>.vercel.app).
7. In Supabase, URL Configuration
   (https://supabase.com/dashboard/project/_/auth/url-configuration): Site URL = that address; add
   `<address>/auth/callback` and `<address>/auth/confirm` to Redirect URLs.
8. Checks on the live address, not on localhost:
   - `/login` loads, the owner signs in, a test expense saves and deletes.
   - On Windows PowerShell, write `curl.exe` instead of `curl` in these checks.
   - Server region: `curl -sI <address>/auth/callback` and read `x-vercel-id`.
     It looks like `fra1::fra1::...`: the SECOND part is where the server ran,
     and it must be the region in `vercel.json`. (The first part is only the edge
     the request reached.)
   - The env vars reached the build: `curl -s <address>/login` lists script
     files under `/_next/static/chunks/`; fetch them and search for
     `supabase.co`. The owner's project ref must be there, not a placeholder.

### 5. On the phone
iPhone: open the address in Safari, Share, Add to Home Screen. Android: Chrome
menu, Add to Home screen.

Automatic capture exists for iPhone only: in the app, open the Apple Pay screen
(`/applepay`) and follow it. It creates a private key and walks through the
Shortcuts automation that posts each Wallet payment to the app's inbox. A test
payment should show on the home screen within seconds. The key is part of
the address, so it also shows in the owner's own Vercel request logs; the
screen can revoke it and make a new one at any time. On Android, expenses are
added by hand with the + button (an Android automation such as Tasker posting to
the same `/api/capture/<key>` address is possible, but not covered here).

Done for Phase 1 = every check above passed on the live address, and the owner
saw one expense on the phone (added by hand, or by Apple Pay on iPhone).

## Phase 2: build what is missing

Build one mission at a time, only when the owner asks for it. Before writing
code, read `docs/DATA-CONTRACT.md` and the code it points to. After writing
it: tests for any new pure logic in `scripts/`, `npx tsc --noEmit`, then deploy
and check on the live address with the owner's real account.

A. Budget screen. Today the month card reads `budgets`, but nothing in the app
edits it. Build `/budget`: one line per active personal category that passes
`isExpenseCategory` (src/lib/expenses.ts), with a monthly amount
(`monthly_limit_agorot`), and a Save button that writes every line, empty ones
as 0, to `saved_limit_agorot`: once anything is saved, an unsaved line counts 0
(src/lib/month.ts). Reuse the form classes of the add sheet in ExpenseApp.tsx,
and link it from the month card on the home screen. Until it exists, set
budgets in SQL:
`insert into budgets (scope, category, monthly_limit_agorot, saved_limit_agorot) values ('personal','אוכל בבית / סופר',150000,150000) on conflict (scope, category) do update set monthly_limit_agorot = excluded.monthly_limit_agorot, saved_limit_agorot = excluded.saved_limit_agorot;`

B. Credit card importer. Write `card_scan` rows exactly as the contract says.
The safe default is an upload screen (`/import`) inside the app: the owner
downloads the monthly statement from the card company's site (Excel or CSV),
uploads it, and a server action that calls `requireOwner()` parses it and
inserts with the owner's own session, so the database rules stay in force.
First ask the owner which card company it is and for one real statement file,
and build the parser from that file, not from memory. Keep real files in
`statements/` (ignored by git) and never commit them or any real row; tests use
a made-up sample file with the same columns.
Things to get right:
- Excel needs a parser library (none is installed); CSV exports from Israeli
  sites are often windows-1255, not UTF-8. Server actions accept 1 MB by
  default (`serverActions.bodySizeLimit` in next.config.ts) if a file is bigger.
- Foreign currency: store the shekel amount actually billed.
- Refunds: `direction = 'income'`. Purchase date, not billing date.
- Installment plans: one row per monthly payment, `תשלום N מתוך M` in description.
- Identical charges on the same day: include a running index in the fingerprint.
- Show a preview of the rows before inserting, insert, then send the owner to
  `/sort` for merchants with no category yet. There is no batch id in the
  schema; if you want one-click undo of an import, add a column for it.
If the card company is in `card-import/providers.mjs` (Isracard, Amex, Max,
Cal), offer B2 first: it needs no monthly download at all.

B2. Every card company and bank, pulled automatically every morning (Mac and
Windows). READY in `card-import/`: do not write an importer. Follow
`CONNECT.md` (in this folder, in Hebrew, written for you): one question about
which card companies and banks, then four steps per connection, cards before
banks, and one morning task for all of them. The list is
`card-import/providers.mjs` (`node providers.mjs list`): Isracard, Amex, Max,
Cal, and the banks Hapoalim, Leumi, Discount, Mercantile, Mizrahi Tefahot,
Beinleumi, Otsar Hahayal, Massad, Pagi, Yahav and One Zero, all through
israeli-bank-scrapers at the pinned version. Proven with a real account in
this kit: Isracard (Mac; on Windows every part ran, the real login was not
tried by a customer yet) and Bank Hapoalim (Windows and Mac). Every other row is
`not-tried`: say so in one sentence before connecting it. A fifth column says
what the library's own issue tracker reports today (checked 09.12.2026):
`blocked` (Max, Otsar Hahayal, One Zero: not offered; setup-login.mjs and a
connect.mjs refuse a new one with exit 7, nothing tried; one whose details
were stored before goes on exactly as before) or `unstable` (Leumi, Beinleumi:
say so before the first run).
What the code does, so you can read its output:
- Isracard: `import.mjs` with `setup-keychain.sh` / `setup-windows.ps1`, as
  before. Every other connection: `setup-login.mjs <id>` in the owner's own
  window (it also asks for the app login when it is missing; for One Zero it
  sends the SMS code and stores the long-term token), and
  `connect.mjs --provider <id>` (`bank.mjs` is kept as Hapoalim's old name).
- The morning (`run-daily.sh`, `run-daily-win.mjs`) runs Isracard when its login
  is stored, then `node providers.mjs due`: the other cards, then the banks,
  each only once its first run with `--show-browser` succeeded (its ready file;
  storing new details deletes it). One attempt, never a retry. A refusal the
  site names holds at once, any other failed login on the second morning in a
  row; `--show-browser` once ends a hold. Exit 7 means nothing was sent.
- Foreign charges (any card): booked in shekels at the Bank of Israel rate.
  A charge with no usable rate, more than 15% off that rate, or billed in a
  third currency is NOT written: it is printed with a `✗` and its key, kept in
  `fx-pending-<id>.json` in the state folder (Mac `~/Library/Application
  Support/hotzaot`, Windows `%LOCALAPPDATA%\hotzaot`), and every run, the
  morning too, exits 6 (`import.mjs`) or 8 (`connect.mjs`) until the owner
  decides. That exit is not a failed login: the rest was written. The same for
  an older row an earlier version booked at the foreign figure that the run
  cannot correct by itself, for a "book" ack the app's row disagrees with by
  more than 15% (`booked_row_disagrees`: only "skip", or the owner fixes the
  row by hand), and for a row in a package already sent to the accountant (red
  only the run it is first printed; it is an amendment for the accountant). A
  dry run exits the same way and writes nothing.
- The owner decides, never you. Show him each line the run printed (date,
  merchant, amount) and ask: skip it, or write it at the shekel amount on his
  own statement. His answer goes to `fx-ack.json` in the same folder, in the
  exact form the run prints: `skip`, or `book` with `amount_shekel` taken only
  from his own statement, always with `reason`. An amount more than 15% off
  the rate is refused; `override_reason` is only the owner's own words, and you
  never add one by yourself after a refusal: show him the refusal and ask.
- A morning never rewrites a row already in the app. A run that finds rows at
  the foreign figure lists each (`would correct` in a dry run, `waits for the
  owner's yes` with `--post`, which also saves the list to
  `fx-history-awaiting-<id>.json`), prints the list code, and exits red, the dry
  run too. Show him that list (date, merchant, the amount now and after) and
  ask. Only after his yes to that list, run the same command with
  `--fix-history --approve <code>`, the code printed with the list he saw
  (`node import.mjs --months 2 --post --fix-history --approve <code>`, or
  `node connect.mjs --provider <id> --months 2 --post --fix-history --approve
  <code>`). If the list changed since (a morning ran in between), it corrects
  nothing, exits 1 and prints the list now with its new code: show him that one
  and ask again. Never run it unasked. If he says no to a row, write the "skip"
  ack printed next to it (`{"key": "row:<id>", "action": "skip", "reason":
  "…"}`): the row stays as it is for good, it leaves the list and the pending
  file, and the run turns green. Use that `row:<id>` key exactly, never the
  row's transaction number: the parts of an installment share one. A skip or
  book by a charge's own key settles only the one row it matched, which the
  importer records in `fx-decided-rows.json` (never edit it, nor rewrite
  `fx-ack.json`). It first saves the rows as they were to
  `fx-history-before-<date>.json` and prints the undo line,
  `node import.mjs --undo-fx "<that file>"` (a preview; `--post` puts them
  back, and `fx-undone.json` keeps them from being corrected again). Only when
  the owner asks.
- What waits for the owner: every `--post` run writes `fx-attention.json` in
  the same folder, one entry per connection, with `decisions` (charges and rows
  waiting for his decision), `oldest`, `waiting_rate`, `locked` and
  `history_awaiting`. When you check that the connections run, read it too. If
  `decisions` or `history_awaiting` is not 0, tell him "connected, but N
  charges wait for your decision", since when, and show them. The app itself
  does not show this count.
- A bank needs a card connection first, or `"cards": "none"` in
  `card-import/bank-config.json`: card lines in the bank are checked against
  the charges the cards brought. A per-charge card line (Hapoalim writes
  `מסטרקרד`) is skipped only when a card charge of the same amount came within
  7 days, one for one; unmatched and younger than 10 days, it waits; older, it
  is a card no connection pulls and is KEPT, waiting for the owner, but only
  while a card connection ran in the last 3 days. The monthly bill of a
  CONNECTED card company is skipped (its `billWords`); the bill of any other
  card company is kept and waits. Savings and own-account moves are left out
  and printed by name.
- The fitting step: the owner's own wording goes to `bank-config.json` per bank
  id, as `cardBillWords`, `cardLineWords` and `leaveOutWords` (whole words,
  plain text, never a pattern), and `bankFrom` when an export file (mission C)
  brought lines before. `connect.mjs --provider <id> --replay` runs the rules
  again on the lines of today's run, with no login.
- The monthly bill of a card company is skipped only for the days its charges in the app cover (from
  30 days after its oldest charge; once stopped, up to 35 days after its last good morning). An older
  or later bill is the only record of those purchases and waits for the owner. A card connected AFTER
  a bank: `node old-bills.mjs <card id>` lists the bank's old bills of it, now counted twice, and
  `--drop` deletes exactly those, after the owner said yes (CONNECT.md, step 4).
- To stop one connection: `node stop-connection.mjs <id>`. The last one: remove
  the morning task too (Mac `launchctl bootout gui/$(id -u)/com.hotzaot.card-sync`
  and the plist, Windows `schedule-windows.ps1 -Remove`).
Lessons from real accounts, already in the code: a bank transfer line
(`העב' לאחר-נייד`) goes to a different person each time, so it is a transfer
(`TRANSFER_RE` in src/lib/sort.ts) and is never remembered; give it a category
by hand (rent, for example). A cash withdrawal (`משיכה מבנקט`) is one merchant
for memory, but not every withdrawal went to the same thing: let the owner file
them one by one when he says so. A wrong detail typed in setup was once tried
alone the next morning: that is why the morning waits for the ready file.
A missed SMS code is not a wrong password: a code is sent only after a right
one (CONNECT.md, "if the login failed").
Phone: on an iPhone, Apple Pay through the Shortcuts automation on `/applepay`.
On Android, the same page shows a Google Wallet route through the free
MacroDroid app (the notification's title and text are posted to the same
capture link). Not tried on a real phone yet: say so, and the owner's first
payment is the test.

Merchant names: Isracard glues a reference code that changes every month to
some merchants (`SPOTIFY P11A22B33C`, then `SPOTIFY P44D55E66F`).
`normalizeVendor` (src/lib/sort.ts and card-import/lib.mjs, kept identical)
drops a Latin word of 6+ characters with letters and at least two digits,
never the first word (the first word is the merchant: `1PASSWORD COM` stays
whole), so memory, sorting and fixed charges see one merchant. The card fingerprint keeps the
code on purpose: changing it would mint a second row for every stored charge.

C. Bank importer. Same pattern, `bank_import` rows. Ask for the bank's export
file. Read the debit column as `expense` and the credit column as `income`.
Make sure ATM lines match `ATM_RE` (if you change that regex, update
scripts/cash-test.mts too), and skip the monthly card bill lines (they carry the
card company's name, for example ישראכרט, מקס, כאל or אמריקן אקספרס), or every
card charge counts twice.

D. The business side (only if the owner has a business). A review screen for
`needs_review` business rows (category, `recognized_pct`, `allocation_number`,
confirm), and a monthly package for the accountant in `cpa_packages`. The
app's error messages already send business edits "to the finance system"
(`מערכת הכספים`): that is this screen. If the owner has no business, hide the
business option instead.

## Rules for any change in this repo

- Money is integer agorot everywhere. Dates are `YYYY-MM-DD` in Israel time
  (`todayIL()` in src/lib/expenses.ts).
- Every server action and every server read starts with `requireOwner()`
  (src/lib/auth.ts). The database rules (`fin_is_owner()`) are the second lock,
  not the only one.
- No service_role key, ever. No secrets in git (`.env*` is ignored; keep it so).
- Every client call to a server action goes through `safe()` (src/lib/safe.ts).
  An optimistic button calls `guardTap()` (src/lib/tap-guard.ts) first.
- UI text is Hebrew, right to left, and works in light and night mode
  (src/app/tokens.css, dark.css, expenses.css). Reuse the existing classes.
- Pure logic lives in `src/lib/*.ts` with no I/O and a test script next to the
  others in `scripts/`.
- "Done" means checked on the live address, not on localhost and not because a
  deploy said ready.

## Where things are

- `src/app/(app)/page.tsx` + `ExpenseApp.tsx`: home, add/edit sheet, month card, inbox, decisions.
- `src/app/(app)/actions.ts`: every write the app makes.
- `src/lib/expenses.ts`, `expenses-server.ts`: phone rows and card matching.
- `src/lib/cash.ts`: cash reported from the phone against ATM withdrawals.
- `src/lib/sort.ts` + `/sort`: uncategorized expenses grouped by merchant, `vendor_memory`.
- `src/lib/recurring.ts` + `/fixed`: fixed and recurring charges.
- `src/lib/stats.ts` + `/stats`, `src/lib/list.ts` + `/expenses`: charts and search.
- `src/lib/capture.ts`, `src/app/api/capture/[key]/route.ts`, `/applepay`: Apple Pay capture.
- `src/middleware.ts`, `src/lib/supabase/*`, `src/app/login`, `src/app/auth/*`: sign in.
