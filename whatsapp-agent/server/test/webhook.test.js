import { fileURLToPath } from 'node:url';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  state, reset, call, leadMessage, runTasks, addHistory, incoming, ourReply, phoneReply, logged,
  OWNER, LEAD, STRANGER,
} from './helpers.js';
import webhook, { _setWaitUntil, authorized } from '../api/flow-webhook.js';
import health from '../api/health.js';
import { _setBrainDir, loadBrain } from '../lib/brain.js';
import { toConversation } from '../lib/agent.js';
import { OUR_MARK } from '../lib/flow.js';

_setWaitUntil((p) => state.tasks.push(p));

// The tests run on a fixed copy of the template brain, so they keep passing after the owner writes their own brain.
const FIXTURE_BRAIN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixture-brain');

beforeEach(() => {
  reset();
  _setBrainDir(FIXTURE_BRAIN);
});

const send = (body, opts = {}) => call(webhook, { body, ...opts });
const toLead = () => state.sent.filter((s) => s.chatId === LEAD);
const toOwner = () => state.sent.filter((s) => s.chatId === OWNER);

test('bad or missing token: 401, and no token configured: 500', async () => {
  assert.equal((await send(leadMessage(LEAD, 'היי'), { auth: 'wrong' })).statusCode, 401);
  assert.equal((await send(leadMessage(LEAD, 'היי'), { auth: null })).statusCode, 401);
  delete process.env.FLOW_WEBHOOK_TOKEN;
  assert.equal((await send(leadMessage(LEAD, 'היי'))).statusCode, 500);
  assert.equal(state.tasks.length, 0);
});

test('token accepted raw or as Bearer', () => {
  assert.equal(authorized('hook-secret', 'hook-secret'), true);
  assert.equal(authorized('Bearer hook-secret', 'hook-secret'), true);
  assert.equal(authorized('Bearer other', 'hook-secret'), false);
  assert.equal(authorized('', ''), false);
});

test('a lead message gets one reply, with the brain cached and the invisible mark', async () => {
  const r = await send(leadMessage(LEAD, 'כמה זה עולה?'));
  assert.equal(r.statusCode, 200);
  await runTasks();
  assert.equal(state.claudeCalls.length, 1);
  assert.equal(toLead().length, 1);
  assert.equal(toLead()[0].message, 'תשובה מהסוכן' + OUR_MARK);
  const req = state.claudeCalls[0];
  assert.equal(req.model, 'claude-sonnet-5-5');
  const marked = req.system.filter((b) => b.cache_control);
  assert.equal(marked.length, 1);
  assert.deepEqual(marked[0].cache_control, { type: 'ephemeral', ttl: '1h' });
  assert.ok(marked[0].text.includes('קובץ הידע'), 'the knowledge block carries the cache marker');
  assert.deepEqual(req.messages, [{ role: 'user', content: 'כמה זה עולה?' }]);
  assert.equal(state.claudeHeaders[0]['anthropic-version'], '2026-10-21');
});

test('groups are ignored entirely', async () => {
  const r = await send({ ...leadMessage('120000000000000000@g.us', 'שלום לכולם', { inHistory: false }) });
  assert.equal(r.body.skipped, 'group');
  process.env.ALLOWED_CHAT_IDS = '*';
  const r2 = await send({ typeWebhook: 'outgoingAPIMessageReceived', idMessage: 'G2', senderData: { chatId: '120000000000000000@g.us' }, messageData: {} });
  assert.equal(r2.body.skipped, 'group');
  assert.equal(state.tasks.length, 0);
  assert.equal(state.flowUrls.length, 0);
});

test('the owner\'s personal number is never answered, even with "*"', async () => {
  process.env.ALLOWED_CHAT_IDS = '*,' + OWNER;
  const r = await send(leadMessage(OWNER, 'בדיקה'));
  assert.equal(r.body.skipped, 'owner');
  assert.equal(state.tasks.length, 0);
});

