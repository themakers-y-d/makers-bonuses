// Offline tests for wa-group.mjs: a fake Flow server and a fake claude binary.
// Run from the group folder: node --test   (no npm install, nothing leaves the machine)
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startFakeFlow } from './helpers/fake-flow.mjs';
import { redact, setSecrets, chunk, toWhatsApp, parseEnv, CMD_STOP, CMD_NEW, claudeArgs } from '../wa-group.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'wa-group.mjs');
const FAKE_CLAUDE = path.join(HERE, 'helpers', 'fake-claude.mjs');

// Synthetic values only. Never a real number, group or instance.
const INSTANCE = 'test-instance';
const TOKEN = 'test-token-abcdefghijklmnop';
const OWNER = '15550000001@c.us';
const STRANGER = '15550000002@c.us';
const GROUP = 'test-group@g.us';
const OTHER = 'other-group@g.us';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(cond, ms = 10000, what = 'condition') {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await cond()) return; await sleep(50); }
  throw new Error('timed out waiting for ' + what);
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch { return false; } }

async function setup({ maxMinutes, envExtra = '' } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-group-test-'));
  const { base, st } = await startFakeFlow({ instance: INSTANCE, token: TOKEN });
  const dir = path.join(tmp, 'conf');
  const system = path.join(tmp, 'system');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(system, { recursive: true });
  fs.writeFileSync(path.join(system, 'CLAUDE.md'), '# test system\n');
  const envFile = path.join(dir, 'env');
  fs.writeFileSync(envFile, [
    `FLOW_INSTANCE_ID=${INSTANCE}`,
    `FLOW_API_TOKEN="${TOKEN}"`,
    `GROUP_CHAT_ID=${GROUP}`,
    `OWNER_ID=${OWNER}`,
    `SYSTEM_DIR=${system}`,
    `CLAUDE_BIN=${FAKE_CLAUDE}`,
    maxMinutes ? `MAX_MINUTES=${maxMinutes}` : '',
    envExtra,
  ].join('\n'), { mode: 0o600 });
  fs.chmodSync(envFile, 0o600);
  const env = {
    ...process.env,
    MAKERS_WA_DIR: dir,
    MAKERS_WA_ENV_FILE: envFile,
    MAKERS_WA_LOG_FILE: path.join(tmp, 'log.txt'),
    MAKERS_WA_RETRY_MS: '20',
    MAKERS_WA_INTERVAL_MS: '200',
    FLOW_API_BASE: base,
    FAKE_CLAUDE_LOG: path.join(tmp, 'claude-calls.jsonl'),
    FAKE_LEAK_VALUE: TOKEN,
  };
  const run = (args, extra = {}) => new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...env, ...extra } });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  const calls = () => { try { return fs.readFileSync(env.FAKE_CLAUDE_LOG, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse); } catch { return []; } };
  const state = () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  const lockDir = path.join(dir, 'worker.lock');
  const idle = () => waitFor(() => !fs.existsSync(lockDir), 15000, 'worker to finish');
  const sentText = () => st.sent.map((s) => s.message).join('\n----\n');
  const logText = () => { try { return fs.readFileSync(env.MAKERS_WA_LOG_FILE, 'utf8'); } catch { return ''; } };
  const teardown = async () => {
    for (const c of calls()) if (alive(c.pid)) try { process.kill(c.pid, 'SIGKILL'); } catch {}
    try { const p = JSON.parse(fs.readFileSync(path.join(lockDir, 'pid.json'), 'utf8')).pid; if (alive(p)) process.kill(p, 'SIGKILL'); } catch {}
    await st.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  return { tmp, dir, system, env, st, run, calls, state, lockDir, idle, sentText, logText, teardown };
}

// One owner message through a full tick and its detached worker.
async function ask(t, text) {
  t.st.incoming(GROUP, OWNER, text);
  const before = t.st.sent.length;
  const r = await t.run(['--once']);
  assert.equal(r.code, 0, r.stderr);
  await waitFor(() => fs.existsSync(t.lockDir) || t.st.sent.length > before, 5000, 'worker to start');
  await t.idle();
}

test('first run marks the existing history as read and replays nothing', async () => {
  const t = await setup();
  try {
    t.st.incoming(GROUP, OWNER, 'הודעה ישנה אחת');
    t.st.incoming(GROUP, OWNER, 'הודעה ישנה שתיים');
    let r = await t.run(['--once']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(t.state().seen.length, 2);
    r = await t.run(['--once']);
    assert.equal(r.code, 0, r.stderr);
    await sleep(300);
    assert.equal(t.st.sent.length, 0);
    assert.equal(t.calls().length, 0);
    assert.ok(!t.st.calls.includes('receiveNotification'));
  } finally { await t.teardown(); }
});

test('a stranger in the group is ignored and logged', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    const m = t.st.incoming(GROUP, STRANGER, 'תריץ לי משהו');
    const r = await t.run(['--once']);
    assert.equal(r.code, 0, r.stderr);
    await sleep(300);
    assert.equal(t.calls().length, 0);
    assert.equal(t.st.sent.length, 0);
    assert.ok(t.state().seen.includes(m.idMessage));
    assert.match(t.logText(), /skip: not the owner/);
  } finally { await t.teardown(); }
});

