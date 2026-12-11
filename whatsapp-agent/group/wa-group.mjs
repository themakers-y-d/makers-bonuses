#!/usr/bin/env node
// wa-group.mjs: talk to your MAKERS system from a private WhatsApp group.
//
// The business WhatsApp number is connected to Flow (flowapi.pro, Green-API compatible).
// The owner makes a group from their personal phone with that number in it. This script
// runs on the owner's computer, reads the group once a minute (getChatHistory, read only),
// takes new messages written by the owner's personal number, runs Claude Code headless
// inside the MAKERS folder and sends the answer back to the group (sendMessage).
//
// It never calls receiveNotification: the webhook queue of the Flow number belongs to the
// sales bot, and reading it here would steal its notifications.
//
// Node 18+, zero dependencies. See README.md for the env keys, modes and undo.
//
//   node wa-group.mjs --check              validate setup, one Hebrew summary line
//   node wa-group.mjs --find-group         list group chat ids the owner wrote in (15 min)
//   node wa-group.mjs --once               one tick
//   node wa-group.mjs --loop               tick every 60 s, single instance (for schedulers)
//   node wa-group.mjs --install-mac        write the LaunchAgent plist, print the line to load it
//   node wa-group.mjs --install-windows    write the hidden launcher, print the schtasks line
//   node wa-group.mjs --uninstall-mac | --uninstall-windows   print the undo lines

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';
const LABEL = 'com.makers.wa-group';
const WIN_TASK = 'MAKERS WA Group';

const CHUNK = 3500;
const MAX_PARTS = 8;
const HISTORY_COUNT = 40;
const TICK_MS = Number(process.env.MAKERS_WA_INTERVAL_MS || 60000); // override only for tests
const RETRY_MS = Number(process.env.MAKERS_WA_RETRY_MS || 3000);    // override only for tests

// ---------- paths ----------
// MAKERS_WA_DIR / MAKERS_WA_ENV_FILE / MAKERS_WA_LOG_FILE exist for offline tests.
function paths() {
  const home = os.homedir();
  const dir = process.env.MAKERS_WA_DIR || path.join(home, '.config', 'makers-wa-group');
  let logFile = process.env.MAKERS_WA_LOG_FILE;
  if (!logFile) {
    if (IS_MAC) logFile = path.join(home, 'Library', 'Logs', 'makers-wa-group.log');
    else if (IS_WIN) logFile = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'makers-wa-group', 'log.txt');
    else logFile = path.join(home, '.local', 'state', 'makers-wa-group', 'log.txt');
  }
  return {
    dir,
    envFile: process.env.MAKERS_WA_ENV_FILE || path.join(dir, 'env'),
    state: path.join(dir, 'state.json'),
    control: path.join(dir, 'control.json'),   // ids handled by a tick while a worker ran
    health: path.join(dir, 'health.json'),     // last tick result, read by --check
    outbox: path.join(dir, 'outbox'),          // replies that could not be sent yet
    replies: path.join(dir, 'replies'),        // full text of replies too long for WhatsApp
    workerLock: path.join(dir, 'worker.lock'), // a directory: mkdir is atomic on every OS
    loopLock: path.join(dir, 'loop.pid'),
    logFile,
  };
}

// ---------- config ----------
export function parseEnv(text) {
  const out = {};
  for (let line of String(text).split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const i = line.indexOf('=');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[k] = v;
  }
  return out;
}

const KEYS = ['FLOW_INSTANCE_ID', 'FLOW_API_TOKEN', 'GROUP_CHAT_ID', 'OWNER_ID', 'SYSTEM_DIR', 'CLAUDE_BIN'];

// The env file is the source of truth for its keys. Values are kept in this object only,
// never copied into process.env, so the Claude worker never inherits the Flow token.
function loadConfig() {
  const p = paths();
  let file = {};
  let fileError = null;
  try { file = parseEnv(fs.readFileSync(p.envFile, 'utf8')); } catch (e) { fileError = e.code || e.message; }
  const get = (k) => (file[k] ?? process.env[k] ?? '').trim();
  return {
    p,
    fileError,
    file,
    base: (get('FLOW_API_BASE') || 'https://flowapi.pro').replace(/\/$/, ''),
    instance: get('FLOW_INSTANCE_ID'),
    token: get('FLOW_API_TOKEN'),
    group: get('GROUP_CHAT_ID'),
    owner: get('OWNER_ID'),
    systemDir: get('SYSTEM_DIR'),
    claudeBin: get('CLAUDE_BIN'),
    maxMinutes: Number(get('MAX_MINUTES') || 30) || 30,
  };
}

function configProblems(c, keys = KEYS) {
  const bad = [];
  const map = { FLOW_INSTANCE_ID: c.instance, FLOW_API_TOKEN: c.token, GROUP_CHAT_ID: c.group, OWNER_ID: c.owner, SYSTEM_DIR: c.systemDir, CLAUDE_BIN: c.claudeBin };
  for (const k of keys) if (!map[k]) bad.push(`חסר ${k}`);
  if (keys.includes('GROUP_CHAT_ID') && c.group && !c.group.endsWith('@g.us')) bad.push('GROUP_CHAT_ID צריך להסתיים ב-@g.us');
  if (keys.includes('OWNER_ID') && c.owner && !/^\d{9,15}@c\.us$/.test(c.owner)) bad.push('OWNER_ID צריך להיות בצורה 972XXXXXXXXX@c.us');
  if (keys.includes('SYSTEM_DIR') && c.systemDir) {
    if (!path.isAbsolute(c.systemDir)) bad.push('SYSTEM_DIR צריך להיות נתיב מלא');
    const sys = path.resolve(c.systemDir);
    if (sys === path.resolve(os.homedir()) || sys === path.parse(sys).root) bad.push('SYSTEM_DIR לא יכול להיות תיקיית הבית או שורש הדיסק');
    if (path.resolve(c.p.dir).startsWith(sys + path.sep)) bad.push('תיקיית ההגדרות לא יכולה להיות בתוך SYSTEM_DIR');
  }
  if (keys.includes('CLAUDE_BIN') && c.claudeBin && !path.isAbsolute(c.claudeBin)) bad.push('CLAUDE_BIN צריך להיות נתיב מלא');
  return bad;
}

