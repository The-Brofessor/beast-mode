// native.js against a stand-in for the iPhone shell: a fake Capacitor with
// Preferences and App, and a fake localStorage. Node's runner only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'native.js'), 'utf8');

function fakeStorage(init) {
  const data = new Map(Object.entries(init || {}));
  function Storage() {}
  Storage.prototype.getItem = function (k) { return data.has(k) ? data.get(k) : null; };
  Storage.prototype.setItem = function (k, v) { data.set(k, String(v)); };
  Storage.prototype.removeItem = function (k) { data.delete(k); };
  Storage.prototype.key = function (i) { return Array.from(data.keys())[i] || null; };
  const ls = new Storage();
  Object.defineProperty(ls, 'length', { get: () => data.size });
  return { Storage, ls, data };
}

function run({ native = true, prefs = {}, local = {}, launchUrl = null, slow = 0, fastTimeout = false, extra = {}, info = null } = {}) {
  const store = new Map(Object.entries(prefs));
  const listeners = {};
  const Preferences = {
    keys: async () => ({ keys: Array.from(store.keys()) }),
    get: async ({ key }) => { if (slow) await new Promise((r) => setTimeout(r, slow)); return { value: store.has(key) ? store.get(key) : null }; },
    set: async ({ key, value }) => { store.set(key, value); },
    remove: async ({ key }) => { store.delete(key); }
  };
  const App = {
    getLaunchUrl: async () => (launchUrl ? { url: launchUrl } : {}),
    addListener: (name, fn) => { listeners[name] = fn; },
    ...(info ? { getInfo: async () => info } : {})
  };
  const { Storage, ls, data } = fakeStorage(local);
  const reloads = [];
  const win = {
    Storage, localStorage: ls, Promise, Date,
    setTimeout: fastTimeout ? (fn, ms) => setTimeout(fn, ms === 3000 ? 0 : ms) : setTimeout,
    location: { reload: () => reloads.push(1) },
    Capacitor: native ? { isNativePlatform: () => true, registerPlugin: (n) => ({ Preferences, App, ...extra })[n] } : undefined
  };
  win.window = win;
  vm.runInNewContext(SRC, win);
  return { win, store, data, listeners, reloads, native: win.BeastNative };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test('on the web it does nothing and is ready at once', async () => {
  const { native, data } = run({ native: false, local: { 'bm2.client': 'x' } });
  assert.strictEqual(native.isNative, false);
  await native.ready;
  assert.strictEqual(data.get('bm2.client'), 'x');
});

test('what iOS kept is read back before boot, and wins over the web view', async () => {
  const { native, data } = run({ prefs: { 'bm2.client': 'kept', other: 'z' }, local: { 'bm2.client': 'stale' } });
  await native.ready;
  assert.strictEqual(data.get('bm2.client'), 'kept');
  assert.strictEqual(data.has('other'), false, 'only bm2 keys come back');
});

test('the first run copies the web view into Preferences once', async () => {
  const { native, store } = run({ local: { 'bm2.client': 'a', 'bm2.prefs': 'b', unrelated: 'c' } });
  await native.ready;
  assert.strictEqual(store.get('bm2.client'), 'a');
  assert.strictEqual(store.get('bm2.prefs'), 'b');
  assert.strictEqual(store.has('unrelated'), false);
});

test('after boot, bm2 writes and removals reach Preferences; others do not', async () => {
  const { native, win, store } = run();
  await native.ready;
  win.localStorage.setItem('bm2.client', '{"v":2}');
  win.localStorage.setItem('scratch', '1');
  await tick();
  assert.strictEqual(store.get('bm2.client'), '{"v":2}');
  assert.strictEqual(store.has('scratch'), false);
  win.localStorage.removeItem('bm2.client');
  await tick();
  assert.strictEqual(store.has('bm2.client'), false);
});

test('the link that launched the app is handed over once, even if reported twice', async () => {
  const url = 'https://app.thebrofessor.coach/#intake=abc';
  const { native, listeners } = run({ launchUrl: url });
  const got = [];
  listeners.appUrlOpen({ url });           // before the app listens: it waits
  native.onLink((u) => got.push(u));
  await tick();
  assert.deepStrictEqual(got, [url]);
});

test('a link tapped while the app is open is handed over', async () => {
  const { native, listeners } = run();
  const got = [];
  native.onLink((u) => got.push(u));
  listeners.appUrlOpen({ url: 'https://thebrofessor.coach/p/chris' });
  assert.deepStrictEqual(got, ['https://thebrofessor.coach/p/chris']);
});

test('when the wait runs out, nothing the app writes reaches the kept copy until it is read back, then the app starts again', async () => {
  const { native, win, store, reloads } = run({ prefs: { 'bm2.client': 'kept' }, slow: 30, fastTimeout: true });
  await native.ready;                       // timed out: the app boots on an empty web view
  win.localStorage.setItem('bm2.client', 'empty-app');
  await tick();
  assert.strictEqual(store.get('bm2.client'), 'kept', 'the early write did not overwrite the kept copy');
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(win.localStorage.getItem('bm2.client'), 'kept');
  assert.strictEqual(reloads.length, 1, 'started again on the kept copy');
});

// ── Reminders the phone schedules by itself ────────────────────────────────

function fakeLocal({ display = 'granted', pending = [] } = {}) {
  const calls = [];
  let waiting = pending.slice();
  return {
    calls,
    waiting: () => waiting,
    plugin: {
      getPending: async () => ({ notifications: waiting.map((n) => ({ id: n.id })) }),
      cancel: async ({ notifications }) => {
        calls.push(['cancel', notifications.map((n) => n.id)]);
        const gone = new Set(notifications.map((n) => n.id));
        waiting = waiting.filter((n) => !gone.has(n.id));
      },
      checkPermissions: async () => ({ display }),
      schedule: async ({ notifications }) => { calls.push(['schedule', notifications]); waiting = waiting.concat(notifications); }
    }
  };
}

const soon = (days, hhmm) => {
  const d = new Date(Date.now() + days * 86400000);
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + hhmm;
};

test('setReminders replaces whatever was waiting with the new list', async () => {
  const local = fakeLocal({ pending: [{ id: 1 }, { id: 2 }, { id: 3 }] });
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  const n = await native.setReminders([{ at: soon(1, '06:30'), text: 'Zone 2, fasted, due by 6:30am' }, { at: soon(1, '21:00'), text: 'Floss, due by 9pm' }]);
  assert.strictEqual(n, 2);
  assert.deepStrictEqual(local.calls[0], ['cancel', [1, 2, 3]]);
  const sent = local.calls[1][1];
  assert.deepStrictEqual(sent.map((x) => x.id), [1, 2]);
  assert.strictEqual(sent[0].title, 'Beast Mode');
  assert.strictEqual(sent[0].body, 'Zone 2, fasted, due by 6:30am');
  assert.strictEqual(sent[0].schedule.at.getHours(), 6, 'the time is the phone’s own clock time');
  assert.strictEqual(sent[0].schedule.at.getMinutes(), 30);
  assert.strictEqual(local.waiting().length, 2);
});

test('setReminders with nothing to say clears the queue and schedules nothing', async () => {
  const local = fakeLocal({ pending: [{ id: 1 }] });
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  assert.strictEqual(await native.setReminders([]), 0);
  assert.deepStrictEqual(local.calls, [['cancel', [1]]]);
});

test('setReminders drops a past time, a bad time and an empty text', async () => {
  const local = fakeLocal();
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  const n = await native.setReminders([{ at: '2020-01-01T06:30', text: 'old' }, { at: 'tomorrow', text: 'bad' },
    { at: soon(1, '06:30'), text: '' }, { at: soon(2, '06:30'), text: 'kept' }]);
  assert.strictEqual(n, 1);
  assert.deepStrictEqual(local.calls[0][1].map((x) => x.body), ['kept']);
});

test('setReminders schedules nothing without permission, and never rejects', async () => {
  const denied = fakeLocal({ display: 'denied' });
  const a = run({ extra: { LocalNotifications: denied.plugin } });
  await a.native.ready;
  assert.strictEqual(await a.native.setReminders([{ at: soon(1, '06:30'), text: 'x' }]), 0);
  assert.strictEqual(denied.calls.length, 0);

  const broken = { getPending: async () => { throw new Error('iOS said no'); } };
  const b = run({ extra: { LocalNotifications: broken } });
  await b.native.ready;
  assert.strictEqual(await b.native.setReminders([{ at: soon(1, '06:30'), text: 'x' }]), 0);
  // A failure does not jam the queue for the next call.
  const c = run({ native: false });
  assert.strictEqual(await c.native.setReminders([{ at: soon(1, '06:30'), text: 'x' }]), 0, 'on the web: nothing');
});

test('two setReminders calls in a row run one after the other, and the last list wins', async () => {
  const local = fakeLocal();
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  const first = native.setReminders([{ at: soon(1, '06:30'), text: 'one' }, { at: soon(1, '21:00'), text: 'two' }]);
  const second = native.setReminders([{ at: soon(1, '21:00'), text: 'two' }]);
  await Promise.all([first, second]);
  assert.deepStrictEqual(local.waiting().map((x) => x.body), ['two']);
});

test('after a failed call the next setReminders still schedules', async () => {
  const local = fakeLocal();
  let fail = true;
  const real = local.plugin.getPending;
  local.plugin.getPending = async () => { if (fail) { fail = false; throw new Error('iOS said no'); } return real(); };
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  assert.strictEqual(await native.setReminders([{ at: soon(1, '06:30'), text: 'x' }]), 0);
  assert.strictEqual(await native.setReminders([{ at: soon(1, '06:30'), text: 'x' }]), 1);
});

test('an empty list clears what was waiting, as after an account is deleted', async () => {
  const local = fakeLocal({ pending: [{ id: 1 }, { id: 2 }] });
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  assert.strictEqual(await native.setReminders([]), 0);
  assert.strictEqual(local.waiting().length, 0);
});

test('the build number is read from iOS for the daily status, and is empty on the web or in an older shell', async () => {
  const a = run({ info: { name: 'Beast Mode', id: 'coach.thebrofessor.beastmode', build: '57', version: '1.0.2' } });
  assert.strictEqual(a.native.build, '', 'empty until iOS answers');
  await tick();
  assert.strictEqual(a.native.build, '57');
  const old = run({});
  await tick();
  assert.strictEqual(old.native.build, '', 'a shell whose App plugin has no getInfo');
  const web = run({ native: false });
  await tick();
  assert.strictEqual(web.native.build, '');
});

test('the end of a rest is its own notification: the reminders leave it alone, and it can be taken back', async () => {
  const local = fakeLocal({ pending: [{ id: 1 }] });
  const { native } = run({ extra: { LocalNotifications: local.plugin } });
  await native.ready;
  await native.restAlert(Date.now() + 180000, 'Rest is over.', true);
  assert.strictEqual(local.waiting()[1].sound, 'rest-bell.wav', 'iOS is silent unless a sound is named');
  assert.ok(require('node:fs').existsSync(require('node:path').join(__dirname, 'rest-bell.wav')), 'and the bell is there to play');
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, 'native/tools/build-www.js'), 'utf8'), /'rest-bell\.wav'/, 'and goes in the iPhone build');
  assert.strictEqual(local.waiting()[1].silent, true, 'not shown over the open app, which rings it itself');
  assert.deepStrictEqual(local.waiting().map((x) => x.id), [1, 901]);
  await native.setReminders([]);
  assert.deepStrictEqual(local.waiting().map((x) => x.id), [901], 'a tick in the middle of a rest does not cancel it');
  await native.restAlert(Date.now() + 210000, 'Rest is over.');
  assert.strictEqual(local.waiting().length, 1, 'more time replaces it');
  assert.strictEqual(local.waiting()[0].sound, undefined, 'Sounds is off: no sound');
  await native.restAlert(0);
  assert.strictEqual(local.waiting().length, 0);
  const denied = fakeLocal({ display: 'denied' });
  const b = run({ extra: { LocalNotifications: denied.plugin } });
  await b.native.ready;
  await b.native.restAlert(Date.now() + 180000, 'x');
  assert.strictEqual(denied.waiting().length, 0);
});
