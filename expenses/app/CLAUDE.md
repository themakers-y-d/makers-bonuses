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
4. `npx vercel link --yes --project hotzaot` in this folder.
5. Set the five variables for Production. The dashboard is the safest way on
   every system: Project, Settings, Environment Variables, one per name, Production.
   From a Mac/Linux shell you may instead pipe the value with no trailing
   newline: `printf %s "<value>" | npx vercel env add <NAME> production`.
   Do not use PowerShell `echo` for this: it adds a line break to the value,
   and a broken URL or key fails every login with 401.
6. `npx vercel deploy --prod`. It prints two addresses: a one-off deployment
   address (long, behind Vercel's own login) and the production domain. From now
   on use only the production domain, the one listed in the Vercel dashboard
   under Project, Settings, Domains (usually hotzaot.vercel.app or a variant).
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
If the card company is Isracard, offer B2 first: it needs no monthly download
at all. American Express in Israel works the same way, with
`CompanyTypes.amex` and the same three login fields.

B2. Isracard, pulled automatically every morning (Mac and Windows). The
importer is READY in `card-import/`: do not write one. It is the importer the
founder of MAKERS runs on his own card every morning, the same library at the same
pinned version, with the rules that came from real mornings written into
`card-import/lib.mjs` (each with its reason). `card-import/test.mjs` checks them
on made-up lines. On a Mac it is proven by a real login to Isracard. On Windows
every part of it ran on a Windows machine (setup, encrypted passwords, the
morning task, from a home folder with Hebrew letters), but a real Isracard login
from a Windows computer has not been tried yet: say that in one sentence. Your
job is the steps below, in order, one request to the owner at a time.
1) Ask first, in your own words: "the importer logs in to the Isracard website
   with your ID, six digits of your card and your website password. That
   password cannot move money, unlike a bank password. On a Mac it stays in the
   Keychain; on Windows in a file Windows encrypts so only your user on this
   computer can open it. Never in a plain file, and I never see it. OK?" No yes,
   no importer.
2) `cd card-import && npm ci && node test.mjs` (must print ALL PASS). The first
   install downloads a browser, about 150MB, so say it takes a minute or two.
3) The owner types the passwords himself, in a separate window, never in this
   chat. If he starts pasting one here, stop him. Five questions: the three
   Isracard fields, then his app email and password, which the importer uses to
   sign in as him, so no service key exists anywhere. At the end he sees two
   lines starting with `Stored`.
   Mac, in Terminal: `bash "<full path>/card-import/setup-keychain.sh"`.
   Windows, in PowerShell (Windows key, type PowerShell, Enter):
   `powershell -NoProfile -ExecutionPolicy Bypass -File "<full path>\card-import\setup-windows.ps1"`.
   Put the line on his clipboard for him; on Windows with `Set-Clipboard`.
4) The address and public key of the app: the importer reads them from
   `.env.local` in the app folder (git ignores it; never print it). If it is
   missing and the app runs on Vercel, run `npx vercel env pull .env.local
   --environment=production --yes` in the app folder.
5) Dry run: `node import.mjs --months 2`. It prints each card's last 4 digits,
   how many charges and the total, and writes nothing to the database. Ask the
   owner to compare one card's total with the Isracard website, and whether any
   of the cards is a business card. If so, write its last 4 digits to
   `card-import/config.json` as `{"businessCards": ["1234"]}`.
6) `node import.mjs --months 2 --post`. It prints how many new charges were
   written. Then send the owner to `/sort` for merchants with no category yet;
   from then on those merchants are filed by themselves.
7) Every morning at 07:00.
   Mac: copy `com.hotzaot.card-sync.plist.template` to
   `~/Library/LaunchAgents/com.hotzaot.card-sync.plist`, replacing
   `__RUN_DAILY__` with the full path of `card-import/run-daily.sh`. The owner
   loads it himself, with the line written at the top of the template. The log
   is `~/Library/Logs/hotzaot-card-sync.log`.
   Windows: you register it yourself, a task of his own user, no admin rights,
   no window: `HZ_NODE="<full path of node.exe>" powershell -NoProfile
   -ExecutionPolicy Bypass -File "<full path>\card-import\schedule-windows.ps1"`.
   It prints `Scheduled: hotzaot-card-sync` and the next run. The log is
   `%LOCALAPPDATA%\hotzaot\card-sync.log`. If an antivirus objects to the hidden
   run, register again with `-Visible`. If a work computer blocks scheduled
   tasks, tell him in one line, and that he can ask you any day to pull the
   charges by hand.
   On both: the computer has to be on at 07:00, and a missed morning runs when
   it is back.
If the login fails: the importer never retries, because a few failed logins
lock the Isracard website. Read the error to the owner in plain words. A 403 on
the login page is Isracard's bot wall: it heals by itself, and the morning run
tries once more an hour later. If Isracard asks for an SMS code, run once with
`--show-browser` so the owner can type it in the window that opens.
On Windows, you lead and solve: if a step fails, read the error, find your way
past it, and tell him in one line what you changed. Three lines you never cross,
even to get past a snag: no password in the chat, no password in a plain file,
no Supabase service key. Already tested on Windows as alternatives: Windows
Credential Manager through the `@napi-rs/keyring` package instead of the DPAPI
file, and `schedule-windows.ps1 -Visible` instead of the hidden run.
To stop it: Mac, `launchctl bootout gui/$(id -u)/com.hotzaot.card-sync`, delete
the plist, and `security delete-generic-password -s hotzaot-isracard -a owner`
and the same for `hotzaot-app`. Windows, `schedule-windows.ps1 -Remove`, then
delete the folder `%APPDATA%\hotzaot`, which holds the encrypted passwords.