// ---------- small utils ----------
let LOG_FILE = null;
let SECRETS = [];
function log(...a) {
  const line = redact(new Date().toISOString() + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  try {
    if (LOG_FILE) { fs.mkdirSync(path.dirname(LOG_FILE), { recursive: true }); fs.appendFileSync(LOG_FILE, line + '\n'); }
  } catch {}
  if (process.stdout.isTTY) console.log(line);
}
function readJson(file, dflt) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return dflt; } }
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, file); // atomic: a crash never leaves half a state file
}
function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hhmm = (iso) => new Date(iso || Date.now()).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });

// ---------- masking: every outgoing text and every log line ----------
// Replies are stored on Flow's servers, so secrets are masked before sending, whatever
// the session wrote. Phones and emails are not masked: the owner may ask for one by name.
function luhn(d) {
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}
export function setSecrets(values) {
  SECRETS = [...new Set(values.filter((v) => v && v.length >= 8))].sort((a, b) => b.length - a.length);
}
function secretValuesFrom(c) {
  const vals = [c.token];
  for (const src of [c.file, process.env]) {
    for (const [k, v] of Object.entries(src || {})) {
      if (/TOKEN|SECRET|KEY|PASSWORD/i.test(k) && v && v.length >= 12 && !v.includes('/') && !v.includes('\\')) vals.push(v);
    }
  }
  return vals;
}
export function redact(text) {
  let t = String(text ?? '');
  for (const v of SECRETS) t = t.split(v).join('[הוסתר]');
  t = t.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[מפתח פרטי הוסתר]');
  t = t.replace(/\b(sk-(?:ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g, '[מפתח הוסתר]');
  t = t.replace(/\b((?:password|passwd|token|secret|api[_-]?key)\s*[:=]\s*)\S{6,}/gi, '$1[הוסתר]');
  t = t.replace(/((?:סיסמה|סיסמא|טוקן)\s*[:=]\s*)\S{6,}/g, '$1[הוסתר]');
  t = t.replace(/\b(?:\d[ -]?){12,18}\d\b/g, (m) => {
    const d = m.replace(/\D/g, '');
    return d.length >= 13 && d.length <= 19 && luhn(d) ? '[כרטיס ****' + d.slice(-4) + ']' : m;
  });
  return t;
}

export function chunk(text, size = CHUNK) {
  const out = [];
  let rest = String(text || '').trim() || '(אין תשובה)';
  while (rest.length > size) {
    let cut = rest.lastIndexOf('\n\n', size);
    if (cut < size * 0.5) cut = rest.lastIndexOf('\n', size);
    if (cut < size * 0.3) cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.3) cut = size;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  out.push(rest);
  return out;
}

// Desktop habits that render as raw characters in WhatsApp.
export function toWhatsApp(text) {
  return String(text || '')
    .replace(/<div[^>]*>/gi, '').replace(/<\/div>/gi, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- Flow API (Green-API compatible) ----------
// The token is part of the URL, so errors carry the method name only, never the URL.
async function flow(c, method, body, { get = false, query = '' } = {}) {
  const url = `${c.base}/waInstance${c.instance}/${method}/${c.token}${query}`;
  let res;
  try {
    res = await fetch(url, get ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  } catch (e) {
    throw new Error(`flow ${method}: network error (${e.cause?.code || e.name})`);
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`flow ${method} ${res.status}: ${redact(text.slice(0, 200))}`);
  try { return JSON.parse(text); } catch { return text; }
}

// ---------- sending ----------
// Parts are numbered and sent in order a second apart (the number is shared with the sales
// bot, so no bursts); each part is retried before it waits in the outbox for the next tick.
async function send(c, message, { queue = true } = {}) {
  message = redact(message);
  const parts = chunk(message);
  let list = parts;
  if (parts.length > MAX_PARTS) {
    const file = saveText(c.p.replies, message);
    list = [...parts.slice(0, MAX_PARTS - 1), `התשובה ארוכה מדי לוואטסאפ. ההמשך המלא שמור במחשב:\n${file}`];
  }
  for (let i = 0; i < list.length; i++) {
    const body = list.length > 1 ? `(${i + 1}/${list.length})\n${list[i]}` : list[i];
    for (let attempt = 1; ; attempt++) {
      try { await flow(c, 'sendMessage', { chatId: c.group, message: body }); break; } catch (e) {
        if (attempt >= 3) {
          if (queue) saveText(c.p.outbox, list.slice(i).join('\n\n'));
          throw new Error('send failed' + (queue ? ', queued in outbox' : '') + ': ' + e.message);
        }
        await sleep(RETRY_MS * attempt);
      }
    }
    if (i < list.length - 1) await sleep(Math.min(1000, RETRY_MS));
  }
}

function saveText(dir, text) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, new Date().toISOString().replace(/[:.]/g, '-') + '-' + process.pid + '.txt');
  fs.writeFileSync(file, text, { mode: 0o600 });
  return file;
}

// Oldest first; stops at the first failure so the order is kept.
async function flushOutbox(c) {
  let files = [];
  try { files = fs.readdirSync(c.p.outbox).filter((f) => f.endsWith('.txt')).sort(); } catch { return; }
  for (const f of files) {
    const file = path.join(c.p.outbox, f);
    const text = fs.readFileSync(file, 'utf8');
    try { await send(c, 'תשובה שלא הגיעה קודם:\n\n' + text, { queue: false }); } catch { log('outbox: still cannot send', f); return; }
    fs.rmSync(file, { force: true });
    log('outbox: delivered', f);
  }
}

// ---------- reading the group ----------
export function textOf(m) {
  return m.textMessage || m.extendedTextMessage?.text || m.extendedTextMessageData?.text || m.caption || '';
}
const isPlainText = (m) => !m.typeMessage || ['textMessage', 'extendedTextMessage', 'quotedMessage'].includes(m.typeMessage);
const fromOwner = (c, m) => m.type === 'incoming' && (m.senderId === c.owner || m.sender === c.owner);

async function newMessages(c, seen) {
  const hist = await flow(c, 'getChatHistory', { chatId: c.group, count: HISTORY_COUNT });
  if (!Array.isArray(hist)) throw new Error('getChatHistory did not return a list');
  const fresh = hist.filter((m) => m.idMessage && !seen.has(m.idMessage));
  for (const m of fresh) {
    if (m.type === 'incoming' && !fromOwner(c, m)) log('skip: not the owner', 'sender=..' + String(m.senderId || m.sender || '?').slice(-4));
  }
  return {
    total: hist.length,
    all: fresh,
    mine: fresh.filter((m) => fromOwner(c, m)).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)),
  };
}

// Only whole-message commands, so "תעצור את המבצע" stays a task.
export const CMD_NEW = /^\s*שיחה חדשה\s*[.!]?\s*$/;
export const CMD_STOP = /^\s*(עצור|תעצור|תפסיק|די|stop)\s*[.!]*\s*$/i;
export const CMD_STATUS = /^\s*(סטטוס|status)\s*[?.!]?\s*$/i;

// ---------- the Claude worker ----------
// Safety default for graduates: edits inside the system folder, reading it, web search and
// fetch. No Bash, no MCP servers. A headless run cannot ask for approval, so anything else
// is denied and the reply says it waits for the computer. See README "Widening the default".
const ALLOWED_TOOLS = 'Read(./**),Edit(./**),Write(./**),WebSearch,WebFetch';
// The settings folder (it holds the Flow token) is denied by name as well, wherever it lives.
function disallowedTools(c) {
  // Writes to the files that steer Claude Code itself (settings, hooks, MCP servers, git hooks) are denied:
  // a fetched page that injects instructions must not be able to plant a command that runs later.
  const rules = ['Bash', 'NotebookEdit', 'Read(~/.config/makers-wa-group/**)',
    'Edit(./.claude/**)', 'Write(./.claude/**)', 'Edit(./.git/**)', 'Write(./.git/**)', 'Edit(./.mcp.json)', 'Write(./.mcp.json)',
    'Edit(./CLAUDE.md)', 'Write(./CLAUDE.md)', 'Edit(./**/CLAUDE.md)', 'Write(./**/CLAUDE.md)'];
  if (!IS_WIN) rules.push(`Read(/${path.resolve(c.p.dir)}/**)`); // "//abs/path" = absolute in rule syntax
  return rules.join(',');
}
export const SURFACE = [
  'ההודעה הזאת מגיעה מקבוצת וואטסאפ פרטית של בעל העסק, לא מהצ\'אט במחשב.',
  'ענה בעברית, בטקסט פשוט וקצר: בלי markdown, בלי כותרות, בלי הדגשות ובלי טבלאות. משפט התחתון קודם.',
  'אם משהו דורש כלי או אישור שאין לך כאן, כתוב בשורה אחת שזה מחכה למחשב, ואל תנסה דרך אחרת.',
  'התשובות נשמרות אצל ספק הוואטסאפ. לעולם אל תשלח סיסמאות, מפתחות, טוקנים או רשימות לקוחות מלאות.',
  'כשצריך תוכן ארוך או רגיש, שמור אותו לקובץ בתיקיית המערכת ותן סיכום קצר ואת שם הקובץ.',
].join('\n');

export function claudeArgs(c, sessionId) {
  const args = ['-p', '--output-format', 'json',
    '--permission-mode', 'acceptEdits',
    '--allowedTools', ALLOWED_TOOLS,
    '--disallowedTools', disallowedTools(c),
    '--strict-mcp-config',
    '--append-system-prompt', SURFACE];
  if (sessionId) args.push('--resume', sessionId);
  return args;
}

// The worker does not need this script's settings, and must never see the Flow token.
function childEnv() {
  const env = { ...process.env, LANG: process.env.LANG || 'en_US.UTF-8' };
  for (const k of Object.keys(env)) if (/^(FLOW_|MAKERS_WA_)/.test(k)) delete env[k];
  return env;
}

// cmd.exe quoting, as cross-spawn does it; only used when a .cmd shim has no readable target.
function winQuote(arg, doubleEscape) {
  const meta = /([()\][%!^"`<>&|;, *?])/g;
  let a = String(arg).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1');
  a = `"${a}"`.replace(meta, '^$1');
  if (doubleEscape) a = a.replace(meta, '^$1');
  return a;
}

// How to start CLAUDE_BIN on this OS. Node scripts run under this node. On Windows an npm
// install gives claude.cmd, which Node can no longer spawn without a shell: read the shim,
// run its .js target with node directly, and fall back to cmd.exe with quoting.
export function resolveSpawn(bin, args) {
  const ext = path.extname(bin).toLowerCase();
  if (['.js', '.mjs', '.cjs'].includes(ext)) return { cmd: process.execPath, args: [bin, ...args], opts: {} };
  if (IS_WIN && (ext === '.cmd' || ext === '.bat')) {
    try {
      const shim = fs.readFileSync(bin, 'utf8');
      const m = shim.match(/%~?dp0%?\\?([^"\r\n%]+?\.(?:c|m)?js)"/i);
      if (m) {
        const target = path.join(path.dirname(bin), m[1].replace(/^\\/, ''));
        if (fs.existsSync(target)) return { cmd: process.execPath, args: [target, ...args], opts: {} };
      }
    } catch {}
    const line = [winQuote(bin, false), ...args.map((a) => winQuote(a, true))].join(' ');
    return { cmd: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], opts: { windowsVerbatimArguments: true } };
  }
  return { cmd: bin, args, opts: {} };
}

// Kill the whole tree: claude and anything it started.
function killTree(pid) {
  if (!pid) return;
  if (IS_WIN) { spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }); return; }
  try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { return; } }
  setTimeout(() => { try { process.kill(-pid, 'SIGKILL'); } catch {} }, 5000).unref();
}

// The prompt goes through stdin, so a message that starts with "-" is never read as a flag.
function runClaude(c, prompt, sessionId, hooks) {
  const s = resolveSpawn(c.claudeBin, claudeArgs(c, sessionId));
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(s.cmd, s.args, { ...s.opts, cwd: c.systemDir, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'], detached: !IS_WIN, windowsHide: true });
    } catch (e) { resolve({ code: null, err: e.message, json: null }); return; }
    let out = '', err = '', timedOut = false;
    child.on('error', (e) => { err += e.message; });
    if (child.pid) hooks.onSpawn(child.pid);
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, c.maxMinutes * 60000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal, timedOut, json: parseResult(out), err: err.trim().slice(-400) });
    });
  });
}