test('nobody is answered until ALLOWED_CHAT_IDS lists them; "*" opens to all; DENY wins', async () => {
  process.env.ALLOWED_CHAT_IDS = '';
  assert.equal((await send(leadMessage(LEAD, 'היי'))).body.skipped, 'not allowed');
  process.env.ALLOWED_CHAT_IDS = LEAD;
  assert.equal((await send(leadMessage(STRANGER, 'היי'))).body.skipped, 'not allowed');
  process.env.ALLOWED_CHAT_IDS = '*';
  process.env.DENY_CHAT_IDS = STRANGER.replace('@c.us', ''); // bare number works too
  assert.equal((await send(leadMessage(STRANGER, 'היי'))).body.skipped, 'not allowed');
  assert.equal((await send(leadMessage(LEAD, 'היי'))).body.ok, true);
  assert.equal(state.tasks.length, 1);
  await runTasks(); // let the started reply finish here, or on Node 22 it lands in the next test's state (12.12)
});

test('BOT_ENABLED other than "true" sends nothing', async () => {
  process.env.BOT_ENABLED = 'yes';
  assert.equal((await send(leadMessage(LEAD, 'היי'))).body.skipped, 'disabled');
  assert.equal(state.tasks.length, 0);
});

test('a burst of messages gets one answer, from the last webhook', async () => {
  process.env.DEBOUNCE_MS = '50'; // the three webhooks land inside the wait
  await send(leadMessage(LEAD, 'היי'));
  await send(leadMessage(LEAD, 'רציתי לשאול'));
  await send(leadMessage(LEAD, 'כמה זה עולה?'));
  await runTasks();
  assert.equal(state.claudeCalls.length, 1);
  assert.equal(toLead().length, 1);
  assert.equal(state.claudeCalls[0].messages.at(-1).content, 'היי\n\nרציתי לשאול\n\nכמה זה עולה?');
  assert.equal(logged('processed').filter((l) => l.result === 'superseded').length, 2);
});

test('a reply from the phone in the last PAUSE_MINUTES keeps the bot quiet', async () => {
  addHistory(LEAD, incoming('שאלה'), 600);
  addHistory(LEAD, phoneReply('אני כאן, עונה לך'), 300); // 5 minutes ago
  await send(leadMessage(LEAD, 'תודה, ועוד שאלה'));
  await runTasks();
  assert.equal(state.claudeCalls.length, 0);
  assert.equal(toLead().length, 0);
  assert.equal(logged('processed')[0].result, 'paused');
});

test('an old phone reply does not pause, and is part of the conversation as our side', async () => {
  addHistory(LEAD, incoming('שאלה'), 7200);
  addHistory(LEAD, phoneReply('תשובה מהטלפון'), 3600); // an hour ago, PAUSE_MINUTES is 30
  await send(leadMessage(LEAD, 'עוד שאלה'));
  await runTasks();
  assert.equal(toLead().length, 1);
  assert.deepEqual(state.claudeCalls[0].messages.map((m) => m.role), ['user', 'assistant', 'user']);
});

test('without sendByApi: our mark means ours, no mark means the phone', async () => {
  addHistory(LEAD, incoming('שאלה'), 300);
  addHistory(LEAD, { type: 'outgoing', textMessage: 'תשובה שלנו' + OUR_MARK }, 200);
  await send(leadMessage(LEAD, 'עוד'));
  await runTasks();
  assert.equal(toLead().length, 1, 'our own reply does not pause');

  reset();
  addHistory(LEAD, incoming('שאלה'), 300);
  addHistory(LEAD, { type: 'outgoing', textMessage: 'מישהו כתב ידנית' }, 200);
  await send(leadMessage(LEAD, 'עוד'));
  await runTasks();
  assert.equal(toLead().length, 0, 'unknown origin = stay quiet');
});

test('per-chat daily cap: silent, the owner is alerted once', async () => {
  process.env.PER_CHAT_DAILY = '3';
  for (let i = 0; i < 3; i++) {
    addHistory(LEAD, incoming('שאלה ' + i), 7200 - i * 100);
    addHistory(LEAD, ourReply('תשובה ' + i), 7150 - i * 100);
  }
  addHistory(LEAD, ourReply('תשובה ישנה'), 90000); // older than 24 h, not counted
  await send(leadMessage(LEAD, 'עוד אחת'));
  await runTasks();
  await send(leadMessage(LEAD, 'ועוד אחת'));
  await runTasks();
  assert.equal(state.claudeCalls.length, 0);
  assert.equal(toLead().length, 0);
  assert.equal(toOwner().length, 1);
  assert.match(toOwner()[0].message, /^הבוט עצר שיחה: https:\/\/wa\.me\/15550000002/);
  assert.equal(logged('processed').filter((l) => l.result === 'daily_cap').length, 2);
});

