// Settings, read from the environment on every call (so tests and a redeploy both see changes).
// Chat ids are WhatsApp ids like "<country code><number>@c.us". A bare number is accepted and gets "@c.us".

export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const BRAIN_LIMIT = 100000; // characters, rules.md + knowledge.md together
export const TIMEZONE = 'Asia/Jerusalem'; // for "today" in the prompt

export const REQUIRED_ENV = [
  'ANTHROPIC_API_KEY',
  'FLOW_INSTANCE_ID',
  'FLOW_API_TOKEN',
  'FLOW_WEBHOOK_TOKEN',
  'OWNER_CHAT_ID',
  'ALLOWED_CHAT_IDS',
  'BOT_ENABLED',
];
export const OPTIONAL_ENV = ['DENY_CHAT_IDS', 'BOT_MODEL', 'DEBOUNCE_MS', 'PAUSE_MINUTES', 'PER_CHAT_DAILY', 'HANDOFF_MARK', 'FLOW_API_BASE'];

const num = (v, d) => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) ? n : d;
};

export function normalizeId(s) {
  const v = String(s || '').trim();
  if (!v || v === '*' || v.includes('@')) return v;
  const digits = v.replace(/\D/g, '');
  return digits ? digits + '@c.us' : '';
}

const list = (v) => String(v || '').split(',').map(normalizeId).filter(Boolean);

export function config(env = process.env) {
  return {
    enabled: env.BOT_ENABLED === 'true',
    model: env.BOT_MODEL || DEFAULT_MODEL,
    debounceMs: num(env.DEBOUNCE_MS, 6000),
    pauseMinutes: num(env.PAUSE_MINUTES, 30),
    perChatDaily: num(env.PER_CHAT_DAILY, 25),
    ownerChatId: normalizeId(env.OWNER_CHAT_ID),
    allowed: list(env.ALLOWED_CHAT_IDS),
    deny: list(env.DENY_CHAT_IDS),
    handoffMark: String(env.HANDOFF_MARK || '').trim(),
    webhookToken: env.FLOW_WEBHOOK_TOKEN || '',
  };
}

export const isPrivateChat = (chatId) => typeof chatId === 'string' && chatId.endsWith('@c.us');
export const isGroupChat = (chatId) => typeof chatId === 'string' && chatId.endsWith('@g.us');

// Who the bot may answer. The owner's personal number and DENY_CHAT_IDS never. Nobody until
// ALLOWED_CHAT_IDS is set: list testers first, then "*" for everyone.
export function mayAnswer(chatId, c = config()) {
  if (!isPrivateChat(chatId)) return false;
  if (c.ownerChatId && chatId === c.ownerChatId) return false;
  if (c.deny.includes(chatId)) return false;
  return c.allowed.includes('*') || c.allowed.includes(chatId);
}

export const phoneOf = (chatId) => String(chatId).replace(/@c\.us$/, '');
// Logs carry only the last 4 digits of a number, never message text.
export const mask = (chatId) => (chatId ? '...' + phoneOf(chatId).slice(-4) : null);

export function log(event, chatId, extra = {}) {
  console.log(JSON.stringify({ event, chat: mask(chatId), ...extra }));
}