export function parseResult(out) {
  const s = String(out || '').trim();
  if (!s) return null;
  try { const j = JSON.parse(s); return j && typeof j === 'object' ? j : null; } catch {}
  const lines = s.split('\n').filter((l) => l.trim().startsWith('{')).reverse();
  for (const l of lines) { try { const j = JSON.parse(l); if (j.type === 'result' || 'result' in j) return j; } catch {} }
  return null;
}

// ---------- the worker lock ----------
// Held = the lock dir exists and its owner is alive. A dir with no pid yet is a few
// milliseconds old (between mkdir and the pid write) and counts as held.
function lockInfo(c) { return readJson(path.join(c.p.workerLock, 'pid.json'), {}); }
function lockHeld(c) {
  let st; try { st = fs.statSync(c.p.workerLock); } catch { return false; }
  const pid = Number(lockInfo(c).pid || 0);
  if (pid) return alive(pid);
  return Date.now() - st.mtimeMs < 30000;
}
function takeLock(c) {
  fs.mkdirSync(c.p.dir, { recursive: true });
  try { fs.mkdirSync(c.p.workerLock); } catch {
    if (lockHeld(c)) return false;
    fs.rmSync(c.p.workerLock, { recursive: true, force: true }); // stale: its owner died
    try { fs.mkdirSync(c.p.workerLock); } catch { return false; }
  }
  writeJson(path.join(c.p.workerLock, 'pid.json'), { pid: process.pid, since: new Date().toISOString() });
  return true;
}
const releaseLock = (c) => fs.rmSync(c.p.workerLock, { recursive: true, force: true });