B3. Bank Hapoalim, pulled automatically every morning, after Isracard. The
importer is READY in `card-import/bank.mjs`: do not write one. It ran on a real
Bank Hapoalim account from Windows (December 2026), first with a visible window
for the SMS code, then with no window, the way the morning runs. The same login
(same library, same saved-profile method) ran on a real account on a Mac too
(MAKERS's own system, 07.12.2026); these Mac scripts as a whole were not yet run
by an owner: say that in one sentence on a Mac. Read only on the bank side: the
library logs in and reads accounts, balance and lines; nothing in it moves money.
1) Ask first, in your own words: "the importer logs in to the Bank Hapoalim
   website with your user code and password. This is the key to the account
   itself, more sensitive than the Isracard one. It stays encrypted on this
   computer (the Keychain on a Mac, a file only your Windows user can open on
   Windows), never in a plain file, and I never see it. Before you agree,
   check two things on your side: that a money transfer in Bank Hapoalim asks
   for an extra SMS code, and that this computer has a login password. OK?"
   No yes, no importer.
2) The owner types the login himself, in a separate window, never in this chat:
   Mac, in Terminal: `bash "<full path>/card-import/setup-bank-keychain.sh"`.
   Windows: open the window for him with
   `Start-Process powershell.exe -ArgumentList '-NoExit','-NoProfile','-ExecutionPolicy','Bypass','-File','"<full path>\card-import\setup-bank-windows.ps1"'`.
   At the end he sees `Stored: hotzaot-hapoalim`. The script cannot tell a
   wrong detail from a right one: ask him whether he is sure of both. If he
   says he typed one wrong, run this step again now, before step 3.
3) Right away, in the same sitting: a dry run with a visible window,
   `node bank.mjs --months 2 --show-browser`. Until this run succeeds once the
   morning run does not touch the bank (it waits for the `bank-ready` file this
   run writes), so a login stored with a wrong detail is never tried alone at
   07:00.
   Tell him first: a browser opens on the bank's site; if the bank sends an
   SMS code (it does for a computer it does not know), he types it there and
   has 3 minutes. The browser keeps its profile (Mac `~/Library/Application
   Support/hotzaot/bank-profile`, Windows `%LOCALAPPDATA%\hotzaot\bank-profile`),
   so from then on the bank knows this computer and the morning needs no code.
   It prints per account how much went out and came in, and writes nothing.
4) READ the lines before you write anything (`bank-last-run.json`, never
   printed whole to the owner). B3 runs only after B2 (it refuses otherwise),
   because card lines are checked against the charges B2 brought. Bank Hapoalim
   books each card charge as its own line named after the network
   (`מסטרקרד`), and the wording does not say which card: such a line is skipped
   only when B2 brought a charge of the same amount within 7 days, one for one.
   An unmatched one younger than 10 days waits for a later morning; older, it
   is a card B2 does not pull and is KEPT, waiting for the owner on the phone,
   but only while B2 works (it ran in the last 3 days): with B2 stuck, card
   lines wait. A monthly Isracard bill is skipped. A bill of another card
   company (Amex, Max, Cal, Diners, Leumi Card) is kept and waits for the
   owner; a refund from one is skipped. Money moved to or from savings or
   between the owner's own accounts (`SAVINGS_RE`, exact bank wordings only) is
   left out and printed line by line: read those lines to the owner. The
   run prints each count: say them in plain words. If mission C (an export
   file) brought bank lines before, write the day after the last of them to
   `card-import/bank-config.json` (its own file, never config.json) as
   `{"bankFrom": "YYYY-MM-DD"}` before the first `--post`, or those lines come
   in twice. Show the owner the rest (rent, cash withdrawals, fees; money in)
   and ask before writing.
5) `node bank.mjs --months 2 --post`, with no window: this is also the proof
   that the morning will work without a code.
6) The morning run already includes the bank once step 3 succeeded (the
   `bank-ready` file; storing new details in step 2 deletes it again), in
   `run-daily-win.mjs` on Windows and `run-daily.sh` on a Mac: nothing to register.
Lessons from the first real account, already in the code: a bank transfer line
(`העב' לאחר-נייד`) goes to a different person each time, so it is a transfer
(`TRANSFER_RE` in src/lib/sort.ts) and is never remembered; give it a category
by hand (rent, for example). A cash withdrawal (`משיכה מבנקט`) is one merchant
for memory, but not every withdrawal went to the same thing: let the owner file
them one by one when he says so.
If the login fails: no retry on your own. Read the error to the owner in plain words.
Only exception, in the first sitting (step 3): ask whether a code from the bank
arrived while the window was open. If it did and he was too late, the details
are right (a code is sent only after a right password): run step 3 once more,
after he says he is ready with the phone in hand. If no code came, he checks
the details himself with one login on the bank's site, then step 2 and step 3
once more. Never more than two step 3 runs in a day, and never step 5 to test.
A login the bank refused by name (wrong or expired password, a blocked
account) puts the morning run ON HOLD at once; any other failed login puts it
on hold on the second morning in a row (the library does not always name a
wrong password). The hold is a `bank-hold` file next to `bank-profile`. No
network or a browser that did not start is not a login (exit 7) and counts
nothing. On hold, later mornings do not try, so a wrong password is never tried
again and again until the bank locks the account. The hold ends with one
successful run with `--show-browser`, after the owner fixed the password with
the setup script.
To stop it: delete the `bank-ready` file (next to `bank-profile`), then the `hotzaot-hapoalim` secret (Mac `security
delete-generic-password -s hotzaot-hapoalim -a owner`, Windows the file
`%APPDATA%\hotzaot\hotzaot-hapoalim.dpapi`) and the `bank-profile` folder.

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
