// Webhook from Flow (flowapi.pro): a WhatsApp message reached the business number.
// Answers 200 at once and does the slow part (wait, read history, ask Claude, send) in waitUntil.
//
// Rules this file keeps:
// - Auth: Flow sends the instance "Webhook token" in the Authorization header, raw or "Bearer <token>".
//   No FLOW_WEBHOOK_TOKEN set = 500, never open.
// - Private chats only (@c.us). Groups (@g.us) are ignored completely: the same number may run
//   an agents group from the owner's computer.
// - Never the owner's personal number (OWNER_CHAT_ID) or DENY_CHAT_IDS. Nobody until ALLOWED_CHAT_IDS is set.
// - Nothing is sent unless BOT_ENABLED is "true".
// - No message text, no tokens and no full numbers in the logs.
import crypto from 'node:crypto';
import { config, isGroupChat, isPrivateChat, mayAnswer, log } from '../lib/config.js';
import { webhookText } from '../lib/flow.js';
import { processChat } from '../lib/agent.js';

// waitUntil keeps the function alive after the response. On Vercel it comes from @vercel/functions
// (installed by Vercel at deploy from package.json); locally and in tests it is injected.
let waitUntil = null;
try {
  ({ waitUntil } = await import('@vercel/functions'));
} catch {
  waitUntil = (p) => { p.catch(() => {}); };
}
export function _setWaitUntil(fn) { waitUntil = fn; }

export function authorized(header, token) {
  if (!token) return false;
  const got = Buffer.from(String(header || ''));
  return [token, 'Bearer ' + token].some((want) => {
    const w = Buffer.from(want);
    return got.length === w.length && crypto.timingSafeEqual(got, w);
  });
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const c = config();
  if (!c.webhookToken) return res.status(500).json({ error: 'not configured' });
  if (!authorized(req.headers?.authorization, c.webhookToken)) return res.status(401).end();

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: 'bad json' });
  }
  const type = body.typeWebhook;
  const chatId = body.senderData?.chatId;
  const idMessage = body.idMessage;

  if (isGroupChat(chatId)) return res.status(200).json({ skipped: 'group' });
  // Messages we or the owner sent arrive as outgoing webhooks. The history covers them, nothing to do here.
  if (type !== 'incomingMessageReceived') return res.status(200).json({ skipped: type || 'unknown' });
  if (!isPrivateChat(chatId) || !idMessage) return res.status(200).json({ skipped: 'not a private chat' });
  if (chatId === c.ownerChatId) return res.status(200).json({ skipped: 'owner' });
  if (!c.enabled) return res.status(200).json({ skipped: 'disabled' });
  if (!mayAnswer(chatId, c)) return res.status(200).json({ skipped: 'not allowed' });

  const text = webhookText(body.messageData);
  if (!text) {
    log('skipped_type', chatId, { typeMessage: body.messageData?.typeMessage || null });
    return res.status(200).json({ skipped: 'no text' });
  }

  waitUntil(
    processChat(chatId, idMessage, text)
      .then((r) => log('processed', chatId, { result: r }))
      .catch((e) => log('process_failed', chatId, { error: String(e.message).slice(0, 200) }))
  );
  return res.status(200).json({ ok: true });
}
