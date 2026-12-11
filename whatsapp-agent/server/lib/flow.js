// Flow API (flowapi.pro, Green-API compatible).
//   POST {base}/waInstance{id}/sendMessage/{token}     body {chatId, message}  -> {idMessage}
//   POST {base}/waInstance{id}/getChatHistory/{token}  body {chatId, count}    -> [messages], newest first
// The URL carries the API token: it is never logged, and errors carry only the status code.

// Every text this server sends ends with this invisible character (U+2063, it does not show in WhatsApp).
// In the chat history it tells our replies apart from what the owner typed, also if Flow leaves out sendByApi.
export const OUR_MARK = '⁣';

const base = () => (process.env.FLOW_API_BASE || 'https://flowapi.pro').replace(/\/+$/, '');

function endpoint(method) {
  const id = process.env.FLOW_INSTANCE_ID;
  const token = process.env.FLOW_API_TOKEN;
  if (!id || !token) throw new Error('flow env missing');
  return base() + '/waInstance' + encodeURIComponent(id) + '/' + method + '/' + encodeURIComponent(token);
}

const post = (url, body) => fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(15000),
});

export async function sendMessage(chatId, text) {
  const url = endpoint('sendMessage');
  const message = String(text).trim() + OUR_MARK;
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await post(url, { chatId, message });
    if (r.ok) {
      const j = await r.json().catch(() => ({}));
      return j.idMessage || null;
    }
    if (r.status === 429 && attempt === 0) {
      const wait = Math.min(5, Number(r.headers.get('retry-after')) || 2);
      await new Promise((res) => setTimeout(res, wait * 1000));
      continue;
    }
    throw new Error('flow sendMessage ' + r.status);
  }
  throw new Error('flow sendMessage rate limited');
}

// Oldest first. Throws on failure: without the history the bot cannot know whether the owner took over.
export async function getChatHistory(chatId, count = 100) {
  const r = await post(endpoint('getChatHistory'), { chatId, count });
  if (!r.ok) throw new Error('flow getChatHistory ' + r.status);
  const j = await r.json();
  if (!Array.isArray(j)) throw new Error('flow getChatHistory bad shape');
  // Flow lists newest first. Reverse, then a stable sort by time keeps Flow's order inside the same second.
  return j.filter(Boolean).reverse().sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
}

// ---- reading history items (field names as Flow returns them) ----
export const textOf = (m) => String(m?.textMessage || m?.extendedTextMessage?.text || m?.caption || '');
export const cleanText = (m) => textOf(m).split(OUR_MARK).join('').trim();
export const timeMs = (m) => (Number(m?.timestamp) || 0) * 1000;
export const isOutgoing = (m) => m?.type === 'outgoing';
export const isIncoming = (m) => Boolean(m) && m.type !== 'outgoing';

// Sent by this server: our invisible mark, or Flow says it went through the API.
export const isOurs = (m) => isOutgoing(m) && (textOf(m).endsWith(OUR_MARK) || m.sendByApi === true);
// Typed by a person on the phone. sendByApi missing and no mark counts as the phone too: when unsure, stay quiet.
export const isFromPhone = (m) => isOutgoing(m) && m.sendByApi !== true && !textOf(m).endsWith(OUR_MARK);

// Text of an incoming webhook message. Text, extended text and captions only; anything else is ''.
export function webhookText(md = {}) {
  switch (md.typeMessage) {
    case 'textMessage':
      return md.textMessageData?.textMessage || '';
    case 'extendedTextMessage':
    case 'quotedMessage':
      return md.extendedTextMessageData?.text || md.textMessageData?.textMessage || '';
    case 'imageMessage':
    case 'videoMessage':
    case 'documentMessage':
      return md.fileMessageData?.caption || '';
    default:
      return '';
  }
}
