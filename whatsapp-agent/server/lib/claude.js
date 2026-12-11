// One call to the Claude Messages API with plain fetch (no npm packages needed).
// The brain is the system prompt; its last block carries a 1-hour cache marker, so after the first
// reply the long knowledge text is read from cache at a tenth of the input price.
import { TIMEZONE } from './config.js';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';
// Models that accept server-side refusal fallbacks (the API answers with another model instead of refusing).
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const FALLBACK_MODELS = new Set(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-fable-5-2']);

export const TIMEOUT_MS = 35000;

// USD per million tokens, for the cost line in the logs. A 1-hour cache write costs 2x input.
const PRICES = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 4 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 8 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.2 },
};

export function costUsd(model, u = {}) {
  const p = PRICES[model];
  if (!p) return null;
  return ((u.input_tokens || 0) * p.input + (u.output_tokens || 0) * p.output +
    (u.cache_read_input_tokens || 0) * p.cacheRead + (u.cache_creation_input_tokens || 0) * p.cacheWrite) / 1e6;
}

export function buildRequest({ model, rules, knowledge, messages, now = new Date() }) {
  const blocks = [rules, knowledge].filter((t) => t && t.trim()).map((text) => ({ type: 'text', text }));
  if (blocks.length) blocks[blocks.length - 1].cache_control = { type: 'ephemeral', ttl: '1h' };
  // After the cache marker, so it never breaks the cache.
  const today = new Intl.DateTimeFormat('he-IL', { timeZone: TIMEZONE, weekday: 'long', day: 'numeric', month: 'numeric', year: 'numeric' }).format(now);
  blocks.push({ type: 'text', text: 'היום: ' + today + '.' });
  const body = {
    model,
    max_tokens: 2048,
    output_config: { effort: 'low' },
    system: blocks,
    messages,
  };
  const headers = {
    'content-type': 'application/json',
    'x-api-key': process.env.ANTHROPIC_API_KEY || '',
    'anthropic-version': API_VERSION,
  };
  if (FALLBACK_MODELS.has(model)) {
    body.fallbacks = 'default';
    headers['anthropic-beta'] = FALLBACK_BETA;
  }
  return { body, headers };
}

const retryable = (status) => status === 408 || status === 429 || status >= 500;

async function once(req, timeoutMs) {
  let r;
  try {
    r = await fetch(API_URL, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = new Error('claude ' + (e.name === 'TimeoutError' ? 'timeout' : 'network'));
    err.retry = true;
    throw err;
  }
  if (!r.ok) {
    const err = new Error('claude http ' + r.status);
    err.retry = retryable(r.status);
    throw err;
  }
  return r.json();
}

// Returns { text, reason, usage, cost, model }. text is null on refusal, cut-off or empty answer.
// Throws after one retry on timeout, network error, 429 or 5xx; at once on other errors (bad key, bad request).
export async function ask({ model, rules, knowledge, messages }, { timeoutMs = TIMEOUT_MS } = {}) {
  const req = buildRequest({ model, rules, knowledge, messages });
  let res;
  try {
    res = await once(req, timeoutMs);
  } catch (e) {
    if (!e.retry) throw e;
    res = await once(req, timeoutMs);
  }
  const usage = res.usage || {};
  const used = res.model || model;
  const out = { usage, cost: costUsd(used, usage), model: used };
  if (res.stop_reason === 'refusal') return { ...out, text: null, reason: 'refusal' };
  if (res.stop_reason === 'max_tokens') return { ...out, text: null, reason: 'max_tokens' };
  const text = (res.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
  return { ...out, text: text || null, reason: text ? 'ok' : 'empty' };
}