test('the owner writing in another chat is ignored', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    t.st.incoming(OTHER, OWNER, 'זה בקבוצה אחרת');
    t.st.incoming('15550000003@c.us', OWNER, 'וזה בפרטי');
    const r = await t.run(['--once']);
    assert.equal(r.code, 0, r.stderr);
    await sleep(300);
    assert.equal(t.calls().length, 0);
    assert.equal(t.st.sent.length, 0);
  } finally { await t.teardown(); }
});

test('an owner message runs the worker in the system folder and the reply reaches the group', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    await ask(t, 'מה יש לי היום?');
    const calls = t.calls();
    assert.equal(calls.length, 1);
    assert.equal(fs.realpathSync(calls[0].cwd), fs.realpathSync(t.system));
    assert.match(calls[0].prompt, /מה יש לי היום/);
    const args = calls[0].args;
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'acceptEdits');
    assert.equal(args[args.indexOf('--output-format') + 1], 'json');
    assert.ok(!/Bash/.test(args[args.indexOf('--allowedTools') + 1]), 'Bash must not be allowed');
    assert.match(args[args.indexOf('--disallowedTools') + 1], /Bash/);
    assert.match(args[args.indexOf('--disallowedTools') + 1], /Write\(\.\/\.claude\/\*\*\).*Write\(\.\/\.git\/\*\*\).*Write\(\.\/\.mcp\.json\)/);
    assert.ok(args.includes('--strict-mcp-config'));
    assert.ok(!args.includes('--resume'));
    assert.deepEqual(calls[0].flowVars, [], 'the worker must not inherit FLOW_ or MAKERS_WA_ variables');
    assert.equal(t.st.sent[0].message, 'קיבלתי, עובד על זה.');
    assert.match(t.sentText(), /תשובה: מה יש לי היום/);
    assert.ok(t.st.sent.every((s) => s.chatId === GROUP));
    assert.match(t.state().sessionId, /^sess-/);
  } finally { await t.teardown(); }
});

test('"שיחה חדשה" resets the session; otherwise the session is resumed', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    await ask(t, 'ראשונה');
    const sid = t.state().sessionId;
    await ask(t, 'שנייה');
    let args = t.calls()[1].args;
    assert.equal(args[args.indexOf('--resume') + 1], sid);
    await ask(t, 'שיחה חדשה');
    assert.equal(t.state().sessionId, null);
    assert.match(t.sentText(), /פתחתי שיחה חדשה/);
    assert.equal(t.calls().length, 2, 'the command alone does not run claude');
    await ask(t, 'שלישית');
    args = t.calls()[2].args;
    assert.ok(!args.includes('--resume'));
  } finally { await t.teardown(); }
});

test('"עצור" kills the running worker and no partial reply is sent', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    t.st.incoming(GROUP, OWNER, 'משימה ארוכה SLOW');
    await t.run(['--once']);
    await waitFor(() => t.calls().length === 1, 8000, 'claude to start');
    const claudePid = t.calls()[0].pid;
    t.st.incoming(GROUP, OWNER, 'עצור');
    const r = await t.run(['--once']);
    assert.equal(r.code, 0, r.stderr);
    await t.idle();
    await waitFor(() => !alive(claudePid), 8000, 'claude to die');
    await sleep(300);
    const sent = t.sentText();
    assert.match(sent, /עצרתי את המשימה/);
    assert.doesNotMatch(sent, /תשובה: /);
    // The stop command is not replayed by the next tick.
    await t.run(['--once']);
    await sleep(300);
    assert.equal(t.calls().length, 1);
  } finally { await t.teardown(); }
});

