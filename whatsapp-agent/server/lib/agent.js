// The slow part of one lead message, run after the webhook already answered 200.
// No database: everything the bot needs to remember is read back from the chat history in Flow.
import { config, phoneOf, log } from './config.js';
import { getChatHistory, sendMessage, cleanText, timeMs, isIncoming, isOurs, isFromPhone, isOutgoing } from './flow.js';
import { loadBrain, handoffMark, isHandoff } from './brain.js';
import { ask } from './claude.js';

const MAX_TURNS = 30;
const MAX_TURN_CHARS = 2000;
const DAY = 86400000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Owner alerts, in Hebrew. Each starts with a fixed prefix so the bot can find in the owner's chat
// whether it already sent the same alert (that is how "once a day" works without a database).
export const ALERTS = {
  handoff: { prefix: 'ליד מחכה לך:', windowMs: DAY, text: 'הבוט העביר אליך את השיחה. לענות מהמספר של העסק.' },
  cap: { prefix: 'הבוט עצר שיחה:', windowMs: DAY, text: 'הגיע למכסת התשובות היומית בצ\'אט הזה ושותק עד מחר. כדאי לבדוק מי זה.' },
  fail: { prefix: 'הבוט לא הצליח לענות:', windowMs: 3600000, text: 'Claude לא ענה בזמן. לענות בעצמך מהמספר של העסק.' },
};

// Sends one WhatsApp line to OWNER_CHAT_ID, unless the same alert about the same lead went out inside its window.
// Best effort: if the owner's history cannot be read, the alert is sent anyway; a failed send is only logged.
export async function alertOwner(kind, leadChatId, c = config()) {
  const a = ALERTS[kind];
  if (!c.ownerChatId) { log('alert_skipped_no_owner', leadChatId, { kind }); return false; }
  const link = 'https://wa.me/' + phoneOf(leadChatId);
  try {
    const sent = await getChatHistory(c.ownerChatId, 50);
    const since = Date.now() - a.windowMs;
    if (sent.some((m) => isOurs(m) && timeMs(m) >= since && cleanText(m).startsWith(a.prefix) && cleanText(m).includes(link))) {
      log('alert_already_sent', leadChatId, { kind });
      return false;
    }
  } catch (e) {
    log('alert_dedupe_unavailable', leadChatId, { kind, error: e.message });
  }
  try {
    await sendMessage(c.ownerChatId, a.prefix + ' ' + link + '\n' + a.text);
    log('alert_sent', leadChatId, { kind });
    return true;
  } catch (e) {
    log('alert_failed', leadChatId, { kind, error: e.message });
    return false;
  }
}

// History (oldest first) -> Claude turns. Lead = user; everything we sent, by the bot or by the owner = assistant.
// Consecutive turns of one side merge, the last MAX_TURNS messages are kept, and the first turn is the lead's.
export function toConversation(items, maxTurns = MAX_TURNS) {
  const withText = items.filter((m) => cleanText(m));
  const out = [];
  for (const m of withText.slice(-maxTurns)) {
    const role = isOutgoing(m) ? 'assistant' : 'user';
    let text = cleanText(m);
    // A pasted wall of text must not make every later call expensive.
    if (text.length > MAX_TURN_CHARS) text = text.slice(0, MAX_TURN_CHARS) + ' [...]';
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += '\n\n' + text;
    else out.push({ role, content: text });
  }
  if (out.length && out[0].role === 'assistant') out.unshift({ role: 'user', content: '(השיחה התחילה בהודעה שלנו)' });
  return out;
}

// A newer lead message with text arrived after this one: its own run answers the whole burst.
function superseded(items, idMessage) {
  const i = items.findIndex((m) => m.idMessage === idMessage);
  return i >= 0 && items.slice(i + 1).some((m) => isIncoming(m) && cleanText(m));
}

// Flow may deliver the same webhook twice: if we already answered this message, stay quiet.
// A real answer to it leaves at least the debounce after it arrived. A reply of ours that lands
// sooner was written for an earlier message and only happened to be sent after this one arrived,
// so it does not count, and this message still gets its own answer.
function alreadyAnswered(items, idMessage, debounceMs) {
  const i = items.findIndex((m) => m.idMessage === idMessage);
  if (i < 0) return false;
  const minGap = Math.min(3000, debounceMs / 2);
  const at = timeMs(items[i]);
  return items.slice(i + 1).some((m) => isOurs(m) && timeMs(m) - at >= minGap);
}

