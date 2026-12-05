// ── Where the app's books start ─────────────────────────────────────────────
// Everything before this date stays in the database, but the app does not ask
// the owner to sort or confirm it, and its charts and lists start here.
// Set NEXT_PUBLIC_BOOKS_START=YYYY-MM-DD in the environment (it is read on the
// server and in the browser, so it must be NEXT_PUBLIC). Default: the first of
// the month the app was installed in, which the setup sets once.
const fromEnv = process.env.NEXT_PUBLIC_BOOKS_START;
export const BOOKS_START = fromEnv && /^\d{4}-\d{2}-\d{2}$/.test(fromEnv) ? fromEnv : "2026-12-01";
