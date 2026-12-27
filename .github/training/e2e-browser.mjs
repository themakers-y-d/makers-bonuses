// The owner's own hands in step 9 of training/INSTALL-makers.md, in a real Chromium on a phone-sized screen with no
// sound, against the built app and the local Supabase stack. Called by e2e.sh. Every label is the app's own text; if
// the app renames one, this fails on purpose.
import { createRequire } from "node:module";
import { existsSync, readFileSync } from "node:fs";

const { PW_DIR, APP_URL: APP, SB_HOST, EMAIL, PASSWORD, PLAN, STATE, PHASE } = process.env;
const { chromium } = createRequire(PW_DIR + "/")("playwright");
const plan = JSON.parse(readFileSync(PLAN, "utf8"));
const NOT_IN = /עוד לא נכנסה|אין חיבור|יש טעות בקובץ/;
const pass = (s) => console.log(`E2E-PASS ${s}`);

const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${SB_HOST} 127.0.0.1`, "--mute-audio"] });
const phone = () => browser.newContext({
  ignoreHTTPSErrors: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  ...(PHASE !== "other" && existsSync(STATE) ? { storageState: STATE } : {}),
});
let ctx = await phone();
let page;
const open = async (path = "/") => {
  page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`page error: ${e.message}`));
  await page.goto(APP + path);
  await page.waitForLoadState("networkidle");
};
const login = async () => {
  await page.locator("#email").fill(EMAIL);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "להיכנס", exact: true }).click();
};
const first = plan.days[0];
const blockWith = first.blocks.find((b) => b.exercises.length > 1) ?? first.blocks[0];
const names = blockWith.exercises.map((k) => first.exercises.find((e) => e.key === k).name);
const program = async (what) => {
  await page.locator(".bd-hero h1").first().waitFor({ timeout: 20000 });
  const text = await page.locator("body").innerText();
  if (NOT_IN.test(text)) throw new Error(`${what}: the screen says "${text.match(NOT_IN)[0]}"`);
  const title = (await page.locator(".bd-hero h1").first().innerText()).replace(/\s+/g, " ").trim();
  if (!title.includes(first.name.split(",")[0])) throw new Error(`${what}: the title is "${title}", not "${first.name}"`);
  return title;
};
const room = async () => {
  const line = page.locator(".sc-list button, .bd button").filter({ hasText: blockWith.title }).first();
  const mark = page.getByRole("button", { name: /, לסמן סט \d+$|, כל הסטים סומנו$/ });
  for (let i = 0; i < 6 && (await mark.count()) === 0; i += 1) {
    await line.click();
    await page.waitForTimeout(700);
  }
};
const bell = (name, set) => page.getByRole("button", { name: `${name}, לסמן סט ${set}`, exact: true });

let step = PHASE;
try {
  if (PHASE === "first") {
    step = "step 9: the owner logs in with an email and a password, and the program is there on the very first open";
    await open("/login");
    await login();
    await page.waitForURL(`${APP}/`, { timeout: 30000 });
    await program("first open");
    pass(step);

    step = `step 9: a set is marked, and another one of the next exercise right after it (${names.join(", ")})`;
    await room();
    await bell(names[0], 1).click();
    await bell(names[1], 1).click({ delay: 0 });
    await bell(names[0], 2).waitFor({ timeout: 10000 });
    await bell(names[1], 2).waitFor({ timeout: 10000 });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1500);
    pass(step);
    await ctx.storageState({ path: STATE });

    step = "step 9: the app is closed and opened again: still logged in, and the set is still marked";
    // Without what the phone itself remembers: only the login goes over, so the mark can only come from the database.
    const cookies = await ctx.cookies();
    await ctx.close();
    ctx = await browser.newContext({ ignoreHTTPSErrors: true, locale: "he-IL", timezoneId: "Asia/Jerusalem", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await ctx.addCookies(cookies);
    await open();
    await program("second open");
    await room();
    await bell(names[0], 2).waitFor({ timeout: 10000 });
    await bell(names[1], 2).waitFor({ timeout: 10000 });
    pass(step);

    step = "the history screen opens, and the summary for Tamir is there";
    await open("/history");
    await page.getByRole("button", { name: /העתק סיכום לתמיר/ }).waitFor({ timeout: 20000 });
    if (NOT_IN.test(await page.locator("body").innerText())) throw new Error("the history screen shows an error");
    pass(step);
    await ctx.storageState({ path: STATE });
  }
  if (PHASE === "second") {
    step = "a changed program is on the screen on the first open after the deploy, with the marked sets";
    await open();
    const title = await program("first open after a change");
    if (!title.includes("חדש")) throw new Error(`the old program is still shown: "${title}"`);
    await room();
    await bell(names[0], 2).waitFor({ timeout: 10000 });
    await bell(names[1], 2).waitFor({ timeout: 10000 });
    pass(step);
  }
  if (PHASE === "other") {
    step = "another user of the project logs in and is sent out, with nothing of the program on the screen";
    await open("/login");
    await login();
    await page.waitForTimeout(6000);
    const text = await page.locator("body").innerText();
    if (!page.url().includes("/login") || text.includes(first.name)) throw new Error(`got to ${page.url()}`);
    pass(step);
  }
  console.log("E2E-DONE");
} catch (e) {
  console.log(`E2E-FAIL ${step}: ${e.message.split("\n").slice(0, 3).join(" ")}`);
  if (page) console.log((await page.locator("body").innerText().catch(() => "")).slice(0, 700));
  process.exitCode = 1;
} finally {
  await browser.close();
}
