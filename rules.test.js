/* Rules that change only on the owner's word (AGENTS.md).

   Each test here pins one. If one fails, the code is wrong, not the test.
   Changing or removing a test in this file needs a "Rule change:" line in
   the pull request description (tools/rule-check.mjs). */

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const Core = require('./beast-core.js');

const page = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

test('rule: the contract versions an installed app and the server must agree on', () => {
  // Changing one of these locks out, or re-asks, every installed app. The
  // iPhone app updates later than the web app, so it needs a plan for the
  // phones that still carry the old value, and the owner's word.
  assert.strictEqual(Core.PAYLOAD_VERSION, 2);
  assert.strictEqual(Core.CONSENTS[1].version, 'c1-2026-09-22');
  assert.strictEqual(Core.CONSENTS[2].version, 'c2-2026-09-22');
  assert.strictEqual(Core.WELCOME.version, 'w4-2026-12-08');
});

test('rule: the app talks to its own servers and nobody else', () => {
  // A new host is something new leaving the phone.
  const hosts = new Set();
  const re = /https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi;
  const script = page.slice(page.indexOf('<script'));
  let m;
  while ((m = re.exec(script))) hosts.add(m[1].toLowerCase());
  const known = fs.readFileSync(path.join(__dirname, 'rules.hosts.txt'), 'utf8')
    .split(/\r?\n/).map(s => s.trim()).filter(s => s && s[0] !== '#');
  const fresh = [...hosts].filter(h => !known.includes(h)).sort();
  assert.deepStrictEqual(fresh, [], 'a host the app did not name before: ' + fresh.join(', '));
});

test('rule: the keys from a plan link are swapped before anything else is sent', () => {
  const boot = page.slice(page.indexOf('function boot()'), page.indexOf('function boot()') + 1600);
  const claim = boot.indexOf('claimKeys()');
  assert.ok(claim > 0, 'boot swaps the keys');
  assert.ok(boot.indexOf('sendStatus()') > boot.indexOf('var afterKeys'), 'the status waits for the swap');
  assert.ok(boot.indexOf('checkForPlan()') > boot.indexOf('var afterKeys'), 'and so does the plan fetch');
  assert.match(page, /function takeLinkKey\(kind, incoming\)/);
});

test('rule: a calendar date is never taken from toISOString', () => {
  // toISOString is UTC: late in the evening it is already tomorrow. It is
  // fine for a timestamp, never for the day something happened.
  const bad = page.split(/\r?\n/).filter(l => /toISOString\(\)\.(slice|substr|substring)\(0,\s*10\)/.test(l));
  assert.deepStrictEqual(bad, []);
});