// ---------- health (read by --check) ----------
function systemDirError(c) {
  try { fs.readdirSync(c.systemDir); return null; } catch (e) { return e.code || 'ERROR'; }
}
function writeHealth(c, extra) { try { writeJson(c.p.health, { at: new Date().toISOString(), pid: process.pid, ...extra }); } catch {} }

// ---------- tick ----------
function prepare() {
  const c = loadConfig();
  LOG_FILE = c.p.logFile;
  setSecrets(secretValuesFrom(c));
  return c;
}

export async function tick() {
  const c = prepare();
  if (c.fileError) throw new Error('env file not readable: ' + c.p.envFile + ' (' + c.fileError + ')');
  const bad = configProblems(c);
  if (bad.length) throw new Error('bad config: ' + bad.join('; '));

  let state = readJson(c.p.state, null);

  // First run (or a different group): everything already in the group counts as read.
  if (!state || state.group !== c.group) {
    const hist = await flow(c, 'getChatHistory', { chatId: c.group, count: HISTORY_COUNT });
    if (!Array.isArray(hist)) throw new Error('getChatHistory did not return a list');
    writeJson(c.p.state, { group: c.group, seen: hist.map((m) => m.idMessage).filter(Boolean), sessionId: null, initializedAt: new Date().toISOString() });
    log('initialized: marked', String(hist.length), 'existing messages as read');
    writeHealth(c, { ok: true, note: 'initialized' });
    return;
  }

  // macOS privacy (TCC): a scheduled node without Full Disk Access cannot read ~/Documents,
  // ~/Desktop or iCloud Drive. Say it once in the group; messages wait, nothing is lost.
  const sysErr = systemDirError(c);
  if (sysErr) {
    log('cannot read SYSTEM_DIR', sysErr);
    writeHealth(c, { ok: false, error: 'system_dir_' + sysErr });
    if (!state.blockedNotified) {
      state.blockedNotified = true; writeJson(c.p.state, state);
      const hint = IS_MAC && (sysErr === 'EPERM' || sysErr === 'EACCES')
        ? 'המחשב חוסם את הגישה לתיקיית המערכת. צריך לתת ל-node גישה מלאה לדיסק (Full Disk Access) בהגדרות הפרטיות. ההודעות מחכות.'
        : 'אני לא מצליח לפתוח את תיקיית המערכת במחשב. ההודעות מחכות עד שזה יסודר.';
      try { await send(c, hint, { queue: false }); } catch (e) { log('blocked notice not sent', e.message); }
    }
    return;
  }
  if (state.blockedNotified) { state.blockedNotified = false; writeJson(c.p.state, state); }

  await flushOutbox(c);
  await reportDeadWorker(c);
  if (lockHeld(c)) { await busyTick(c, state); writeHealth(c, { ok: true, busy: true }); return; }

  const control = readJson(c.p.control, { ids: [] });
  const { all, mine } = await newMessages(c, new Set([...state.seen, ...control.ids]));
  writeHealth(c, { ok: true });
  if (!all.length) return;
  // Our own replies and other people's messages are only marked read; no worker for them.
  if (!mine.length) {
    state.seen = [...state.seen, ...all.map((m) => m.idMessage)].slice(-1000);
    writeJson(c.p.state, state);
    return;
  }
  startWorker(c);
}

