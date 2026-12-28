# The training app

One owner's private workout app: Next.js on their Vercel, data in their Supabase. The owner speaks Hebrew and is usually not a developer. The UI is Hebrew, code and comments are English.

## Changing the program

The whole program is one file, `plan/plan.json`. The contract is `docs/PLAN-CONTRACT.md`, ready workouts are in `plan/library.json`. Nothing about a workout lives in the code, so to change a workout never touch `src/`.

1. Edit `plan/plan.json`.
2. `node scripts/plan-check.mjs --profile <the owner's profile.json>` must pass. The profile holds health answers and lives outside this folder.
3. Look at it: `npx next dev -H localhost`, then `/preview`. It shows the real plan with made up history, without any account, and saves nothing.
4. Commit. Deploy only if `.vercel/project.json` exists here: `test -f .vercel/project.json && npx vercel deploy --prod --yes`. No such file means the phone part of the installation was never done, so never deploy: without a link Vercel picks a project by the folder's name, `app`, and that can be another live site of the owner.
5. The new plan enters the database by itself, the first time the owner opens the app after the deploy.

Never edit or reuse a `key` (workout or exercise) that was already logged on: the key is what ties the history to the plan. Renaming a `name` is fine. Another movement is a new key. What leaves the file is archived and stays in the history.

`weight_kg` in the file wins over the weight the owner earned in the app only when you change it. Before you do, ask for the report: History, "העתק סיכום לתמיר". It has the weights of today, with their keys.

## Changing the app

- Checks, all of them, before every commit: `npm test`, `npx tsc --noEmit`, `npx eslint src`, `npx next build`.
- `src/lib` is pure logic, used by the server, the screens and the tests. `plan-sync.ts` decides what a new plan changes, `week-plan.ts` is the weekly proposal, `coach.ts` is what the log says about the next set.
- Imports between files of `src/lib` that the tests run are relative and end in `.ts`, because node runs them as they are.
- `supabase/undo.sql` takes everything of this app out of the database, for good. Run it only when the owner asks to delete their workouts, after they say so in words.
- A change to the database is a new numbered file in `supabase/migrations`, safe to run twice, every object named `training_*`, with RLS on and forced. The owner runs it in the Supabase SQL editor.

## Never

- Never a service key (`service_role`, `sb_secret_`), in no file and no setting. The owner's session and RLS do everything.
- Never remove `requireOwner()` from a server action, or make `ALLOWED_EMAIL` optional.
- Never delete or rewrite rows of the log to fit a new plan.
- Never commit `.env.local`, and never copy the owner's `profile.json` into this folder.