// A reply of ours sent moments after this message arrived was written before it: put it back
// before the message, so the conversation ends with the lead and this message gets its answer.
function inWrittenOrder(items, idMessage, debounceMs) {
  const i = items.findIndex((m) => m.idMessage === idMessage);
  if (i < 0) return items;
  const minGap = Math.min(3000, debounceMs / 2);
  const at = timeMs(items[i]);
  const early = items.slice(i + 1).filter((m) => isOurs(m) && timeMs(m) - at < minGap);
  if (!early.length) return items;
  const rest = items.slice(i + 1).filter((m) => !early.includes(m));
  return [...items.slice(0, i), ...early, items[i], ...rest];
}

function ownerTookOver(items, pauseMinutes) {
  const since = Date.now() - pauseMinutes * 60000;
  return items.some((m) => isFromPhone(m) && timeMs(m) >= since);
}

export async function processChat(chatId, idMessage, triggerText) {
  const c = config();
  if (c.debounceMs > 0) await sleep(c.debounceMs);

  let items = await getChatHistory(chatId, 100);
  if (superseded(items, idMessage)) return 'superseded';
  if (alreadyAnswered(items, idMessage, c.debounceMs)) return 'already_answered';
  if (ownerTookOver(items, c.pauseMinutes)) return 'paused';

  const ours24h = items.filter((m) => isOurs(m) && timeMs(m) >= Date.now() - DAY).length;
  if (ours24h >= c.perChatDaily) {
    if (ours24h === c.perChatDaily) await alertOwner('cap', chatId, c);
    return 'daily_cap';
  }

  const messages = toConversation(inWrittenOrder(items, idMessage, c.debounceMs));
  // Flow may not list the message that woke us yet: add it, so the lead is not left unanswered.
  if (!items.some((m) => m.idMessage === idMessage)) {
    log('trigger_not_in_history', chatId);
    const t = triggerText.length > MAX_TURN_CHARS ? triggerText.slice(0, MAX_TURN_CHARS) + ' [...]' : triggerText;
    const last = messages[messages.length - 1];
    if (last && last.role === 'user') last.content += '\n\n' + t;
    else messages.push({ role: 'user', content: t });
  }
  if (!messages.length || messages[messages.length - 1].role !== 'user') return 'nothing_to_answer';

  const brain = loadBrain();
  if (brain.overLimit) log('brain_over_limit', chatId, { totalChars: brain.totalChars, usedChars: brain.usedChars });

  let out;
  try {
    out = await ask({ model: c.model, rules: brain.rules, knowledge: brain.knowledge, messages });
  } catch (e) {
    log('claude_failed', chatId, { error: e.message });
    await alertOwner('fail', chatId, c);
    return 'claude_failed';
  }
  log('claude_ok', chatId, {
    reason: out.reason, model: out.model, cost_usd: out.cost,
    input: out.usage.input_tokens, cache_read: out.usage.cache_read_input_tokens,
    cache_write: out.usage.cache_creation_input_tokens, output: out.usage.output_tokens,
  });

  let text = out.text;
  // A refusal or a cut-off answer becomes the handoff sentence: a human answers instead.
  if (!text && (out.reason === 'refusal' || out.reason === 'max_tokens')) text = brain.handoffSentence;
  if (!text) return 'empty';

  // The lead may have written again, or the owner answered, while Claude was thinking.
  items = await getChatHistory(chatId, 100);
  if (superseded(items, idMessage)) return 'superseded_late';
  if (alreadyAnswered(items, idMessage, c.debounceMs)) return 'already_answered_late';
  if (ownerTookOver(items, c.pauseMinutes)) return 'paused_late';

  await sendMessage(chatId, text);
  log('replied', chatId, {});
  if (isHandoff(text, handoffMark(c.handoffMark))) await alertOwner('handoff', chatId, c);
  return 'replied';
}