// A tick that finds a worker running answers only "עצור" and "סטטוס". Anything else waits
// for the next free tick and gets one short "seen" line, so a question is not met with silence.
async function busyTick(c, state) {
  const lock = lockInfo(c);
  const control = readJson(c.p.control, { ids: [] });
  control.acked = control.acked || [];
  const { mine } = await newMessages(c, new Set([...state.seen, ...control.ids]));
  for (const m of mine) {
    const text = textOf(m);
    if (CMD_STOP.test(text)) {
      // The flag is written before the kill: the worker checks it before spawning and before
      // replying, so a stopped run never sends a partial answer.
      if (fs.existsSync(c.p.workerLock)) writeJson(path.join(c.p.workerLock, 'pid.json'), { ...lock, stop: true });
      killTree(Number(lock.child || 0));
      control.ids.push(m.idMessage);
      writeJson(c.p.control, control); // before the send: a failed send must not kill twice
      await sleep(Math.min(2000, RETRY_MS));
      await send(c, 'עצרתי את המשימה שרצה. מה שכבר נכתב לקבצים נשאר.');
      log('stop: killed', String(lock.child || '-'));
    } else if (CMD_STATUS.test(text)) {
      control.ids.push(m.idMessage);
      writeJson(c.p.control, control);
      await send(c, `עובד על משימה מ-${hhmm(lock.since)}. אפשר לכתוב "עצור".`);
    } else if (!control.acked.includes(m.idMessage)) {
      control.acked.push(m.idMessage);
      writeJson(c.p.control, control);
      await send(c, `ראיתי. אני באמצע משימה מ-${hhmm(lock.since)}, ואענה על זה כשהיא תסתיים. אם זה דחוף יותר, כתוב "עצור".`);
    }
  }
  control.ids = control.ids.slice(-500);
  control.acked = control.acked.slice(-500);
  writeJson(c.p.control, control);
}

// A worker that died without cleaning up (computer shut down, crash) leaves its lock with
// a dead pid. Say so once instead of silence after "קיבלתי".
async function reportDeadWorker(c) {
  const lock = readJson(path.join(c.p.workerLock, 'pid.json'), null);
  if (!lock || !lock.pid || alive(Number(lock.pid))) return;
  fs.rmSync(c.p.workerLock, { recursive: true, force: true });
  log('dead worker found', String(lock.pid));
  if (lock.stop) return;
  await send(c, `המשימה שהתחילה ב-${hhmm(lock.since)} נקטעה באמצע, כנראה כי המחשב כבה. מה שכבר נכתב לקבצים נשאר. כתוב "המשך" כדי להמשיך מאותה נקודה.`);
}

// The tick never waits for Claude: the work runs in a detached process, so "עצור" and
// "סטטוס" keep working during a long task.
function startWorker(c) {
  fs.mkdirSync(path.dirname(c.p.logFile), { recursive: true });
  const fd = fs.openSync(c.p.logFile, 'a');
  const child = spawn(process.execPath, [SCRIPT, '--work'], { detached: true, stdio: ['ignore', fd, fd], env: process.env, windowsHide: true });
  child.unref();
  fs.closeSync(fd);
  log('worker started', String(child.pid));
}