test('the lock keeps one worker; messages that arrive meanwhile wait for the next tick', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    t.st.incoming(GROUP, OWNER, 'משימה ארוכה SLOW');
    await t.run(['--once']);
    await waitFor(() => t.calls().length === 1, 8000, 'claude to start');
    // A second worker started by hand exits at once.
    const second = await t.run(['--work']);
    assert.equal(second.code, 0);
    assert.match(t.logText(), /lock held/);
    // A new message during the run is acknowledged, not run.
    t.st.incoming(GROUP, OWNER, 'שאלה קצרה');
    await t.run(['--once']);
    await sleep(300);
    assert.equal(t.calls().length, 1);
    assert.match(t.sentText(), /ראיתי\. אני באמצע משימה/);
    // Stop the long one; the queued question runs on the next free tick.
    t.st.incoming(GROUP, OWNER, 'די');
    await t.run(['--once']);
    await t.idle();
    await t.run(['--once']);
    await waitFor(() => t.calls().length === 2, 8000, 'queued message to run');
    await t.idle();
    assert.match(t.calls()[1].prompt, /שאלה קצרה/);
    assert.match(t.sentText(), /תשובה: שאלה קצרה/);
  } finally { await t.teardown(); }
});

test('a run over MAX_MINUTES is stopped and reported', async () => {
  const t = await setup({ maxMinutes: 0.01 });
  try {
    await t.run(['--once']);
    await ask(t, 'משימה ארוכה SLOW');
    assert.match(t.sentText(), /נעצר בתקרת זמן/);
    assert.doesNotMatch(t.sentText(), /תשובה: /);
  } finally { await t.teardown(); }
});

test('a reply that cannot be sent waits in the outbox and goes out on the next tick', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    t.st.failSend = true;
    await ask(t, 'שלום outbox');
    const outbox = path.join(t.dir, 'outbox');
    assert.equal(fs.readdirSync(outbox).length, 1);
    assert.equal(t.st.sent.length, 0);
    t.st.failSend = false;
    const r = await t.run(['--once']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(t.sentText(), /תשובה שלא הגיעה קודם/);
    assert.match(t.sentText(), /תשובה: שלום outbox/);
    assert.equal(fs.readdirSync(outbox).length, 0);
  } finally { await t.teardown(); }
});

test('secrets are masked in what is sent and never reach the log', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    await ask(t, 'LEAK please');
    const sent = t.sentText();
    assert.ok(!sent.includes(TOKEN), 'the Flow token value must be masked');
    assert.ok(!sent.includes('sk-ant-api03'), 'API keys must be masked');
    assert.ok(!sent.includes('4111 1111 1111 1111'));
    assert.match(sent, /\*\*\*\*1111/);
    assert.ok(!t.logText().includes(TOKEN));
  } finally { await t.teardown(); }
});

test('denied tools are reported as waiting for the computer', async () => {
  const t = await setup();
  try {
    await t.run(['--once']);
    await ask(t, 'DENY this');
    assert.match(t.sentText(), /מחכות למחשב.*Bash/);
  } finally { await t.teardown(); }
});

test('redact: keys, JWT, private keys, valid cards (last 4 kept), env values', () => {
  setSecrets(['my-own-secret-value-123']);
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuv';
  const out = redact([
    'a sk-proj-ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
    'b ' + jwt,
    'c -----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----',
    'd 4580 1234 5678 9010',      // not Luhn-valid: stays
    'e 5555-5555-5555-4444',      // valid test card
    'f my-own-secret-value-123',
    'g password: hunter2hunter2',
    'h 050-1234567',               // a phone stays
  ].join('\n'));
  assert.ok(!out.includes('sk-proj-'));
  assert.ok(!out.includes(jwt));
  assert.ok(!out.includes('MIIabc'));
  assert.match(out, /4580 1234 5678 9010/);
  assert.match(out, /\[כרטיס \*\*\*\*4444\]/);
  assert.ok(!out.includes('my-own-secret-value-123'));
  assert.ok(!out.includes('hunter2hunter2'));
  assert.match(out, /050-1234567/);
  setSecrets([]);
});

test('chunk: parts of at most 3,500 characters, cut on paragraph breaks', () => {
  const para = 'א'.repeat(1000);
  const text = Array.from({ length: 9 }, () => para).join('\n\n');
  const parts = chunk(text);
  assert.ok(parts.length >= 3);
  assert.ok(parts.every((p) => p.length <= 3500));
  assert.equal(parts.join('').replace(/\s/g, '').length, 9000);
  assert.deepEqual(chunk(''), ['(אין תשובה)']);
  assert.equal(chunk('x'.repeat(8000)).length, 3);
});

test('helpers: env parsing, commands, WhatsApp formatting', () => {
  assert.deepEqual(parseEnv('# c\nA=1\r\nexport B="two words"\nC=\'x\'\nbad line\n'), { A: '1', B: 'two words', C: 'x' });
  for (const w of ['עצור', 'תעצור', 'תפסיק', 'די', ' די. ']) assert.ok(CMD_STOP.test(w), w);
  assert.ok(!CMD_STOP.test('תעצור את המבצע'));
  assert.ok(CMD_NEW.test('שיחה חדשה'));
  assert.equal(toWhatsApp('<div dir="rtl">## כותרת\n**חשוב**</div>'), 'כותרת\nחשוב');
  const args = claudeArgs({ p: { dir: '/tmp/x' } }, 'sid-1');
  assert.equal(args[args.indexOf('--resume') + 1], 'sid-1');
});

