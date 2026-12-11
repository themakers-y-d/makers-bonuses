// The owner's own hands in steps 7 and 8.2 of expenses/INSTALL.md, in a real Chromium on a phone-sized screen,
// against the built app (next start) and the local Supabase stack. Called by .github/expenses/e2e.sh, which counts
// the "E2E-PASS" lines. Every label below is the app's own text (src/app/login, (app)/ExpenseApp.tsx,
// (app)/applepay/ApplePaySetup.tsx, components/TabBar.tsx); if the app renames one, this fails on purpose.
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";

const need = (k) => process.env[k] || (console.log(`E2E-FAIL missing ${k}`), process.exit(1));
const PW_DIR = need("PW_DIR");
const APP = need("APP_URL");
const SB_HOST = need("SB_HOST");
const EMAIL = need("OWNER_EMAIL");
const PASSWORD = need("OWNER_PW");
const LINK_FILE = need("LINK_FILE");
const SHOT = need("FAIL_SHOT");

const { chromium } = createRequire(PW_DIR + "/")("playwright");
const VENDOR = "בדיקת התקנה e2e";
const CATEGORY = "אוכל בחוץ / קפה";
const clean = (s) => s.replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
const pass = (name) => console.log(`E2E-PASS ${name}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`timed out waiting: ${what}`);
}

// The Supabase address is https://<ref>.supabase.co, served on this runner by e2e.sh's TLS stand-in (self-signed).
const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${SB_HOST} 127.0.0.1`] });
const ctx = await browser.newContext({
  ignoreHTTPSErrors: true,
  locale: "he-IL",
  timezoneId: "Asia/Jerusalem",
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: APP });
const page = await ctx.newPage();
page.on("console", (m) => m.type() === "error" && console.log(`browser console: ${m.text()}`));
page.on("pageerror", (e) => console.log(`page error: ${e.message}`));

