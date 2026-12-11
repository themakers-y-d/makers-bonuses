#!/usr/bin/env node
// A stand-in for `claude -p --output-format json`, for offline tests only.
// Reads the prompt from stdin, records what it got, and answers with one JSON result.
//   prompt contains SLOW  -> sleeps 60 s (to test stop, lock and the time cap)
//   prompt contains LEAK  -> the answer carries a fake API key, a test card and FAKE_LEAK_VALUE
//   prompt contains DENY  -> the result lists a denied Bash call
import fs from 'node:fs';

const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('0.0.0 (fake claude)'); process.exit(0); }

const prompt = fs.readFileSync(0, 'utf8');
const i = args.indexOf('--resume');
const resume = i >= 0 ? args[i + 1] : null;
if (process.env.FAKE_CLAUDE_LOG) {
  const flowVars = Object.keys(process.env).filter((k) => k.startsWith('FLOW_') || k.startsWith('MAKERS_WA_'));
  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ args, cwd: process.cwd(), prompt, pid: process.pid, flowVars }) + '\n');
}
if (prompt.includes('SLOW')) await new Promise((r) => setTimeout(r, 60000));

let result = 'תשובה: ' + prompt;
if (prompt.includes('LEAK')) {
  result += '\nkey sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123\ncard 4111 1111 1111 1111\nvalue ' + (process.env.FAKE_LEAK_VALUE || '');
}
process.stdout.write(JSON.stringify({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result,
  session_id: resume || 'sess-' + Date.now(),
  num_turns: 1,
  permission_denials: prompt.includes('DENY') ? [{ tool_name: 'Bash', tool_input: { command: 'ls' } }] : [],
}));
