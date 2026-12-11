// The bot's brain: brain/rules.md (how to behave) + brain/knowledge.md (what to know).
// Read once per cold start; a change to either file takes a redeploy (git push).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { BRAIN_LIMIT } from './config.js';

const DEFAULT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'brain');
const FALLBACK_HANDOFF = 'אני מעביר את השאלה לבעל העסק, והוא יחזור אליך כאן בהקדם.';

let dir = DEFAULT_DIR;
let cached = null;
export function _setBrainDir(d) { dir = d || DEFAULT_DIR; cached = null; }

const read = (name) => {
  try { return readFileSync(path.join(dir, name), 'utf8').trim(); } catch { return ''; }
};

export function loadBrain() {
  if (cached) return cached;
  const rulesFull = read('rules.md');
  const knowledgeFull = read('knowledge.md');
  const total = rulesFull.length + knowledgeFull.length;
  const overLimit = total > BRAIN_LIMIT;
  // Over the limit: the first 100,000 characters are used (all of rules.md first, then knowledge.md).
  const rules = rulesFull.slice(0, BRAIN_LIMIT);
  const knowledge = knowledgeFull.slice(0, Math.max(0, BRAIN_LIMIT - rules.length));
  // The fixed handoff sentence lives in rules.md on a line "משפט העברה: ...".
  const m = rulesFull.match(/^[ \t*•-]*משפט העברה[ \t*]*:[ \t*]*(.+?)[ \t*]*$/m);
  const handoffSentence = (m && m[1].trim()) || FALLBACK_HANDOFF;
  cached = {
    rules,
    knowledge,
    rulesChars: rulesFull.length,
    knowledgeChars: knowledgeFull.length,
    totalChars: total,
    usedChars: rules.length + knowledge.length,
    overLimit,
    handoffSentence,
    handoffFromRules: Boolean(m),
  };
  return cached;
}

// The words that mark a handoff in a reply: HANDOFF_MARK, or the handoff sentence without its last punctuation.
export function handoffMark(envMark) {
  return (envMark || loadBrain().handoffSentence).replace(/[.!?。\s]+$/, '');
}

const squash = (s) => String(s).replace(/\s+/g, ' ');
export const isHandoff = (text, mark) => Boolean(mark) && squash(text).includes(squash(mark));