export async function work() {
  const c = prepare();
  const state = readJson(c.p.state, null);
  if (!state || configProblems(c).length) return;
  if (!takeLock(c)) { log('worker: lock held, exiting'); return; }

  // Keep a Mac from idle-sleeping while this worker lives (ends with this pid).
  if (IS_MAC && fs.existsSync('/usr/bin/caffeinate')) {
    try { spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { detached: true, stdio: 'ignore' }).unref(); } catch {}
  }

  try {
    const control = readJson(c.p.control, { ids: [] });
    const { all, mine, total } = await newMessages(c, new Set([...state.seen, ...control.ids]));
    if (!all.length) return;
    if (total >= HISTORY_COUNT && all.length >= total) {
      log('gap: all fetched messages are unseen');
      await send(c, `ייתכן שפספסתי הודעות: כל ${total} ההודעות האחרונות חדשות לי. אטפל באלה שראיתי. אם שלחת משהו לפני כן, שלח שוב.`);
    }
    // Mark first, then run (at most once): a crash must not rerun a task that may already
    // have written files.
    state.seen = [...state.seen, ...all.map((m) => m.idMessage)].slice(-1000);
    writeJson(c.p.state, state);

    const parts = [];
    for (const m of mine) {
      const text = textOf(m);
      if (CMD_NEW.test(text)) { state.sessionId = null; writeJson(c.p.state, state); await send(c, 'פתחתי שיחה חדשה.'); continue; }
      if (CMD_STATUS.test(text)) { await send(c, 'פנוי. אין משימה שרצה עכשיו.'); continue; }
      if (CMD_STOP.test(text)) { await send(c, 'אין משימה שרצה עכשיו.'); continue; }
      if (isPlainText(m)) { if (text.trim()) parts.push(text); continue; }
      if (text.trim()) parts.push(text + `\n[צורף קובץ מסוג ${m.typeMessage} שלא נפתח כאן]`);
      else await send(c, 'כרגע אני קורא כאן רק הודעות טקסט. אפשר לכתוב את זה במילים?');
    }
    if (!parts.length) return;

    // The ack never costs the task: if Flow is down, the work still runs and the reply waits.
    try { await send(c, 'קיבלתי, עובד על זה.', { queue: false }); } catch (e) { log('ack not sent', e.message); }

    const lockFile = path.join(c.p.workerLock, 'pid.json');
    const stopped = () => Boolean(readJson(lockFile, {}).stop);
    const hooks = {
      onSpawn: (pid) => {
        writeJson(lockFile, { ...readJson(lockFile, {}), child: pid });
        if (stopped()) killTree(pid); // "עצור" landed between the check below and the spawn
      },
    };
    if (stopped()) { log('stop: before claude started'); return; }

    const prompt = parts.join('\n\n');
    const prior = state.sessionId;
    let r = await runClaude(c, prompt, prior, hooks);
    // A session that no longer exists is not a reason to drop the message.
    if (!stopped() && !r.timedOut && prior && (!r.json || r.json.is_error) && /session|resume|not found|conversation/i.test(r.err + ' ' + (r.json?.result || ''))) {
      log('resume failed, starting a new session');
      state.sessionId = null; writeJson(c.p.state, state);
      r = await runClaude(c, prompt, null, hooks);
    }

    if (stopped()) { log('stop: run killed, reply suppressed'); return; }
    if (r.json?.session_id) { state.sessionId = r.json.session_id; }
    state.lastReplyAt = new Date().toISOString();
    writeJson(c.p.state, state);

    if (r.timedOut) {
      await send(c, `נעצר בתקרת זמן (${c.maxMinutes} דקות) בלי לסיים. מה שנכתב לקבצים נשאר. כתוב "המשך" כדי להמשיך מאותה נקודה.`);
    } else if (!r.json) {
      await send(c, 'המשימה נכשלה לפני שהספקתי לענות.' + (r.err ? ' השגיאה: ' + r.err.slice(-200) : ''));
    } else {
      const denied = [...new Set((r.json.permission_denials || []).map((d) => d.tool_name).filter(Boolean))];
      const note = denied.length ? `\n\nחלק מהפעולות מחכות למחשב, כי מכאן אין להן הרשאה: ${denied.join(', ')}.` : '';
      await send(c, toWhatsApp(String(r.json.result || '')) + note + (r.json.is_error ? '\n\n(הסשן החזיר שגיאה)' : ''));
    }
    log('done', { code: r.code, timedOut: r.timedOut, cost: r.json?.total_cost_usd, turns: r.json?.num_turns });
  } catch (e) {
    log('worker error', e.message);
    if (!/^send failed/.test(e.message)) {
      try { await send(c, 'המשימה נכשלה באמצע: ' + e.message.slice(0, 200) + '\nמה שכבר נכתב לקבצים נשאר. כתוב "המשך" כדי לנסות שוב.'); } catch {}
    }
  } finally {
    releaseLock(c);
  }
}

// ---------- --loop: one instance, a tick every minute ----------
function takeLoopLock(c) {
  fs.mkdirSync(c.p.dir, { recursive: true });
  for (let i = 0; i < 2; i++) {
    try {
      const fd = fs.openSync(c.p.loopLock, 'wx', 0o600);
      fs.writeSync(fd, String(process.pid)); fs.closeSync(fd);
      return true;
    } catch {
      const pid = Number(String(readFileSafe(c.p.loopLock)).trim());
      if (pid && pid !== process.pid && alive(pid)) return false;
      fs.rmSync(c.p.loopLock, { force: true }); // stale
    }
  }
  return false;
}
function readFileSafe(f) { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } }

async function loop() {
  const c = prepare();
  let waitedLogged = false;
  // A second copy does not exit (a scheduler with KeepAlive would restart it in a storm):
  // it waits quietly and takes over if the first one dies.
  while (!takeLoopLock(c)) {
    if (!waitedLogged) { log('loop: another instance is running, waiting'); waitedLogged = true; }
    await sleep(TICK_MS);
  }
  const release = () => { if (String(readFileSafe(c.p.loopLock)).trim() === String(process.pid)) fs.rmSync(c.p.loopLock, { force: true }); };
  process.on('exit', release);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { release(); process.exit(0); });
  log('loop: started', String(process.pid));
  for (;;) {
    try { await tick(); } catch (e) { log('tick error', e.message); writeHealth(prepare(), { ok: false, error: e.message.slice(0, 200) }); }
    await sleep(TICK_MS);
  }
}

