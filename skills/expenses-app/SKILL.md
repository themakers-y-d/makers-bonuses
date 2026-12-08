---
name: expenses-app
description: The owner's personal expense app (hotzaot), installed from the MAKERS gift, and everything built on it afterwards. Use this whenever the owner says "אפליקציית ההוצאות", "תחבר את חיובי כרטיס האשראי לאפליקציית ההוצאות", "תחבר את ישראכרט שלי שייכנס לבד כל בוקר", "תחבר את חשבון הבנק לאפליקציית ההוצאות", "תחבר את כרטיס האשראי והבנק שלי", "תחבר את לאומי / דיסקונט / מזרחי / מקס / כאל", "תמשיך לחבר את הבנק", "תבנה מסך תקציב", "תבנה את הצד העסקי באפליקציית ההוצאות", "תמשיך את התקנת אפליקציית ההוצאות", "משהו לא עובד באפליקציית ההוצאות", "connect my card to the expenses app", or asks to change, fix or extend that app. Always use this instead of building the change freehand, because it holds where the code is, the data contract every importer must keep, and where bank and card files may and may not sit.
---

# Expenses app

Owner: Morty, with the owner in the main conversation. In a system that still has a Vibecoder, the commands that run without conversation go to it, and every question, screen and yes stays with Morty.

Everything the owner reads is Hebrew. Address the owner in the masculine, or in the feminine when they write about themselves that way.

## Where things are

The code lives beside the vault, at one fixed place: `<the folder that holds this vault>/MAKERS-code/expenses`. The project folder is `3-work/now/expenses/`, and its dated `where-the-code-is` file holds the live address and how to undo it.

Never search the disk for the code, and never ask the owner for it. If `MAKERS-code/expenses` does not exist, the app was never installed: follow `~/makers-bonuses/expenses/INSTALL-makers.md` from step 0, cloning `https://github.com/themakers-y-d/makers-bonuses.git` to `~/makers-bonuses` first if it is missing. If `3-work/now/expenses/_process/install-in-progress.md` exists, an install stopped half way: read it and continue from the step it names in that file.

If Node was installed privately during the install, every command block starts with:
`for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done`

## Bank and card files never enter the vault

A statement holds every purchase the owner made. The vault goes into every restore point, so a statement saved there stays in its history after it is deleted.

Real statement files go to `MAKERS-code/expenses/statements/`, which git ignores. If the owner drops one into `3-work/in/` or uploads it into the chat, move it there before reading it, and tell them in one line where it went and why. Never copy a real row into a test, a note, a debrief or any file in the vault. Tests use a made-up sample with the same columns.

## Building one of the four missions

The four missions are the card importer, the bank importer, the budget screen and the business side. Build one at a time, only the one the owner asked for.

1) Read `MAKERS-code/expenses/CLAUDE.md` (Phase 2 and the rules) and `MAKERS-code/expenses/docs/DATA-CONTRACT.md` before writing a line, and the code the contract points to. The code wins over both files when they disagree.

2) For a card company or a bank, nothing is built when it is in `MAKERS-code/expenses/card-import/providers.mjs` (`node providers.mjs list`): Isracard, American Express, Max, Cal, and the banks Hapoalim, Leumi, Discount, Mercantile, Mizrahi Tefahot, Beinleumi, Otsar Hahayal, Massad, Pagi, Yahav and One Zero. Read `MAKERS-code/expenses/CONNECT.md` (Hebrew, written for you) and follow it from the start, and skip steps 3 to 5 below (no code changes, no deploy). It asks one question about which card companies and banks, then connects each one in four steps, cards before banks, and registers one morning task for all of them. Proven with a real account: Isracard and Bank Hapoalim. Every other one is not tried yet: say so in one sentence before connecting it. The owner types every login only in a separate window (Terminal on a Mac, PowerShell on Windows), never in this chat; if they start pasting one here, stop them. The morning includes a connection only after its first successful login with the owner at the screen, so a wrong login typed in setup is never tried alone at 07:00. Done is step 6 below, plus: no card charge counted twice.

   For a card company or bank that is not in that list (Diners, for example), ask which it is, and for one real export file. Build the parser from that file, never from memory. When the importer needs the owner's card or bank password stored anywhere, explain the trade-off in two sentences and let them choose; the upload screen needs no password at all and is the default.

3) Tests for any new pure logic in `scripts/`, then the eight existing tests and `npx tsc --noEmit`. A FAIL stops the work.

4) This is the second mode of `/ship-it-live`: the app holds their money data. Write its two sentences for this change, hand the changed files to `second-look`, and show the owner its lines.

5) Commit in the code folder with the changed paths named, then `npx vercel deploy --prod --yes` from it.

6) Done means checked on the live address with the owner's real account: the imported rows on the home screen, nothing counted twice, and the merchants with no category waiting on `/sort`. Not on localhost, and not because a deploy said Ready.

7) Add a dated line to the `where-the-code-is` file saying what was built. Run `/final-pass`.

## The one hard rule

Never use, ask for or store the Supabase secret or service_role key. It bypasses every rule in the database, and nothing in this app needs it. Every write goes through the owner's own session, with `requireOwner()` first.

## The signal you see

Before any build, one line naming which mission this is and the code folder it runs in. After it, a row the owner recognises, from their own statement, shown on the live address.

## Where it breaks

It breaks when a parser is written from a guess at the file format, and every amount lands off by a factor of a hundred. It breaks when the monthly card bill is imported from the bank as an expense, and every card charge counts twice. And it breaks when a statement is read from `3-work/in/` and left there.

## Delete test

Delete this skill and "connect my card to the expenses app" meets a team that does not know the app exists, where its code is, or that its importers must keep a contract.