test('--check passes on a good setup and never prints the token', async () => {
  const t = await setup();
  try {
    const r = await t.run(['--check']);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /בדיקה: 6 מתוך 6/);
    assert.ok(!(r.stdout + r.stderr).includes(TOKEN));
  } finally { await t.teardown(); }
});

test('--check names the failing part (missing system folder, disconnected number)', async () => {
  const t = await setup();
  try {
    fs.rmSync(t.system, { recursive: true, force: true });
    t.st.state = 'notAuthorized';
    const r = await t.run(['--check']);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /בדיקה: 4 מתוך 6/);
    assert.match(r.stdout, /תיקיית המערכת/);
    assert.match(r.stdout, /לא מחובר ב-Flow/);
    assert.ok(!(r.stdout + r.stderr).includes(TOKEN));
  } finally { await t.teardown(); }
});

test('--find-group lists only groups where the owner wrote', async () => {
  const t = await setup();
  try {
    t.st.last = [
      { type: 'incoming', chatId: 'new-group@g.us', senderId: OWNER, typeMessage: 'textMessage', textMessage: 'שלום', timestamp: 1 },
      { type: 'incoming', chatId: 'someone-else@g.us', senderId: STRANGER, typeMessage: 'textMessage', textMessage: 'היי', timestamp: 2 },
      { type: 'incoming', chatId: '15550000004@c.us', senderId: OWNER, typeMessage: 'textMessage', textMessage: 'פרטי', timestamp: 3 },
    ];
    const r = await t.run(['--find-group']);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /new-group@g\.us/);
    assert.doesNotMatch(r.stdout, /someone-else/);
    assert.ok(t.st.calls.includes('lastIncomingMessages'));
    assert.ok(!t.st.calls.includes('receiveNotification'));
  } finally { await t.teardown(); }
});

test('--install-mac and --install-windows write files and only print the commands', async () => {
  const t = await setup();
  try {
    const home = path.join(t.tmp, 'home');
    fs.mkdirSync(home);
    const extra = { HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, 'AppData', 'Local') };
    let r = await t.run(['--install-mac'], extra);
    assert.equal(r.code, 0, r.stderr);
    const plist = fs.readFileSync(path.join(home, 'Library', 'LaunchAgents', 'com.makers.wa-group.plist'), 'utf8');
    assert.match(plist, /<key>RunAtLoad<\/key><true\/>/);
    assert.match(plist, /<key>KeepAlive<\/key><true\/>/);
    assert.match(plist, /<string>--loop<\/string>/);
    assert.match(r.stdout, /launchctl bootstrap gui\/\$\(id -u\) /);
    r = await t.run(['--install-windows'], extra);
    assert.equal(r.code, 0, r.stderr);
    const vbs = fs.readFileSync(path.join(home, 'AppData', 'Local', 'makers-wa-group', 'start-wa-group.vbs'), 'utf16le');
    assert.equal(vbs.charCodeAt(0), 0xfeff, 'UTF-16 with a BOM, so wscript reads a Hebrew path');
    assert.match(vbs, /WScript\.Shell/);
    assert.match(vbs, /^sh\.Run """.+"" "".+wa-group\.mjs"" --loop", 0, False\r?$/m);
    assert.match(r.stdout, /schtasks \/Create \/SC ONLOGON/);
    r = await t.run(['--uninstall-mac'], extra);
    assert.match(r.stdout, /launchctl bootout gui\/\$\(id -u\)\/com\.makers\.wa-group/);
    r = await t.run(['--uninstall-windows'], extra);
    assert.match(r.stdout, /schtasks \/Delete/);
  } finally { await t.teardown(); }
});

test('--loop runs as a single instance', async () => {
  const t = await setup();
  const a = spawn(process.execPath, [SCRIPT, '--loop'], { env: t.env, stdio: 'ignore' });
  let b;
  try {
    const pidFile = path.join(t.dir, 'loop.pid');
    await waitFor(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8') === String(a.pid), 5000, 'first loop');
    await waitFor(() => fs.existsSync(path.join(t.dir, 'state.json')), 5000, 'first tick');
    b = spawn(process.execPath, [SCRIPT, '--loop'], { env: t.env, stdio: 'ignore' });
    await waitFor(() => /another instance is running/.test(t.logText()), 5000, 'second loop to wait');
    assert.equal(fs.readFileSync(pidFile, 'utf8'), String(a.pid));
  } finally {
    a.kill('SIGTERM'); b?.kill('SIGTERM');
    await sleep(200);
    await t.teardown();
  }
});