// ---------- --check ----------
const PROTECTED = ['Documents', 'Desktop', 'Downloads', path.join('Library', 'Mobile Documents')];
function inProtectedMacFolder(p) {
  if (!IS_MAC || !p) return false;
  const home = os.homedir();
  return PROTECTED.some((d) => path.resolve(p).startsWith(path.join(home, d) + path.sep) || path.resolve(p) === path.join(home, d));
}
const FDA_HINT = 'מחשב מק חוסם תהליך רקע מלקרוא את ~/Documents, ~/Desktop ו-iCloud. הפתרון: System Settings > Privacy & Security > Full Disk Access > + > Cmd+Shift+G > ' + process.execPath;

export async function check() {
  const c = prepare();
  const results = [];
  const part = (ok, fail) => results.push({ ok, fail });
  const notes = [];

  // 1) env file
  if (c.fileError) part(false, `קובץ ההגדרות לא נמצא: ${c.p.envFile}`);
  else if (!IS_WIN && (fs.statSync(c.p.envFile).mode & 0o077)) part(false, `קובץ ההגדרות פתוח לאחרים. להריץ: chmod 600 "${c.p.envFile}"`);
  else part(true);

  // 2) keys
  const bad = configProblems(c);
  part(!bad.length, 'הגדרות: ' + bad.join(', '));

  // 3) system folder readable (from here, and from the scheduler's last tick)
  if (!c.systemDir) part(false, 'חסר SYSTEM_DIR');
  else {
    const err = systemDirError(c);
    const h = readJson(c.p.health, null);
    const bgBlocked = h && /^system_dir_/.test(h.error || '') && Date.now() - Date.parse(h.at) < 3600 * 1000;
    if (err) part(false, `אי אפשר לקרוא את תיקיית המערכת (${err}).` + (IS_MAC && /EPERM|EACCES/.test(err) ? ' ' + FDA_HINT : ''));
    else if (bgBlocked) part(false, 'התהליך שרץ ברקע לא מצליח לקרוא את תיקיית המערכת. ' + (IS_MAC ? FDA_HINT : ''));
    else part(true);
    if (!err && !bgBlocked && inProtectedMacFolder(c.systemDir)) notes.push('שים לב: תיקיית המערכת במקום מוגן. כדי שהרצה ברקע תעבוד צריך Full Disk Access ל-node: ' + process.execPath);
  }

  // 4) claude binary
  if (!c.claudeBin || !fs.existsSync(c.claudeBin)) part(false, `לא נמצא Claude בנתיב CLAUDE_BIN: ${c.claudeBin || '(ריק)'}`);
  else {
    const s = resolveSpawn(c.claudeBin, ['--version']);
    const r = spawnSync(s.cmd, s.args, { ...s.opts, encoding: 'utf8', timeout: 30000, env: childEnv(), windowsHide: true });
    part(r.status === 0, `Claude לא עונה ל---version (${(r.error?.message || r.stderr || '').trim().slice(0, 120)})`);
  }

  // 5) Flow reachable and connected (read only)
  if (!c.instance || !c.token) part(false, 'חסרים FLOW_INSTANCE_ID או FLOW_API_TOKEN');
  else {
    try {
      const st = await flow(c, 'getStateInstance', null, { get: true });
      part(st && st.stateInstance === 'authorized', `המספר לא מחובר ב-Flow (מצב: ${st?.stateInstance || '?'})`);
    } catch (e) { part(false, 'אין חיבור ל-Flow: ' + redact(e.message).slice(0, 160)); }
  }

  // 6) the group is visible (read only)
  if (!c.group || !c.instance || !c.token) part(false, 'חסר GROUP_CHAT_ID');
  else {
    try {
      const h = await flow(c, 'getChatHistory', { chatId: c.group, count: 1 });
      part(Array.isArray(h), 'הקבוצה לא נגישה דרך Flow');
    } catch (e) { part(false, 'הקבוצה לא נגישה דרך Flow: ' + redact(e.message).slice(0, 160)); }
  }

  const ok = results.filter((r) => r.ok).length;
  console.log(`בדיקה: ${ok} מתוך ${results.length}`);
  for (const r of results) if (!r.ok) console.log(redact(r.fail));
  for (const n of notes) console.log(n);
  return ok === results.length;
}

// ---------- --find-group ----------
// UNPROVEN against Flow: lastIncomingMessages is the Green-API journal call (read only,
// does not touch the webhook queue). The owner first writes "שלום" in the new group.
export async function findGroup() {
  const c = prepare();
  const bad = configProblems(c, ['FLOW_INSTANCE_ID', 'FLOW_API_TOKEN', 'OWNER_ID']);
  if (c.fileError || bad.length) { console.log('חסרות הגדרות: ' + (bad.join(', ') || c.fileError)); return false; }
  let msgs;
  try { msgs = await flow(c, 'lastIncomingMessages', null, { get: true, query: '?minutes=15' }); } catch (e) { console.log('אין חיבור ל-Flow: ' + redact(e.message).slice(0, 160)); return false; }
  if (!Array.isArray(msgs)) { console.log('Flow לא החזיר רשימת הודעות'); return false; }
  const groups = new Map();
  const others = new Map();
  for (const m of msgs) {
    if (!String(m.chatId || '').endsWith('@g.us')) continue;
    const target = m.senderId === c.owner || m.sender === c.owner ? groups : others;
    const g = target.get(m.chatId) || { count: 0, last: '', name: m.chatName || '' };
    g.count++; g.last = textOf(m).slice(0, 40);
    target.set(m.chatId, g);
  }
  if (!groups.size) {
    console.log('לא מצאתי קבוצה שבה המספר האישי כתב ב-15 הדקות האחרונות. כתוב "שלום" בקבוצה החדשה ונסה שוב.');
    if (others.size) console.log(`יש ${others.size} קבוצות עם הודעות מאחרים. אם הקבוצה שלך ביניהן, בדוק ש-OWNER_ID נכון.`);
    return false;
  }
  for (const [id, g] of groups) console.log(`${id}  (${g.count} הודעות${g.name ? ', ' + g.name : ''}${g.last ? ', אחרונה: ' + g.last : ''})`);
  return true;
}