let step = "start";
try {
  // ── step 7: "תיכנס עם המייל שלך והסיסמה שבחרת" ──
  step = "step 7: the owner logs in with his email and password";
  await page.goto(`${APP}/login`);
  await page.locator("#email").fill(EMAIL);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "התחבר", exact: true }).click();
  await page.waitForURL(`${APP}/`, { timeout: 30000 });
  const add = page.locator('button[aria-label="הוצאה חדשה"]');
  await add.waitFor({ timeout: 20000 });
  pass(step);

  // ── step 7: "תוסיף הוצאת ניסיון של שקל אחד, תראה אותה במסך הבית" ──
  step = "step 7: a ₪1 expense is added and shows on the home screen";
  // A tap before the page is live does nothing, and the owner taps again; so does this, until the sheet opens.
  await page.waitForLoadState("networkidle");
  const sheet = page.locator('[role="dialog"].xp-sheet');
  await until(async () => {
    if (!(await sheet.getAttribute("class")).split(" ").includes("on")) await add.click();
    await sleep(400);
    return (await sheet.getAttribute("aria-hidden")) === "false";
  }, 15000, "the + button to open the new-expense sheet");
  await sheet.locator('.xp-pad button[aria-label="1"]').click();
  await sheet.getByRole("button", { name: "המשך", exact: true }).click();
  await sheet.locator('input[aria-label="על מה ההוצאה"]').fill(VENDOR);
  const cats = sheet.locator('[role="group"][aria-label="סיווג"]');
  if ((await cats.getByRole("button", { name: CATEGORY, exact: true }).count()) === 0) await cats.getByRole("button", { name: /^עוד \d+$/ }).click();
  await cats.getByRole("button", { name: CATEGORY, exact: true }).click();
  await sheet.getByRole("button", { name: "שמור הוצאה", exact: true }).click();
  const row = page.locator("#feed .xp-row").filter({ hasText: VENDOR });
  await row.first().waitFor({ timeout: 20000 });
  const amt = clean(await row.first().locator(".xp-amt").innerText());
  if (amt !== "₪1") throw new Error(`the row shows "${amt}", not ₪1`);
  pass(step);

  step = "step 7: the expense is in the database (still there after a reload)";
  await page.reload();
  await row.first().waitFor({ timeout: 20000 });
  pass(step);

  // ── step 7: "ואז תמחק אותה" ── the app sends the delete after a 10 s undo window
  step = "step 7: the expense is deleted and is gone, also after a reload";
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
  await row.first().locator(".xp-rowmain").click();
  await row.first().getByRole("button", { name: "מחיקה" }).click();
  await until(async () => (await row.count()) === 0, 8000, "the row to leave the home screen");
  await page.waitForTimeout(12000);
  await page.reload();
  await page.locator("#feed").waitFor({ timeout: 20000 });
  await page.waitForTimeout(1000);
  if ((await row.count()) !== 0) throw new Error("the deleted expense came back after a reload");
  pass(step);

  // ── step 8.2: "גוללים למטה ולוחצים על הכפתור 'חבר את Apple Pay'", "צור קישור", "העתק קישור" ──
  step = "step 8.2: the Apple Pay screen makes a personal link, and it copies";
  await page.getByRole("link", { name: /חבר את Apple Pay/ }).click();
  await page.waitForURL(`${APP}/applepay`, { timeout: 20000 });
  await page.getByRole("heading", { name: "שלב 1: הקישור האישי שלך" }).waitFor();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "צור קישור", exact: true }).click();
  const box = page.locator(".ap-url");
  await box.waitFor({ timeout: 20000 });
  const link = clean(await box.innerText());
  if (!new RegExp(`^${APP.replace(/[.]/g, "\\.")}/api/capture/[A-Za-z0-9_-]{32,64}$`).test(link)) {
    throw new Error(`the link on the screen is not ${APP}/api/capture/<a 32-64 character key>`);
  }
  await page.getByRole("button", { name: "העתק קישור", exact: true }).click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  if (clip !== link) throw new Error("the clipboard does not hold the link the screen shows");
  writeFileSync(LINK_FILE, link);
  pass(step);

  // ── step 8.2: "הוא לוחץ 'שלח תשלום בדיקה של ₪1' ... הודעה קטנה שאומרת 'נרשם'" ──
  step = "step 8.2: the ₪1 test payment answers נרשם";
  await page.getByRole("button", { name: "שלח תשלום בדיקה של ₪1", exact: true }).click();
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: /^נרשם\./ });
  await toast.first().waitFor({ timeout: 20000 });
  console.log(`toast: ${clean(await toast.first().innerText())}`);
  pass(step);

  // ── step 8.2: "ובמסך הבית, תחת 'שילמת, נשאר רק לסווג', שורה של 'בדיקת חיבור' בשקל אחד" ──
  step = "step 8.2: a בדיקת חיבור row of ₪1 waits under שילמת, נשאר רק לסווג";
  await page.getByRole("link", { name: "חזרה להוצאות" }).click();
  await page.waitForURL(`${APP}/`, { timeout: 20000 });
  const inbox = page.locator("section.xp-inbox").filter({ has: page.getByRole("heading", { name: "שילמת, נשאר רק לסווג" }) });
  const tap = inbox.locator(".xp-tap").filter({ hasText: "בדיקת חיבור" });
  await tap.first().waitFor({ timeout: 20000 });
  const tapAmt = clean(await tap.first().locator(".xp-amt").innerText());
  if (tapAmt !== "₪1") throw new Error(`the בדיקת חיבור row shows "${tapAmt}", not ₪1`);
  pass(step);

  // ── step 8.2: "על השורה הזאת הוא לוחץ 'לא לרשום'" ──
  step = "step 8.2: לא לרשום takes the test row away";
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
  await tap.first().getByRole("button", { name: "לא לרשום", exact: true }).click();
  await until(async () => (await tap.count()) === 0, 8000, "the בדיקת חיבור row to leave");
  await page.locator("[data-sonner-toast]").filter({ hasText: "בדיקת חיבור לא נרשם" }).first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(1500);
  await page.reload();
  await page.locator("#feed").waitFor({ timeout: 20000 });
  if ((await tap.count()) !== 0) throw new Error("the dismissed test row came back after a reload");
  pass(step);
} catch (e) {
  console.log(`E2E-FAIL ${step}: ${e.message.split("\n")[0]}`);
  await page.screenshot({ path: SHOT, fullPage: true }).catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