test('handoff sentence in the reply: lead gets it, owner gets one line with the number, once a day', async () => {
  const sentence = loadBrain().handoffSentence;
  assert.ok(sentence.startsWith('אני מעביר את השאלה'), 'read from the "משפט העברה:" line in rules.md');
  state.claude = [{ text: 'שאלה טובה. ' + sentence, stop_reason: 'end_turn' }];
  await send(leadMessage(LEAD, 'אפשר הנחה?'));
  await runTasks();
  assert.equal(toLead().length, 1);
  assert.equal(toOwner().length, 1);
  assert.match(toOwner()[0].message, /^ליד מחכה לך: https:\/\/wa\.me\/15550000002\n/);

  await send(leadMessage(LEAD, 'ועוד משהו'));
  await runTasks();
  assert.equal(toLead().length, 2);
  assert.equal(toOwner().length, 1, 'no second alert for the same lead within a day');
});

test('HANDOFF_MARK overrides the sentence from rules.md', async () => {
  process.env.HANDOFF_MARK = 'בעל העסק יחזור אליך';
  state.claude = [{ text: 'רגע, בעל העסק יחזור אליך עוד היום.', stop_reason: 'end_turn' }];
  await send(leadMessage(LEAD, 'יש לי תלונה'));
  await runTasks();
  assert.equal(toOwner().length, 1);
});

test('a refusal becomes the handoff sentence', async () => {
  state.claude = [{ stop_reason: 'refusal' }];
  await send(leadMessage(LEAD, 'משהו'));
  await runTasks();
  assert.equal(toLead()[0].message, loadBrain().handoffSentence + OUR_MARK);
  assert.equal(toOwner().length, 1);
});

test('non-text messages get no answer; a caption does', async () => {
  const r = await send(leadMessage(LEAD, null, { typeMessage: 'audioMessage' }));
  assert.equal(r.body.skipped, 'no text');
  const r2 = await send(leadMessage(LEAD, null, { typeMessage: 'imageMessage' }));
  assert.equal(r2.body.skipped, 'no text');
  assert.equal(logged('skipped_type').length, 2);
  assert.equal(state.tasks.length, 0);
  await send(leadMessage(LEAD, null, { typeMessage: 'imageMessage', caption: 'כמה עולה כזה?' }));
  await runTasks();
  assert.equal(toLead().length, 1);
  assert.equal(state.claudeCalls[0].messages.at(-1).content, 'כמה עולה כזה?');
});

test('a voice note after a text does not swallow the answer to the text', async () => {
  process.env.DEBOUNCE_MS = '50';
  await send(leadMessage(LEAD, 'היי, שאלה'));
  await send(leadMessage(LEAD, null, { typeMessage: 'audioMessage' }));
  await runTasks();
  assert.equal(toLead().length, 1);
});

test('Claude fails twice: nothing to the lead, owner alerted at most once an hour', async () => {
  state.claude = [{ status: 529 }];
  await send(leadMessage(LEAD, 'היי'));
  await runTasks();
  assert.equal(state.claudeCalls.length, 2, 'one retry');
  assert.equal(toLead().length, 0);
  assert.equal(toOwner().length, 1);
  assert.match(toOwner()[0].message, /^הבוט לא הצליח לענות:/);
  await send(leadMessage(LEAD, 'הלו?'));
  await runTasks();
  assert.equal(toOwner().length, 1);
});

test('a bad API key is not retried', async () => {
  state.claude = [{ status: 401 }];
  await send(leadMessage(LEAD, 'היי'));
  await runTasks();
  assert.equal(state.claudeCalls.length, 1);
  assert.equal(toLead().length, 0);
});

test('message not yet in Flow history: still answered with the webhook text', async () => {
  addHistory(LEAD, incoming('שאלה קודמת'), 600);
  addHistory(LEAD, ourReply('תשובה קודמת'), 590);
  await send(leadMessage(LEAD, 'שאלה חדשה', { inHistory: false }));
  await runTasks();
  assert.equal(toLead().length, 1);
  assert.equal(state.claudeCalls[0].messages.at(-1).content, 'שאלה חדשה');
});

test('logs never carry message text, tokens or full numbers', async () => {
  state.claude = [{ status: 500 }];
  await send(leadMessage(LEAD, 'טקסט סודי של ליד'));
  await runTasks();
  const all = JSON.stringify(state.logs);
  for (const secret of ['טקסט סודי', 'flow-secret-token', 'sk-test-secret-key', 'hook-secret', '15550000002']) {
    assert.ok(!all.includes(secret), 'log leaks ' + secret);
  }
});