// ---------- schedulers: generated here, never hand-written ----------
function stableNode() {
  // Prefer a stable symlink over a versioned Homebrew path that disappears on upgrade.
  for (const p of ['/opt/homebrew/bin/node', '/usr/local/bin/node']) {
    try { if (fs.realpathSync(p) === fs.realpathSync(process.execPath)) return p; } catch {}
  }
  return process.execPath;
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function installMac() {
  const c = loadConfig();
  const home = os.homedir();
  const plist = path.join(home, 'Library', 'LaunchAgents', LABEL + '.plist');
  const node = stableNode();
  const out = path.join(path.dirname(c.p.logFile), 'makers-wa-group.launchd.log');
  const pathEnv = [path.dirname(node), ...(path.isAbsolute(c.claudeBin) ? [path.dirname(c.claudeBin)] : []), path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(SCRIPT)}</string>
    <string>--loop</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${xml([...new Set(pathEnv)].join(':'))}</string>
    <key>LANG</key><string>en_US.UTF-8</string>
  </dict>
  <key>StandardOutPath</key><string>${xml(out)}</string>
  <key>StandardErrorPath</key><string>${xml(out)}</string>
</dict>
</plist>
`;
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(plist, body, { mode: 0o644 });
  console.log('נכתב: ' + plist);
  console.log('להפעלה (לא הורץ):');
  console.log(`launchctl bootstrap gui/$(id -u) "${plist}"`);
  if (inProtectedMacFolder(c.systemDir) || inProtectedMacFolder(SCRIPT)) {
    console.log('לפני ההפעלה: Full Disk Access ל-node, אחרת המק יחסום את הקריאה. הנתיב להוספה: ' + fs.realpathSync(node));
  }
  return plist;
}

export function uninstallMac() {
  const plist = path.join(os.homedir(), 'Library', 'LaunchAgents', LABEL + '.plist');
  console.log('לביטול (לא הורץ):');
  console.log(`launchctl bootout gui/$(id -u)/${LABEL}`);
  console.log(`rm "${plist}"`);
  console.log('משימה שכבר רצה: לכתוב "עצור" בקבוצה, או: pkill -f wa-group.mjs');
}

function winDir() {
  return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'makers-wa-group');
}
export function installWindows() {
  const dir = winDir();
  const vbs = path.join(dir, 'start-wa-group.vbs');
  const q = (s) => '""' + s + '""'; // a quote inside a VBScript string is doubled
  const body = [
    "' Starts the MAKERS WhatsApp group bridge with no window. Generated by wa-group.mjs --install-windows.",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run "${q(process.execPath)} ${q(SCRIPT)} --loop", 0, False`,
    '',
  ].join('\r\n');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(vbs, '\ufeff' + body, 'utf16le'); // wscript reads UTF-16 with a BOM, so a Hebrew user folder survives
  console.log('נכתב: ' + vbs);
  console.log('להפעלה, בחלון Command Prompt (לא הורץ):');
  console.log(`schtasks /Create /SC ONLOGON /TN "${WIN_TASK}" /TR "wscript.exe \\"${vbs}\\"" /F`);
  console.log(`להתחיל עכשיו בלי להתנתק: schtasks /Run /TN "${WIN_TASK}"`);
  return vbs;
}

export function uninstallWindows() {
  const vbs = path.join(winDir(), 'start-wa-group.vbs');
  console.log('לביטול, בחלון Command Prompt (לא הורץ):');
  console.log(`schtasks /Delete /TN "${WIN_TASK}" /F`);
  console.log(`del "${vbs}"`);
  console.log('תהליך שכבר רץ, ב-PowerShell:');
  console.log("Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*wa-group.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }");
}

// ---------- main ----------
async function main(argv) {
  const mode = argv[0] || '--help';
  switch (mode) {
    case '--check': return (await check()) ? 0 : 1;
    case '--find-group': return (await findGroup()) ? 0 : 1;
    case '--once': await tick(); return 0;
    case '--work': await work(); return 0;
    case '--loop': await loop(); return 0;
    case '--install-mac': installMac(); return 0;
    case '--uninstall-mac': uninstallMac(); return 0;
    case '--install-windows': installWindows(); return 0;
    case '--uninstall-windows': uninstallWindows(); return 0;
    default:
      console.log('usage: node wa-group.mjs --check | --find-group | --once | --loop | --install-mac | --install-windows | --uninstall-mac | --uninstall-windows');
      return mode === '--help' ? 0 : 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (e) => {
    log('error', e.message);
    console.error('wa-group error: ' + redact(e.message));
    process.exit(1);
  });
}
