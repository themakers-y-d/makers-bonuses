// GET /api/health: is the bot set up? Shows which env names are set (never their values),
// the size of the brain and the model. Nothing secret, so it needs no password.
import { config, REQUIRED_ENV, OPTIONAL_ENV, BRAIN_LIMIT } from '../lib/config.js';
import { loadBrain } from '../lib/brain.js';

export default function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end();
  const c = config();
  const isSet = (name) => Boolean(process.env[name] && String(process.env[name]).trim());
  const missing = REQUIRED_ENV.filter((n) => !isSet(n));
  const brain = loadBrain();
  const problems = [];
  if (missing.length) problems.push('missing env: ' + missing.join(', '));
  if (brain.overLimit) problems.push('brain is ' + brain.totalChars + ' characters, over ' + BRAIN_LIMIT + '; only the first ' + BRAIN_LIMIT + ' are used');
  if (!brain.rulesChars) problems.push('brain/rules.md is empty');
  if (!brain.handoffFromRules) problems.push('no "משפט העברה:" line in brain/rules.md; the built-in handoff sentence is used');
  if (process.env.BOT_ENABLED && !c.enabled) problems.push('BOT_ENABLED is set but not "true": the bot sends nothing');

  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({
    ok: problems.length === 0,
    problems,
    env: Object.fromEntries([...REQUIRED_ENV, ...OPTIONAL_ENV].map((n) => [n, isSet(n)])),
    brain: {
      rulesChars: brain.rulesChars,
      knowledgeChars: brain.knowledgeChars,
      totalChars: brain.totalChars,
      limit: BRAIN_LIMIT,
      overLimit: brain.overLimit,
    },
    model: c.model,
  });
}