test('conversation: oldest first, merged, starts with the lead, last 30 messages', () => {
  const items = [];
  for (let i = 0; i < 41; i++) items.push({ type: i % 2 ? 'outgoing' : 'incoming', textMessage: 'm' + i, timestamp: i });
  const conv = toConversation(items);
  assert.equal(conv[0].role, 'user');
  assert.equal(conv[0].content, '(השיחה התחילה בהודעה שלנו)'); // m11 (ours) opens the 30-message window
  assert.equal(conv.at(-1).content, 'm40');
  assert.equal(conv[1].content, 'm11');
  const merged = toConversation([
    { type: 'incoming', textMessage: 'a' }, { type: 'incoming', extendedTextMessage: { text: 'b' } },
    { type: 'incoming', typeMessage: 'audioMessage' }, { type: 'outgoing', textMessage: 'c' + OUR_MARK },
  ]);
  assert.deepEqual(merged, [{ role: 'user', content: 'a\n\nb' }, { role: 'assistant', content: 'c' }]);
});

test('health: shows which env names are set, never their values', async () => {
  const r = await call(health, { method: 'GET' });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.ok, true, JSON.stringify(r.body.problems));
  assert.equal(r.body.env.ANTHROPIC_API_KEY, true);
  assert.equal(r.body.env.BOT_MODEL, false);
  assert.equal(r.body.model, 'claude-sonnet-5-5');
  assert.ok(r.body.brain.totalChars > 0 && r.body.brain.totalChars < 100000);
  const text = JSON.stringify(r.body);
  for (const v of ['sk-test-secret-key', 'flow-secret-token', 'hook-secret', '1100000000', '15550000001']) {
    assert.ok(!text.includes(v), 'health leaks ' + v);
  }
  delete process.env.ANTHROPIC_API_KEY;
  const r2 = await call(health, { method: 'GET' });
  assert.equal(r2.body.ok, false);
  assert.match(r2.body.problems[0], /ANTHROPIC_API_KEY/);
});

test('brain over 100,000 characters: health says so, the webhook still answers with the first 100,000', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'brain-'));
  writeFileSync(path.join(dir, 'rules.md'), 'כללים\nמשפט העברה: מעביר לבעלים.\n' + 'ר'.repeat(10000));
  writeFileSync(path.join(dir, 'knowledge.md'), 'ידע'.repeat(60000)); // 120,000
  _setBrainDir(dir);
  const h = await call(health, { method: 'GET' });
  assert.equal(h.body.ok, false);
  assert.equal(h.body.brain.overLimit, true);
  assert.ok(h.body.brain.totalChars > 100000);
  assert.match(h.body.problems.join(' '), /over 100000/);

  await send(leadMessage(LEAD, 'היי'));
  await runTasks();
  assert.equal(toLead().length, 1);
  const [rules, knowledge] = state.claudeCalls[0].system;
  assert.equal(rules.text.length + knowledge.text.length, 100000);
  assert.ok(knowledge.cache_control, 'the trimmed knowledge block is still the cached one');
  assert.equal(logged('brain_over_limit').length, 1);
});

test('the same webhook delivered twice gets one reply', async () => {
  const body = leadMessage(LEAD, 'כמה זה עולה?');
  await send(body);
  await runTasks();
  await send(body);
  await runTasks();
  assert.equal(toLead().length, 1);
  assert.equal(state.claudeCalls.length, 1);
});

test('a pasted wall of text is cut to 2,000 characters in the conversation', () => {
  const conv = toConversation([{ type: 'incoming', textMessage: 'א'.repeat(5000) }]);
  assert.equal(conv[0].content.length, 2000 + ' [...]'.length);
});

test('our earlier reply that landed right after a new lead message does not silence it', async () => {
  reset({ DEBOUNCE_MS: '6000' });
  const body = leadMessage(LEAD, 'ועוד שאלה');
  state.histories[LEAD].at(-1).timestamp -= 10; // the lead wrote 10 seconds ago
  addHistory(LEAD, ourReply('תשובה לשאלה הקודמת'), 9); // sent 1 second later, written before it arrived
  await send(body);
  await runTasks();
  assert.equal(toLead().length, 1);
});
