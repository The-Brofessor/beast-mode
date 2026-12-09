/* The rule check for pull requests.

   Some things in this project change only on the owner's word: what leaves
   the phone, the keys, the contract versions, how a day is counted, and the
   tests that pin those rules. A pull request that touches one of them must
   say so, in a line of its description that starts with "Rule change:" and
   says what changed and who approved it. Without that line this script
   fails.

   It exists because a pull request once reversed a written rule and deleted
   the rule from the README in the same change, with nobody told.

   Run by .github/workflows/rules.yml. By hand:
     node tools/rule-check.mjs <base-ref>      (PR_BODY holds the description)

   The same file is in beast-mode and brofessor-coach; only PROTECTED and
   RULE_TESTS differ. */

import { execFileSync } from 'node:child_process';

// Files whose every change is a rule change.
const PROTECTED = [
  /^AGENTS\.md$/,
  /^\.github\//,
  /^tools\/rule-check\.mjs$/,
  /^rules\.test\.js$/,
  /^rules\.hosts\.txt$/
];
// Files where tests named "rule:" live. Removing or renaming one is a rule
// change; adding one is not.
const RULE_TESTS = ['rules.test.js', 'app.test.js'];

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });

export function ruleTitles(text) {
  const out = [];
  const re = /^test\((['"`])(rule: .*?)\1\s*,/gm;
  let m;
  while ((m = re.exec(String(text || '')))) out.push(m[2]);
  return out;
}

export function check({ changed, before, after, body }) {
  const reasons = [];
  for (const file of changed) {
    if (PROTECTED.some(re => re.test(file))) reasons.push(file + ' changed');
  }
  for (const file of RULE_TESTS) {
    const kept = new Set(ruleTitles(after[file]));
    for (const title of ruleTitles(before[file])) {
      if (!kept.has(title)) reasons.push('the test "' + title + '" was removed or renamed in ' + file);
    }
  }
  const said = /^\s*Rule change:\s*\S.{9,}/im.test(String(body || ''));
  return { reasons, said, ok: !reasons.length || said };
}

function main() {
  const base = process.argv[2] || 'origin/main';
  const changed = git('diff', '--name-only', base + '...HEAD').split('\n').map(s => s.trim()).filter(Boolean);
  const before = {}, after = {};
  for (const file of RULE_TESTS) {
    try { before[file] = git('show', base + ':' + file); } catch { before[file] = ''; }
    try { after[file] = git('show', 'HEAD:' + file); } catch { after[file] = ''; }
  }
  const r = check({ changed, before, after, body: process.env.PR_BODY || '' });
  if (!r.reasons.length) { console.log('No rule is touched by this change.'); return; }
  console.log('This change touches a rule:');
  for (const why of r.reasons) console.log('  - ' + why);
  if (r.said) { console.log('The description has a "Rule change:" line. Passing.'); return; }
  console.error('\nAdd a line to the pull request description that starts with "Rule change:" and says');
  console.error('what changed and who approved it. See AGENTS.md. Until then this check fails.');
  process.exit(1);
}

if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('tools/rule-check.mjs')) main();
