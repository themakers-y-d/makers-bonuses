// Offline test kit: fake Flow, fake Claude, fake req/res. No network, no secrets, no npm install.
import { OUR_MARK } from '../lib/flow.js';

export const OWNER = '15550000001@c.us';
export const LEAD = '15550000002@c.us';
export const STRANGER = '15550000003@c.us';

export const BASE_ENV = {
  ANTHROPIC_API_KEY: 'sk-test-secret-key',
  FLOW_INSTANCE_ID: '1100000000',
  FLOW_API_TOKEN: 'flow-secret-token',
  FLOW_WEBHOOK_TOKEN: 'hook-secret',
  OWNER_CHAT_ID: OWNER,
  ALLOWED_CHAT_IDS: LEAD,
  BOT_ENABLED: 'true',
  DEBOUNCE_MS: '0',
};
const ALL_KEYS = [...Object.keys(BASE_ENV), 'DENY_CHAT_IDS', 'BOT_MODEL', 'PAUSE_MINUTES', 'PER_CHAT_DAILY', 'HANDOFF_MARK', 'FLOW_API_BASE'];

export const state = {};
const nowSec = () => Math.floor(Date.now() / 1000);
let seq = 0;

export function reset(env = {}) {
  for (const k of ALL_KEYS) delete process.env[k];
  Object.assign(process.env, BASE_ENV, env);
  state.histories = {}; // chatId -> items as Flow stores them
  state.sent = []; // {chatId, message}
  state.claudeCalls = []; // request bodies
  state.claudeHeaders = [];
  state.claude = [{ text: 'תשובה מהסוכן', stop_reason: 'end_turn' }]; // queue; the last one repeats
  state.flowUrls = [];
  state.logs = [];
  state.tasks = [];
}

// A message in a chat's Flow history. ageSec: how long ago.
export function addHistory(chatId, item, ageSec = 0) {
  const list = (state.histories[chatId] ||= []);
  list.push({ idMessage: 'H' + (++seq), timestamp: nowSec() - ageSec, ...item });
}
export const incoming = (text, extra = {}) => ({ type: 'incoming', typeMessage: 'textMessage', textMessage: text, ...extra });
export const ourReply = (text) => ({ type: 'outgoing', typeMessage: 'textMessage', textMessage: text + OUR_MARK, sendByApi: true });
export const phoneReply = (text) => ({ type: 'outgoing', typeMessage: 'textMessage', textMessage: text, sendByApi: false });

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('https://flowapi.pro/')) {
    state.flowUrls.push(url);
    const b = JSON.parse(opts.body);
    if (url.includes('/getChatHistory/')) {
      // Flow returns newest first.
      return json(200, [...(state.histories[b.chatId] || [])].reverse().slice(0, b.count));
    }
    if (url.includes('/sendMessage/')) {
      state.sent.push(b);
      addHistory(b.chatId, { type: 'outgoing', typeMessage: 'textMessage', textMessage: b.message, sendByApi: true });
      return json(200, { idMessage: 'OUT' + (++seq) });
    }
  }
  if (url === 'https://api.anthropic.com/v1/messages') {
    state.claudeCalls.push(JSON.parse(opts.body));
    state.claudeHeaders.push(opts.headers);
    const next = state.claude.length > 1 ? state.claude.shift() : state.claude[0];
    if (next.status) return json(next.status, { type: 'error', error: { type: 'api_error', message: 'fake' } });
    return json(200, {
      id: 'msg_test', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5',
      stop_reason: next.stop_reason,
      content: next.stop_reason === 'refusal' ? [] : [{ type: 'text', text: next.text }],
      usage: { input_tokens: 40, output_tokens: 200, cache_read_input_tokens: 30000, cache_creation_input_tokens: 0 },
    });
  }
  throw new Error('unexpected fetch ' + url.slice(0, 40));
};

const realLog = console.log;
console.log = (line) => {
  try { state.logs.push(JSON.parse(line)); } catch { realLog(line); }
};
export const logged = (event) => state.logs.filter((l) => l.event === event);

export async function call(handler, { method = 'POST', auth = 'hook-secret', body } = {}) {
  const res = {
    statusCode: 200, body: undefined, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
    setHeader(k, v) { this.headers[k] = v; },
  };
  await handler({ method, headers: auth == null ? {} : { authorization: auth }, body }, res);
  return res;
}

// Webhook body for a lead message. The message also lands in Flow's history, as it would in real life.
export function leadMessage(chatId, text, { typeMessage = 'textMessage', inHistory = true, caption } = {}) {
  const idMessage = 'IN' + (++seq);
  let messageData;
  if (typeMessage === 'textMessage') messageData = { typeMessage, textMessageData: { textMessage: text } };
  else if (typeMessage === 'extendedTextMessage') messageData = { typeMessage, extendedTextMessageData: { text } };
  else messageData = { typeMessage, fileMessageData: caption ? { caption } : {} };
  if (inHistory) {
    const item = { idMessage, type: 'incoming', typeMessage, timestamp: nowSec() };
    if (typeMessage === 'textMessage') item.textMessage = text;
    if (typeMessage === 'extendedTextMessage') item.extendedTextMessage = { text };
    if (caption) item.caption = caption;
    (state.histories[chatId] ||= []).push(item);
  }
  return { typeWebhook: 'incomingMessageReceived', idMessage, senderData: { chatId, sender: chatId }, messageData };
}

export async function runTasks() {
  const tasks = state.tasks.splice(0);
  await Promise.all(tasks);
}
