'use strict';

/* The client app's page logic, run for real.

   index.html keeps the app in one inline script. This file runs that script
   in a node:vm context beside the real beast-core.js, lz-string.min.js and
   barcode.js, with a small fake browser around it, so the screens are drawn
   and the buttons pressed by the page's own code.

   Three tiers, then two guards:
     1. Every seeded state boots and every tab draws, with no "undefined",
        "NaN" or "[object Object]" on the screen.
     2. Every onclick on those screens runs without throwing, and so does
        every onclick of a sheet it opens (one level deep).
     3. A few flows, asserting on the saved state and on what was sent.
     4. Storage size after a year of use, and "no promise without code".

   A case marked `todo` is a real fault in index.html found by this file. It
   is listed here rather than fixed or hidden.

   Run: node --test */

const test = require('node:test');
const assert = require('node:assert');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// ── the page, read once ───────────────────────────────────────────────────

const HTML = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
// Each inline script keeps its place in the file, so a stack trace from the
// page names the real line of index.html.
const INLINE = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => ({
  code: m[1], line: HTML.slice(0, m.index).split('\n').length - 1
}));
const script = (code, name, line) => new vm.Script(code, { filename: name, lineOffset: line || 0 });
const read = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const SCRIPTS = {
  lz: script(read('lz-string.min.js'), 'lz-string.min.js'),
  core: script(read('beast-core.js'), 'beast-core.js'),
  barcode: script(read('barcode.js'), 'barcode.js'),
  inline: INLINE.map(s => script(s.code, 'index.html', s.line))
};
const APP_CODE = INLINE.map(s => s.code).join('\n');
const HANDLERS = new Map();   // an onclick's text -> its compiled script

// One time zone for this file, whatever the machine is set to, so every run
// reads the same. A zone west of Greenwich on purpose: a date taken from
// toISOString() instead of BeastCore.todayLocal() is wrong there by evening.
process.env.TZ = process.env.APP_TEST_TZ || 'America/New_York';

// Wednesday 9 December 2026, noon. The page's clock stands here.
const NOW = new Date(2026, 11, 9, 12, 0, 0).getTime();
const DAY_MS = 86400000;
const TODAY = '2026-12-09';

const decode = s => s.replace(/&#39;/g, "'").replace(/&#x27;/gi, "'").replace(/&quot;/g, '"')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

// ── a small fake browser ──────────────────────────────────────────────────

// The opening tag that carries id="x" in a piece of HTML, quotes respected.
function findTag(html, id) {
  const at = html.indexOf(' id="' + id + '"');
  if (at === -1) return null;
  const start = html.lastIndexOf('<', at);
  let end = start, quoted = false;
  for (; end < html.length; end++) {
    const ch = html[end];
    if (ch === '"') quoted = !quoted;
    else if (ch === '>' && !quoted) break;
  }
  const open = html.slice(start, end + 1);
  const name = (open.match(/^<([a-zA-Z0-9]+)/) || [])[1] || 'div';
  const attrs = {};
  for (const m of open.matchAll(/\s([\w-]+)(?:="([^"]*)")?/g)) attrs[m[1]] = m[2] === undefined ? '' : decode(m[2]);
  // Its closing tag, counting any of the same name opened inside it.
  let close = -1;
  if (!/^(input|img|br|hr|meta|link)$/i.test(name)) {
    const each = new RegExp('<(/?)' + name + '\\b', 'gi');
    each.lastIndex = end;
    for (let depth = 1, m; depth && (m = each.exec(html));) {
      depth += m[1] ? -1 : 1;
      if (!depth) close = m.index;
    }
  }
  const inner = close === -1 ? '' : html.slice(end + 1, close);
  return { name: name.toLowerCase(), attrs, inner, innerStart: end + 1, innerEnd: close === -1 ? end + 1 : close };
}

function makeElement(tagName) {
  const el = {
    tagName: String(tagName || 'div').toUpperCase(), id: '', className: '',
    innerHTML: '', textContent: '', value: '', checked: false, disabled: false, files: [],
    offsetHeight: 0, offsetWidth: 0, scrollHeight: 0, scrollTop: 0, clientHeight: 0,
    dataset: {}, children: [], _attrs: {},
    style: { setProperty() {}, removeProperty() {}, getPropertyValue() { return ''; } },
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    focus() {}, blur() {}, click() { el._clicked = (el._clicked || 0) + 1; }, select() {},
    remove() { if (el._parent) el._parent.removeChild(el); },
    scrollIntoView() {}, setSelectionRange() {}, play() { return Promise.resolve(); }, pause() {},
    addEventListener() {}, removeEventListener() {},
    setAttribute(k, v) { el._attrs[k] = String(v); }, getAttribute(k) { return k in el._attrs ? el._attrs[k] : null; },
    removeAttribute(k) { delete el._attrs[k]; }, hasAttribute(k) { return k in el._attrs; },
    appendChild(c) { el.children.push(c); c._parent = el; return c; },
    removeChild(c) { el.children = el.children.filter(x => x !== c); c._parent = null; return c; },
    insertAdjacentHTML(where, html) { el.innerHTML += html; },
    querySelector(sel) { return /^[a-z]+$/.test(sel) && el.innerHTML.indexOf('<' + sel) !== -1 ? makeElement(sel) : null; },
    querySelectorAll() { return []; },
    closest() { return null; }, contains() { return false; },
    getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
    getContext() { return { drawImage() {}, getImageData() { return { data: new Uint8ClampedArray(4), width: 1, height: 1 }; } }; },
    toDataURL() { return 'data:image/jpeg;base64,AAAA'; }
  };
  return el;
}

/* loadApp(seed, opts): the app, booted.

   seed  what is in localStorage before the page loads: null for a new phone,
         a state object or JSON string for bm2.client, or { 'bm2.client':
         ..., 'bm2.prefs': ... } to set several keys.
   opts  now        the clock, in ms (default: NOW). app.clock.t moves it.
         hash       location.hash at load, for a tapped link.
         routes     { '/report': { status, body } }: canned answers by the
                    end of the URL's path. Anything else is an empty 200.
         offline    every fetch rejects.
         confirm    what confirm() answers (default true).
         quota      localStorage.setItem throws, as a full phone does.
         standalone the page believes it is on the home screen.
         userAgent  navigator.userAgent.
         session    what is in sessionStorage before the page loads.
         worker     the browser has service workers: { controller: true }
                    when one already runs this page. What the page listens
                    for is kept in T.swListeners.
         native     the page is inside the iPhone app: { build: '57' }.

   Returns the vm context (every page function and top-level var is a
   property of it), with a few extras under `T`. */
function loadApp(seed, opts) {
  opts = opts || {};
  const store = new Map();
  if (seed && typeof seed === 'object' && Object.keys(seed).some(k => /^bm2\./.test(k))) {
    for (const k of Object.keys(seed)) store.set(k, typeof seed[k] === 'string' ? seed[k] : JSON.stringify(seed[k]));
  } else if (seed) store.set('bm2.client', typeof seed === 'string' ? seed : JSON.stringify(seed));

  const T = {
    store, fetches: [], timers: new Map(), timerSeq: 0, toasts: [], confirms: 0, fieldReads: 0, alerts: [], copied: [], opened: [],
    confirmAnswer: opts.confirm !== false, quota: !!opts.quota, setItemCalls: 0, setItemThrows: 0,
    offline: !!opts.offline, routes: opts.routes || {},
    session: new Map(Object.entries(opts.session || {})), swListeners: {}, docListeners: {}
  };
  const sessionStorage = {
    getItem(k) { return T.session.has(k) ? T.session.get(k) : null; },
    setItem(k, v) { T.session.set(k, String(v)); },
    removeItem(k) { T.session.delete(k); }
  };

  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) {
      T.setItemCalls++;
      if (T.quota) { T.setItemThrows++; const e = new Error('The quota has been exceeded.'); e.name = 'QuotaExceededError'; throw e; }
      store.set(k, String(v));
    },
    removeItem(k) { store.delete(k); },
    key(i) { return [...store.keys()][i] || null; },
    get length() { return store.size; }
  };

  // The three elements the page itself holds; everything else is found in
  // what the app has drawn into them, so an element that is not on the
  // screen is null here too, as it is in a browser.
  const fixed = { root: makeElement('div'), sheet: makeElement('div'), toast: makeElement('div') };
  const drawn = {};      // id -> { el, html } for elements inside root or sheet
  Object.defineProperty(fixed.toast, 'textContent', {
    get() { return T.toasts[T.toasts.length - 1] || ''; }, set(v) { T.toasts.push(String(v)); }
  });
  function getElementById(id) {
    if (fixed[id]) return fixed[id];
    // What the page appended to the body itself: the rank-up screen.
    const over = body.children.find(c => c.id === id);
    if (over) return over;
    for (const host of [fixed.sheet, fixed.root]) {
      const html = host.innerHTML;
      const tag = findTag(html, id);
      if (!tag) continue;
      const kept = drawn[id];
      if (kept && kept.html === html) return kept.el;
      const el = makeElement(tag.name);
      el.id = id; el._attrs = tag.attrs; el.className = tag.attrs.class || '';
      if (tag.name === 'select') {
        const options = [...tag.inner.matchAll(/<option value="([^"]*)"( selected)?/g)];
        const picked = options.find(o => o[2]) || options[0];
        el.value = picked ? decode(picked[1]) : '';
      } else if (tag.name === 'textarea') el.value = decode(tag.inner);
      else if (tag.name === 'input') { el.value = tag.attrs.value || ''; el.checked = 'checked' in tag.attrs; }
      if (/^(input|textarea|select)$/.test(tag.name)) {
        // As drawn, the way a browser keeps it beside what is typed since.
        el.type = tag.name === 'input' ? (tag.attrs.type || 'text') : tag.name;
        el.defaultValue = el.value; el.defaultChecked = el.checked;
        // Counted, so a test can tell whether a button read any field.
        let typed = el.value;
        Object.defineProperty(el, 'value', { get() { T.fieldReads++; return typed; }, set(v) { typed = String(v); } });
      } else {
        // What the page writes into it shows on the screen it is part of,
        // so the buttons in a list of search results are found and pressed.
        const write = inner => {
          const now = findTag(host.innerHTML, id);
          if (!now) return;
          host.innerHTML = host.innerHTML.slice(0, now.innerStart) + inner + host.innerHTML.slice(now.innerEnd);
          // The other elements of this screen are still themselves.
          for (const k of Object.keys(drawn)) if (drawn[k].host === host) drawn[k].html = host.innerHTML;
        };
        const readInner = () => { const now = findTag(host.innerHTML, id); return now ? now.inner : ''; };
        Object.defineProperty(el, 'innerHTML', { get: readInner, set: v => write(String(v)) });
        Object.defineProperty(el, 'textContent', {
          get: () => decode(readInner().replace(/<[^>]*>/g, '')),
          set: v => write(String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))
        });
      }
      drawn[id] = { el, html, host };
      return el;
    }
    return null;
  }

  const body = makeElement('body');
  const documentElement = makeElement('html');
  // Only the one shape the page asks for: every element carrying a data-
  // attribute, e.g. '[data-val]', with its dataset and typed value.
  function querySelectorAll(sel) {
    // Every field on the screen that carries an id (the page asks for these
    // to see whether anything typed would be lost by a redraw or a reload).
    // A drawn <select> has no option list here, so only inputs and text
    // areas can read as changed.
    if (/^input,\s*textarea,\s*select$/.test(sel)) {
      const fields = [];
      for (const host of [fixed.sheet, fixed.root]) {
        for (const t of host.innerHTML.matchAll(/<(?:input|textarea|select)\b(?:[^>"]|"[^"]*")*?\sid="([^"]+)"/g)) {
          const el = getElementById(decode(t[1]));
          if (el) fields.push(el);
        }
      }
      return fields;
    }
    const m = /^\[data-([\w-]+)\]$/.exec(sel);
    if (!m) return [];
    const out = [];
    for (const host of [fixed.sheet, fixed.root]) {
      for (const t of host.innerHTML.matchAll(/<([a-zA-Z0-9]+)((?:[^>"]|"[^"]*")*)>/g)) {
        if (t[2].indexOf(' data-' + m[1] + '="') === -1) continue;
        const el = makeElement(t[1]);
        for (const a of t[2].matchAll(/\s([\w-]+)(?:="([^"]*)")?/g)) {
          const v = a[2] === undefined ? '' : decode(a[2]);
          el._attrs[a[1]] = v;
          if (a[1].indexOf('data-') === 0) el.dataset[a[1].slice(5)] = v;
          if (a[1] === 'value') el.value = v;
          if (a[1] === 'id') el.id = v;
        }
        // The same element as getElementById gives, so a typed value is seen.
        out.push(el.id && getElementById(el.id) ? Object.assign(getElementById(el.id), { dataset: el.dataset }) : el);
      }
    }
    return out;
  }
  const document = {
    getElementById, body, documentElement, activeElement: body, hidden: false, visibilityState: 'visible',
    createElement: makeElement, removeEventListener() {},
    // Kept, never fired on their own: a test calls T.docListeners[type].
    addEventListener(type, fn) { (T.docListeners[type] = T.docListeners[type] || []).push(fn); },
    querySelector() { return null; }, querySelectorAll,
    execCommand() { return true; }
  };

  const respond = url => {
    const p = String(url).replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '');
    const key = Object.keys(T.routes).find(k => p === k || p.endsWith(k));
    const r = key ? T.routes[key] : null;
    const status = (r && r.status) || 200;
    const data = r && r.body !== undefined ? r.body : {};
    const headerMap = {};
    if (r && r.headers) {
      for (const k of Object.keys(r.headers)) headerMap[String(k).toLowerCase()] = String(r.headers[k]);
    }
    let body = null;
    if (r && Array.isArray(r.chunks)) {
      const chunks = r.chunks.map(c => (typeof c === 'string' ? new TextEncoder().encode(c) : c));
      body = {
        getReader() {
          let i = 0;
          return {
            read() {
              if (i >= chunks.length) return Promise.resolve({ done: true });
              return Promise.resolve({ done: false, value: chunks[i++] });
            }
          };
        }
      };
    }
    return {
      ok: status < 400, status,
      headers: { get(name) { const v = headerMap[String(name || '').toLowerCase()]; return v == null ? null : v; } },
      body,
      json: async () => vm.runInContext('(' + JSON.stringify(data) + ')', ctx),
      text: async () => (typeof data === 'string' ? data : JSON.stringify(data))
    };
  };

  const ctx = {
    console, T,
    localStorage, sessionStorage, document,
    navigator: {
      userAgent: opts.userAgent || 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36',
      clipboard: { writeText(t) { T.copied.push(String(t)); return Promise.resolve(); } },
      vibrate() {}, onLine: true, language: 'en-US'
    },
    location: {
      hash: opts.hash || '', search: '', pathname: '/', origin: 'https://app.thebrofessor.coach',
      href: 'https://app.thebrofessor.coach/', host: 'app.thebrofessor.coach',
      reload() { T.opened.push('reload'); }, replace(u) { T.opened.push(String(u)); }, assign(u) { T.opened.push(String(u)); }
    },
    history: { replaceState() {}, pushState() {}, back() {} },
    fetch(url, init) {
      let sent = null;
      try { sent = init && init.body ? JSON.parse(init.body) : null; } catch (e) { sent = init.body; }
      T.fetches.push({ url: String(url), path: String(url).replace(/^https?:\/\/[^/]+/, ''), method: (init && init.method) || 'GET', body: sent, keepalive: !!(init && init.keepalive) });
      if (T.offline) return Promise.reject(new TypeError('Failed to fetch'));
      return Promise.resolve(respond(url));
    },
    // Timers are kept, never run on their own: T.runTimers() fires what is
    // waiting, so nothing happens behind a test's back.
    // Intervals (the camera's frame reader) are never run.
    setTimeout(fn) { T.timers.set(++T.timerSeq, fn); return T.timerSeq; },
    clearTimeout(id) { T.timers.delete(id); },
    setInterval() { return ++T.timerSeq; },
    clearInterval() {},
    requestAnimationFrame() { return 0; }, cancelAnimationFrame() {},
    matchMedia(q) {
      return { matches: !!opts.standalone && /standalone/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
    },
    getComputedStyle() { return { getPropertyValue() { return ''; } }; },
    confirm() { T.confirms++; return T.confirmAnswer; },
    alert(m) { T.alerts.push(String(m)); },
    prompt() { return null; },
    open(u) { T.opened.push(String(u)); return null; },
    scrollTo() {}, scrollBy() {}, scrollX: 0, scrollY: 0, innerWidth: 375, innerHeight: 812, devicePixelRatio: 3,
    screen: { width: 375, height: 812 },
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    URL, URLSearchParams, TextEncoder, TextDecoder, AbortController, atob, btoa,
    // Ids the length of a real UUID, the same on every run.
    crypto: {
      randomUUID() { T.uuids = (T.uuids || 0) + 1; return '00000000-0000-4000-8000-' + String(T.uuids).padStart(12, '0'); },
      // The device key. Counted, not random, so a run repeats.
      getRandomValues(a) { T.uuids = (T.uuids || 0) + 1; for (let i = 0; i < a.length; i++) a[i] = (T.uuids * 31 + i * 7) % 256; return a; }
    },
    Uint8Array, Uint8ClampedArray
  };
  if (opts.worker) {
    ctx.navigator.serviceWorker = {
      controller: opts.worker.controller ? {} : null,
      addEventListener(type, fn) { T.swListeners[type] = fn; },
      register() { return Promise.resolve({}); }, getRegistration() { return Promise.resolve(null); },
      ready: new Promise(() => {})
    };
  }
  if (opts.native) {
    ctx.BeastNative = {
      isNative: true, ready: Promise.resolve(), build: opts.native.build || '',
      onLink() {}, enablePush() { return Promise.reject(new Error('unavailable')); }, setReminders() { return Promise.resolve(0); }
    };
  }
  ctx.window = ctx;
  ctx.self = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);

  // A clock that stands still, and random numbers that repeat, inside the
  // page only. `new Date()` and Date.now() read T.clock.t.
  T.clock = { t: opts.now || NOW };
  T.rand = { seed: 20261209 };
  vm.runInContext(`(function () {
    var Real = Date, clock = T.clock, known = new Map();
    function Fixed(a, b, c, d, e, f, g) {
      if (!(this instanceof Fixed)) return new Real(clock.t).toString();
      // A real Date is handed back; the two share one prototype, so it is
      // an instance of this Date too.
      var n = arguments.length, key, t;
      if (n === 0) return new Real(clock.t);
      // The scoring makes the same few dates thousands of times a second
      // here; the instant each one names is worked out once.
      if (n === 1 && typeof a === 'string') key = a;
      else if (n === 3 && b >= 0 && b < 12 && c >= 1 && c < 32 && a > 1900 && a < 3000 &&
               a === (a | 0) && b === (b | 0) && c === (c | 0)) key = (a * 16 + b) * 32 + c;
      if (key !== undefined) {
        t = known.get(key);
        if (t === undefined) { t = (n === 1 ? new Real(a) : new Real(a, b, c)).getTime(); known.set(key, t); }
        return new Real(t);
      }
      return n === 1 ? new Real(a) : new Real(a, b, c === undefined ? 1 : c, d || 0, e || 0, f || 0, g || 0);
    }
    Fixed.prototype = Real.prototype;
    Fixed.now = function () { return clock.t; };
    Fixed.parse = Real.parse; Fixed.UTC = Real.UTC;
    Date = Fixed;
    var rand = T.rand;
    Math.random = function () { rand.seed = (rand.seed * 1664525 + 1013904223) % 4294967296; return rand.seed / 4294967296; };
  })()`, ctx);

  T.html = () => fixed.root.innerHTML;
  T.sheet = () => fixed.sheet.innerHTML;
  T.overlay = () => body.children.map(c => c.innerHTML).join('');
  // Everything a client could be looking at.
  T.screen = () => T.html() + T.sheet() + T.overlay();
  T.el = getElementById;
  T.state = () => JSON.parse(vm.runInContext('JSON.stringify(state)', ctx));
  T.saved = () => (store.has('bm2.client') ? JSON.parse(store.get('bm2.client')) : null);
  T.run = code => vm.runInContext(code, ctx);
  T.runTimers = () => {
    const due = [...T.timers.values()];
    T.timers.clear();
    for (const fn of due) fn();
  };
  // Lets every promise the page started come to rest. Nothing here waits on
  // the outside world (fetch answers at once, timers do not run), so by the
  // next turn of the event loop every chain has run to its end, and a
  // rejection nobody handled has been reported.
  T.settle = () => new Promise(r => setImmediate(r));
  // A handler, run as the browser runs an attribute: `this` is the element,
  // `event` is in scope. Returns whatever it returned (a promise, often).
  T.click = (code, self) => {
    ctx.__self = self || makeElement('button');
    ctx.__event = { target: ctx.__self, currentTarget: ctx.__self, key: 'Enter', type: 'click', preventDefault() {}, stopPropagation() {} };
    // A handler that is one expression gives its value back, so an async
    // function it started can be awaited and its failure seen.
    let compiled = HANDLERS.get(code);
    if (!compiled) {
      let body = code;
      try { new vm.Script('(' + code + '\n)'); body = 'return (' + code + '\n);'; } catch (e) { /* statements */ }
      compiled = new vm.Script('(function (event) { return (function () {\n' + body + '\n}).call(__self); })(__event)', { filename: 'onclick' });
      HANDLERS.set(code, compiled);
    }
    return compiled.runInContext(ctx);
  };
  // Typing into a field: the value goes in, then the field's own oninput
  // and onchange run, as they do under a thumb.
  T.type = (id, value) => {
    const el = getElementById(id);
    assert.ok(el, 'the field ' + id + ' is on the screen');
    el.value = String(value);
    for (const on of ['oninput', 'onchange']) if (el._attrs[on]) T.click(el._attrs[on], el);
    return el;
  };

  SCRIPTS.lz.runInContext(ctx);
  SCRIPTS.core.runInContext(ctx);
  SCRIPTS.barcode.runInContext(ctx);
  const mine = new Set(Object.keys(ctx));     // everything after this is the page's own
  for (const s of SCRIPTS.inline) s.runInContext(ctx);

  /* The same phone again, without building a new one. A page run for the
     first time in a new context is slow (nothing is compiled yet) and every
     draw of a screen re-scores the whole log, and tier 2 wants a phone at a
     given screen for every button. So it keeps one phone per seed and puts
     it back where it was: T.snapshot() takes the phone as it stands (what
     is stored, every page variable that holds data, and what is drawn),
     T.restore(snap) puts all of that back without running any page code.
     Constants (ALL_CAPS) and variables holding browser objects are left
     alone. A fault found on a restored phone is always checked again on a
     new one before it is reported. */
  const hasFunction = v => typeof v === 'function' ||
    (!!v && typeof v === 'object' && Object.keys(v).some(k => hasFunction(v[k])));
  const parse = vm.runInContext('JSON.parse', ctx);   // the page's own, so what it makes is the page's kind of object
  T.snapshot = () => {
    const vars = [];
    for (const k of Object.keys(ctx)) {
      if (mine.has(k) || /^(__|[A-Z][A-Z0-9_]*$)/.test(k)) continue;
      const v = ctx[k];
      if (hasFunction(v)) continue;
      vars.push(v !== null && typeof v === 'object' ? [k, JSON.stringify(v), true] : [k, v, false]);
    }
    return { vars, store: new Map(store), clock: T.clock.t, seed: T.rand.seed, uuids: T.uuids || 0,
             hash: ctx.location.hash, href: ctx.location.href, routes: T.routes, offline: T.offline,
             root: fixed.root.innerHTML, sheet: fixed.sheet.innerHTML,
             over: body.children.map(c => ({ tag: c.tagName, id: c.id, className: c.className, innerHTML: c.innerHTML })) };
  };
  T.restore = s => {
    store.clear();
    for (const [k, v] of s.store) store.set(k, v);
    for (const [k, v, json] of s.vars) ctx[k] = json ? parse(v) : v;
    T.clock.t = s.clock; T.rand.seed = s.seed; T.uuids = s.uuids;
    ctx.location.hash = s.hash; ctx.location.href = s.href;
    T.fetches.length = 0; T.toasts.length = 0; T.alerts.length = 0; T.copied.length = 0; T.opened.length = 0;
    T.timers.clear(); T.confirms = 0; T.fieldReads = 0; T.setItemCalls = 0; T.setItemThrows = 0;
    T.confirmAnswer = true; T.quota = false; T.offline = s.offline; T.routes = s.routes;
    fixed.root.innerHTML = s.root; fixed.sheet.innerHTML = s.sheet;
    body.children = [];
    for (const c of s.over) body.appendChild(Object.assign(makeElement(c.tag), { id: c.id, className: c.className, innerHTML: c.innerHTML }));
    for (const k of Object.keys(drawn)) delete drawn[k];
  };
  return ctx;
}

// ── a small synthetic plan, and the seeded phones ─────────────────────────

const Core = require('./beast-core.js');   // constants only; the page runs its own copy

const PLAN = {
  block: 1, clientId: 'c-test',
  profile: { name: 'Test Client' },
  budget: [
    { day: 'work', need: 60, found: 60, from: '30 min of TV. 30 min of scrolling.' },
    { day: 'off', need: 30, found: 30, from: '30 min of TV.' }
  ],
  items: [
    { name: 'Weigh-in', kind: 'habit', group: 'Morning', core: true, freq: 'daily', dueBy: '06:30' },
    { name: 'Creatine', kind: 'supplement', group: 'Morning', core: false, freq: 'daily', detail: { dosage: '5 g', timing: 'morning' } },
    { name: 'Breakfast', kind: 'meal', group: 'Breakfast', core: true, freq: 'daily', dueBy: '08:00',
      detail: { food: '3 eggs, 2 slices of toast.', calories: 450, protein: 30,
                swap1: '1 cup Greek yogurt, 1 banana.', swap2: 'Protein shake, 1 apple.', ingredients: '3 eggs; 2 slices bread' } },
    { name: 'Goblet squat', kind: 'exercise', group: 'Training', core: true, freq: 'weekly', days: [0, 1, 2, 3, 4], dueBy: '18:00',
      detail: { metric: 'sets_reps_weight', target: { sets: 3, reps: 10, weight: 40 } } },
    { name: 'Screens off', kind: 'habit', group: 'Evening', core: true, freq: 'daily', dueBy: '21:30' }
  ],
  goals: [
    { key: 'weight', text: '180 lbs by June 1', term: 'long', why: 'Feel better.',
      measure: { kind: 'weight', start: 190, target: 180, by: '2027-06-01' },
      months: [{ n: 1, target: 188, text: '188 lbs' }, { n: 2, target: 186, text: '186 lbs' }],
      weeks: [{ n: 1, target: 189.5, text: 'Weekly average 189.5 lbs' }, { n: 2, target: 189, text: 'Weekly average 189 lbs' },
              { n: 3, target: 188.5, text: 'Weekly average 188.5 lbs' }, { n: 4, target: 188, text: 'Weekly average 188 lbs' }] },
    { text: 'Sleep 7 hours', term: 'short' }
  ]
};
const TOKENS = { clientToken: 'tok-client-test', coachToken: 'tok-coach-test' };

const FOODS = {
  egg: { key: 'usda|egg', name: 'Egg, whole', src: 'usda', per100: { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }, serving: { grams: 50, label: '1 large' }, more: { sodium: 142, sugar: 0.4 } },
  oats: { key: 'usda|oats', name: 'Rolled oats', src: 'usda', per100: { calories: 379, protein: 13.2, carbs: 67.7, fat: 6.5 }, serving: { grams: 40, label: '1/2 cup' }, more: { fiber: 10.1, sugar: 1, sodium: 6 } },
  chicken: { key: 'usda|chicken', name: 'Chicken breast, cooked', src: 'usda', per100: { calories: 165, protein: 31, carbs: 0, fat: 3.6 }, more: { sodium: 74 } },
  rice: { key: 'usda|rice', name: 'White rice, cooked', brand: 'Test Brand', src: 'usda', per100: { calories: 130, protein: 2.7, carbs: 28.2, fat: 0.3 }, serving: { grams: 158, label: '1 cup' } },
  bar: { name: 'Protein bar', own: { calories: 200, protein: 20, carbs: 22, fat: 7 } }
};

const consentOnFile = () => {
  const at = new Date(NOW - 20 * DAY_MS).toISOString();
  return { ok: true, open: true, boss: null, consent: {
    1: { version: Core.CONSENTS[1].version, answer: 'yes', at }, 2: { version: Core.CONSENTS[2].version, answer: 'yes', at } } };
};
// What the coach worker answers, by path. A test passes its own to change one.
const ROUTES = {
  '/coach/status': { body: consentOnFile() },
  '/consent': { body: consentOnFile() },
  '/coach': { body: { reply: 'Aim for 30 g of protein at breakfast. Eggs and oats get you there.' } },
  '/food/search': { body: { foods: [FOODS.oats, FOODS.egg] } },
  '/report': { body: { ok: true } },
  '/status': { body: { ok: true } }
};

const onclicks = html => [...new Set([...html.matchAll(/\bonclick="([^"]*)"/g)].map(m => decode(m[1])))];
const idOf = (A, name) => A.T.state().items.filter(it => it.name === name)[0].id;
const food = (A, f) => A.BeastCore.cleanFood(A.T.run('(' + JSON.stringify(f) + ')'));

// Taps through the welcome (a plan with tokens) the way a client does.
async function answerWelcome(A) {
  await A.T.settle();                       // the server is asked first whether it was answered elsewhere
  A.pickWelcome('share', 'yes'); A.pickWelcome('nudges', 'yes'); A.pickWelcome('learn', 'yes');
  await A.finishWelcome();
}
// Taps through the first look: the slides, each goal card, the new day.
function walkFirstLook(A, stopAfter) {
  for (let i = 0; i < 20 && !A.state.goalsAgreedAt; i++) {
    if (stopAfter !== undefined && i >= stopAfter) return;
    const next = onclicks(A.T.html()).find(c => /^(lookNext|lookGotIt|finishLook)\(\)$/.test(c));
    assert.ok(next, 'the first look has a way forward at step ' + i);
    A.T.click(next);
  }
}

/* A phone with the plan on it, built by the app's own functions: the plan
   arrives as a setup code, the welcome and the first look are tapped
   through, and then `days` days are lived (ticks, a weigh-in, foods under a
   meal and as extras, water, a saved meal, a recipe, chat turns, the day
   sent). The last day is left half done. Returns what is in localStorage. */
async function buildPhone(o) {
  const days = o.days || 0;
  const A = loadApp(null, { now: NOW - days * DAY_MS - 5 * 3600000, routes: ROUTES });
  assert.strictEqual(A.importCode(A.BeastCore.encodePayload('setup', Object.assign({}, PLAN, o.tokens ? TOKENS : {}))), true);
  if (o.stop === 'welcome') return dump(A);
  if (o.tokens) await answerWelcome(A);
  if (o.stop === 'look') return dump(A);
  walkFirstLook(A);
  assert.ok(A.state.goalsAgreedAt, 'the plan started');
  if (!o.history) return dump(A);

  const id = n => idOf(A, n);
  const weigh = id('Weigh-in'), meal = id('Breakfast'), squat = id('Goblet squat');
  const start = A.T.clock.t;
  for (let d = 0; d <= days; d++) {
    A.T.clock.t = start + d * DAY_MS;
    const date = A.BeastCore.todayLocal(), last = d === days;
    A.go('today');
    const w = A.T.el('w-' + date);
    assert.ok(w, 'the weigh-in asks for a weight on ' + date);
    w.value = (190 - d * 0.2).toFixed(1);
    A.saveWeight(weigh, date);
    // Breakfast: the saved meal once, eggs and oats otherwise.
    A.openFoodFor(meal, date);
    if (d === 5) A.logSavedMeal(0);
    else { assert.ok(A.logFood(food(A, FOODS.egg), 3, 'serving')); assert.ok(A.logFood(food(A, FOODS.oats), 60, 'g')); }
    // Logging food under a meal ticks it (2.42.0), so these days are finished.
    assert.ok(A.BeastCore.isDone(A.state.log, meal, date), 'breakfast is ticked by the food logged under it');
    A.closeSheet();
    A.addWater(16);
    if (d === 2) {
      A.openMealSave(meal);
      A.T.el('meal-name').value = 'Usual breakfast';
      A.saveMealDraft();
    }
    if (!last) {
      A.toggleItem(id('Creatine'), date);
      if (A.BeastCore.isScheduled(A.findItem(squat), date)) { A.toggleItem(squat, date); A.saveAsPlanned(squat, date); }
      if (d % 5 !== 3) A.toggleItem(id('Screens off'), date);
      // Extras, not under any meal.
      A.openFoodAdd('');
      assert.ok(A.logFood(food(A, FOODS.chicken), 150, 'g'));
      assert.ok(A.logFood(food(A, FOODS.rice), 1.5, 'serving'));
      assert.ok(A.logFood(food(A, FOODS.bar), 1, 'serving'));
      A.closeSheet();
      A.addWater(16); A.addWater(16);
      if (d === 3) {
        A.openFoodAdd(''); A.openRecipe(true);
        A.recipeAddItem(); A.openFoodAmount(food(A, FOODS.chicken), 300, 'g'); A.saveFood();
        A.recipeAddItem(); A.openFoodAmount(food(A, FOODS.rice), 2, 'serving'); A.saveFood();
        A.T.el('recipe-name').value = 'Chicken and rice';
        A.T.el('recipe-servings').value = '2';
        A.saveRecipe();      // opens the amount sheet for one serving of it
        A.saveFood();
        A.closeSheet();
      }
      if (o.tokens && d % 3 === 0) { await A.askCoach('How much protein should I eat at breakfast?'); await A.T.settle(); }
      if (d !== days - 1) {
        A.openSendDay();
        A.T.el('gratitude').value = 'A good night of sleep';
        A.sendDay();
        await A.T.settle();
        A.closeSheet();
      }
    }
    A.closeRankUp();
  }
  return dump(A);
}
const dump = A => { const out = {}; for (const [k, v] of A.T.store) out[k] = v; return out; };

// A phone that has sent its intake and waits for a plan, with the coach open.
async function buildWaiting() {
  const A = loadApp(null, { routes: ROUTES });
  A.T.run("intake = { clientId: 'c-test', clientName: 'Test Client' }; openCoachFromIntake('tok-coach-test'); intake = null;");
  A.T.run('state.welcomeVersion = BeastCore.WELCOME.version; save();');
  A.go('coach');
  await A.T.settle();   // the coach status brings the consents
  return dump(A);
}

// Built once, on first use; every test then loads its own copy.
const SEEDS = {};
const SEED_RECIPES = {
  empty: async () => null,
  waiting: () => buildWaiting(),
  welcome: () => buildPhone({ tokens: true, stop: 'welcome' }),
  firstLook: () => buildPhone({ stop: 'look' }),
  day1: () => buildPhone({}),
  day1Token: () => buildPhone({ tokens: true }),
  mid: () => buildPhone({ tokens: true, days: 16, history: true }),
  midNoToken: () => buildPhone({ days: 16, history: true })
};
async function seed(name) {
  if (!(name in SEEDS)) SEEDS[name] = await SEED_RECIPES[name]();
  return SEEDS[name];
}
// A new phone holding that seed, booted, with everything it started finished.
async function open(name, opts) {
  const A = loadApp(await seed(name), Object.assign({ routes: ROUTES }, opts || {}));
  await A.T.settle();
  return A;
}
/* A phone at one screen: `sc.seed` booted, then `sc.steps` taken. With
   o.fresh that is done from nothing on a new phone. Otherwise the phone kept
   for that seed is put back to how it stood at that screen the first time
   (see T.snapshot), which is what makes tier 2 quick. Only for callers that
   are done with the last phone before they ask for the next. */
const KEPT = {};
async function at(sc, o) {
  o = o || {};
  if (o.fresh) {
    const B = await open(sc.seed, { confirm: o.confirm });
    if (sc.steps) await sc.steps(B);
    // What was sent and said on the way here is not this screen's doing.
    B.T.fetches.length = 0; B.T.toasts.length = 0;
    return B;
  }
  if (!KEPT[sc.seed]) { const K = await open(sc.seed); KEPT[sc.seed] = { A: K, booted: K.T.snapshot() }; }
  const A = KEPT[sc.seed].A;
  if (!sc.snap) {
    A.T.restore(KEPT[sc.seed].booted);
    if (sc.steps) await sc.steps(A);
    sc.snap = A.T.snapshot();
  }
  A.T.restore(sc.snap);
  A.T.confirmAnswer = o.confirm !== false;
  return A;
}

// ── what must never be on a screen ────────────────────────────────────────

// Handlers are code, not something a client reads, so they are set aside.
function badText(html) {
  const shown = html.replace(/\son[a-z]+="[^"]*"/g, '');
  const m = /\bundefined\b|\bNaN\b|\[object Object\]|\bnull\b/.exec(shown);
  return m ? shown.slice(Math.max(0, m.index - 60), m.index + 40) : null;
}

// Week folded into Today, Workout in its place (2.51.0).
const TABS = ['today', 'workout', 'food', 'coach', 'profile'];
const tabScreens = (name, tabs) => (tabs || TABS).map(t => ({
  name: name + ' / ' + t, seed: name,
  steps: async A => { A.go(t); await A.T.settle(); },
  check: A => { assert.ok(A.T.html().includes('<nav'), 'the tab bar is drawn'); assert.strictEqual(A.tab, t, 'the tab is open'); }
}));
const lookScreens = [0, 1, 2, 3].map(n => ({
  name: 'firstLook / step ' + n, seed: 'firstLook', steps: A => walkFirstLook(A, n)
}));

const SCREENS = [
  { name: 'empty', seed: 'empty' },
  { name: 'welcome owed', seed: 'welcome' },
  ...lookScreens,
  ...tabScreens('waiting', ['today', 'coach', 'profile']),
  ...tabScreens('day1'),
  ...tabScreens('day1Token'),
  ...tabScreens('mid'),
  ...tabScreens('midNoToken'),
  // Places a tab leads to that are screens of their own.
  further('mid', 'profile', 'How your plan works', A => A.howOpen()),
  further('mid', 'profile', 'Your answers, page 1', A => A.startIntakeUpdate()),
  further('mid', 'today', 'last week', A => A.shiftWeek(-1)),
  further('mid', 'today', 'next week', A => A.shiftWeek(1)),
  // The same sheets as today's Food tab, so its buttons are pressed and the sheets left to that one.
  Object.assign(further('mid', 'food', 'yesterday', A => A.openMealsOn('2026-12-08')), { shallow: true }),
  // The coach worker unreachable, closed, or with no consent on file.
  further('mid', 'coach', 'no signal', null, A => { A.T.offline = true; }),
  further('mid', 'profile', 'no signal', null, A => { A.T.offline = true; }),
  further('mid', 'food', 'no signal', null, A => { A.T.offline = true; }),
  further('mid', 'coach', 'coach closed', null, A => answer(A, '/coach/status', { open: false, message: 'Not open yet.' })),
  further('day1Token', 'coach', 'consent not on file', null, A => answer(A, '/coach/status', { open: true, boss: null, consent: { 1: null, 2: null } })),
  further('waiting', 'coach', 'consent not on file', null, A => answer(A, '/coach/status', { open: true, boss: null, consent: { 1: null, 2: null } }))
];
for (const sc of SCREENS) sc.open = o => at(sc, o);
function answer(A, route, body) { A.T.routes = Object.assign({}, A.T.routes, { [route]: { body } }); }
// A screen reached from a tab: `before` runs ahead of opening the tab (to
// change what the server will say), `then` after it.
function further(name, t, label, then, before) {
  return { name: name + ' / ' + t + ' / ' + label, seed: name, steps: async A => {
    if (before) before(A);
    A.go(t); await A.T.settle();
    if (then) { then(A); await A.T.settle(); }
  } };
}

// ── tier 1: every seeded phone boots and draws every tab ─────────────────

test('the seeded phones are what they say', async () => {
  assert.strictEqual(await seed('empty'), null);
  const s = n => JSON.parse(SEEDS[n]['bm2.client']);
  await seed('waiting'); await seed('welcome'); await seed('firstLook'); await seed('day1'); await seed('day1Token'); await seed('mid'); await seed('midNoToken');
  assert.strictEqual(s('waiting').waiting, true);
  assert.strictEqual(s('welcome').welcomeVersion, undefined);
  assert.strictEqual(s('firstLook').goalsAgreedAt, null);
  assert.strictEqual(s('day1').profile.startDate, TODAY);
  assert.strictEqual(s('day1').clientToken, null);
  assert.strictEqual(s('day1Token').clientToken, TOKENS.clientToken);
  assert.strictEqual(s('day1Token').welcomeVersion, Core.WELCOME.version);
  for (const n of ['mid', 'midNoToken']) {
    const m = s(n);
    assert.strictEqual(m.profile.startDate, '2026-11-23', n);
    assert.ok(Object.keys(m.log).length > 50, n + ': ticks');
    assert.strictEqual(Object.keys(m.foodLog).length, 17, n + ': a food log for every day');
    assert.strictEqual(m.foodLog[TODAY].length, 2, n + ': today has breakfast only');
    assert.strictEqual(m.savedMeals.length, 1, n);
    assert.strictEqual(m.recipes.length, 1, n);
    assert.strictEqual(m.water[TODAY], 16, n);
    assert.strictEqual(Object.keys(m.weightLog).length, 17, n);
    assert.strictEqual(Object.keys(m.sentDays).length, 15, n + ': every day sent but yesterday and today');
  }
  assert.strictEqual(s('mid').coachLog.length, 12, 'six questions and six answers');
  assert.strictEqual(s('midNoToken').coachLog.length, 0);
});

for (const sc of SCREENS) {
  test('tier 1: ' + sc.name + ' draws, with nothing broken on it', async () => {
    const A = await sc.open({ fresh: true });
    assert.ok(A.T.html().length > 100, 'something is drawn');
    if (sc.check) sc.check(A);
    assert.strictEqual(badText(A.T.screen()), null);
  });
}

// ── tier 2: every button on every screen ──────────────────────────────────

/* Handlers that are not pressed, each with its reason. Everything else on a
   screen is pressed against the fake browser: there, the camera and the
   share sheet do not exist (the page's own fallbacks run), confirm() answers
   yes and then no, and a link out (location.href, window.open) is only
   written down. */
const SKIPPED = [
];
const skipFor = h => SKIPPED.find(s => s.match.test(h));

// A rejection nobody awaited (a handler that starts an async function and
// moves on) lands here, and is counted against the button that caused it
// (press). One that no press took is a failure of the test it happened in:
// every test ends by letting the page's promises come to rest and looking.
const REJECTED = [];
process.on('unhandledRejection', e => { REJECTED.push((e && e.stack) || String(e)); });
const unclaimedRejections = async () => {
  await new Promise(r => setImmediate(r));
  await new Promise(r => setImmediate(r));
  if (!REJECTED.length) return;
  const got = REJECTED.splice(0);
  assert.fail('a promise was rejected and nothing handled it: ' + got.map(s => String(s).split('\n').slice(0, 3).join(' | ')).join('; '));
};
test.afterEach(unclaimedRejections);
test.after(unclaimedRejections);

const where = e => {
  const at = /index\.html:(\d+)/.exec((e && e.stack) || '');
  return ((e && e.message) || String(e)) + (at ? ' (index.html:' + at[1] + ')' : '');
};
// Presses one handler and lets everything it started finish, timers included.
// A handler given as { code, value } is a field's: it runs with `this` a
// field holding that value.
async function press(A, handler) {
  const before = REJECTED.length;
  try {
    const r = typeof handler === 'string' ? A.T.click(handler)
      : A.T.click(handler.code, Object.assign(makeElement('input'), { value: handler.value }));
    if (r && typeof r.then === 'function') await r;
    await A.T.settle();
    A.T.runTimers();
    await A.T.settle();
  } catch (e) { return where(e); }
  if (REJECTED.length > before) return 'unawaited: ' + REJECTED.splice(before).map(s => where({ stack: s, message: s.split('\n')[0] })).join('; ');
  return null;
}

// Types something into every empty field on the screen: a word, a number,
// or a weight. Returns how many it filled.
function fillFields(A) {
  let n = 0;
  for (const m of (A.T.sheet() + A.T.html()).matchAll(/<(input|textarea)\b(?:[^>"]|"[^"]*")*?\sid="([^"]+)"(?:[^>"]|"[^"]*")*>/g)) {
    const el = A.T.el(m[2]);
    if (!el || el.value !== '' || /type="(checkbox|radio|file|hidden)"/.test(m[0])) continue;
    A.T.type(m[2], !/type="number"|inputmode="(decimal|numeric)"/.test(m[0]) ? 'Chicken' : /weight|^w-/.test(m[2]) ? '185.5' : '2');
    n++;
  }
  return n;
}
// The handlers a field runs as it is typed into, or on Enter. Each is run
// twice in tier 2, with a number and with a word in the field.
const fieldHandlers = html => [...new Set([...html.matchAll(/\bon(?:input|change|keydown)="([^"]*)"/g)].map(m => decode(m[1])))];
const typedInto = html => [].concat(...fieldHandlers(html).map(code => [{ code, value: '2' }, { code, value: 'Chicken' }]));
const stepName = s => (typeof s === 'string' ? s : '[field holding "' + s.value + '"] ' + s.code);

// Opens the screen and presses the handlers in `steps`, one after another.
// Reports what the last one did: an error, or something broken on screen.
// With o.fill the empty fields are typed into before the last press.
// o.from is the kept phone as it stood after every step but the last
// (o.keep asks for that to be handed back), so those are not pressed again.
async function walk(sc, steps, o) {
  let A;
  if (o.from && !o.fresh) {
    A = KEPT[sc.seed].A;
    A.T.restore(o.from);
    A.T.confirmAnswer = o.confirm !== false;
  } else {
    A = await sc.open(o);
    for (const s of steps.slice(0, -1)) await press(A, s);
  }
  if (o.fill) {
    let filled = 0;
    try { filled = fillFields(A); } catch (e) { return { A, faults: ['typing into a field: ' + where(e)], opened: '' }; }
    if (!filled) return { A, nothingToFill: true, faults: [], opened: '' };
  }
  const sheetBefore = A.T.sheet() + A.T.overlay();
  A.T.fieldReads = 0;
  const err = await press(A, steps[steps.length - 1]);
  const bad = badText(A.T.screen());
  const sheet = A.T.sheet() + A.T.overlay();
  const opened = sheet && sheet !== sheetBefore ? sheet : '';
  return { A, confirms: A.T.confirms, readFields: A.T.fieldReads > 0, opened,
           after: o.keep && opened && !o.fresh ? A.T.snapshot() : null,
           faults: [].concat(err || [], bad ? 'on screen after it: ' + JSON.stringify(bad) : []) };
}

/* Every onclick on the screen, each on its own copy of the phone so a
   destructive one cannot poison the next. Each is pressed with the fields
   as drawn and again with every empty field typed into. One that reaches
   confirm() is pressed again with the answer no. One that opens a sheet (or
   the rank-up screen) has that sheet's buttons pressed the same way, one
   level deep. */
async function pressEverything(sc) {
  const first = await sc.open({});
  const out = { problems: [], pressed: 0, inSheets: 0, typed: 0, skipped: [] };
  // A fault on a reused phone counts only if a new phone shows it too. One
  // that does not is a fault in this file's reset, and is reported as that.
  const tryPath = async (steps, o) => {
    const r = await walk(sc, steps, o);
    if (r.faults.length) {
      const again = await walk(sc, steps, Object.assign({ fresh: true }, o));
      const path = sc.name + ' > ' + steps.map(stepName).join(' > ') + (o.confirm === false ? ' [confirm: no]' : '') + (o.fill ? ' [fields typed]' : '') + ' : ';
      if (again.faults.length) again.faults.forEach(f => out.problems.push(path + f));
      else out.problems.push(path + 'HARNESS: only on a reused phone: ' + r.faults.join('; '));
    }
    return r;
  };
  // As drawn, with confirm answered no if it was asked, then typed into.
  const everyWay = async (steps, from) => {
    const r = await tryPath(steps, { from, keep: !from });
    let n = 1;
    if (r.confirms) { await tryPath(steps, { from, confirm: false }); n++; }
    // Typing changes nothing for a button that read no field.
    if (r.readFields) {
      const typed = await tryPath(steps, { from, fill: true });
      if (!typed.nothingToFill) { n++; out.typed++; }
    }
    return { r, n };
  };
  const every = html => onclicks(html).concat(typedInto(html));
  const skipped = h => {
    const skip = skipFor(typeof h === 'string' ? h : h.code);
    if (skip) out.skipped.push(skip.name);
    return !!skip;
  };
  for (const h of every(first.T.screen())) {
    if (skipped(h)) continue;
    const top = await everyWay([h]);
    out.pressed += top.n;
    if (top.r.faults.length) continue;
    for (const inner of sc.shallow ? [] : every(top.r.opened)) {
      if (skipped(inner)) continue;
      out.inSheets += (await everyWay([h, inner], top.r.after)).n;
    }
  }
  return out;
}

/* Real faults in index.html that tier 2 found. Each is one line here, and a
   `todo` test below reproduces it on its own. Nothing else may fail. */
const KNOWN = [
];
const isKnown = p => KNOWN.some(k => k.match.test(p));

for (const sc of SCREENS) {
  test('tier 2: ' + sc.name + ': every button runs', async t => {
    const r = await pressEverything(sc);
    t.diagnostic(r.pressed + ' pressed, ' + r.inSheets + ' more inside the sheets they open' +
      (r.skipped.length ? ', skipped: ' + [...new Set(r.skipped)].join(', ') : ''));
    assert.ok(r.pressed > 0, 'the screen has buttons');
    assert.deepStrictEqual(r.problems.filter(p => !isKnown(p)), []);
  });
}

// The checks above are only worth something if they can fail.
test('the harness itself: a broken button, a broken screen and a missing element are all caught', async () => {
  const A = await open('day1');
  assert.match(await press(A, 'noSuchFunction()'), /noSuchFunction is not defined/);
  assert.match(await press(A, 'toggleItem(null.id)'), /Cannot read properties of null/);
  // A failure inside the page names the line of index.html it happened on.
  A.T.run('state.items = null');
  assert.match(await press(A, 'render()'), /\(index\.html:\d+\)$/);
  // An async function that fails is waited for, and its failure seen.
  assert.match(await press(A, '(async function () { throw new Error("late"); })()'), /late/);

  assert.ok(badText('<p>Weight: undefined lb</p>'));
  assert.ok(badText('<p>NaN calories</p>'));
  assert.ok(badText('<input value="[object Object]">'));
  assert.strictEqual(badText('<button onclick="go(undefined)">Home</button>'), null, 'handler code is not screen text');
  assert.strictEqual(badText('<p>Nanaimo bars, undefinedly good</p>'), null);

  // An element exists only while it is drawn, and keeps what was typed.
  const B = await open('day1');
  assert.strictEqual(B.T.el('gratitude'), null);
  B.openSendDay();
  B.T.el('gratitude').value = 'Typed';
  assert.strictEqual(B.T.el('gratitude').value, 'Typed');
  B.closeSheet();
  assert.strictEqual(B.T.el('gratitude'), null);
});

test('the harness itself: a reused phone behaves as a new one does', async () => {
  // Tier 2 puts one phone per seed back to a remembered screen instead of
  // building a new one. Every button of the busiest screen is pressed both
  // ways, and so is every button of the busiest sheet; what is stored, what
  // is drawn and what was sent must match.
  const sc = SCREENS.find(s => s.name === 'mid / food');
  const seen = r => ({ stored: Object.fromEntries(r.A.T.store), screen: r.A.T.screen(), faults: r.faults,
                       sent: r.A.T.fetches.map(f => f.path + ' ' + JSON.stringify(f.body)), toasts: r.A.T.toasts.slice() });
  const first = await sc.open({});
  for (const h of onclicks(first.T.screen())) {
    const kept = await walk(sc, [h], { keep: true });
    const a = seen(kept), after = kept.after, sheet = kept.opened;
    assert.deepStrictEqual(a, seen(await walk(sc, [h], { fresh: true })), h);
    if (h !== "openFoodAdd('')") continue;
    assert.ok(onclicks(sheet).length > 10, 'the add sheet is open');
    for (const inner of onclicks(sheet)) {
      const b = seen(await walk(sc, [h, inner], { from: after }));
      assert.deepStrictEqual(b, seen(await walk(sc, [h, inner], { fresh: true })), h + ' > ' + inner);
    }
  }
});

// ── tier 3: a few things a client does, start to finish ───────────────────

// The one button on the screen whose handler is, or matches, `what`.
function button(A, what) {
  const all = onclicks(A.T.screen());
  const hit = all.filter(h => (typeof what === 'string' ? h === what : what.test(h)));
  assert.ok(hit.length, 'a button for ' + what + ' is on the screen; there are: ' + all.join(' | '));
  return hit[0];
}
const tap = async (A, what) => assert.strictEqual(await press(A, button(A, what)), null, String(what));
const done = (A, id, date) => A.BeastCore.isDone(A.T.saved().log, id, date);
const sentTo = (A, route) => A.T.fetches.filter(f => f.path === route);
const text = html => decode(html.replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ')).replace(/\s+/g, ' ');

test('tier 3: ticking an item saves it, scores it and tells the coach; un-ticking takes it all back', async () => {
  const A = await open('day1Token');
  const id = idOf(A, 'Creatine'), tick = "toggleItem('" + id + "','" + TODAY + "')";
  A.T.fetches.length = 0;

  await tap(A, tick);
  assert.strictEqual(done(A, id, TODAY), true);
  assert.strictEqual(A.progress().points, 200, '100 for the tick, 100 for on time');
  let status = sentTo(A, '/status').pop().body;
  assert.strictEqual(status.token, TOKENS.clientToken);
  assert.deepStrictEqual([status.status.date, status.status.done, status.status.points], [TODAY, 1, 200]);

  // Its section is complete now. It is held open for a moment so the tick is
  // seen landing (Chris, 2026-12-07), then it shuts with the tick inside.
  // The fold itself is done on the live screen, which this harness has not
  // got, so the redraw after it is asked for here.
  assert.match(text(A.T.html()), /Supplements Section complete/);
  assert.ok(A.T.html().includes(' complete held" aria-expanded="true"'), 'held open');
  assert.ok(onclicks(A.T.html()).includes(tick), 'the tick is still on the screen');
  A.T.runTimers();
  A.T.run('render()');
  assert.ok(!A.T.html().includes(' held"'));
  assert.ok(!onclicks(A.T.html()).includes(tick));
  await tap(A, "toggleSection('supplements','" + TODAY + "',true)");
  await tap(A, tick);
  assert.strictEqual(done(A, id, TODAY), false);
  assert.strictEqual(A.progress().points, 0);
  status = sentTo(A, '/status').pop().body;
  assert.deepStrictEqual([status.status.done, status.status.points], [0, 0]);
});

test('tier 3: a tick on a phone with no client token sends nothing', async () => {
  const A = await open('day1');
  await tap(A, "toggleItem('" + idOf(A, 'Creatine') + "','" + TODAY + "')");
  assert.strictEqual(done(A, idOf(A, 'Creatine'), TODAY), true);
  assert.deepStrictEqual(A.T.fetches, []);
});

test('tier 3: a food found by search is logged under a meal, the day\'s totals move, and its amount can be changed', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  const totals = () => { const s = A.T.saved(); return A.BeastCore.mealTotals(s.items, s.log, TODAY, s.foodLog); };
  const before = totals();
  assert.match(text(A.T.html()), /0 Calories of 450/);

  await tap(A, "openFoodFor('" + meal + "','" + TODAY + "')");
  A.T.el('food-q').value = 'oats';
  await tap(A, 'runFoodSearch()');
  assert.deepStrictEqual(sentTo(A, '/food/search').pop().body, { token: TOKENS.clientToken, q: 'oats' });
  await tap(A, "pickFood('r',0)");
  assert.match(text(A.T.sheet()), /Rolled oats/);
  await tap(A, "setFoodChoice('g')");
  assert.strictEqual(A.T.el('food-qty').value, '100');
  await tap(A, 'stepFoodQty(-1)');
  await tap(A, 'stepFoodQty(-1)');
  assert.strictEqual(A.T.el('food-qty').value, '80');
  assert.match(text(A.T.sheet()), /303 calories/, 'the numbers follow the amount');
  await tap(A, 'saveFood()');

  let logged = A.T.saved().foodLog[TODAY];
  assert.strictEqual(logged.length, 1);
  assert.deepStrictEqual([logged[0].meal, logged[0].name, logged[0].qty, logged[0].unit, Math.round(logged[0].calories)], [meal, 'Rolled oats', 80, 'g', 303]);
  assert.strictEqual(done(A, meal, TODAY), true, 'logging food under a meal ticks the meal');
  assert.notDeepStrictEqual(totals(), before);
  assert.strictEqual(A.T.sheet(), '', 'back on the card it was opened from');
  assert.match(text(A.T.html()), /303 Calories of 450/);

  // Change the amount, from the Food tab. The row starts closed.
  await tap(A, "go('food')");
  assert.ok(!A.T.html().includes('mopen'), 'meal rows start closed');
  await tap(A, new RegExp("toggleMealCard\\('" + meal + "'\\)"));
  await tap(A, "openFoodEdit('" + logged[0].id + "')");
  assert.strictEqual(A.T.el('food-qty').value, '80');
  await tap(A, 'stepFoodQty(-1)');
  await tap(A, 'stepFoodQty(-1)');
  await tap(A, 'stepFoodQty(-1)');
  await tap(A, 'stepFoodQty(-1)');
  assert.strictEqual(A.T.el('food-qty').value, '40');
  await tap(A, 'saveFood()');
  const changed = A.T.saved().foodLog[TODAY];
  assert.strictEqual(changed.length, 1);
  assert.deepStrictEqual([changed[0].id, changed[0].qty, Math.round(changed[0].calories)], [logged[0].id, 40, 152]);
  assert.match(text(A.T.html()), /152 Calories of 450/);

  // And take it off again.
  await tap(A, "removeFoodEntry('" + logged[0].id + "')");
  assert.strictEqual(A.T.saved().foodLog[TODAY], undefined);
});

test('tier 3: Search asks which meal, and a recent food or saved meal logs again in two taps', async () => {
  const A = await open('day1Token');
  await tap(A, "go('food')");
  assert.ok(!A.T.html().includes('recentstrip'), 'nothing logged yet, so no Recent row');
  await tap(A, "foodQuick('search')");
  assert.match(text(A.T.sheet()), /Which meal\?/);
  assert.match(text(A.T.sheet()), /Breakfast/);
  assert.match(text(A.T.sheet()), /Snacks and extras/);
  const meal = idOf(A, 'Breakfast');
  await tap(A, "chooseFoodMeal('" + meal + "')");
  assert.match(text(A.T.sheet()), /Breakfast/);
  assert.match(text(A.T.sheet()), /History/);
  assert.doesNotMatch(text(A.T.sheet()), /In place of/);

  A.T.el('food-q').value = 'oats';
  await A.T.run('runFoodSearch()');
  await A.T.settle();
  await tap(A, "pickFood('r',0)");
  await tap(A, 'saveFood()');
  assert.strictEqual(A.T.saved().foodLog[TODAY].length, 1);

  await tap(A, "go('food')");
  assert.ok(!A.T.html().includes('recentstrip'), 'recents live on the log sheet, not the meal list');
  assert.ok(!A.T.html().includes('mopen'));
  await tap(A, new RegExp("toggleMealCard\\('" + meal + "'\\)"));
  await tap(A, "openFoodAdd('" + meal + "')");
  assert.match(text(A.T.sheet()), /Foods you have logged/);
  assert.match(A.T.sheet(), /togglePick\('h0', this\)/);
  await tap(A, "togglePick('h0', this)");
  await tap(A, 'logPicks()');
  const logged = A.T.saved().foodLog[TODAY];
  assert.strictEqual(logged.length, 2);
  assert.strictEqual(logged[1].meal, meal);
  assert.strictEqual(logged[1].name, 'Rolled oats');

  A.openMealSave(meal);
  A.T.el('meal-name').value = 'Usual breakfast';
  A.saveMealDraft();
  A.go('food');
  A.openMealCard = meal;
  A.render();
  await tap(A, "openFoodAdd('" + meal + "')");
  await tap(A, "setFoodSheetTab('meals')");
  assert.match(A.T.sheet(), /togglePick\('m0', this\)/);
  assert.match(text(A.T.sheet()), /Usual breakfast/);
  const before = A.T.saved().foodLog[TODAY].length;
  await tap(A, "togglePick('m0', this)");
  await tap(A, 'logPicks()');
  const again = A.T.saved().foodLog[TODAY];
  assert.ok(again.length > before, 'the saved meal is logged under Breakfast');
  assert.ok(again.slice(before).every(f => f.meal === meal));
});

test('tier 3: a tick logs the planned meal, untick removes it, and other foods are not doubled', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  const y = A.BeastCore.addDays(TODAY, -1);
  A.go('food');
  assert.match(A.T.html(), /class="mrow"/);
  assert.ok(!A.T.html().includes('mopen'), 'collapsed by default');
  assert.ok(!A.T.html().includes('copyFoodsFrom'), 'same as yesterday is hidden until the row is open');
  // An open planned meal shows the meal and its numbers since 2.49.3; it read 0 cal until ticked.
  assert.match(text(A.T.html()), /3 eggs, 2 slices of toast\. 8am · 450 cal · 30 g protein · 0 g carbs · 0 g fat/);
  assert.doesNotMatch(text(A.T.html()), /0 \/ 450/);

  A.tickMeal(meal);
  let today = A.T.saved().foodLog[TODAY];
  assert.strictEqual(today.length, 1);
  assert.strictEqual(today[0].key, 'plan|' + meal);
  assert.strictEqual(today[0].meal, meal);
  assert.strictEqual(today[0].calories, 450);
  assert.strictEqual(today[0].protein, 30);
  assert.strictEqual(done(A, meal, TODAY), true);
  A.go('food');
  assert.match(A.T.html(), /class="mrow ticked( late)?"/);
  assert.match(text(A.T.html()), /8am · 450 cal · 30 g protein · 0 g carbs · 0 g fat/);
  assert.match(text(A.T.html()), /450 Calories of 450/);

  A.tickMeal(meal);
  assert.strictEqual(A.T.saved().foodLog[TODAY], undefined);
  assert.strictEqual(done(A, meal, TODAY), false);
  A.go('food');
  // An open planned meal shows the meal and its numbers since 2.49.3; it read 0 cal until ticked.
  assert.match(text(A.T.html()), /3 eggs, 2 slices of toast\. 8am · 450 cal · 30 g protein · 0 g carbs · 0 g fat/);

  A.foodCtx = { meal: meal };
  assert.ok(A.logFood(food(A, FOODS.egg), 2, 'serving'));
  assert.strictEqual(done(A, meal, TODAY), true, 'logging food under a meal ticks the meal');
  A.openMealCard = meal;
  A.go('food');
  assert.doesNotMatch(text(A.T.html()), /3 eggs, 2 slices of toast\./, 'the plan is hidden once other food is logged');
  assert.ok(A.T.html().includes('mrow ticked'));
  const eggLine = A.T.saved().foodLog[TODAY][0];
  assert.strictEqual(A.BeastCore.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten, eggLine.calories, 'only the food logged counts, not the plan');
  A.tickMeal(meal);
  assert.strictEqual(done(A, meal, TODAY), false, 'a tap still unticks by hand');
  assert.strictEqual(A.T.saved().foodLog[TODAY].length, 1, 'and the food stays');
  A.tickMeal(meal);
  today = A.T.saved().foodLog[TODAY];
  assert.strictEqual(done(A, meal, TODAY), true, 'the tick still marks the meal done');
  // The tick decides (Chris, 2026-12-11): a tick by hand means the plan was
  // eaten as well, so its line goes in once and both count.
  assert.strictEqual(today.filter(f => f.key === 'plan|' + meal).length, 1, 'ticked by hand: the plan line is added, once');
  assert.strictEqual(today.length, 2);
  assert.strictEqual(today[0].name, 'Egg, whole');
  assert.strictEqual(A.BeastCore.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten, Math.round(eggLine.calories + 450), 'the plan and the extra food both count');

  const oats = food(A, FOODS.oats);
  const yEntry = A.BeastCore.foodEntry(oats, 1, 'serving', { meal: meal, id: 'y1' });
  A.findItem(meal).addedAt = y;
  A.state.foodLog[y] = [yEntry];
  A.save();
  A.openMealCard = null;
  A.go('food');
  assert.ok(!A.T.html().includes('copyFoodsFrom'));
  A.toggleMealCard(meal);
  assert.match(A.T.html(), /mopen/);
  assert.match(A.T.html(), new RegExp("copyFoodsFrom\\('" + meal + "'\\)"));
  assert.match(text(A.T.html()), /Same as yesterday/);
  A.openMealCard = null;
  delete A.state.foodLog[y];
  A.render();
  A.toggleMealCard(meal);
  assert.ok(!A.T.html().includes('copyFoodsFrom'), 'hidden when yesterday had nothing for this meal');

  A.state.foodLog[y] = [yEntry];
  A.copyFoodsFrom(meal);
  const copied = A.T.saved().foodLog[TODAY].filter(f => f.name === 'Rolled oats' && f.meal === meal);
  assert.strictEqual(copied.length, 1);
  A.openMealCard = meal;
  A.go('food');
  await tap(A, "openFoodAdd('" + meal + "')");
  await tap(A, "setFoodSheetTab('meals')");
  assert.match(text(A.T.sheet()), /Copy previous meal/);
  await tap(A, 'copyPreviousMeal()');
  assert.ok(A.T.saved().foodLog[TODAY].some(f => f.name === 'Rolled oats' && f.meal === meal));
});

test('tier 3: Same as yesterday on a meal card on Today (Chris, 2026-12-15)', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  const y = A.BeastCore.addDays(TODAY, -1);
  A.findItem(meal).addedAt = y;
  A.go('today');
  assert.ok(!A.T.html().includes('copyFoodsOn'), 'hidden when yesterday had nothing for this meal');
  const oats = food(A, FOODS.oats);
  A.state.foodLog = A.state.foodLog || {};
  A.state.foodLog[y] = [A.BeastCore.foodEntry(oats, 1, 'serving', { meal: meal, id: 'y1' })];
  A.save();
  A.render();
  assert.match(A.T.html(), new RegExp("copyFoodsOn\\('" + meal + "','" + TODAY + "'\\)"));
  assert.match(A.T.html(), /<div class="logrow"><button class="logbtn" onclick="openFoodFor\(/, 'beside Log what you ate');
  assert.match(text(A.T.html()), /Same as yesterday/);
  await tap(A, "copyFoodsOn('" + meal + "','" + TODAY + "')");
  const copied = A.T.saved().foodLog[TODAY].filter(f => f.name === 'Rolled oats' && f.meal === meal);
  assert.strictEqual(copied.length, 1, 'yesterday\'s food is logged under the same meal today');
  assert.strictEqual(done(A, meal, TODAY), true, 'and the meal is ticked, as any logged food ticks it');
  assert.strictEqual(A.tab, 'today', 'Today stays open');
});

test('tier 3: a late lift keeps its buttons in one group under its name (Chris, 2026-12-17)', async () => {
  const A = await open('day1Token');
  const lift = A.BeastCore.normalizeItem({ id: 'late-lift', kind: 'exercise', name: 'Leg press', freq: 'daily', dueBy: '00:01',
    detail: { metric: 'sets_reps', target: { sets: 2, reps: 10 } } });
  A.state.items.push(lift);
  A.state.log[A.BeastCore.logKey('late-lift', TODAY)] = { done: true, completedAt: new Date(TODAY + 'T12:00:00').toISOString() };
  const row = () => A.itemCard(A.findItem('late-lift'), TODAY);
  assert.match(row(), /<div class="logrow"><button class="logbtn" onclick="claimOnTime\([^>]*>Completed on time<\/button><button class="logbtn" onclick="openWorkout\([^>]*>Log your sets<\/button><\/div>/);
  assert.ok(!/Log what you ate/.test(row()), 'a lift never offers food');
  // An exercise that is not done in sets keeps its boxes, under the group.
  lift.detail = A.BeastCore.normalizeItem({ id: 'x', kind: 'exercise', name: 'Run', detail: { metric: 'distance_time', target: {} } }).detail;
  A.toggleValues('late-lift');
  assert.match(row(), /<div class="logrow"><button[^>]*>Completed on time<\/button><\/div><div class="values">/, 'the boxes open under the group');
});

test('tier 3: the goal card on Today is its own card and opens the goals page (Chris, 2026-12-15)', async () => {
  const A = await open('day1Token');
  A.state.goals = [{ id: 'g1', text: '210 lbs, lean', term: 'short', completed: false },
    { id: 'g2', text: 'Bench 275 lbs', term: 'long', completed: false }];
  A.state.profile.goalWeight = 210;
  A.state.weightLog = { [A.BeastCore.addDays(TODAY, -20)]: 200, [A.BeastCore.addDays(TODAY, -1)]: 204 };
  A.go('today');
  const html = A.T.html();
  assert.match(html, /<button class="toward goalcard[^"]*" onclick="openGoals\(\)">/, 'a card of its own that opens the goals page');
  assert.match(text(html), /\+1 more/, 'the count of other goals carries its word');
  await tap(A, 'openGoals()');
  const page = text(A.T.sheet());
  assert.match(page, /Your goals/);
  assert.match(page, /200 lbs\s*Start/, 'the first weigh-in is the start');
  assert.match(page, /204 lbs\s*Now/, 'the latest weigh-in is now');
  assert.match(page, /210 lbs\s*Goal/);
  assert.match(page, /6 lbs to go/);
  assert.match(A.T.sheet(), /width:40%/, 'four of the ten pounds gained');
  assert.match(page, /Next 4 weeks[\s\S]*210 lbs, lean[\s\S]*6 to 12 months[\s\S]*Bench 275 lbs/);
  await tap(A, "toggleGoalIn('g1')");
  assert.strictEqual(A.T.saved().goals.find(g => g.id === 'g1').completed, true, 'a tick saves');
  assert.match(A.T.sheet(), /class="goal done"[^>]*toggleGoalIn\('g1'\)/, 'and the page stays open with the tick shown');
});

test('tier 3: the add sheet tabs, saved foods, and plus buttons stay on the meal that was opened', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  const breakfast = A.findItem(meal);
  breakfast.name = 'Eggs, oats and blueberries';
  breakfast.detail.food = 'Eggs, oats and blueberries';
  const lunch = A.BeastCore.normalizeItem({
    name: 'Chicken, rice and broccoli', kind: 'meal', group: 'Lunch', freq: 'daily', dueBy: '12:00',
    detail: { food: 'Chicken, rice and broccoli', calories: 700, protein: 50, carbs: 60, fat: 12 }
  });
  A.state.items.push(lunch);
  A.go('food');
  A.openMealCard = meal;
  A.render();
  assert.match(A.T.html(), new RegExp("openFoodAdd\\('" + meal + "'\\)"));
  assert.match(text(A.T.html()), /Eggs, oats and blueberries/);
  await tap(A, "openFoodAdd('" + meal + "')");
  assert.strictEqual(A.T.el('food-sheet-title').textContent, 'Breakfast');
  assert.doesNotMatch(text(A.T.sheet()), /Chicken, rice and broccoli/);
  assert.doesNotMatch(text(A.T.sheet()), /In place of/);
  assert.match(text(A.T.sheet()), /History/);
  assert.match(text(A.T.sheet()), /My Foods/);

  await tap(A, "setFoodSheetTab('meals')");
  assert.match(text(A.T.sheet()), /Create meal/);
  assert.match(text(A.T.sheet()), /Copy previous meal/);
  assert.match(A.T.sheet(), /sheetab on[\s\S]*My Meals|My Meals[\s\S]*sheetab on/);
  await tap(A, "setFoodSheetTab('recipes')");
  assert.match(text(A.T.sheet()), /Create recipe/);
  assert.match(A.T.sheet(), /openRecipe\(true\)/);
  assert.doesNotMatch(text(A.T.sheet()), /Make a recipe/);
  await tap(A, "setFoodSheetTab('foods')");
  assert.match(text(A.T.sheet()), /Create food/);
  assert.match(text(A.T.sheet()), /Foods you entered yourself/);

  const oldDay = A.BeastCore.addDays(TODAY, -3);
  const oldEntry = { id: 'old1', meal: meal, key: 'own|jym-protein-powder|', name: 'JYM Protein Powder', brand: '', qty: 1, unit: 'serving', amount: '1 scoop', calories: 160, protein: 24, carbs: 6, fat: 3.5, at: null };
  const oldCopy = JSON.stringify(oldEntry);
  A.state.foodLog = A.state.foodLog || {};
  A.state.foodLog[oldDay] = [oldEntry];
  delete A.state.myFoodsGathered;   // a phone from before 2.43.0: gathered once more
  A.migrateMyFoods();
  A.migrateMyFoods();
  assert.strictEqual(A.state.myFoods.filter(f => f.name === 'JYM Protein Powder').length, 1);
  assert.strictEqual(JSON.stringify(A.state.foodLog[oldDay][0]), oldCopy, 'the old log line is not rewritten');
  A.setFoodSheetTab('foods');
  assert.match(text(A.T.sheet()), /JYM Protein Powder/);
  const before = (A.state.foodLog[TODAY] || []).length;
  await tap(A, "togglePick('f0', this)");
  await tap(A, 'logPicks()');
  const logged = A.T.saved().foodLog[TODAY];
  assert.strictEqual(logged.length, before + 1);
  assert.strictEqual(logged[logged.length - 1].name, 'JYM Protein Powder');
  assert.strictEqual(logged[logged.length - 1].meal, meal);

  A.openFoodOwn();
  A.T.el('own-name').value = 'Homemade granola';
  A.T.el('own-cal').value = '240';
  A.T.el('own-pro').value = '6';
  A.T.el('own-carb').value = '32';
  A.T.el('own-fat').value = '10';
  A.T.el('own-n').value = '1';
  A.saveOwnFood();
  assert.strictEqual(A.state.myFoods.filter(f => f.name === 'Homemade granola').length, 1);
  A.openFoodOwn();
  A.T.el('own-name').value = 'Homemade granola';
  A.T.el('own-cal').value = '240';
  A.T.el('own-pro').value = '6';
  A.T.el('own-carb').value = '32';
  A.T.el('own-fat').value = '10';
  A.T.el('own-n').value = '1';
  A.saveOwnFood();
  assert.strictEqual(A.state.myFoods.filter(f => f.name === 'Homemade granola').length, 1, 'the same food is not saved twice');

  const y = A.BeastCore.addDays(TODAY, -1);
  A.findItem(meal).addedAt = y;
  A.state.foodLog[y] = [A.BeastCore.foodEntry(food(A, FOODS.oats), 1, 'serving', { meal: meal, id: 'yy' })];
  A.openFoodAdd(meal, true);
  A.setFoodSheetTab('meals');
  const had = A.T.saved().foodLog[TODAY].length;
  await tap(A, 'copyPreviousMeal()');
  assert.ok(A.T.saved().foodLog[TODAY].length > had);
  assert.ok(A.T.saved().foodLog[TODAY].some(f => f.name === 'Rolled oats' && f.meal === meal));

  const chili = A.BeastCore.cleanFood({ name: 'Turkey chili', own: { calories: 410, protein: 38, carbs: 20, fat: 12 } });
  A.state.recipes = [{ name: 'Turkey chili', servings: 4, items: [], food: chili }];
  A.openFoodAdd(meal, true);
  A.setFoodSheetTab('recipes');
  const beforeRecipe = A.T.saved().foodLog[TODAY].length;
  await tap(A, "togglePick('r0', this)");
  await tap(A, 'logPicks()');
  const withRecipe = A.T.saved().foodLog[TODAY];
  assert.strictEqual(withRecipe.length, beforeRecipe + 1);
  assert.strictEqual(withRecipe[withRecipe.length - 1].name, 'Turkey chili');
  assert.strictEqual(withRecipe[withRecipe.length - 1].meal, meal);

  A.openMealCard = lunch.id;
  A.go('food');
  await tap(A, "openFoodAdd('" + lunch.id + "')");
  assert.strictEqual(A.T.el('food-sheet-title').textContent, 'Lunch');
  assert.doesNotMatch(text(A.T.sheet()), /In place of/);
  assert.doesNotMatch(text(A.T.sheet()), /Eggs, oats and blueberries/);
});

test('tier 3: search waits after typing, ignores a late answer, and names the source', async () => {
  const A = await open('day1Token');
  await tap(A, "go('food')");
  await tap(A, "foodQuick('search')");
  await tap(A, "chooseFoodMeal('" + idOf(A, 'Breakfast') + "')");
  A.T.fetches.length = 0;

  A.T.el('food-q').value = 'o';
  A.T.run('queueFoodSearch()');
  A.T.runTimers();
  await A.T.settle();
  assert.strictEqual(sentTo(A, '/food/search').length, 0, 'one letter does not search');
  assert.match(text(A.T.sheet()), /Type at least 2 letters/);

  const timers = () => A.T.timers.size;
  const waiting = timers();
  A.T.el('food-q').value = 'oa';
  A.T.run('queueFoodSearch()');
  assert.strictEqual(timers(), waiting + 1, 'the search is waiting, not sent');
  assert.strictEqual(sentTo(A, '/food/search').length, 0);
  A.T.el('food-q').value = 'oats';
  A.T.run('queueFoodSearch()');
  assert.strictEqual(timers(), waiting + 1, 'a second letter replaces the wait, it does not add one');
  A.T.runTimers();
  await A.T.settle();
  assert.strictEqual(sentTo(A, '/food/search').length, 1);
  assert.strictEqual(sentTo(A, '/food/search')[0].body.q, 'oats');

  // Enter still searches at once.
  A.T.fetches.length = 0;
  A.T.el('food-q').value = 'egg';
  await A.T.run('runFoodSearch()');
  await A.T.settle();
  assert.strictEqual(sentTo(A, '/food/search').length, 1);
  assert.strictEqual(sentTo(A, '/food/search')[0].body.q, 'egg');

  // The first answer comes back after the second. The sheet keeps the second.
  A.T.run(`
    window.__held = [];
    var real = fetch;
    fetch = function (url, init) {
      if (String(url).indexOf('/food/search') === -1) return real(url, init);
      var shot = real(url, init);
      return new Promise(function (ok) { window.__held.push(function () { shot.then(ok); }); });
    };
  `);
  A.T.routes['/food/search'] = { body: { foods: [FOODS.oats] } };
  A.T.el('food-q').value = 'oats';
  const first = A.T.run('runFoodSearch()');
  A.T.routes['/food/search'] = { body: { foods: [FOODS.egg] } };
  A.T.el('food-q').value = 'egg';
  const second = A.T.run('runFoodSearch()');
  A.T.run('__held[1]()');
  await A.T.settle();
  assert.match(text(A.T.sheet()), /Egg, whole/);
  A.T.run('__held[0]()');
  await A.T.settle();
  await first; await second;
  assert.match(text(A.T.sheet()), /Egg, whole/);
  assert.doesNotMatch(text(A.T.sheet()), /Rolled oats/);
});

test('the food search opens empty, and History is still there', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  await tap(A, "go('food')");
  await tap(A, new RegExp("toggleMealCard\\('" + meal + "'\\)"));
  await tap(A, "openFoodAdd('" + meal + "')");
  assert.match(A.T.sheet(), /placeholder="Search foods"/);
  assert.match(text(A.T.sheet()), /History/);
  A.T.routes['/food/search'] = { body: { foods: [FOODS.oats] } };
  A.T.el('food-q').value = 'oats';
  await A.T.run('runFoodSearch()');
  await A.T.settle();
  assert.match(text(A.T.sheet()), /Rolled oats/);
  A.foodDone();
  await tap(A, "openFoodAdd('" + meal + "')");
  assert.strictEqual(A.T.el('food-q').value, '', 'the box is empty on the next open');
  assert.strictEqual(A.foodQuery, '');
  assert.strictEqual(A.foodChoices.r.length, 0, 'the last results are gone');
  assert.doesNotMatch(text(A.T.sheet()), /Rolled oats/);
  assert.match(text(A.T.sheet()), /History/);
  assert.match(A.T.sheet(), /placeholder="Search foods"/);
});

test('tier 3: a serving starts at 1, grams stay at 100, and the credit matches the source', async () => {
  const A = await open('day1Token');
  await tap(A, "openFoodFor('" + idOf(A, 'Breakfast') + "','" + TODAY + "')");
  const show = async (foods) => {
    A.T.routes['/food/search'] = { body: { foods: foods } };
    A.T.fetches.length = 0;
    A.T.el('food-q').value = 'food';
    await A.T.run('runFoodSearch()');
    await A.T.settle();
    return A.T.sheet();
  };
  let sheet = await show([FOODS.oats]);
  assert.match(sheet, /Food data from USDA FoodData Central/);
  assert.doesNotMatch(sheet, /Open Food Facts/);
  await tap(A, "pickFood('r',0)");
  assert.strictEqual(A.T.el('food-qty').value, '1');
  assert.match(text(A.T.sheet()), /1\/2 cup/);
  assert.match(text(A.T.sheet()), /USDA/);
  assert.match(text(A.T.sheet()), /Sizes come from USDA/);
  assert.match(text(A.T.sheet()), /Add to Breakfast/);

  A.openFoodAdd(idOf(A, 'Breakfast'));
  sheet = await show([FOODS.chicken]);
  assert.match(sheet, /Food data from USDA FoodData Central/);
  await tap(A, "pickFood('r',0)");
  assert.strictEqual(A.T.el('food-qty').value, '100');
  assert.match(A.T.sheet(), /setFoodChoice\('g'\)/);
  assert.match(A.T.sheet(), /setFoodChoice\('oz'\)/);

  const off = { key: 'off|123', name: 'Brand oats', src: 'off', per100: { calories: 380, protein: 13, carbs: 60, fat: 7 }, serving: { grams: 40, label: '1/2 cup' } };
  A.openFoodAdd(idOf(A, 'Breakfast'));
  sheet = await show([off]);
  assert.match(sheet, /Open Food Facts \(ODbL\)/);
  assert.doesNotMatch(sheet, /USDA/);

  A.openFoodAdd(idOf(A, 'Breakfast'));
  sheet = await show([FOODS.bar]);
  assert.doesNotMatch(sheet, /USDA/);
  assert.doesNotMatch(sheet, /Open Food Facts/);
});

test('planned meals start on, a check adds the plan, and off leaves that check out of the day', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  const it = A.findItem(meal);
  it.detail.calories = 510;
  it.detail.protein = 35;
  it.detail.carbs = 48;
  it.detail.fat = 15;
  A.go('food');
  assert.strictEqual(A.plannedMealsOn(), true);
  assert.match(text(A.T.html()), /Planned meals/);
  assert.match(text(A.T.html()), /Show the meals from your plan/);
  assert.match(text(A.T.html()), / On /);
  assert.ok(A.T.html().includes('class="switch on"'));
  const ticks = A.T.html().match(new RegExp("tickMeal\\('" + meal + "'\\)", 'g')) || [];
  assert.ok(ticks.length >= 2, 'the row and the circle both check the meal');

  A.tickMeal(meal);
  const logged = A.T.saved().foodLog[TODAY].find(f => f.key === 'plan|' + meal);
  assert.deepStrictEqual([logged.calories, logged.protein, logged.carbs, logged.fat], [510, 35, 48, 15]);
  const totals = (countPlans) => {
    const s = A.T.saved();
    return A.BeastCore.mealTotals(s.items, s.log, TODAY, s.foodLog, s.mealOverrides, countPlans);
  };
  assert.deepStrictEqual(
    [totals(true).caloriesEaten, totals(true).proteinEaten, totals(true).carbsEaten, totals(true).fatEaten],
    [510, 35, 48, 15]);
  A.go('food');
  assert.match(text(A.T.html()), /510 cal · 35 g protein · 48 g carbs · 15 g fat/);

  A.tickMeal(meal);
  assert.deepStrictEqual(
    [totals(true).caloriesEaten, totals(true).proteinEaten, totals(true).carbsEaten, totals(true).fatEaten],
    [0, 0, 0, 0], 'unchecking takes the plan back off');
  A.tickMeal(meal);

  const stored = JSON.stringify(A.T.saved().foodLog[TODAY]);
  A.togglePlannedMeals();
  assert.strictEqual(A.plannedMealsOn(), false);
  assert.strictEqual(JSON.parse(A.localStorage.getItem('bm2.prefs')).plannedMeals, false);
  assert.match(text(A.T.html()), /Only show food you logged/);
  assert.match(text(A.T.html()), / Off /);
  assert.match(text(A.T.html()), /Nothing logged yet/);
  assert.match(text(A.T.html()), /\+ Log food/);
  assert.ok(A.T.html().includes("openFoodAdd('" + meal + "')"));
  assert.ok(!A.T.html().includes('tickMeal('), 'the check circles are hidden');
  assert.ok(!A.T.html().includes('class="mtick"'));
  assert.doesNotMatch(text(A.T.html()), /510 cal/);
  // The Food tab's totals show with planned meals off since 2.49.3 (Chris, 2026-12-12).
  assert.match(text(A.T.html()), /0 Calories of 510 0 Protein of 35 g/, 'the day\'s totals show while planned meals are off');
  assert.strictEqual(totals(false).caloriesEaten, 0);
  assert.strictEqual(A.BeastCore.isDone(A.T.saved().log, meal, TODAY), true, 'the check is still stored');
  assert.strictEqual(JSON.stringify(A.T.saved().foodLog[TODAY]), stored);

  const again = loadApp(dump(A), { routes: ROUTES });
  again.go('food');
  assert.match(text(again.T.html()), /Only show food you logged/, 'the switch survives a reload');

  A.togglePlannedMeals();
  assert.strictEqual(A.plannedMealsOn(), true);
  assert.match(text(A.T.html()), /Show the meals from your plan/);
  assert.match(text(A.T.html()), /510 cal · 35 g protein · 48 g carbs · 15 g fat/);
  assert.match(text(A.T.html()), /of 510/, 'the goal line comes back with the plan');
  assert.ok(A.T.html().includes('mrow ticked'));
  assert.deepStrictEqual(
    [totals(true).caloriesEaten, totals(true).proteinEaten, totals(true).carbsEaten, totals(true).fatEaten],
    [510, 35, 48, 15]);
});

test('planned meals off hides the plan from the Brofessor and what is sent, and keeps the day\'s totals on Today and Food', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  A.go('today');
  assert.match(text(A.T.html()), /0 Calories of 450/);
  A.go('coach');
  assert.match(text(A.T.html()), /0 of 30 g/);
  assert.match(text(A.T.html()), /Breakfast not ticked yet/);

  A.togglePlannedMeals();
  A.go('today');
  const todayOff = text(A.T.html());
  assert.match(todayOff, /0 eaten/);
  // Today's card keeps the day's totals with the switch off since 2.49.3 (Chris, 2026-12-12).
  assert.match(todayOff, /0 Calories of 450/);
  assert.match(todayOff, /0 Protein of 30 g/);
  // The Food tab is the one place the totals still show (Chris, 2026-12-12).
  A.go('food');
  assert.match(text(A.T.html()), /0 Calories of 450 0 Protein of 30 g/);
  assert.doesNotMatch(text(A.T.html()), /450 cal/, 'the planned meal itself stays hidden');
  A.go('coach');
  const card = text(A.T.html());
  assert.match(card, /Protein/);
  assert.match(card, /0 g/);
  assert.doesNotMatch(card, /of 30/);
  assert.doesNotMatch(card, /Breakfast not ticked yet/);
  assert.doesNotMatch(card, /Fix my protein/);
  assert.match(card, /Weigh-in today/);

  A.tickMeal(meal);
  A.go('coach');
  assert.doesNotMatch(text(A.T.html()), /of 30/, 'a checked plan still does not count');
  assert.match(text(A.T.html()), /0 g/);
  const lines = A.coachState().mealsToday.join('\n');
  assert.match(lines, /^Planned meals are switched off on this phone/);
  assert.match(lines, /Breakfast: .+, nothing logged/);
  assert.doesNotMatch(lines, /, eaten/);
  assert.doesNotMatch(lines, /Planned for the day/);
  const due = A.BeastCore.dueAtSlot(A.state.items, A.state.log, TODAY, '08:00', A.state.foodLog, A.plannedMealsOn());
  assert.strictEqual(due.length, 1, 'the breakfast reminder is still due');
  const reminded = A.BeastCore.localReminders(A.state.items, A.state.log, {
    now: new Date(2026, 11, 9, 7, 0, 0), days: 1, foodLog: A.state.foodLog, countPlans: A.plannedMealsOn()
  });
  assert.ok(reminded.some(r => r.slot === '08:00'));

  const egg = A.BeastCore.foodEntry(A.BeastCore.cleanFood({
    key: 'usda|egg', name: 'Egg', src: 'usda',
    per100: { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }
  }), 100, 'g', { meal, id: 'egg1' });
  A.BeastCore.addFood(A.state.foodLog, TODAY, egg);
  A.render();
  A.go('coach');
  assert.match(text(A.T.html()), /13 g/);
  assert.doesNotMatch(text(A.T.html()), /of 30/);
  A.go('today');
  // Today's card keeps the day's totals with the switch off since 2.49.3.
  assert.match(text(A.T.html()), /1 eaten 143 Calories of 450/);
  const eaten = A.coachState().mealsToday.join('\n');
  assert.match(eaten, /, logged: Egg/);
  assert.doesNotMatch(eaten, /Planned for the day/);
  assert.strictEqual(A.BeastCore.dueAtSlot(A.state.items, A.state.log, TODAY, '08:00', A.state.foodLog, false).length, 0);

  A.addWater(8);
  A.openFoodMore();
  const hist = A.T.sheet();
  assert.doesNotMatch(hist, /The line is your plan for that day/);
  assert.doesNotMatch(hist, /<u /);
  A.closeSheet();

  A.go('coach');
  A.T.fetches.length = 0;
  await tap(A, "askCoach('How is my day looking?')");
  const asked = sentTo(A, '/coach').pop().body.state;
  assert.doesNotMatch(asked.mealsToday.join('\n'), /Planned for the day/);
  assert.match(asked.mealsToday.join('\n'), /Egg/);
  assert.ok(asked.meals.length > 0, 'the written plan is still sent so the coach can talk about it');

  A.go('today');
  A.T.fetches.length = 0;
  await tap(A, 'openSendDay()');
  A.T.el('gratitude').value = 'The egg';
  A.T.el('send-weight').value = '180';
  await tap(A, 'sendDay()');
  const report = sentTo(A, '/report').pop().body.report;
  assert.strictEqual(report.meals.caloriesEaten, 143);
  assert.strictEqual(report.meals.proteinEaten, 13);
  assert.strictEqual(report.meals.calories, 0);
  assert.strictEqual(report.meals.protein, 0);
});

test('the version in the core, the page and the service worker is the same, and the page clears the tab bar', () => {
  const coreV = fs.readFileSync(path.join(__dirname, 'beast-core.js'), 'utf8').match(/var VERSION = '([^']+)'/)[1];
  assert.match(HTML, new RegExp("var BUILT_AGAINST = '" + coreV + "'"));
  const sw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  assert.match(sw, new RegExp("var CACHE = 'beast-mode-v" + coreV + "'"));
  assert.match(HTML, /--nav-h: calc\(96px \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(HTML, /\.wrap \{[^}]*padding: 0 16px calc\(var\(--nav-h\) \+ 36px\)/);
});

test('tier 3: water adds up, comes back down and never goes below nothing', async () => {
  const A = await open('day1');
  await tap(A, "go('food')");
  await tap(A, 'addWater(8)');
  await tap(A, 'addWater(16)');
  assert.strictEqual(A.T.saved().water[TODAY], 24);
  assert.match(text(A.T.html()), /24 oz today/);
  await tap(A, 'addWater(-8)');
  assert.strictEqual(A.T.saved().water[TODAY], 16);
  await tap(A, 'addWater(-8)'); await tap(A, 'addWater(-8)');
  assert.deepStrictEqual(A.T.saved().water, {});
});

test('tier 3: a plan arrives by tapped link, by pasted text, and as an update that keeps the log', async () => {
  const code = loadApp(null).BeastCore.encodePayload('setup', PLAN);   // the page's own, so it is compressed
  assert.match(code, /^BMNEWZ:/);

  // Tapped: the code is in the address when the page loads.
  const A = loadApp(null, { hash: '#import=' + encodeURIComponent(code) });
  await A.T.settle();
  assert.deepStrictEqual(A.T.saved().items.map(i => i.name), PLAN.items.map(i => i.name));
  assert.strictEqual(A.T.saved().profile.name, 'Test Client');
  assert.match(text(A.T.html()), /How your plan works/, 'the first look opens');
  assert.strictEqual(A.T.store.get('bm2.lastlink'), 'https://app.thebrofessor.coach/#import=' + encodeURIComponent(code), 'the link is kept for the install screen');

  // Pasted into the empty app, inside a whole message.
  const B = loadApp(null);
  B.T.el('pastelink').value = 'Here is your plan bro https://app.thebrofessor.coach/#import=' + encodeURIComponent(code) + ' see you Monday';
  await tap(B, 'openPasted()');
  assert.strictEqual(B.T.saved().items.length, 5);

  // A code that is not one says so and changes nothing.
  const C = loadApp(null);
  assert.strictEqual(C.importCode('BMPLANZ:not-a-plan'), true);
  assert.match(text(C.T.html()), /That link did not work/);
  assert.strictEqual(C.T.saved(), null);
  assert.strictEqual(badText(C.T.html()), null);

  // An update to a plan in use: a new item, the same ids, nothing lost.
  const D = await open('mid');
  const had = D.T.saved();
  const update = { items: had.items.concat([{ name: 'Evening walk', kind: 'habit', group: 'Evening', core: false, freq: 'daily' }]), goals: had.goals };
  assert.strictEqual(D.importCode(D.BeastCore.encodePayload('plan', D.T.run('(' + JSON.stringify(update) + ')'))), true);
  const now = D.T.saved();
  assert.strictEqual(now.items.length, 6);
  assert.deepStrictEqual(now.items.slice(0, 5).map(i => i.id), had.items.map(i => i.id));
  assert.strictEqual(now.items[5].addedAt, TODAY, 'the new item dates from today');
  assert.deepStrictEqual(now.log, had.log);
  assert.deepStrictEqual(now.foodLog, had.foodLog);
  assert.strictEqual(now.profile.startDate, had.profile.startDate);
  assert.deepStrictEqual(D.T.toasts, ['Plan updated']);
  // A changed checklist asks a client with a token about their routine
  // again before the plan shows; Skip goes straight to it.
  assert.match(text(D.T.html()), /How do your days look now\?/);
  assert.strictEqual(badText(D.T.html()), null);
  await tap(D, 'skipRoutine()');
  assert.match(text(D.T.html()), /Evening walk/);
  assert.strictEqual(D.T.saved().routineDue, false);

  // With no token there is nobody to send a routine to, so the plan shows at once.
  const E = await open('midNoToken');
  const mine = E.T.saved();
  E.importCode(E.BeastCore.encodePayload('plan', E.T.run('(' + JSON.stringify({ items: mine.items.slice(0, 4), goals: mine.goals }) + ')')));
  assert.strictEqual(E.T.saved().items.length, 4, 'an item the coach removed is gone');
  assert.strictEqual(Object.keys(E.T.saved().log).length, Object.keys(mine.log).length, 'what was ticked under it is kept');
  assert.ok(E.T.html().includes('<nav'));
  assert.strictEqual(badText(E.T.screen()), null);
});

test('tier 3: the day goes to the coach under the client token, and is marked sent only when the server has it', async () => {
  const A = await open('day1Token');
  await tap(A, "toggleItem('" + idOf(A, 'Creatine') + "','" + TODAY + "')");
  A.T.fetches.length = 0;
  await tap(A, 'openSendDay()');
  A.T.el('gratitude').value = '  My dog  ';
  A.T.el('send-weight').value = '185.5';
  await tap(A, 'sendDay()');

  const sent = sentTo(A, '/report');
  assert.strictEqual(sent.length, 1);
  assert.strictEqual(sent[0].method, 'POST');
  assert.strictEqual(sent[0].url, 'https://coach.thebrofessor.coach/report');
  const r = sent[0].body.report;
  assert.strictEqual(sent[0].body.token, TOKENS.clientToken);
  assert.deepStrictEqual([r.date, r.name, r.weight], [TODAY, 'Test Client', 185.5]);
  assert.strictEqual(r.gratitude.trim(), 'My dog');
  assert.deepStrictEqual([r.stats.scheduled, r.stats.done], [5, 2], 'the tick, and the weigh-in the weight ticked');
  assert.deepStrictEqual(Object.keys(r.entries).sort(), [idOf(A, 'Creatine'), idOf(A, 'Weigh-in')].sort());
  const s = A.T.saved();
  assert.ok(s.sentDays[TODAY], 'marked sent');
  assert.strictEqual(s.weightLog[TODAY], 185.5);
  assert.strictEqual(s.gratitude[TODAY], 'My dog');
  assert.match(text(A.T.sheet()), /Sent Your coach has your day\./);

  // The server says no: not marked, and the client is told, with a way to try again.
  for (const how of ['refused', 'offline']) {
    const B = await open('day1Token');
    if (how === 'offline') B.T.offline = true; else answer(B, '/report', undefined), B.T.routes['/report'] = { status: 500, body: { error: 'nope' } };
    await tap(B, 'openSendDay()');
    await tap(B, 'sendDay()');
    assert.strictEqual((B.T.saved().sentDays || {})[TODAY], undefined, how);
    assert.match(text(B.T.sheet()), /It did not send/, how);
    B.T.offline = false; B.T.routes = ROUTES;
    await tap(B, 'postDay(pendingDay.report, pendingDay.code)');
    assert.ok(B.T.saved().sentDays[TODAY], how + ': the second try lands');
  }

  // No client token: nothing is posted; the report is made to text or copy.
  const C = await open('day1');
  await tap(C, 'openSendDay()');
  await tap(C, 'sendDay()');
  assert.deepStrictEqual(C.T.fetches, []);
  assert.match(text(C.T.sheet()), /Ready to send/);
  await tap(C, /^copyDay\(/);
  assert.match(C.T.copied[0], /^BMREPORTZ?:/);
  assert.strictEqual(C.BeastCore.decodePayload(C.T.copied[0]).data.date, TODAY);
});

test('tier 3: a question to The Brofessor goes under the coach token and his answer is kept', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.fetches.length = 0;
  A.T.el('coach-input').value = 'What should I eat before training?';
  await tap(A, 'askCoach()');
  const sent = sentTo(A, '/coach').pop().body;
  assert.strictEqual(sent.token, TOKENS.coachToken);
  assert.strictEqual(sent.localDate, TODAY);
  assert.deepStrictEqual(sent.messages.map(m => [m.role, m.content]), [['user', 'What should I eat before training?']]);
  assert.strictEqual(sent.state.day, 1);
  assert.deepStrictEqual(A.T.saved().coachLog.map(m => m.role), ['user', 'assistant']);
  assert.match(text(A.T.html()), /Aim for 30 g of protein at breakfast/);
});

// ── faults this file found, since fixed ───────────────────────────────────

// todayTab() and showRankUp() picked the next rank by points alone while the
// shown rank is the kept one, so after un-ticking below a threshold the line
// read "Big Bro 20 to Big Bro" (fixed 2026-12-06: nextRankOf()).
test('the rank line never names the rank the client already holds as the next one',
  async () => {
    const A = await open('mid');
    assert.strictEqual(A.progress().level.rank, 'Big Bro');
    // Take this week's earliest ticks out of the log until the points sit
    // under the rank already earned. A client gets there by un-ticking today
    // on the day a rank was reached; past days are read-only (2026-12-07).
    const floor = A.progress().level.points;
    for (const d of A.BeastCore.getWeekDates(TODAY)) {
      for (const it of A.T.state().items) {
        if (d <= TODAY && A.progress().points >= floor && done(A, it.id, d)) {
          A.T.run("BeastCore.markDone(state.log, findItem('" + it.id + "'), '" + d + "', false)");
        }
      }
    }
    assert.ok(A.progress().points < floor, 'the points are now under the rank');
    A.go('today');
    assert.doesNotMatch(text(A.T.html()), /Big Bro [\d,]+ to Big Bro/);
    // The next rank is the one above the rank shown, and the points to it
    // are counted from where the client stands now.
    const p = A.progress();
    const above = A.BeastCore.levelThresholds(A.state.perfectWeek)[p.level.level];
    assert.strictEqual(above.rank, 'Broton Beam');
    assert.ok(text(A.T.html()).includes('Big Bro ' + (above.points - p.points).toLocaleString() + ' to Broton Beam'), text(A.T.html()).slice(0, 300));
    // The rank-up screen names the same next rank.
    A.showRankUp(p);
    assert.ok(text(A.T.overlay()).includes((above.points - p.points).toLocaleString() + ' points to Broton Beam'), text(A.T.overlay()));
    A.closeRankUp();
  });

// The Week tab's day buttons went by "everything ticked", so a day finished a
// day late read as complete beside a broken streak. The band's dots already
// went by the streak rule (Chris, 2026-12-07).
test('a past day finished late shows the missed colour on the Week tab, as the dots do', async () => {
  const A = await open('mid');
  const C = A.BeastCore;
  const s = A.T.state();
  let d = null;
  for (let n = 1; n <= 14 && !d; n++) {
    const x = C.addDays(TODAY, -n);
    if (C.dayResult(s.items, s.log, x).gate === 'closed' && C.dayComplete(s.items, s.log, x)) d = x;
  }
  assert.ok(d, 'the seed has a past day closed on time');
  assert.strictEqual(A.dayPickClass(d, TODAY), 'complete');
  // The same ticks, made the morning after.
  A.T.run("(function () { var d = '" + d + "';" +
    "var at = new Date(BeastCore.localToDate(BeastCore.addDays(d, 1)).getTime() + 9 * 3600000).toISOString();" +
    "state.items.forEach(function (it) { var e = state.log[BeastCore.logKey(it.id, d)]; if (e && e.done && it.core) e.completedAt = at; }); })()");
  const t = A.T.state();
  assert.ok(C.dayComplete(t.items, t.log, d), 'every item is still ticked');
  assert.strictEqual(C.dayResult(t.items, t.log, d).gate, 'broken');
  assert.strictEqual(A.dayPickClass(d, TODAY), 'short');
  // The week's card counts what was ticked on the day: that day is no longer
  // full, and its late ticks are out of the percentage. The points stay.
  const wk = C.getWeekDates(d);
  const real = C.weekProgress(t.items, t.log, wk, TODAY);
  const onDay = C.weekProgress(t.items, A.logOnTheDay(), wk, TODAY);
  assert.ok(onDay.done < real.done && onDay.completeDays === real.completeDays - 1);
  // The score page counts the same way for this week (2.53.10).
  const f = A.T.run('scoreFacts()'), now = C.getWeekDates(TODAY);
  const mine = C.weekProgress(A.T.run('scored()'), A.logOnTheDay(), now, TODAY);
  assert.strictEqual(f.week.pct, mine.pct);
  assert.strictEqual(f.week.completeDays, mine.completeDays);
  assert.strictEqual(f.week.points, C.weekProgress(A.T.run('scored()'), t.log, now, TODAY).points, 'the points are the ones earned');
  A.go('today');
  A.T.run("weekAt = '" + d + "'; pickedDay = null; render()");
  assert.ok(A.T.html().includes('<button class="short" onclick="pickDay(\'' + d + '\')"'), 'the day button is the missed colour');
  // Today is still open, and a day to come is dim.
  assert.notStrictEqual(A.dayPickClass(TODAY, TODAY), 'short');
  assert.strictEqual(A.dayPickClass(C.addDays(TODAY, 1), TODAY), 'future');
});

// Chris, 2026-12-07: "change the past days so you can't tick anything off".
test('a past day cannot be ticked, un-ticked or edited; today still can', async () => {
  const A = await open('mid');
  const C = A.BeastCore;
  const y = C.addDays(TODAY, -1);
  assert.strictEqual(A.canTick(TODAY), true);
  assert.strictEqual(A.canTick(y), false);
  assert.strictEqual(A.canTick(C.addDays(TODAY, 1)), false);
  const before = JSON.stringify(A.T.state().log);
  for (const it of A.T.state().items) A.toggleItem(it.id, y);
  assert.strictEqual(JSON.stringify(A.T.state().log), before, 'nothing on yesterday changed');
  // Yesterday on the Week tab: every row is disabled, and the screen says so.
  A.T.run("weekAt = null; pickedDay = '" + y + "'");
  A.go('week');
  A.T.run("pickedDay = '" + y + "'; render()");
  const html = A.T.html();
  if (C.getWeekDates(TODAY).indexOf(y) !== -1) {
    assert.ok(html.includes('>For review only.<'));
    assert.ok(!html.includes('Prior week'));
    assert.ok(!html.includes("onclick=\"toggleItem('" + A.T.state().items[0].id + "','" + y + "')\""));
    assert.ok(!/class="irow" onclick/.test(html), 'no row on a past day can be pressed');
  }
  // Today still ticks.
  const it = A.T.state().items.find(i => C.isScheduled(i, TODAY));
  const was = done(A, it.id, TODAY);
  A.toggleItem(it.id, TODAY);
  assert.strictEqual(done(A, it.id, TODAY), !was);
});

// Chris, 2026-12-07: "Allow ticking the day before until 3am."
test('until 3am the day before can still be ticked, and the tick counts for that day', async () => {
  const at = h => new Date(2026, 11, 9, h, 30, 0).getTime();
  const A = await open('mid', { now: at(1) });
  const C = A.BeastCore;
  const y = C.addDays(TODAY, -1);
  assert.strictEqual(C.todayLocal(), TODAY);
  assert.strictEqual(A.canTick(y), true, 'at 1:30am yesterday is open');
  assert.strictEqual(A.canTick(C.addDays(TODAY, -2)), false);
  // Un-tick one of yesterday's streak items, then tick it again at 1:30am.
  const it = A.T.state().items.find(i => i.core && C.isScheduled(i, y) && done(A, i.id, y));
  assert.ok(it, 'the seed ticked a streak item yesterday');
  A.toggleItem(it.id, y);
  assert.strictEqual(done(A, it.id, y), false);
  A.toggleItem(it.id, y);
  const e = C.entryFor(A.T.state().log, it.id, y);
  assert.ok(C.isSameDay(e, y), 'the tick belongs to yesterday');
  assert.strictEqual(C.localDateOf(e.tickedAt), TODAY, 'when it was really tapped is kept');
  const d = new Date(e.completedAt);
  assert.deepStrictEqual([d.getHours(), d.getMinutes()], [23, 59]);
  // Yesterday on the Week tab is not marked as review only while it is open:
  // its button is marked open, not missed, and the screen says until when.
  A.go('week');
  A.T.run("pickedDay = '" + y + "'; render()");
  assert.ok(!A.T.html().includes('>For review only.<'));
  assert.ok(A.T.html().includes('>Update prior day until 3am.<'));
  assert.match(A.dayPickClass(y, TODAY), /open$/);
  assert.doesNotMatch(A.dayPickClass(y, TODAY), /short/);
  // A weight for yesterday is not taken, even now.
  const wi = A.T.state().items.find(i => C.isWeighIn(i));
  if (wi) {
    const before = JSON.stringify(A.T.state().weightLog || {});
    A.saveWeight(wi.id, y);
    assert.strictEqual(JSON.stringify(A.T.state().weightLog || {}), before);
  }
  // At 3:30am it has closed.
  A.T.clock.t = at(3);
  assert.strictEqual(A.canTick(y), false);
  A.T.run('render()');
  assert.ok(!A.T.html().includes('Update prior day until 3am.'));
  assert.doesNotMatch(A.dayPickClass(y, TODAY), /open/);
  assert.strictEqual(A.canTick(TODAY), true);
});

// Chris, 2026-12-07: "A section that has a late tick should be the late
// Orange color when it's completed."
test('a finished section with a late tick takes the late colour; an on-time one does not', async () => {
  const A = await open('mid');
  const C = A.BeastCore;
  const s = A.T.state();
  let d = null;
  for (let n = 1; n <= 14 && !d; n++) {
    const x = C.addDays(TODAY, -n);
    if (C.dayComplete(s.items, s.log, x)) d = x;
  }
  assert.ok(d, 'the seed has a past day with everything ticked');
  const show = () => { A.go('week'); A.T.run("weekAt = '" + d + "'; pickedDay = '" + d + "'; render()"); return A.T.html(); };
  const lateHeads = h => (h.match(/class="group-label[^"]* complete late"/g) || []).length;
  const was = lateHeads(show());
  // One item's tick moved to the morning after.
  const it = s.items.find(i => C.isScheduled(i, d));
  A.T.run("state.log[BeastCore.logKey('" + it.id + "', '" + d + "')].completedAt = new Date(BeastCore.localToDate(BeastCore.addDays('" + d + "', 1)).getTime() + 9 * 3600000).toISOString()");
  const html = show();
  assert.strictEqual(lateHeads(html), was + 1, 'that item\'s section, and no other, turned late');
  // A past week's card has no heading, and the way back says "current week".
  if (C.getWeekDates(TODAY).indexOf(d) === -1) {
    assert.ok(!html.includes('How that week went'));
    assert.ok(html.includes('Back to current week'));
  }
});

// Chris, 2026-12-07: "On the food tab I want to be able to click off the
// suggested meal."
test('the Food tab ticks the suggested meal, and un-ticks it; a locked day has no tick', async () => {
  const A = await open('day1Token');
  const C = A.BeastCore;
  const meal = A.T.state().items.find(i => C.isMeal(i) && C.isAvailable(i, TODAY) && !C.mealFoods(A.T.state().foodLog, TODAY, i.id).length);
  assert.ok(meal, 'the seed has a meal today with no food logged');
  if (done(A, meal.id, TODAY)) A.toggleItem(meal.id, TODAY);
  A.go('food');
  assert.ok(A.T.html().includes("tickMeal('" + meal.id + "')"), 'the meal has a tick');
  assert.ok(!A.T.html().includes('mrow ticked'), 'it starts unticked');
  A.tickMeal(meal.id);
  assert.strictEqual(done(A, meal.id, TODAY), true);
  assert.ok(A.T.html().includes('mrow ticked'), 'the tick is filled');
  const planned = A.T.saved().foodLog[TODAY].filter(f => f.key === 'plan|' + meal.id);
  assert.strictEqual(planned.length, 1, 'the planned meal is logged');
  A.tickMeal(meal.id);
  assert.strictEqual(done(A, meal.id, TODAY), false);
  // Two days back the meal can be read, and food added, but not ticked.
  A.stepMealsDay(-1); A.stepMealsDay(-1);
  assert.ok(!A.T.html().includes('tickMeal('), 'no tick on a day that is closed');
});

// Chris, 2026-12-07: the dots by the name open their day.
test('a dot in the band opens that day on Today’s day strip', async () => {
  const A = await open('mid');
  const C = A.BeastCore;
  const wk = C.getWeekDates(TODAY);
  A.go('food');
  for (const d of wk) assert.ok(A.T.html().includes('<button onclick="openDay(\'' + d + '\')"'), d + ' has a dot to press');
  // Today has the day strip, so its header has no dots (Chris, 2026-12-13).
  A.go('today');
  assert.doesNotMatch(A.T.html(), /class="hdots"/, 'no dots over the strip');
  A.openDay(wk[0]);
  assert.strictEqual(A.T.run('tab'), 'today');
  assert.ok(A.T.html().includes(' sel" onclick="pickDay(\'' + wk[0] + '\')"'), 'that day is the one picked');
});

// Chris, 2026-12-07: "Grow with streak".
test('the streak flame burns harder as the streak grows', async () => {
  const A = await open('mid');
  const flame = n => { A.T.run('progress = function () { return { streak: ' + n + ' }; }'); return /class="(hflame[^"]*)"/.exec(A.streakFlame())[1]; };
  assert.strictEqual(flame(0), 'hflame cold');
  assert.strictEqual(flame(1), 'hflame');
  assert.strictEqual(flame(2), 'hflame');
  assert.strictEqual(flame(3), 'hflame warm');
  assert.strictEqual(flame(6), 'hflame warm');
  assert.strictEqual(flame(7), 'hflame hot');
  assert.strictEqual(flame(40), 'hflame hot');
});

test('the rank line at the top rank, and on a first day, still reads right', async () => {
  const A = await open('day1');
  assert.match(text(A.T.html()), /Lil Bro [\d,]+ to Bro\b/);
  A.T.run('state.earnedLevel = BeastCore.LEVELS.length');
  A.go('today');
  assert.match(text(A.T.html()), /Chief Brologist Top rank/);
  assert.strictEqual(A.nextRankOf(A.progress()), null);
});

// header() and the coach context had no floor on the day count, so a phone
// whose date is before the start date (a clock set back, or a flight west on
// day 1) showed "Day -2" (fixed 2026-12-06: dayNumber()).
test('the day count never goes below Day 1',
  async () => {
    const A = await open('day1Token', { now: NOW - 3 * DAY_MS });
    assert.strictEqual(A.T.state().profile.startDate, TODAY);
    assert.doesNotMatch(text(A.T.html()), /Day (0|-\d+)\b/);
    assert.match(text(A.T.html()), /· Day 1\b/);
    assert.strictEqual(A.dayNumber(), 1);
    // The coach is told the same day the header shows.
    await tap(A, "go('coach')");
    A.T.fetches.length = 0;
    A.T.el('coach-input').value = 'What day is it?';
    await tap(A, 'askCoach()');
    assert.strictEqual(sentTo(A, '/coach').pop().body.state.day, 1);
    // And on an ordinary day it still counts up.
    const B = await open('mid');
    assert.strictEqual(B.dayNumber(), 17);
    assert.match(text(B.T.html()), /· Day 17\b/);
  });

// ── the hardening items of 2026-12-06 ─────────────────────────────────────

// Fires what a status change left waiting (the debounced send) and lets it land.
async function flush(A) { A.T.runTimers(); await A.T.settle(); A.T.runTimers(); await A.T.settle(); }
const lastStatus = A => sentTo(A, '/status').pop().body.status;

test('item 40: the daily status says which build the phone runs', async () => {
  const A = await open('day1Token');
  assert.strictEqual(lastStatus(A).core, A.BeastCore.VERSION, 'sent at open');
  assert.strictEqual(lastStatus(A).build, null, 'the web app has no build number');
  assert.strictEqual(lastStatus(A).native, null);
  assert.ok(!/['"]2\.\d+\.\d+['"]/.test(APP_CODE.replace(/var BUILT_AGAINST = '[^']+';/, '')), 'the version is the core\'s, never written into the page');

  const N = await open('day1Token', { native: { build: '57' } });
  assert.strictEqual(N.isNativeApp(), true);
  assert.deepStrictEqual([lastStatus(N).core, lastStatus(N).build, lastStatus(N).native], [N.BeastCore.VERSION, '57', true]);
  // An older shell, or iOS not yet answered: the build is left empty.
  const O = await open('day1Token', { native: {} });
  assert.strictEqual(lastStatus(O).build, null);
});

test('item 40: when the server says this version is too old, Today asks the client to update, and it can be closed', async () => {
  const routes = Object.assign({}, ROUTES, { '/status': { body: { ok: true, events: [], update: true } } });
  const A = await open('day1Token', { routes });
  assert.strictEqual(A.T.saved().updateDue, A.BeastCore.VERSION, 'kept against the version it was said of');
  assert.match(text(A.T.html()), /Time to update Beast Mode This app is out of date\. Close it and open it again to get the newest version\./);
  assert.strictEqual(badText(A.T.screen()), null);
  // Only Today carries it.
  await tap(A, "go('workout')");
  assert.doesNotMatch(text(A.T.html()), /Time to update/);
  await tap(A, "go('today')");
  await tap(A, "dismissNotice('update')");
  assert.doesNotMatch(text(A.T.html()), /Time to update/);
  assert.strictEqual(A.T.saved().updateDue, A.BeastCore.VERSION, 'closed for now, not forgotten');

  // The next time the app is opened it asks again, until the server stops saying so.
  const B = loadApp(dump(A), { routes });
  await B.T.settle();
  assert.match(text(B.T.html()), /Time to update Beast Mode/);
  B.T.routes = ROUTES;
  await tap(B, "toggleItem('" + idOf(B, 'Creatine') + "','" + TODAY + "')");
  await flush(B);
  assert.strictEqual(B.T.saved().updateDue, undefined);
  B.go('today');
  assert.doesNotMatch(text(B.T.html()), /Time to update/);

  // A note left by an older version of the app is not this version's.
  const C = await open('day1Token');
  C.T.run("state.updateDue = '2.0.0'");
  C.go('today');
  assert.doesNotMatch(text(C.T.html()), /Time to update/);

  // In the iPhone app the words say where the update comes from.
  const N = await open('day1Token', { routes, native: { build: '57' } });
  assert.match(text(N.T.html()), /Update Beast Mode on your phone, then open it again\./);

  // A server from before this (no `update` in its answer) asks for nothing.
  const D = await open('day1Token');
  assert.strictEqual(D.T.saved().updateDue, undefined);
  assert.doesNotMatch(text(D.T.html()), /Time to update/);
});

test('item 40: an update notice never redraws the screen under a sheet', async () => {
  const A = await open('day1Token');
  await tap(A, 'openSendDay()');
  A.T.el('gratitude').value = 'Half typed';
  A.T.routes = Object.assign({}, ROUTES, { '/status': { body: { ok: true, update: true } } });
  const drawn = A.T.html();
  await A.sendStatus();
  assert.strictEqual(A.T.html(), drawn, 'Today is not redrawn behind the sheet');
  assert.strictEqual(A.T.el('gratitude').value, 'Half typed');
  await tap(A, 'closeSheet()');
  assert.match(text(A.T.html()), /Time to update Beast Mode/, 'it shows at the next draw');
});

test('item 41: an error nothing caught is counted for the day with its message and place, and goes with the status', async () => {
  const A = await open('day1Token');
  assert.strictEqual(typeof A.onerror, 'function');
  assert.strictEqual(lastStatus(A).errors, null);
  A.T.fetches.length = 0;

  A.onerror('Uncaught TypeError: x is not a function', 'https://app.thebrofessor.coach/index.html?import=PRIVATE#x', 4521, 7);
  assert.deepStrictEqual(A.T.saved().errors, { date: TODAY, count: 1, last: 'Uncaught TypeError: x is not a function (index.html:4521)' });
  A.appRejected({ reason: { name: 'TypeError', message: 'y is null', stack: 'TypeError: y is null\n    at tick (https://app.thebrofessor.coach/beast-core.js?v=2:1907:13)' } });
  assert.deepStrictEqual(A.T.saved().errors, { date: TODAY, count: 2, last: 'TypeError: y is null (beast-core.js:1907)' });
  // A promise rejected with words, not an error: counted, the words not kept.
  A.appRejected({ reason: 'My weight is 190 and my name is Test Client' });
  assert.deepStrictEqual(A.T.saved().errors, { date: TODAY, count: 3, last: 'A promise was rejected' });
  A.appRejected(undefined);
  A.onerror('much too long '.repeat(90), 'index.html', 1);
  const e = A.T.saved().errors;
  assert.strictEqual(e.count, 5);
  assert.ok(e.last.length > 150 && e.last.length <= 160, 'cut to the cap');
  assert.match(e.last, / \(index\.html:1\)$/, 'the place survives the cut');
  // What an error quotes can be the client's own words: none of it is kept.
  A.onerror('SyntaxError: Unexpected token \'h\', "hello my secret words" is not valid JSON', 'index.html', 9);
  assert.strictEqual(A.T.saved().errors.last, 'SyntaxError: Unexpected token "...", "..." is not valid JSON (index.html:9)');
  A.onerror('Bad code BMPLANZ:N4IgdghgtgpiBcIDKBXATgSwC4E8AOc8IA rest', 'index.html', 9);
  assert.strictEqual(A.T.saved().errors.last, 'Bad code ... rest (index.html:9)');
  e.count = 7; e.last = A.T.saved().errors.last;
  assert.deepStrictEqual(Object.keys(e).sort(), ['count', 'date', 'last'], 'nothing of the state');
  assert.strictEqual(badText(A.T.screen()), null);

  await flush(A);
  assert.deepStrictEqual(lastStatus(A).errors, { count: 7, last: e.last });

  // The next day the count starts again: nothing is sent of yesterday's,
  // a new error is the first of its day, and a reopened app drops the old one.
  A.T.clock.t += DAY_MS;
  assert.strictEqual(A.statusBody().errors, null);
  const B = loadApp(dump(A), { routes: ROUTES, now: A.T.clock.t });
  await B.T.settle();
  assert.strictEqual(B.T.state().errors, undefined);
  A.onerror('again', 'index.html', 2);
  assert.deepStrictEqual(A.T.saved().errors, { date: '2026-12-10', count: 1, last: 'again (index.html:2)' });
});

test('item 41: an error storm stops writing and sending after 20 in one opening of the app, and is still counted', async () => {
  const A = await open('day1Token');
  await flush(A);
  A.T.fetches.length = 0;
  const writes = () => A.T.setItemCalls;
  const before = writes();
  for (let i = 1; i <= 20; i++) A.onerror('boom ' + i, 'index.html', i);
  assert.strictEqual(writes() - before, 20, 'each of the first twenty is written');
  assert.strictEqual(A.T.saved().errors.count, 20);
  assert.strictEqual(A.T.timers.size, 1, 'one status waiting, however many errors');
  await flush(A);
  assert.strictEqual(sentTo(A, '/status').length, 1);
  assert.strictEqual(lastStatus(A).errors.count, 20);

  // The storm goes on: counted in memory, nothing written, nothing lined up.
  const held = writes();
  A.T.fetches.length = 0;
  for (let i = 21; i <= 500; i++) A.onerror('boom ' + i, 'index.html', i);
  A.appRejected({ reason: new Error('and a promise') });
  assert.strictEqual(writes(), held, 'no write per error');
  assert.strictEqual(A.T.timers.size, 0, 'no status per error');
  await flush(A);
  assert.strictEqual(sentTo(A, '/status').length, 0);
  assert.strictEqual(A.T.state().errors.count, 501);
  assert.strictEqual(A.T.saved().errors.count, 20, 'the phone holds the count as of the last write');
  // The next thing the client does saves and sends the true count.
  await tap(A, "toggleItem('" + idOf(A, 'Creatine') + "','" + TODAY + "')");
  await flush(A);
  assert.strictEqual(A.T.saved().errors.count, 501);
  assert.strictEqual(lastStatus(A).errors.count, 501);
  assert.match(lastStatus(A).errors.last, /^Error: and a promise \(app\.test\.js:\d+\)$/);
});

test('item 41: a Windows path or a file URL in the stack still keeps only the file and line', async () => {
  const A = await open('day1Token');
  // Fed in, not taken from this computer's own stack, so Linux CI sees what
  // Windows Node prints. The folder and the drive letter are an address.
  const frames = [
    ['C:\\Users\\CLinkhorn\\GitHub\\beast-mode\\app.test.js:2181:10', 'app.test.js:2181'],
    ['file:///C:/Users/CLinkhorn/GitHub/beast-mode/app.test.js:2181:10', 'app.test.js:2181'],
    ['file:///C:\\Users\\CLinkhorn\\GitHub\\beast-mode\\index.html:1470:5', 'index.html:1470'],
    ['file:///C:/Users/CLinkhorn/GitHub/beast-mode/beast-core.js:1907:13', 'beast-core.js:1907'],
    ['https://app.thebrofessor.coach/beast-core.js?v=2:1907:13', 'beast-core.js:1907'],
    ['/home/clinkhorn/GitHub/beast-mode/lz-string.min.js:12:3', 'lz-string.min.js:12'],
    ['C:/Users/CLinkhorn/GitHub/beast-mode/native.js:8:1', 'native.js:8'],
    ['C:\\Users\\Chris Linkhorn\\GitHub\\beast-mode\\barcode.js:4:2', 'barcode.js:4'],
    ['C:app.test.js:10:5', 'app.test.js:10'],
    ['\\\\server\\share\\beast-mode\\sw.js:3:1', 'sw.js:3']
  ];
  for (const [frame, want] of frames) {
    A.appRejected({ reason: { name: 'Error', message: 'and a promise', stack: 'Error: and a promise\n    at TestContext.<anonymous> (' + frame + ')' } });
    assert.strictEqual(A.T.saved().errors.last, 'Error: and a promise (' + want + ')', frame);
  }
  // Firefox writes the place after @, with no parentheses, and Node sometimes
  // writes a file URL with no function name around it.
  A.appRejected({ reason: { name: 'Error', message: 'and a promise', stack: 'appRejected@file:///C:/Users/CLinkhorn/GitHub/beast-mode/index.html:1470:5' } });
  assert.strictEqual(A.T.saved().errors.last, 'Error: and a promise (index.html:1470)');
  A.appRejected({ reason: { name: 'Error', message: 'and a promise', stack: 'Error: and a promise\n    at file:///C:/Users/CLinkhorn/GitHub/beast-mode/app.test.js:2181:10' } });
  assert.strictEqual(A.T.saved().errors.last, 'Error: and a promise (app.test.js:2181)');
  // The folder is not a place, and what an error quotes is still not kept.
  A.appRejected({ reason: { name: 'SyntaxError', message: 'Unexpected token \'h\', "hello my secret words" is not valid JSON', stack: 'SyntaxError: x\n    at parse (C:\\Users\\CLinkhorn\\GitHub\\beast-mode\\index.html:9:1)' } });
  const quoted = A.T.saved().errors.last;
  assert.strictEqual(quoted, 'SyntaxError: Unexpected token "...", "..." is not valid JSON (index.html:9)');
  assert.ok(!/CLinkhorn|Users|\\/.test(quoted), 'no folder and no backslash');
  A.appRejected({ reason: { message: 'Bad code BMPLANZ:N4IgdghgtgpiBcIDKBXATgSwC4E8AOc8IA rest', stack: 'Error: x\n    at go (C:\\Users\\CLinkhorn\\beast-core.js:4:2)' } });
  assert.strictEqual(A.T.saved().errors.last, 'Bad code ... rest (beast-core.js:4)');
});

test('a status the server refuses is sent once, not every few seconds, and goes again at the next real change', async () => {
  const routes = Object.assign({}, ROUTES, { '/status': { status: 400, body: { error: 'Bad day.' } } });
  const A = await open('day1Token', { routes });
  A.T.fetches.length = 0;
  await tap(A, "toggleItem('" + idOf(A, 'Creatine') + "','" + TODAY + "')");
  for (let round = 0; round < 6; round++) await flush(A);
  assert.strictEqual(sentTo(A, '/status').length, 1, 'one send for one change, however long the app stays open');
  assert.strictEqual(A.T.timers.size, 0, 'nothing waiting to send');
  assert.strictEqual(A.T.saved().statusRefused.why, 'Bad day.', 'the refusal is kept on the phone');
  // The next real change sends again, once.
  await tap(A, "toggleItem('" + idOf(A, 'Screens off') + "','" + TODAY + "')");
  for (let round = 0; round < 6; round++) await flush(A);
  assert.strictEqual(sentTo(A, '/status').length, 2);
  // So does opening the app again; and a status that is taken clears the note.
  const B = loadApp(dump(A), { routes: ROUTES });
  await B.T.settle();
  for (let round = 0; round < 3; round++) await flush(B);
  assert.ok(sentTo(B, '/status').length >= 1);
  assert.strictEqual(B.T.saved().statusRefused, undefined);
  // A refusal on a phone that will not save does not loop either.
  const C = await open('day1Token', { routes });
  await flush(C);
  C.T.fetches.length = 0;
  C.T.quota = true;
  await tap(C, "toggleItem('" + idOf(C, 'Creatine') + "','" + TODAY + "')");
  for (let round = 0; round < 6; round++) await flush(C);
  assert.strictEqual(sentTo(C, '/status').length, 1);
});

test('the header and the status say the same day, and never below 1, on a phone whose date is before the start', async () => {
  const A = await open('day1Token', { now: NOW - 3 * DAY_MS });
  await flush(A);
  const st = A.statusBody();
  assert.strictEqual(A.dayNumber(), 1);
  assert.strictEqual(st.day, 1);
  assert.strictEqual(st.date, '2026-12-06');
  assert.ok(st.startDate > st.date, 'the plan starts after the date the phone shows');
  // And the server's side of the contract takes it.
  assert.strictEqual(A.BeastCore.validateStatus(st).ok, true);
  const B = await open('mid');
  assert.strictEqual(B.statusBody().day, B.BeastCore.dayNumber(B.statusBody().startDate, TODAY));
});

test('item 41: counting an error never throws, with no plan on the phone or a phone that will not save', async () => {
  const A = loadApp(null);
  A.onerror('boom', 'index.html', 1);
  A.appRejected({ reason: new Error('boom') });
  assert.strictEqual(A.T.saved(), null, 'no state, nothing kept');
  const B = await open('day1Token');
  B.T.quota = true;
  B.onerror('boom', 'index.html', 1);
  assert.strictEqual(B.T.state().errors.count, 1, 'counted in memory');
  assert.deepStrictEqual(B.T.toasts, [], 'and the error handler itself tells the client nothing');
});

test('item 42: a phone that will not save tells the client once, counts it, and keeps working', async () => {
  const A = await open('day1Token');
  const creatine = idOf(A, 'Creatine'), screens = idOf(A, 'Screens off');
  A.T.quota = true; A.T.toasts.length = 0; A.T.fetches.length = 0;
  await tap(A, "toggleItem('" + creatine + "','" + TODAY + "')");
  assert.deepStrictEqual(A.T.toasts, ['Your phone could not save that']);
  assert.match(text(A.T.html()), /Your phone could not save that Your phone is out of space, or it is blocking this app from saving\. What you tick now may be gone when you open the app again\. Free up some space on your phone, then tell your coach\./);
  assert.strictEqual(A.BeastCore.isDone(A.state.log, creatine, TODAY), true, 'the tick still shows');
  const first = A.T.state().errors;
  assert.strictEqual(first.date, TODAY);
  assert.strictEqual(first.last, 'Could not save: QuotaExceededError (index.html)');
  assert.deepStrictEqual(lastStatus(A).errors, { count: lastStatus(A).errors.count, last: first.last }, 'the coach\'s side hears of it');
  assert.ok(lastStatus(A).errors.count >= 1);

  // A second failed save in the same session: counted, not said again.
  await tap(A, "toggleItem('" + screens + "','" + TODAY + "')");
  assert.deepStrictEqual(A.T.toasts, ['Your phone could not save that'], 'one notice per time the app is open');
  assert.ok(A.T.state().errors.count > first.count);
  await tap(A, "dismissNotice('save')");
  assert.doesNotMatch(text(A.T.html()), /could not save/);
  assert.strictEqual(badText(A.T.screen()), null);

  // Once the phone takes writes again, the next save lands.
  A.T.quota = false;
  assert.strictEqual(await press(A, "toggleItem('" + screens + "','" + TODAY + "')"), null);   // its section has shut, so by hand
  assert.strictEqual(A.BeastCore.isDone(A.T.saved().log, creatine, TODAY), true);

  // A healthy phone is told nothing.
  const B = await open('day1Token');
  await tap(B, "toggleItem('" + idOf(B, 'Creatine') + "','" + TODAY + "')");
  assert.deepStrictEqual(B.T.toasts, []);
  assert.strictEqual(B.T.state().errors, undefined);
  assert.doesNotMatch(text(B.T.html()), /could not save/);
});

test('item 42: the chat kept on the phone is cut to its newest messages on save; the log never is', async () => {
  const A = await open('mid');
  const ticks = Object.keys(A.T.saved().log).length;
  const had = A.T.saved().coachLog.length;
  const keep = A.BeastCore.COACH_LOG_KEEP;
  A.T.run("for (var i = 0; i < " + (keep + 50) + "; i++) state.coachLog.push({ role: i % 2 ? 'assistant' : 'user', content: 'message ' + i, id: 'x' + i });");
  A.save();
  const kept = A.T.saved().coachLog;
  assert.strictEqual(kept.length, keep);
  assert.strictEqual(kept[keep - 1].id, 'x' + (keep + 49), 'the newest are the ones kept');
  assert.strictEqual(kept[0].id, 'x50', 'the ' + had + ' oldest and the next 50 went');
  assert.strictEqual(A.T.state().coachLog.length, keep, 'in memory too');
  assert.strictEqual(Object.keys(A.T.saved().log).length, ticks, 'the log scores the points and is never trimmed');
  A.go('coach'); await A.T.settle();
  assert.strictEqual(badText(A.T.screen()), null);
  assert.ok(!/\b400\b/.test(APP_CODE.slice(APP_CODE.indexOf('function persist()'), APP_CODE.indexOf('function save()'))), 'the cap is the core\'s, not written into the page');
});

test('item 7: a new version taking over an open web page reloads it once, when that takes nothing from the client', async () => {
  // A browser with a worker already running the page: the page listens.
  const A = await open('day1Token', { worker: { controller: true } });
  assert.strictEqual(typeof A.T.swListeners.controllerchange, 'function');
  A.T.opened.length = 0;
  A.T.swListeners.controllerchange();
  assert.deepStrictEqual(A.T.opened, ['reload']);
  assert.ok(Number(A.T.session.get('bm2.swreload')) > 0, 'the reload is stamped');
  A.T.swListeners.controllerchange();
  A.T.swListeners.controllerchange();
  assert.deepStrictEqual(A.T.opened, ['reload'], 'once');

  // The page that comes back does not reload again inside a minute, however
  // many times the worker changes hands.
  const again = await open('day1Token', { worker: { controller: true }, session: { 'bm2.swreload': String(NOW - 5000) } });
  again.T.opened.length = 0;
  again.T.swListeners.controllerchange();
  again.T.docListeners.visibilitychange.forEach(fn => fn());
  assert.deepStrictEqual(again.T.opened, [], 'no loop');
  // Well after, a later version does reload it.
  const later = await open('day1Token', { worker: { controller: true }, session: { 'bm2.swreload': String(NOW - 3600000) } });
  later.T.opened.length = 0;
  later.T.swListeners.controllerchange();
  assert.deepStrictEqual(later.T.opened, ['reload']);

  // A first visit: the worker claiming a page that had none is not an update.
  const first = await open('day1Token', { worker: { controller: false } });
  first.T.opened.length = 0;
  first.T.swListeners.controllerchange();
  assert.deepStrictEqual(first.T.opened, []);
  first.T.swListeners.controllerchange();
  assert.deepStrictEqual(first.T.opened, ['reload'], 'the one after that is');
});

test('item 7: the reload waits while a sheet is open, something is being typed or sent, and happens when the app comes back to the front', async () => {
  const back = A => A.T.docListeners.visibilitychange.forEach(fn => fn());
  const fresh = async () => { const A = await open('day1Token', { worker: { controller: true } }); A.T.opened.length = 0; return A; };

  // A sheet is open.
  const A = await fresh();
  await tap(A, 'openSendDay()');
  A.T.el('gratitude').value = 'Half typed';
  A.T.swListeners.controllerchange();
  back(A);
  assert.deepStrictEqual(A.T.opened, [], 'not under an open sheet');
  assert.strictEqual(A.T.el('gratitude').value, 'Half typed');
  await tap(A, 'closeSheet()');
  assert.deepStrictEqual(A.T.opened, [], 'and not the moment it closes: at the next return to the app');
  A.document.visibilityState = 'hidden'; back(A);
  assert.deepStrictEqual(A.T.opened, []);
  A.document.visibilityState = 'visible'; back(A);
  assert.deepStrictEqual(A.T.opened, ['reload']);

  // A field has the keyboard.
  const B = await fresh();
  B.document.activeElement = makeElement('input');
  B.T.swListeners.controllerchange();
  assert.deepStrictEqual(B.T.opened, []);
  B.document.activeElement = B.document.body;
  back(B);
  assert.deepStrictEqual(B.T.opened, ['reload']);

  // A question to the coach is typed but not sent, then on its way.
  const C = await fresh();
  await tap(C, "go('coach')");
  C.T.el('coach-input').value = 'Half a question';
  C.T.swListeners.controllerchange();
  assert.deepStrictEqual(C.T.opened, [], 'typed, not sent');
  C.T.el('coach-input').value = '';
  C.T.run('coachBusy = true');
  back(C);
  assert.deepStrictEqual(C.T.opened, [], 'mid-send');
  C.T.run('coachBusy = false');
  back(C);
  assert.deepStrictEqual(C.T.opened, ['reload']);

  // With nothing waiting, coming back to the app reloads nothing.
  const D = await fresh();
  back(D);
  assert.deepStrictEqual(D.T.opened, []);
});

test('item 7: the reload never takes work with it: a phone that could not save, a photo waiting, or text typed in a field that no longer has the keyboard', async () => {
  const back = A => A.T.docListeners.visibilitychange.forEach(fn => fn());
  const fresh = async () => { const A = await open('day1Token', { worker: { controller: true } }); A.T.opened.length = 0; return A; };

  // The phone refused a write: what was ticked since lives only in this page.
  const A = await fresh();
  A.T.quota = true;
  await tap(A, "toggleItem('" + idOf(A, 'Creatine') + "','" + TODAY + "')");
  assert.strictEqual(A.saveFailed, true);
  A.T.swListeners.controllerchange();
  back(A); back(A);
  assert.deepStrictEqual(A.T.opened, [], 'no reload while the save has failed');
  assert.strictEqual(A.BeastCore.isDone(A.state.log, idOf(A, 'Creatine'), TODAY), true, 'the tick is still there');
  // Even once the client has closed the notice, and the phone takes writes again.
  await tap(A, "dismissNotice('save')");
  A.T.quota = false;
  back(A);
  assert.deepStrictEqual(A.T.opened, [], 'not in this opening of the app');

  // A photo is attached to a question, not yet sent.
  const B = await fresh();
  await tap(B, "go('coach')");
  B.T.run("coachPhoto = { media_type: 'image/jpeg', data: 'AAAA', url: 'data:image/jpeg;base64,AAAA' }");
  B.T.swListeners.controllerchange();
  back(B);
  assert.deepStrictEqual(B.T.opened, [], 'no reload with a photo waiting');
  assert.ok(B.coachPhoto, 'the photo is still attached');
  B.T.run('coachPhoto = null');
  back(B);
  assert.deepStrictEqual(B.T.opened, ['reload']);

  // Text typed into any field, with the keyboard gone (not only the coach's box).
  const C = await fresh();
  await tap(C, "go('profile')");
  const ids = [...C.T.html().matchAll(/<(?:input|textarea)\b(?:[^>"]|"[^"]*")*?\sid="([^"]+)"(?:[^>"]|"[^"]*")*>/g)]
    .filter(m => !/type="(checkbox|radio|file|hidden)"/.test(m[0])).map(m => m[1]);
  assert.ok(ids.length, 'the profile has a field to type in');
  const field = C.T.el(ids[0]), drawn = field.value;
  C.T.swListeners.controllerchange();
  assert.deepStrictEqual(C.T.opened, ['reload'], 'a field as it was drawn holds nothing back');
  const D = await fresh();
  await tap(D, "go('profile')");
  const typedInto = D.T.el(ids[0]);
  typedInto.value = drawn + ' and more';
  assert.strictEqual(D.document.activeElement, D.document.body, 'no field has the keyboard');
  D.T.swListeners.controllerchange();
  back(D);
  assert.deepStrictEqual(D.T.opened, [], 'typed and not saved');
  assert.strictEqual(D.quietMoment(), false, 'and no redraw either');
  typedInto.value = drawn;
  back(D);
  assert.deepStrictEqual(D.T.opened, ['reload']);
});

test('item 7: the iPhone app and a browser without service workers listen for nothing', async () => {
  const N = await open('day1Token', { worker: { controller: true }, native: { build: '57' } });
  assert.strictEqual(N.T.swListeners.controllerchange, undefined, 'the native shell runs no worker');
  N.T.opened.length = 0;
  N.swControllerChanged();
  assert.deepStrictEqual(N.T.opened, [], 'and would not reload if told');
  const W = await open('day1Token');
  assert.strictEqual(W.T.swListeners.controllerchange, undefined);
});

// ── tier 4: guards ────────────────────────────────────────────────────────

/* (a) A year on one phone. Every item ticked every day, a weight a day, 8
   foods and 64 oz of water a day, 4 chat turns a day (2 questions of 80
   characters, 2 answers of 500) and the day sent, written the way the page
   writes them. Drawing is switched off for the year, then the page's own
   save() writes it out and every tab is drawn once. */
const YEAR_FOODS = [FOODS.egg, FOODS.oats, FOODS.chicken, FOODS.rice, FOODS.bar, FOODS.egg, FOODS.oats, FOODS.chicken];
async function aYearOfUse() {
  const A = await open('day1Token');
  const real = { render: A.render, save: A.save, toast: A.toast, checkMilestones: A.checkMilestones };
  A.render = A.save = A.toast = A.checkMilestones = () => {};
  const foods = YEAR_FOODS.map(f => food(A, f));
  for (let d = 0; d < 365; d++) {
    if (d) A.T.clock.t += DAY_MS;
    const s = A.state, today = A.BeastCore.todayLocal();
    for (const it of s.items) A.BeastCore.markDone(s.log, it, today, true);
    s.weightLog[today] = Math.round((190 - d * 0.02) * 10) / 10;
    A.foodCtx = { meal: s.items.filter(it => it.kind === 'meal')[0].id };
    foods.forEach((f, i) => {
      const unit = A.BeastCore.foodUnits(f)[0];
      assert.ok(A.putFood(f, (unit === 'g' ? 100 : 1) * (1 + ((d + i) % 3)), unit), 'food ' + i + ' logged');
    });
    A.addWater(64);
    for (let q = 0; q < 2; q++) {
      s.coachLog.push({ role: 'user', content: 'Q'.repeat(80), id: 'm' + d + '-' + q });
      s.coachLog.push({ role: 'assistant', content: 'A'.repeat(500), id: 'r' + d + '-' + q });
    }
    A.markSent(today);
  }
  Object.assign(A, real);
  return A;
}

const QUOTA_BYTES = 5000000;
test('tier 4a: a year of daily use still fits in the phone\'s storage', async t => {
  const A = await aYearOfUse();
  let at0 = Date.now();
  A.save();
  const saveMs = Date.now() - at0;
  const raw = A.T.store.get('bm2.client');
  const bytes = Buffer.byteLength(raw, 'utf8');
  const kept = JSON.parse(raw);
  const parts = Object.keys(kept).map(k => [k, Buffer.byteLength(JSON.stringify(kept[k]) || '', 'utf8')]).sort((a, b) => b[1] - a[1]);
  t.diagnostic('bm2.client after 365 days: ' + bytes + ' bytes (' + raw.length + ' characters), ' +
    (bytes / QUOTA_BYTES * 100).toFixed(1) + '% of ' + QUOTA_BYTES);
  t.diagnostic('largest parts, bytes: ' + parts.slice(0, 6).map(p => p[0] + ' ' + p[1]).join(', '));
  t.diagnostic('kept: ' + kept.coachLog.length + ' chat messages of the 1,460 written (the newest ' + Core.COACH_LOG_KEEP + ' are kept), ' + Object.keys(kept.log).length +
    ' ticks (never trimmed), ' + Object.keys(kept.foodLog).length + ' days of food, ' + Object.keys(kept.water).length +
    ' days of water, ' + Object.keys(kept.sentDays).length + ' sent days');
  const draw = TABS.map(tab => { at0 = Date.now(); A.go(tab); return tab + ' ' + (Date.now() - at0); });
  t.diagnostic('ms on this machine: save ' + saveMs + ', draw ' + draw.join(', '));
  for (const tab of TABS) { A.go(tab); assert.strictEqual(badText(A.T.screen()), null, tab + ' after a year'); }
  assert.ok(Object.keys(kept.foodLog).length <= 36 && Object.keys(kept.water).length <= 36, 'food and water are trimmed to about 5 weeks');
  assert.strictEqual(kept.coachLog.length, Core.COACH_LOG_KEEP, 'the chat is cut to its newest messages');
  assert.strictEqual(kept.coachLog[kept.coachLog.length - 1].id, 'r364-1', 'the newest message is the last one kept');
  assert.strictEqual(Object.keys(kept.log).length, 365 * 5, 'every tick of the year is still there');
  assert.ok(bytes < QUOTA_BYTES, bytes + ' bytes is over the ' + QUOTA_BYTES + ' a browser allows');
});

// What save() does when the phone will not take the write: nothing throws,
// the tick shows for now, and the client is told (item 42 has the detail).
test('tier 4a: when storage is full, a tick does not throw and the client is told', async t => {
  const A = await open('day1Token');
  const id = idOf(A, 'Creatine');
  const before = A.T.store.get('bm2.client');
  A.T.quota = true; A.T.toasts.length = 0;
  assert.strictEqual(await press(A, "toggleItem('" + id + "','" + TODAY + "')"), null);
  const inMemory = A.BeastCore.isDone(A.state.log, id, TODAY);
  const onDisk = A.T.store.get('bm2.client') !== before;
  const B = loadApp(dump(A), { routes: ROUTES });
  await B.T.settle();
  const afterReopen = B.BeastCore.isDone(B.state.log, id, TODAY);
  t.diagnostic('setItem threw ' + A.T.setItemThrows + ' time(s); save() caught each one');
  t.diagnostic('the tick shows on screen: ' + inMemory + '; written to storage: ' + onDisk +
    '; still there after the app is reopened: ' + afterReopen);
  t.diagnostic('told the client: ' + (A.T.toasts.length + A.T.alerts.length ? JSON.stringify(A.T.toasts.concat(A.T.alerts)) : 'nothing'));
  assert.ok(A.T.setItemThrows > 0, 'the write was refused');
  assert.strictEqual(inMemory, true);
  assert.strictEqual(afterReopen, false, 'a refused write is not there on reopen, which is why the client has to be told');
  assert.deepStrictEqual(A.T.toasts, ['Your phone could not save that']);
});

/* (b) No promise without code. If the page tells a client that hitting their
   steps earns points, the page has to score steps, and the scoring lives in
   BeastCore.judgeSteps and BeastCore.stepPoints. */
test('tier 4b: a promise of points for steps is backed by the step scoring',
  { todo: 'index.html HOW_SLIDES ~4546 says "Hit your steps to earn points and move up the ranks." but the page never calls BeastCore.judgeSteps or stepPoints, and progress() ~2826 passes no step log' },
  async () => {
    const A = await open('mid');
    const said = A.HOW_SLIDES.map(s => [s.title].concat(s.lines).join(' ')).join(' ');
    const promised = /steps?\b[^.]*\bearn (bonus )?points/i.test(said);
    assert.strictEqual(typeof A.BeastCore.judgeSteps, 'function');
    assert.strictEqual(typeof A.BeastCore.stepPoints, 'function');
    if (promised) assert.ok(/BeastCore\.(judgeSteps|stepPoints)\b/.test(APP_CODE), 'the page promises points for steps and never scores a step');
  });

// ── Brofessor polish (2.38.0) ──────────────────────────────────────────────

test('the empty Brofessor chat opens with the briefing and chips from today, and the card goes after the first message', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  const html = text(A.T.html());
  assert.match(html, /Day 1/);
  assert.match(html, /0-day streak/i);
  assert.match(html, /0 of 30 g/);
  assert.match(html, /Breakfast not ticked yet/);
  assert.match(html, /Weigh-in today/);
  assert.match(html, /Want me to fix the protein gap/);
  assert.match(html, /Fix my protein/);
  assert.match(html, /I skipped breakfast/);
  assert.match(html, /What's for lunch\?/);
  assert.doesNotMatch(html, /What should I eat before a workout/);
  assert.doesNotMatch(A.T.html(), /class="meter/);

  await tap(A, "askCoach('Fix my protein')");
  assert.strictEqual(sentTo(A, '/coach').pop().body.messages.at(-1).content, 'Fix my protein');
  assert.doesNotMatch(A.T.html(), /class="brief"/);
  assert.doesNotMatch(A.T.html(), /class="bchips"/);

  // The next morning the card is back, above yesterday's chat.
  A.T.clock.t = NOW + DAY_MS;
  A.render();
  assert.match(A.T.html(), /class="brief"/);
  assert.match(text(A.T.html()), /Fix my protein/);
});

test('a plan with no weigh-in draws the briefing without a weigh-in line', async () => {
  const A = await open('day1Token');
  A.T.run("state.items = state.items.filter(function (it) { return !BeastCore.isWeighIn(it); });");
  await tap(A, "go('coach')");
  assert.match(text(A.T.html()), /Breakfast not ticked yet/);
  assert.doesNotMatch(text(A.T.html()), /Weigh-in/);
});

test('a waiting phone gets the waiting chips and no meal lines', async () => {
  const A = await open('waiting');
  await tap(A, "go('coach')");
  await A.T.settle();
  const html = text(A.T.html());
  assert.match(html, /What happens next\?/);
  assert.match(html, /What can I start on while I wait\?/);
  assert.match(html, /Look at my goals\. Are they good ones\?/);
  assert.doesNotMatch(html, /not ticked yet/);
  assert.doesNotMatch(html, /Fix my protein/);
});

test('the food card steps amounts, scales the numbers, and logs what was edited', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.routes['/coach'] = { body: { reply: 'Looks like 2 eggs, a slice of toast and half an avocado.', foods: [
    { name: '2 eggs', amount: '2 eggs', calories: 140, protein: 12, carbs: 1, fat: 10 },
    { name: 'Toast, 1 slice', amount: '1 slice', calories: 80, protein: 3, carbs: 14, fat: 1 },
    { name: 'Avocado', amount: '1/2', calories: 120, protein: 1.5, carbs: 6, fat: 11 }
  ] } };
  A.T.el('coach-input').value = "What's this?";
  await tap(A, 'askCoach()');
  let html = A.T.html();
  assert.match(html, /Numbers are an estimate\. Adjust before logging\./);
  assert.match(html, />½</);
  assert.match(text(html), /Total 340 cal/);
  assert.match(text(html), /19 g protein|16 g protein|17 g protein/);

  const id = A.T.state().coachLog.filter(m => m.foods)[0].id;
  await tap(A, "stepCoachFood('" + id + "',0,1)");
  await tap(A, "stepCoachFood('" + id + "',2,1)");
  html = text(A.T.html());
  assert.match(html, /210 cal/);
  assert.match(html, /240 cal/);
  // 210+80+240 = 530 cal, protein 18+3+3 = 24
  assert.match(html, /Total 530 cal/);
  assert.match(html, /24 g protein/);

  await tap(A, "openCoachFood('" + id + "')");
  await tap(A, "logCoachFood('" + id + "','')");
  const logged = A.T.saved().foodLog[TODAY];
  assert.ok(logged.some(f => f.calories === 210 && /3 eggs/.test(f.name + f.amount)));
  assert.ok(logged.some(f => f.calories === 240 && /Avocado/.test(f.name)));
  assert.ok(logged.some(f => f.calories === 80));
  assert.match(text(A.T.html()), /Logged/);
});

test('a failed send stays unsent, retries the same ids, and is left out of the next question', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.offline = true;
  A.T.el('coach-input').value = 'Can I have a shake too?';
  await tap(A, 'askCoach()');
  assert.match(text(A.T.html()), /Didn't send · Retry/);
  assert.match(A.T.html(), /bubble me unsent/);
  const mine = A.T.saved().coachLog[0];
  assert.strictEqual(mine.unsent, true);
  assert.strictEqual(mine.content, 'Can I have a shake too?');

  A.T.offline = false;
  A.T.fetches.length = 0;
  A.T.el('coach-input').value = 'What about dinner?';
  await tap(A, 'askCoach()');
  const later = sentTo(A, '/coach').pop().body;
  assert.ok(later.messages.every(m => m.content !== 'Can I have a shake too?'), 'the unsent line is not in the next question');
  assert.strictEqual(A.T.saved().coachLog.find(m => m.id === mine.id).unsent, true);

  A.T.fetches.length = 0;
  await tap(A, "retryCoach('" + mine.id + "')");
  const again = sentTo(A, '/coach').pop().body;
  assert.strictEqual(again.messageId, mine.id);
  assert.strictEqual(again.replyId, mine.replyId);
  assert.ok(again.messages.some(m => m.id === mine.id && m.content === 'Can I have a shake too?'));
  assert.ok(!A.T.saved().coachLog.find(m => m.id === mine.id).unsent);
  assert.doesNotMatch(text(A.T.html()), /Didn't send/);
});

test('the header meter uses messagesToday and dailyCap, and turns red at cap minus 2', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  assert.doesNotMatch(A.T.html(), /class="meter/);
  A.T.run('state.coachUsage = { messagesToday: 12, dailyCap: 20 }; render();');
  assert.match(text(A.T.html()), /12 \/ 20 today/);
  assert.doesNotMatch(A.T.html(), /class="meter warn"/);
  A.T.run('state.coachUsage = { messagesToday: 17, dailyCap: 20 }; render();');
  assert.doesNotMatch(A.T.html(), /class="meter warn"/);
  A.T.run('state.coachUsage = { messagesToday: 18, dailyCap: 20 }; render();');
  assert.match(A.T.html(), /class="meter warn"/);
  assert.match(text(A.T.html()), /18 \/ 20 today/);
  A.T.run('state.coachUsage = { messagesToday: 4 }; render();');
  assert.doesNotMatch(A.T.html(), /class="meter/);
});

test('opening the Brofessor tab does not show Thinking while status refreshes', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  const pending = A.refreshCoachStatus();
  assert.strictEqual(A.coachChecking, true);
  A.render();
  assert.doesNotMatch(A.T.html(), /bubble coach thinking/);
  await pending;
  await A.T.settle();
  assert.doesNotMatch(A.T.html(), /bubble coach thinking/);

  const sent = A.askCoach('Still there?');
  assert.strictEqual(A.coachReplying, true);
  assert.match(A.T.html(), /bubble coach thinking/);
  await sent;
  await A.T.settle();
  assert.doesNotMatch(A.T.html(), /bubble coach thinking/);
});

test('the Food photo button stays on Food until coaching is on and I’m in', async () => {
  const A = await open('day1');
  await tap(A, "go('food')");
  await tap(A, "foodQuick('photo')");
  assert.strictEqual(A.tab, 'food');
  assert.match(text(A.T.html()), /Turn on coaching before a photo can be read/);

  const B = await open('day1Token');
  B.T.run('state.coachConsent = { 1: null, 2: null };');
  await tap(B, "go('food')");
  await tap(B, "foodQuick('photo')");
  assert.strictEqual(B.tab, 'food');
  assert.match(text(B.T.html()), /Tap I’m in with The Brofessor before a photo can be sent/);

  const C = await open('day1Token');
  await tap(C, "go('food')");
  await tap(C, "foodQuick('photo')");
  assert.strictEqual(C.tab, 'coach');
  assert.doesNotMatch(text(C.T.html()), /Turn on coaching before a photo/);
});

test('a streamed reply fills in from split chunks, and a JSON reply still works on an older server', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.routes['/coach'] = {
    headers: { 'content-type': 'text/event-stream' },
    chunks: [
      'event: delta\ndata: {"text":"Hel',
      'lo"}\n\nevent: delta\ndata: {"text":" there."}\n\n',
      'event: done\ndata: {"reply":"Hello there.","usage":{"messagesToday":12,"dailyCap":20}}\n\n'
    ]
  };
  A.T.el('coach-input').value = 'Say hello';
  await tap(A, 'askCoach()');
  const sent = sentTo(A, '/coach').pop().body;
  assert.strictEqual(sent.stream, true);
  assert.strictEqual(sent.actions, true);
  assert.match(text(A.T.html()), /Hello there\./);
  assert.doesNotMatch(A.T.html(), /bubble coach thinking/);
  assert.match(text(A.T.html()), /12 \/ 20 today/);

  const B = await open('day1Token');
  await tap(B, "go('coach')");
  B.T.routes['/coach'] = {
    headers: { 'content-type': 'application/json' },
    body: { reply: 'Eggs and oats get you there.', usage: { messagesToday: 2, dailyCap: 20 } }
  };
  B.T.el('coach-input').value = 'What should I eat?';
  await tap(B, 'askCoach()');
  assert.strictEqual(sentTo(B, '/coach').pop().body.stream, true);
  assert.match(text(B.T.html()), /Eggs and oats get you there\./);
  assert.match(text(B.T.html()), /2 \/ 20 today/);
});

test('a crisis drops the streamed words, and an error event shows Retry', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.routes['/coach'] = {
    headers: { 'content-type': 'text/event-stream' },
    chunks: [
      'event: delta\ndata: {"text":"Have a shake and keep going."}\n\n',
      'event: done\ndata: {"notice":"If you are in crisis, call or text 988.","flag":"crisis","usage":{"messagesToday":4,"dailyCap":20}}\n\n'
    ]
  };
  A.T.el('coach-input').value = 'I cannot do this';
  await tap(A, 'askCoach()');
  const html = text(A.T.html());
  assert.match(html, /If you are in crisis, call or text 988\./);
  assert.doesNotMatch(html, /Have a shake/);
  assert.match(html, /4 \/ 20 today/);

  const B = await open('day1Token');
  await tap(B, "go('coach')");
  B.T.routes['/coach'] = {
    headers: { 'content-type': 'text/event-stream' },
    chunks: [
      'event: delta\ndata: {"text":"Half a sentence"}\n\n',
      'event: error\ndata: {"error":"No answer came back. Try again.","usage":{"messagesToday":3,"dailyCap":20}}\n\n'
    ]
  };
  B.T.el('coach-input').value = 'Can I have a shake too?';
  await tap(B, 'askCoach()');
  assert.match(text(B.T.html()), /Didn't send · Retry/);
  assert.doesNotMatch(text(B.T.html()), /Half a sentence/);
  assert.match(text(B.T.html()), /3 \/ 20 today/);
  assert.strictEqual(B.T.saved().coachLog[0].unsent, true);
});

test('Apply swaps that meal for today and logs water, and Undo puts both back', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.run("state.items.push(BeastCore.normalizeItems([{ id: 'dinner', name: 'Dinner', kind: 'meal', group: 'Dinner', freq: 'daily', detail: { food: 'Chicken, rice and broccoli', calories: 640, protein: 42, carbs: 70, fat: 12 } }])[0]);");
  A.T.routes['/coach'] = {
    headers: { 'content-type': 'text/event-stream' },
    chunks: [
      'event: delta\ndata: {"text":"You are 82 g short with two meals left."}\n\n',
      'event: action\ndata: {"action":{"type":"swap_meal","meal":"Dinner","dish":"Salmon, rice and asparagus","calories":700,"protein":70,"carbs":55,"fat":16,"reason":"More protein for the meals left."}}\n\n' +
      'event: action\ndata: {"action":{"type":"log_water","ounces":16}}\n\n' +
      'event: action\ndata: {"action":{"type":"order_pizza","meal":"nope"}}\n\n',
      'event: done\ndata: {"reply":"You are 82 g short with two meals left.","actions":[' +
        '{"type":"swap_meal","meal":"Dinner","dish":"Salmon, rice and asparagus","calories":700,"protein":70,"carbs":55,"fat":16,"reason":"More protein for the meals left."},' +
        '{"type":"log_water","ounces":16},' +
        '{"type":"order_pizza"}' +
      ']}\n\n'
    ]
  };
  A.T.el('coach-input').value = 'I am way under on protein, help';
  await tap(A, 'askCoach()');
  let html = text(A.T.html());
  assert.match(html, /Swap dinner/i);
  assert.match(html, /Chicken, rice and broccoli/);
  assert.match(html, /Salmon, rice and asparagus/);
  assert.match(html, /\+28 g protein/);
  assert.match(html, /Log water/);
  assert.match(html, /16 oz/);
  assert.match(html, /This card cannot be applied/);
  assert.doesNotThrow(() => A.T.html());

  await tap(A, /^applyCoachCard\(/);
  const dinner = A.T.state().items.find(it => it.id === 'dinner');
  assert.strictEqual(A.BeastCore.mealOnDay(dinner, A.T.state().mealPicks, A.T.state().mealOverrides, TODAY).food, 'Salmon, rice and asparagus');
  assert.strictEqual(dinner.detail.food, 'Chicken, rice and broccoli', 'the plan item stays as it was');
  await tap(A, "go('food')");
  assert.match(text(A.T.html()), /of 1,150/, 'the swapped dinner is in the day\'s plan');
  assert.match(text(A.T.html()), /Dinner/);
  await tap(A, "go('coach')");
  const waterBtn = onclicks(A.T.html()).filter(h => /^applyCoachCard\(/.test(h));
  assert.ok(waterBtn.length, 'water still has Apply');
  assert.strictEqual(await press(A, waterBtn[0]), null);
  assert.strictEqual(A.T.saved().water[TODAY], 16);
  assert.strictEqual(A.T.saved().coachLog.find(m => m.actions).actions[0].applied, true);
  assert.match(text(A.T.html()), /Undo/);

  const B = loadApp(dump(A), { routes: ROUTES });
  await B.T.settle();
  await tap(B, "go('coach')");
  assert.match(text(B.T.html()), /Undo/);
  assert.strictEqual(B.BeastCore.mealOnDay(B.T.state().items.find(it => it.id === 'dinner'), B.T.state().mealPicks, B.T.state().mealOverrides, TODAY).calories, 700);

  const undos = onclicks(B.T.html()).filter(h => /^undoCoachCard\(/.test(h));
  assert.strictEqual(undos.length, 2);
  assert.strictEqual(await press(B, undos[0]), null);
  assert.strictEqual(await press(B, onclicks(B.T.html()).find(h => /^undoCoachCard\(/.test(h))), null);
  const back = B.T.saved();
  assert.strictEqual(B.BeastCore.mealOnDay(back.items.find(it => it.id === 'dinner'), back.mealPicks, back.mealOverrides, TODAY).food, 'Chicken, rice and broccoli');
  assert.ok(!back.water || !back.water[TODAY]);
  assert.ok(back.coachLog.find(m => m.actions).actions.every(a => !a.applied));
});

test('past chats lists newest first and opens a chat with no Apply', async () => {
  const A = await open('day1Token');
  A.T.routes['/chats/list'] = { status: 404, body: {} };
  await tap(A, "go('coach')");
  assert.doesNotMatch(A.T.html(), /aria-label="Past chats"/);

  const B = await open('day1Token');
  B.T.routes['/chats/list'] = { body: { chats: [
    { id: 'c-new', started: '2026-12-09T12:00:00.000Z', title: 'Protein gap', preview: 'You are 82 g short with two meals left.', cleared: false },
    { id: 'c-y', started: '2026-12-08T12:00:00.000Z', title: 'Pre-workout meal', preview: 'Try oats and a banana about 90 minutes before training.', cleared: false },
    { id: 'c-5', started: '2026-12-05T12:00:00.000Z', title: 'Knee pain on squats', preview: 'Back off the load today and swap in box squats.', cleared: false },
    { id: 'c-3', started: '2026-12-03T12:00:00.000Z', title: 'Travel week plan', preview: 'Here is a hotel-friendly version of your week.', cleared: false }
  ] } };
  await tap(B, "go('coach')");
  await tap(B, 'openPastChats()');
  const sheet = text(B.T.sheet());
  assert.match(sheet, /Past chats/);
  assert.match(sheet, /Today · Protein gap/);
  assert.match(sheet, /Yesterday · Pre-workout meal/);
  assert.match(sheet, /Dec 5 · Knee pain on squats/);
  assert.match(sheet, /Dec 3 · Travel week plan/);
  assert.ok(sheet.indexOf('Protein gap') < sheet.indexOf('Pre-workout meal'));
  B.T.type('past-q', 'knee');
  assert.match(text(B.T.sheet()), /Knee pain on squats/);
  assert.doesNotMatch(text(B.T.sheet()), /Protein gap/);
  B.T.type('past-q', '');

  B.T.routes['/chats/get'] = { body: {
    id: 'c-new', title: 'Protein gap', started: '2026-12-09T12:00:00.000Z', cleared: false,
    messages: [
      { id: 'u1', role: 'user', content: 'I am way under on protein, help', day: '2026-12-09' },
      { id: 'a1', role: 'assistant', content: 'Swap dinner to salmon.', day: '2026-12-09', actions: [
        { type: 'swap_meal', meal: 'Dinner', dish: 'Salmon, rice and asparagus', calories: 700, protein: 70, carbs: 55, fat: 16, reason: 'More protein.' }
      ] }
    ]
  } };
  await tap(B, /^openPastChat\(/);
  const read = text(B.T.sheet());
  assert.match(read, /Swap dinner to salmon/);
  assert.match(read, /Salmon, rice and asparagus/);
  assert.doesNotMatch(B.T.sheet(), /onclick="applyCoachCard/);
  assert.doesNotMatch(B.T.sheet(), />Apply</);

  B.T.routes['/chats/get'] = { status: 404, body: {} };
  await tap(B, 'openPastChats()');
  await tap(B, /^openPastChat\(/);
  assert.match(text(B.T.sheet()), /That chat could not be opened/);

  B.T.offline = true;
  await tap(B, 'openPastChats()');
  assert.match(text(B.T.sheet()), /Could not load past chats/);
});

test('the photo line says the picture goes to Anthropic for that reply', () => {
  assert.match(APP_CODE, /Photo ready to send\. It goes to the AI \(Anthropic\) for this reply and is not kept after\./);
  assert.doesNotMatch(APP_CODE, /it is not kept\./);
});

module.exports = { loadApp, SCREENS, open, seed };

// ── the private key (CTO review 2026-12-09) ─────────────────────────────────

const PRIV = { coach: 'bmp_' + 'a'.repeat(48), client: 'bmcp_' + 'b'.repeat(48) };
const claimRoutes = body => Object.assign({}, ROUTES, { '/claim': { body } });

test('private key: on opening, the phone swaps both link keys, keeps the private ones, and sends nothing else first', async () => {
  const before = JSON.parse((await seed('day1Token'))['bm2.client'] || JSON.stringify(await seed('day1Token')));
  const A = await open('day1Token', { routes: claimRoutes({ ok: true, coach: { token: PRIV.coach }, client: { token: PRIV.client } }) });
  await A.T.settle();
  const first = A.T.fetches[0];
  assert.strictEqual(first.path, '/claim', 'the swap goes before anything else');
  assert.strictEqual(first.body.token, before.coachToken);
  assert.strictEqual(first.body.clientToken, before.clientToken);
  assert.match(first.body.device, /^d_[0-9a-f]{48}$/);
  const s = A.T.state();
  assert.strictEqual(s.coachToken, PRIV.coach);
  assert.strictEqual(s.clientToken, PRIV.client);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s.linkKeys)), { coach: before.coachToken, client: before.clientToken });
  assert.strictEqual(A.T.store.get('bm2.device'), first.body.device, 'the device key is kept beside the plan');
  assert.strictEqual(JSON.parse(A.T.store.get('bm2.client')).coachToken, PRIV.coach, 'and the private key is saved');
  const later = A.T.fetches.filter(f => f.path !== '/claim' && f.body && (f.body.token || f.body.clientToken));
  assert.ok(later.length, 'the phone went on to talk to the server');
  for (const f of later) {
    assert.ok([PRIV.coach, PRIV.client].includes(f.body.token || f.body.clientToken), f.path + ' went out under a link key');
  }
  assert.strictEqual(A.T.fetches.filter(f => f.path === '/claim').length, 1, 'asked once');
});

test('private key: a plan that still carries the link keys changes nothing, and a new key is taken and swapped', async () => {
  const A = await open('day1Token', { routes: claimRoutes({ ok: true, coach: { token: PRIV.coach }, client: { token: PRIV.client } }) });
  await A.T.settle();
  const link = JSON.parse(JSON.stringify(A.T.state().linkKeys));
  A.T.fetches.length = 0;
  A.T.run('takeLinkKey("coach", ' + JSON.stringify(link.coach) + '); takeLinkKey("client", ' + JSON.stringify(link.client) + '); claimKeys();');
  await A.T.settle();
  assert.strictEqual(A.T.state().coachToken, PRIV.coach);
  assert.strictEqual(A.T.state().clientToken, PRIV.client);
  assert.strictEqual(A.T.fetches.filter(f => f.path === '/claim').length, 0, 'nothing to swap');
  A.T.routes = claimRoutes({ ok: true, coach: { token: 'bmp_' + 'c'.repeat(48) } });
  A.T.run('takeLinkKey("coach", "bm_newlyissued"); claimKeys();');
  assert.strictEqual(A.T.state().coachToken, 'bm_newlyissued', 'a key issued again replaces the old private one');
  await A.T.settle();
  const asked = A.T.fetches.filter(f => f.path === '/claim');
  assert.strictEqual(asked.length, 1);
  assert.strictEqual(asked[0].body.token, 'bm_newlyissued');
  assert.strictEqual(asked[0].body.clientToken, undefined, 'the client key is already private');
  assert.strictEqual(A.T.state().coachToken, 'bmp_' + 'c'.repeat(48));
  assert.strictEqual(A.T.state().linkKeys.coach, 'bm_newlyissued');
  assert.strictEqual(A.T.state().clientToken, PRIV.client);
});

test('private key: an older server, a link another phone holds, or no signal leave the link keys in place', async () => {
  const before = JSON.parse((await seed('day1Token'))['bm2.client'] || JSON.stringify(await seed('day1Token')));
  const old = await open('day1Token');                       // no /claim route: the server answers 404
  await old.T.settle();
  assert.strictEqual(old.T.state().coachToken, before.coachToken);
  assert.ok(old.T.fetches.some(f => f.path === '/coach/status' || f.path === '/status'), 'the app carries on');
  const used = await open('day1Token', { routes: claimRoutes({ ok: true, coach: { used: true }, client: { used: true } }) });
  await used.T.settle();
  assert.strictEqual(used.T.state().coachToken, before.coachToken);
  assert.strictEqual(used.T.state().clientToken, before.clientToken);
  const bad = await open('day1Token', { routes: claimRoutes({ ok: true, coach: { token: 'not-a-private-key' } }) });
  await bad.T.settle();
  assert.strictEqual(bad.T.state().coachToken, before.coachToken, 'only a private key is taken');
  const off = await open('day1Token', { offline: true });
  await off.T.settle();
  assert.strictEqual(off.T.state().coachToken, before.coachToken);
});

test('private key: the same phone sends the same device key every time, and a transfer code carries it', async () => {
  const A = await open('day1Token', { routes: claimRoutes({ ok: true, coach: { used: true }, client: { used: true } }) });
  await A.T.settle();
  const device = A.T.fetches.filter(f => f.path === '/claim')[0].body.device;
  A.T.fetches.length = 0;
  A.T.run('claimKeys()');
  await A.T.settle();
  assert.strictEqual(A.T.fetches.filter(f => f.path === '/claim')[0].body.device, device);
  assert.strictEqual(A.T.run('deviceKey()'), device);
  assert.strictEqual(A.T.state().device, device, 'kept in the plan too, in case the phone clears the other copy');
});


// ── one meal rule (2.42.0) ─────────────────────────────────────────────────

test('rule: logging food under a meal ticks the meal, and taking the food away opens it again', async () => {
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');
  const eaten = () => C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten;
  const real = A.confirm;
  A.confirm = () => true;
  try {
    A.foodCtx = { meal: meal };
    assert.ok(A.logFood(food(A, FOODS.egg), 2, 'serving'));
    assert.strictEqual(done(A, meal, TODAY), true, 'food logged, meal ticked');
    const egg = A.T.saved().foodLog[TODAY][0];
    assert.strictEqual(eaten(), Math.round(egg.calories), 'the food counts, the plan does not');
    A.removeFoodEntry(egg.id);
    assert.strictEqual(done(A, meal, TODAY), false, 'the last food gone, the meal is open again');
    assert.strictEqual(eaten(), 0);

    // The planned meal, ticked: its exact numbers, once.
    A.tickMeal(meal);
    const line = A.T.saved().foodLog[TODAY][0];
    assert.strictEqual(line.key, C.planFoodKey(meal));
    assert.deepStrictEqual([line.calories, line.protein], [450, 30]);
    assert.strictEqual(eaten(), 450);
    A.removeFoodEntry(line.id);
    assert.strictEqual(done(A, meal, TODAY), false, 'removing the planned line unticks the meal');
    assert.strictEqual(eaten(), 0);
  } finally { A.confirm = real; }
});

test('rule: unticking a meal on Today takes its planned numbers out of the day', async () => {
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');
  A.tickMeal(meal);
  assert.strictEqual(C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten, 450);
  A.toggleItem(meal, TODAY);
  assert.strictEqual(done(A, meal, TODAY), false);
  assert.strictEqual(A.T.saved().foodLog[TODAY], undefined, 'no planned line is left behind');
  const t = C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog);
  assert.deepStrictEqual([t.caloriesEaten, t.eaten, t.logged], [0, 0, 0]);
  // A line left behind by an older build counts for nothing while unticked.
  A.state.foodLog[TODAY] = [C.foodEntry({ key: C.planFoodKey(meal), name: 'Breakfast', calories: 450, protein: 30, per: { qty: 1, unit: 'serving' } }, 1, 'serving', { meal: meal, id: 'old1' })];
  assert.strictEqual(C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten, 0);
  assert.strictEqual(C.mealPlanState(A.state.foodLog[TODAY], meal, false).marked, false);
});

test('rule: a planned meal counts once, however many planned lines the log holds', async () => {
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');
  const y = C.addDays(TODAY, -1);
  A.tickMeal(meal);
  const line = A.T.saved().foodLog[TODAY][0];
  // Two planned lines, as "Same as yesterday" used to leave behind.
  A.state.foodLog[TODAY] = [line, Object.assign({}, line, { id: 'dup1' })];
  assert.strictEqual(C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten, 450, 'never 900');
  assert.strictEqual(C.mealEatenTotals(A.state.foodLog[TODAY], meal, true, { calories: 450, protein: 30 }).calories, 450);

  // Same as yesterday, when yesterday was the planned meal: a tick, not a copy.
  A.toggleItem(meal, TODAY);
  assert.strictEqual(A.T.saved().foodLog[TODAY], undefined);
  A.findItem(meal).addedAt = y;
  A.state.foodLog[y] = [Object.assign({}, line, { id: 'y-plan' })];
  A.save();
  A.copyFoodsFrom(meal);
  const today = A.T.saved().foodLog[TODAY];
  assert.strictEqual(today.length, 1, 'one planned line');
  assert.strictEqual(today[0].key, C.planFoodKey(meal));
  assert.notStrictEqual(today[0].id, 'y-plan', "today's own line, not yesterday's copied");
  assert.strictEqual(done(A, meal, TODAY), true);
  A.copyFoodsFrom(meal);
  assert.strictEqual(A.T.saved().foodLog[TODAY].length, 1, 'asking again adds nothing');
  assert.strictEqual(C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten, 450);
});

test('the plan line key is written once, in the core', () => {
  const fs = require('node:fs'), path = require('node:path');
  const page = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.strictEqual((page.match(/['"]plan\|['"]/g) || []).length, 0, 'index.html never spells the key');
  const core = fs.readFileSync(path.join(__dirname, 'beast-core.js'), 'utf8');
  assert.strictEqual((core.match(/'plan\|'/g) || []).length, 1, 'beast-core.js spells it once');
});

// ── chat: limits, a reply left hanging, a lost photo (2.42.0) ──────────────

test('at a limit the chat shows the line the server sent, not "Didn\'t send", and Retry is back after a reload', async () => {
  const LIMIT = 'That is your limit for today. Ask me again tomorrow.';
  const routes = Object.assign({}, ROUTES, { '/coach': { status: 429, body: { error: LIMIT, usage: { messagesToday: 20, dailyCap: 20 } } } });
  const A = await open('day1Token', { routes });
  await tap(A, "go('coach')");
  A.T.el('coach-input').value = 'One more question';
  await tap(A, 'askCoach()');
  assert.match(text(A.T.html()), new RegExp(LIMIT.replace(/\./g, '\.')));
  assert.doesNotMatch(text(A.T.html()), /Didn't send/);
  assert.match(text(A.T.html()), /20 \/ 20 today/);
  assert.strictEqual(A.T.saved().coachLog[0].unsent, true, 'still kept out of the next question');
  const B = loadApp(dump(A), { routes: ROUTES });
  await B.T.settle();
  await tap(B, "go('coach')");
  assert.match(text(B.T.html()), /Didn't send · Retry/, 'tomorrow the question can be sent again');
});

test('an app closed in the middle of a reply opens with the half reply gone and Retry on the question', async () => {
  const A = await open('day1Token');
  A.state.coachLog = [
    { role: 'user', content: 'Earlier question', id: 'm0', replyId: 'r0' },
    { role: 'assistant', content: 'Earlier answer.', id: 'r0' },
    { role: 'user', content: 'Should I add cardio?', id: 'm1', replyId: 'r1' },
    { role: 'assistant', content: 'Half a sen', id: 'r1', live: true }
  ];
  A.save();
  const B = loadApp(dump(A), { routes: ROUTES });
  await B.T.settle();
  await tap(B, "go('coach')");
  assert.doesNotMatch(text(B.T.html()), /Half a sen/);
  assert.match(text(B.T.html()), /Earlier answer\./, 'a finished reply is untouched');
  assert.strictEqual((text(B.T.html()).match(/Didn't send · Retry/g) || []).length, 1);
  const log = B.T.state().coachLog;
  assert.deepStrictEqual(log.map(m => m.id), ['m0', 'r0', 'm1']);
  assert.strictEqual(log[2].unsent, true);
  assert.ok(!log[0].unsent);
});

test('a coach that never answers gives the question back with Retry, and Send works again', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.run('fetch = function () { return new Promise(function () {}); };');
  A.T.el('coach-input').value = 'Are you there?';
  A.askCoach();
  await A.T.settle();
  assert.strictEqual(A.T.run('coachBusy'), true, 'waiting');
  A.T.runTimers();   // two minutes pass with no word
  await A.T.settle();
  assert.strictEqual(A.T.run('coachBusy'), false, 'not stuck');
  assert.match(text(A.T.html()), /Didn't send · Retry/);
  assert.strictEqual(A.T.state().coachLog[0].unsent, true);
});

test('Retry on a photo question whose photo is gone sends nothing and says so', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.state.coachLog = [{ role: 'user', content: 'Is this a good lunch?', id: 'm1', replyId: 'r1', photo: true, unsent: true }];
  A.save();
  A.render();
  const before = A.T.fetches.filter(f => f.path === '/coach').length;
  A.retryCoach('m1');
  await A.T.settle();
  assert.strictEqual(A.T.fetches.filter(f => f.path === '/coach').length, before, 'the words are not sent without the photo');
  assert.strictEqual(A.T.state().coachLog.length, 0);
  assert.match(text(A.T.html()), /That photo did not send/);
  assert.strictEqual(A.T.el('coach-input').value, 'Is this a good lunch?', 'their words are back in the box');
});

// ── R3 (2.43.0): amounts, saved foods, cards ───────────────────────────────

test('an exact amount can be typed: 5 g, 137 g, half an ounce, and what is not an amount is refused', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  A.foodCtx = { meal: meal };
  A.openFoodAmount(food(A, FOODS.oats), 100, 'g');
  assert.match(A.T.sheet(), /<input class="stepval" id="food-qty"[^>]*inputmode="decimal"/);
  A.typeFoodQty('137');
  assert.match(text(A.T.sheet()), /137 g/);
  A.stepFoodQty(1);
  assert.strictEqual(A.T.el('food-qty').value, '140', 'the stepper keeps to its tens');
  A.stepFoodQty(-1); A.stepFoodQty(-1);
  assert.strictEqual(A.T.el('food-qty').value, '120');
  A.typeFoodQty('5');
  A.saveFood();
  let line = A.T.saved().foodLog[TODAY].filter(f => f.name === 'Rolled oats')[0];
  assert.deepStrictEqual([line.qty, line.unit], [5, 'g']);

  A.foodCtx = { meal: meal };
  A.openFoodAmount(food(A, FOODS.oats), 1, 'oz');
  A.typeFoodQty('0,5');   // a comma keyboard
  A.saveFood();
  assert.ok(A.T.saved().foodLog[TODAY].some(f => f.unit === 'oz' && f.qty === 0.5), 'half an ounce');

  const count = () => A.T.saved().foodLog[TODAY].length;
  const before = count();
  for (const bad of ['', '0', 'abc', '99999', '1.234', '-3']) {
    A.foodCtx = { meal: meal };
    A.openFoodAmount(food(A, FOODS.oats), 100, 'g');
    A.typeFoodQty(bad);
    assert.strictEqual(A.T.el('food-qty').className, 'stepval bad', JSON.stringify(bad) + ' marks the box');
    A.saveFood();
    assert.strictEqual(count(), before, JSON.stringify(bad) + ' is not saved, and the old 100 g is not saved in its place');
  }
});

test('changing a logged food opens on that entry\'s own amount, not the amount last used elsewhere', async () => {
  const A = await open('day1Token');
  const meal = idOf(A, 'Breakfast');
  A.foodCtx = { meal: meal };
  assert.ok(A.logFood(food(A, FOODS.egg), 50, 'g', '1 large', { key: 'serving', qty: 1 }));
  const first = A.T.saved().foodLog[TODAY][0];
  A.foodCtx = { meal: '' };
  assert.ok(A.logFood(food(A, FOODS.egg), 150, 'g', '3 \u00D7 1 large', { key: 'serving', qty: 3 }));
  A.openFoodEdit(first.id);
  assert.strictEqual(A.T.el('food-qty').value, '1', 'the one egg, not the three logged since');
  A.saveFood();
  const after = A.T.saved().foodLog[TODAY].find(f => f.id === first.id);
  assert.strictEqual(Math.round(after.calories), Math.round(first.calories), 'Save without a change changes nothing');
});

test('saved meals, recipes and your own foods can be removed, and a removed food stays removed', async () => {
  const A = await open('mid');
  const real = A.confirm;
  A.confirm = () => true;
  try {
    A.openFoodAdd('');
    for (const [tab, list, call] of [['meals', 'savedMeals', 'removeSavedMeal'], ['recipes', 'recipes', 'removeRecipe']]) {
      A.setFoodSheetTab(tab);
      const n = A.state[list].length;
      assert.ok(n > 0, 'the seed has ' + list);
      assert.match(A.T.sheet(), new RegExp(call + '\\(0\\)'), 'a remove button on the ' + tab + ' tab');
      A[call](0);
      assert.strictEqual(A.state[list].length, n - 1);
      assert.match(A.T.sheet(), new RegExp('sheetab on[^>]*>[^<]*', 'i'), 'still on the sheet');
    }
    A.state.myFoods = [{ key: 'own|my-shake|', name: 'My shake', src: 'own', own: { calories: 200, protein: 30, carbs: 5, fat: 3 } }];
    A.state.foodLog[TODAY] = (A.state.foodLog[TODAY] || []).concat([{ id: 'k1', meal: '', key: 'own|my-shake|', name: 'My shake', brand: '', qty: 1, unit: 'serving', amount: '1 serving', calories: 200, protein: 30, carbs: 5, fat: 3, at: null }]);
    A.save();
    A.setFoodSheetTab('foods');
    assert.match(A.T.sheet(), /removeMyFood\(0\)/);
    A.removeMyFood(0);
    assert.strictEqual(A.state.myFoods.length, 0);
    assert.ok(A.T.saved().foodLog[TODAY].some(f => f.id === 'k1'), 'what was logged from it stays logged');
    const B = loadApp(dump(A), { routes: ROUTES });
    await B.T.settle();
    assert.strictEqual(B.T.state().myFoods.length, 0, 'opening the app does not bring it back from the log');
  } finally { A.confirm = real; }
  assert.ok(!/function savedMealList|function recipeList|function pickRecipe/.test(require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8')), 'the unreachable lists are gone');
});

test('My Foods is gathered once and never takes a recipe', async () => {
  const A = await open('mid');
  const recipe = A.BeastCore.cleanFood(A.state.recipes[0].food);
  A.state.myFoods = [];
  delete A.state.myFoodsGathered;
  A.migrateMyFoods();
  assert.ok(!A.state.myFoods.some(f => f.key === recipe.key), 'the recipe is not one of "Foods you entered yourself"');
  assert.strictEqual(A.state.myFoodsGathered, true);
});

const cardReply = (day, actions) => ({ role: 'assistant', content: 'Here you go.', id: 'r-card', day, actions });

test('Undo on a water card takes back only what the card added', async () => {
  const A = await open('day1Token');
  A.state.coachLog = [cardReply(TODAY, [{ type: 'log_water', ounces: 8 }])];
  A.state.water = {}; A.state.water[TODAY] = 12;
  A.save();
  A.applyCoachCard('r-card', 0);
  assert.strictEqual(A.T.state().water[TODAY], 20);
  A.addWater(16);
  assert.strictEqual(A.T.state().water[TODAY], 36);
  A.undoCoachCard('r-card', 0);
  assert.strictEqual(A.T.state().water[TODAY], 28, '36 less the 8 oz of the card: the 16 oz logged since stays');
});

test('a card is for the day it was offered: on a later day it cannot be applied', async () => {
  const A = await open('day1Token');
  const y = A.BeastCore.addDays(TODAY, -2);
  A.state.coachLog = [cardReply(y, [{ type: 'log_water', ounces: 8 }, { type: 'swap_meal', meal: 'Breakfast', dish: 'Greek yogurt bowl', calories: 400, protein: 35, carbs: 40, fat: 8 }])];
  A.save();
  await tap(A, "go('coach')");
  assert.strictEqual((text(A.T.html()).match(/This card was for another day\./g) || []).length, 2);
  assert.ok(!/applyCoachCard\(/.test(A.T.html()), 'no Apply on either card');
  A.applyCoachCard('r-card', 0); A.applyCoachCard('r-card', 1);
  assert.ok(!A.T.state().water || !A.T.state().water[TODAY], 'a direct call changes nothing either');
  assert.deepStrictEqual(Object.keys(A.T.state().mealOverrides || {}), []);
});

test('a reply that brings a card is stamped with its day', async () => {
  const routes = Object.assign({}, ROUTES, { '/coach': { body: { reply: 'Drink up.', actions: [{ type: 'log_water', ounces: 8 }] } } });
  const A = await open('day1Token', { routes });
  await tap(A, "go('coach')");
  A.T.el('coach-input').value = 'How much water?';
  await tap(A, 'askCoach()');
  const said = A.T.saved().coachLog.find(m => m.role === 'assistant');
  assert.strictEqual(said.day, TODAY);
  assert.match(A.T.html(), /applyCoachCard\(/);
});

test('changing the dish on a swap card drops the old numbers, and the card is not applied with them', async () => {
  const A = await open('day1Token');
  A.state.coachLog = [cardReply(TODAY, [{ type: 'swap_meal', meal: 'Breakfast', dish: 'Side salad', calories: 450, protein: 30, carbs: 20, fat: 12 }])];
  A.save();
  await tap(A, "go('coach')");
  A.editCoachCard('r-card', 0);
  A.T.el('swap-dish').value = 'Double cheeseburger';
  A.saveCoachEdit('r-card', 0);
  const card = A.T.saved().coachLog[0].actions[0];
  assert.strictEqual(card.dish, 'Double cheeseburger');
  assert.ok(!('calories' in card) && !('protein' in card), "the salad's numbers are gone");
  assert.match(text(A.T.html()), /Double cheeseburger/);
  assert.match(text(A.T.html()), /You changed the dish, so its numbers are not known\./);
  assert.ok(!/applyCoachCard\(/.test(A.T.html()), 'no Apply');
  A.applyCoachCard('r-card', 0);
  assert.deepStrictEqual(Object.keys(A.T.state().mealOverrides || {}), [], 'nothing is logged at 450 calories');
  const before = A.T.fetches.filter(f => f.path === '/coach').length;
  await A.askCoachForCard('r-card', 0);
  await A.T.settle();
  const sent = A.T.fetches.filter(f => f.path === '/coach');
  assert.strictEqual(sent.length, before + 1);
  assert.match(sent[sent.length - 1].body.messages.slice(-1)[0].content, /swap Breakfast to Double cheeseburger/);
  // The same dish saved again is not a change.
  A.state.coachLog = [cardReply(TODAY, [{ type: 'swap_meal', meal: 'Breakfast', dish: 'Side salad', calories: 450, protein: 30, carbs: 20, fat: 12 }])];
  A.editCoachCard('r-card', 0);
  A.T.el('swap-dish').value = 'Side salad';
  A.saveCoachEdit('r-card', 0);
  assert.strictEqual(A.state.coachLog[0].actions[0].calories, 450);
});

test('rule: a logged meal on the Food tab takes the colour Today gives it: done on time, or late', async () => {
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');   // due by 8am
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  // One colour for done and one for late, the same two the Today headers use.
  assert.match(page, /button\.group-label\.complete b \{ color: var\(--nav-on\); \}/);
  assert.match(page, /\.mrow\.ticked \.mname \{ color: var\(--nav-on\); \}/);
  assert.match(page, /\.mrow\.ticked\.late \.mname \{ color: var\(--warn\); \}/);
  assert.match(page, /button\.group-label\.complete\.late b[^{]*\{ color: var\(--warn\); \}/);

  const at = (h, m) => { const d = C.localToDate(TODAY); d.setHours(h, m, 0, 0); return d.getTime(); };
  A.T.clock.t = at(7, 30);
  A.tickMeal(meal);
  A.go('food');
  assert.match(A.T.html(), /class="mrow ticked"/, 'ticked before 8am: done');
  assert.match(text(A.T.html()), /Meal Logged\. Press to edit\./);
  assert.ok(A.T.html().includes('class="mhit" role="button" tabindex="0" onclick="toggleMealCard(&#39;' + meal + '&#39;)"') || A.T.html().includes('class="mhit" role="button" tabindex="0" onclick="toggleMealCard(\'' + meal + '\')"'), 'a press on a logged meal opens it, and does not untick it');
  A.toggleMealCard(meal);
  assert.strictEqual(done(A, meal, TODAY), true, 'still logged after the press');
  assert.match(A.T.html(), /mrow ticked mopen/);
  A.toggleMealCard(meal);
  A.go('today');
  assert.match(A.T.html(), /group-label[^"]*complete(?! late)[^"]*"[^>]*><b>Breakfast/, 'and Today says the same');

  A.tickMeal(meal);          // untick
  A.go('food');
  assert.doesNotMatch(text(A.T.html()), /Meal Logged/, 'an open meal does not say it');
  assert.ok(/class="mhit" role="button" tabindex="0" onclick="tickMeal\(/.test(A.T.html()), 'a press on an open meal still ticks it');
  A.T.clock.t = at(12, 0);
  A.tickMeal(meal);
  A.go('food');
  assert.match(A.T.html(), /class="mrow ticked late"/, 'ticked at noon: late');
  A.go('today');
  assert.match(A.T.html(), /group-label[^"]*complete late[^"]*"[^>]*><b>Breakfast/, 'and Today says the same');
});

test('rule: with planned meals off, a meal with food logged shows done or late on the Food tab, as Today shows it', async () => {
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');   // due by 8am
  const at = (h, m) => { const d = C.localToDate(TODAY); d.setHours(h, m, 0, 0); return d.getTime(); };
  A.togglePlannedMeals();
  assert.strictEqual(A.plannedMealsOn(), false);
  A.go('food');
  assert.ok(!A.T.html().includes('mrow ticked'), 'nothing logged: not done');
  assert.ok(!A.T.html().includes('class="mtick"'));

  // Food logged in the meal's place, then the meal ticked on time.
  A.state.foodLog = A.state.foodLog || {};
  A.state.foodLog[TODAY] = [C.foodEntry(food(A, FOODS.oats), 1, 'serving', { meal: meal, id: 'f1' })];
  assert.match(require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8'), /\.mate \{[^}]*font-size: 17px/, 'the eaten line is 17px');
  A.T.clock.t = at(7, 30);
  A.tickMeal(meal);
  assert.strictEqual(done(A, meal, TODAY), true);
  A.go('food');
  assert.match(A.T.html(), /class="mrow ticked"/, 'done, in the done colour');
  assert.ok(A.T.html().includes('class="mtick"'), 'the filled tick shows');
  assert.match(text(A.T.html()), /Meal Logged\. Press to edit\./);
  A.go('today');
  assert.match(A.T.html(), /group-label[^"]*complete(?! late)[^"]*"[^>]*><b>Breakfast/, 'and Today says the same');

  // Today hides the plan too: no planned dish, no planned numbers, no swaps.
  const dish = A.findItem(meal).name;
  A.findItem(meal).detail.calories = 987;
  A.go('today');
  const openAll = () => (A.T.html().match(/toggleSection\([^)]*\)/g) || []).forEach(c => { if (!text(A.T.html()).includes('You logged')) A.T.click(c.replace(/&#39;/g, "'")); });
  openAll();
  assert.match(text(A.T.html()), /You logged/, 'what was logged shows on Today');
  const row = C.mealFoods(A.state.foodLog, TODAY, meal)[0];
  const todayRow = row.name + row.amount + ' · ' + C.macroLine(row);
  assert.ok(text(A.T.html()).replace(/\s+/g, '').includes(todayRow.replace(/\s+/g, '')), 'the food, its amount and its numbers, as on the Food tab');
  A.go('food'); A.toggleMealCard(meal);
  assert.ok(text(A.T.html()).replace(/\s+/g, '').includes(todayRow.replace(/\s+/g, '')), 'the Food tab lists the same row');
  A.toggleMealCard(meal); A.go('today');
  assert.ok(!text(A.T.html()).includes(dish) || dish === 'Breakfast', 'the planned dish is hidden');
  // The card's day total may say "of 987" since 2.49.3; the meal's own row still may not.
  assert.doesNotMatch(text(A.T.html()), /(?<!of )987 calories/, 'the planned numbers are hidden on the meal');
  assert.doesNotMatch(text(A.T.html()), /See swaps/);
  A.togglePlannedMeals();
  A.go('today');
  assert.match(text(A.T.html()), /987 calories/, 'switched on, the plan is back');
  A.togglePlannedMeals();

  A.tickMeal(meal);          // untick
  assert.strictEqual(done(A, meal, TODAY), false);
  A.go('food');
  assert.ok(!A.T.html().includes('mrow ticked'), 'unticked: not done, the food stays listed');
  A.T.clock.t = at(12, 0);
  A.tickMeal(meal);
  A.go('food');
  assert.match(A.T.html(), /class="mrow ticked late"/, 'ticked at noon: late');
  A.go('today');
  assert.match(A.T.html(), /group-label[^"]*complete late[^"]*"[^>]*><b>Breakfast/, 'and Today says the same');
});

test('rule: food logged from a meal on Today shows on the Food tab, planned meals on or off', async () => {
  for (const off of [false, true]) {
    const A = await open('day1Token');
    const C = A.BeastCore, meal = idOf(A, 'Breakfast');
    if (off) A.togglePlannedMeals();
    A.go('today');
    await tap(A, "openFoodFor('" + meal + "','" + TODAY + "')");
    A.T.el('food-q').value = 'oats';
    await tap(A, 'runFoodSearch()');
    await tap(A, "pickFood('r',0)");
    await tap(A, 'saveFood()');
    const row = C.mealFoods(A.T.saved().foodLog, TODAY, meal)[0];
    assert.ok(row, 'the food is in the log under the meal');
    const squash = (t) => t.replace(/\s+/g, '');
    const line = squash(row.name + row.amount + ' · ' + C.macroLine(row));
    assert.strictEqual(done(A, meal, TODAY), true, 'and the meal is ticked on Today');
    A.go('food');
    assert.match(A.T.html(), /class="mrow ticked/, 'the Food tab shows the meal as logged' + (off ? ' with planned meals off' : ''));
    assert.match(text(A.T.html()), new RegExp(Math.round(row.calories) + ' cal'), 'with what was eaten');
    A.toggleMealCard(meal);
    assert.ok(squash(text(A.T.html())).includes(line), 'and lists the same food row');
  }
});

// ── 2.45.0: a plan update records the schedule an item had ──────────────────
test('2.45.0: applyPlanUpdate keeps the old schedule, and the week review reads the day it had', () => {
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const fn = page.slice(page.indexOf('function applyPlanUpdate(data)'), page.indexOf('// Habit changes are dated here'));
  assert.match(fn, /BeastCore\.keepSchedule\(prev, next, BeastCore\.todayLocal\(\)\)/);
  assert.match(page, /BeastCore\.scheduleOn\(it, d\)\.core \|\| !BeastCore\.isScheduled\(it, d\)/);
});

test('2.45.0: the app keeps ended items beside the plan and scores past days with them', () => {
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  assert.match(page, /state\.past = BeastCore\.retire\(before, state\.items, state\.past, BeastCore\.todayLocal\(\)\)/);
  assert.match(page, /state\.past = BeastCore\.normalizePast\(state\.past\)/);
  // Every call that scores a day by its date reads the plan plus the ended items.
  ['progress', 'weekProgress', 'dayComplete'].forEach(fn => {
    assert.ok(!new RegExp('BeastCore\\.' + fn + '\\(state\\.items').test(page), fn + ' still scores without the ended items');
  });
  // The band's dots judge a day as the Week tab does since 2.49.1, still with the ended items.
  assert.match(page, /BeastCore\.dayComplete\(scored\(\), log \|\| logOnTheDay\(\), d\)/);
  // Ended items are never written into the plan itself.
  assert.ok(!/state\.items\s*=\s*scored\(\)/.test(page));
  assert.ok(!/state\.items\s*=\s*state\.items\.concat\(state\.past/.test(page));
});

test('rule: the Brofessor tab opens at the last reply, under the header, and at the top when there is none', async () => {
  const A = await open('mid');
  A.T.run(`
    var __ys = [], __rows = [];
    window.scrollTo = function (x, y) { __ys.push(y); };
    window.scrollY = 0;
    var __qsa = document.querySelectorAll;
    document.querySelectorAll = function (sel) {
      return sel === '#coach-log .crow.wide' ? __rows : __qsa.apply(document, arguments);
    };
    document.querySelector = function (sel) {
      return sel === '.coachhead' ? { getBoundingClientRect: function () { return { height: 72 }; } } : null;
    };
  `);
  // Two replies on the screen: the second one decides.
  A.T.run(`__rows = [
    { getBoundingClientRect: function () { return { top: 300 }; } },
    { getBoundingClientRect: function () { return { top: 1500 }; } }
  ];`);
  A.go('coach'); await A.T.settle();
  assert.strictEqual(A.T.run('__ys[__ys.length - 1]'), 1500 - 72 - 8);
  // No reply yet: the top, where the opening line is.
  A.go('today'); await A.T.settle();
  A.T.run('__rows = []; __ys = [];');
  A.go('coach'); await A.T.settle();
  assert.strictEqual(A.T.run('__ys[__ys.length - 1]'), 0);
  // Any other tab still opens at its top.
  A.T.run('__rows = [{ getBoundingClientRect: function () { return { top: 900 }; } }]; __ys = [];');
  A.go('food'); await A.T.settle();
  assert.strictEqual(A.T.run('__ys.join()'), '0');
});

test('rule: the chat header keeps clear of the status bar and does not move when the chat scrolls', () => {
  // The header is sticky at the top, so the room for the status bar is its
  // own padding. Room on the wrapper let it slide up under the clock.
  assert.match(HTML, /#root > \.wrap\.coachwrap:first-child \{ padding-top: 0; \}/);
  assert.match(HTML, /\.coachhead \{ position: sticky; top: 0;/);
  assert.match(HTML, /\.coachwrap \.coachhead \{ padding-top: calc\(12px \+ env\(safe-area-inset-top\)\); \}/);
  // The meter and Past chats sit on the name's row, not beside the wording.
  assert.match(HTML, /<div class="whotop"><b>The Brofessor<\/b>' \+\s*coachMeterHtml\(\) \+ pastBtn \+ '<\/div>/);
});

test('rule: a full-screen page keeps clear of the status bar', () => {
  // Past chats, a past chat and the food sheets cover the whole screen, so
  // the room for the clock is their own top padding. Without it the title
  // and the close button sat under the clock (Chris's iPhone, 2026-12-10).
  assert.match(HTML, /\.modal\.foodsheet > div \{[^}]*padding: calc\(12px \+ env\(safe-area-inset-top\)\) 16px calc\(12px \+ env\(safe-area-inset-bottom\)\); \}/);
  // A full-screen page cannot be dragged down, so it shows no drag handle.
  assert.doesNotMatch(HTML, /class="grab"/);
  // A long chat title ends in "…" after two lines; it is never cut mid-row.
  assert.match(HTML, /\.pastsheet \.pitem \.pn b \{[^}]*-webkit-line-clamp: 2;/);
});

test('rule: the rank you hold is drawn as a full row on Ranks and points', async () => {
  // The typing cursor in a live reply was also named "cur", and its rule made
  // the current rank's row 2 pixels wide and blinking (Chris's iPhone,
  // 2026-12-10). The cursor has its own name, and no bare ".cur" rule exists.
  assert.doesNotMatch(HTML, /^\.cur\s*[{,]/m);
  assert.match(HTML, /^\.typecur \{/m);
  assert.match(HTML, /<span class="typecur"><\/span>/);
  const A = await open('day1Token');
  A.T.run('openRanks()');
  assert.match(A.T.sheet(), /class="rung cur"/);
  assert.match(text(A.T.sheet()), /you are here/);
});

test('rule: the way out of a page is one yellow button pinned to the bottom', async () => {
  // Chris, 2026-12-10: a close or back button must stand out. It was grey on
  // Ranks and points and at the end of a long scroll.
  assert.match(HTML, /\.sheetexit \{\s*position: sticky; bottom: 0;/);
  const A = await open('day1Token');
  A.T.run('openRanks()');
  assert.match(A.T.sheet(), /<div class="sheetexit"><button class="btn" onclick="closeSheet\(\)">Close<\/button><\/div>/);
  // No page closes on a grey Close, Done or Back.
  assert.doesNotMatch(HTML, /class="btn sec"[^>]*onclick="closeSheet\(\)">(Close|Done|Back)</);
  assert.doesNotMatch(HTML, /class="btn sec lookback"/);
  // A past chat goes back from the bottom, and Past chats closes from the bottom.
  assert.match(HTML, /<div class="sheetfoot"><button class="btn" onclick="openPastChats\(\)">Back<\/button><\/div>/);
  assert.match(HTML, /<button class="btn" onclick="closeSheet\(\)">Close<\/button><\/div><\/div>',/);
  // The goal-card chat has its way back where the tab bar would be.
  assert.match(HTML, /<div class="lookbar"><div class="in"><button class="btn" onclick="backToGoals\(\)">/);
});

test('rule: nothing a client reads is smaller than 13px, and nothing they tap is under 44', () => {
  // Chris, 2026-12-10: many clients are older and cannot read small type.
  const css = HTML.slice(0, HTML.indexOf('</style>'));
  const sizes = (css.match(/font-size:\s*[0-9.]+px/g) || []).map(m => parseFloat(m.replace(/[^0-9.]/g, '')))
    .concat((css.match(/font:\s*[0-9]{3}\s+[0-9.]+px/g) || []).map(m => parseFloat(m.replace(/^font:\s*[0-9]{3}\s+/, ''))));
  assert.ok(sizes.length > 200, 'the sizes were found: ' + sizes.length);
  assert.ok(Math.min.apply(null, sizes) >= 13, 'smallest type is ' + Math.min.apply(null, sizes) + 'px');
  assert.match(css, /\.pastsheet \.phead \.x \{ width: 44px; height: 44px;/);
  assert.match(css, /\.hbtn \{\s*flex: 0 0 auto; align-self: flex-start; width: 44px; height: 44px;/);
});

test('rule: a question half typed is kept until it is sent', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.type('coach-input', 'How much water should I');
  // Another tab and back: the words are still in the box.
  await tap(A, "go('food')");
  await tap(A, "go('coach')");
  assert.strictEqual(A.T.el('coach-input').value, 'How much water should I');
  // Written to the phone a moment after the last key, so it outlives the app closing.
  A.T.runTimers();
  assert.strictEqual(A.T.saved().coachDraft, 'How much water should I');
  // Sent: the box and the kept copy are both empty.
  await tap(A, 'askCoach()');
  assert.strictEqual(A.T.state().coachDraft, '');
  assert.strictEqual(A.T.el('coach-input').value, '');
  assert.match(text(A.T.html()), /How much water should I/);
  // A button's own question leaves what is being typed alone.
  A.T.type('coach-input', 'Still typing this');
  await A.askCoach('A question from a button');
  await A.T.settle();
  assert.strictEqual(A.T.state().coachDraft, 'Still typing this');
  // Deleting the chats takes the kept words too.
  assert.match(HTML, /state\.coachLog = \[\];\s*state\.coachDraft = '';/);
});

test('rule: a long chat draws its newest 40 messages, and a button brings back 40 more', async () => {
  const A = await open('day1Token');
  A.T.run(`
    state.coachLog = [];
    for (var i = 1; i <= 100; i++) state.coachLog.push({ id: 'm' + i, role: i % 2 ? 'user' : 'assistant', content: 'Message number ' + i + '.' });
    save();
  `);
  await tap(A, "go('coach')");
  const has = n => new RegExp('Message number ' + n + '\.').test(text(A.T.html()));
  assert.ok(has(100) && has(61), 'the newest 40 are drawn');
  assert.ok(!has(60), 'the 41st from the end is not');
  assert.match(text(A.T.html()), /Show earlier messages/);
  await tap(A, 'showEarlierChat()');
  assert.ok(has(21) && !has(20), '40 more');
  await tap(A, 'showEarlierChat()');
  assert.ok(has(1), 'all of them');
  assert.doesNotMatch(text(A.T.html()), /Show earlier messages/);
  // Nothing is dropped from the phone by drawing fewer.
  assert.strictEqual(A.T.state().coachLog.length, 100);
  // Coming back to the tab starts at the newest 40 again.
  await tap(A, "go('today')");
  await tap(A, "go('coach')");
  assert.ok(!has(60));
});

test('rule: when a reply lands the screen goes to its first line, unless the client scrolled or it did not send', async () => {
  const A = await open('day1Token');
  await tap(A, "go('coach')");
  A.T.run(`
    var __ys = [];
    window.scrollTo = function (x, y) { __ys.push(y); };
    document.body.scrollHeight = 5000;
    var __qsa2 = document.querySelectorAll;
    document.querySelectorAll = function (sel) {
      return sel === '#coach-log .crow.wide' ? [{ getBoundingClientRect: function () { return { top: 1200 }; } }] : __qsa2.apply(document, arguments);
    };
    document.querySelector = function (sel) {
      return sel === '.coachhead' ? { getBoundingClientRect: function () { return { height: 100 }; } } : null;
    };
  `);
  A.T.type('coach-input', 'One');
  await tap(A, 'askCoach()');
  A.T.runTimers();
  assert.strictEqual(A.T.run('__ys[0]'), 5000, 'the question is on screen when it is sent');
  assert.strictEqual(A.T.run('__ys[__ys.length - 1]'), 1200 - 100 - 8, 'then the first line of the reply');
  // The client scrolled while he was answering: the screen is left alone.
  A.T.run('__ys = []; endCoachTurn(); coachTouched = true; endCoachTurn();');
  A.T.runTimers();
  assert.strictEqual(A.T.run('__ys.length'), 1);
  // A question that did not send: the end, where Retry is.
  A.T.run("__ys = []; coachTouched = false; state.coachLog.push({ id: 'u9', role: 'user', content: 'Lost', unsent: true }); endCoachTurn();");
  A.T.runTimers();
  assert.strictEqual(A.T.run('__ys[__ys.length - 1]'), 5000);
});

test('rule: the shake is breakfast, and enough shake or powder ticks it', async () => {
  // Chris, 2026-12-10: "Breakfast is ticked off by clicking the shake. On the
  // today tab it's two separate ticks and I built my custom shake which
  // doesn't tick the pre entered shake button." 2026-12-11: "We should only
  // ever count what they actually ate", "the point is to get the extra
  // protein not to force them to drink shakes".
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');
  A.T.run("state.items.push(BeastCore.normalizeItems([{ id: 'shake', name: 'Protein shake', kind: 'habit', group: 'Breakfast', core: true, freq: 'daily' }])[0]); render();");
  const foods = () => (A.T.saved().foodLog || {})[TODAY] || [];
  const eaten = () => C.mealTotals(A.state.items, A.state.log, TODAY, A.state.foodLog).caloriesEaten;
  const both = () => [done(A, 'shake', TODAY), done(A, meal, TODAY)];
  const whey = C.cleanFood({ name: 'Whey protein', own: { calories: 120, protein: 24, carbs: 3, fat: 1 } });
  const real = A.confirm;
  A.confirm = () => true;
  try {
    // Today shows one row for breakfast: the shake's.
    assert.match(A.T.html(), /toggleItem\('shake'/);
    assert.strictEqual(A.T.html().includes("toggleItem('" + meal + "'"), false);

    // No shake of their own: ticking the shake is the planned breakfast eaten.
    A.toggleItem('shake', TODAY);
    assert.deepStrictEqual(both(), [true, true]);
    assert.deepStrictEqual(foods().map((f) => f.key), [C.planFoodKey(meal)]);
    assert.strictEqual(eaten(), 450);
    // More food on top of the plan is logged and counted.
    A.foodCtx = { meal: meal };
    assert.ok(A.logFood(food(A, FOODS.egg), 2, 'serving'));
    const egg = foods().filter((f) => f.name === 'Egg, whole')[0];
    assert.strictEqual(foods().length, 2, 'the plan line stays');
    assert.strictEqual(eaten(), Math.round(450 + egg.calories));
    A.removeFoodEntry(egg.id);
    A.toggleItem('shake', TODAY);
    assert.deepStrictEqual(both(), [false, false]);
    assert.strictEqual(foods().length, 0);

    // Eggs alone are logged and counted, and the shake stays open.
    A.foodCtx = { meal: meal };
    assert.ok(A.logFood(food(A, FOODS.egg), 2, 'serving'));
    assert.deepStrictEqual(both(), [false, true]);
    A.removeFoodEntry(foods()[0].id);
    assert.deepStrictEqual(both(), [false, false]);

    // The planned breakfast ticked on the Food tab is the shake had.
    A.tickMeal(meal);
    assert.deepStrictEqual(both(), [true, true]);
    A.tickMeal(meal);
    assert.deepStrictEqual(both(), [false, false]);

    // Powder at any time of day: one scoop is not enough, two are.
    A.foodCtx = { meal: '' };
    assert.ok(A.logFood(whey, 1, 'serving'));
    assert.deepStrictEqual(both(), [false, false], '24 g is under the minimum');
    assert.ok(A.logFood(whey, 1, 'serving'));
    assert.deepStrictEqual(both(), [true, false], '48 g ticks the shake, and breakfast is its own meal');
    A.removeFoodEntry(foods()[0].id);
    assert.strictEqual(done(A, 'shake', TODAY), false, 'back under the minimum, the shake opens');
    A.removeFoodEntry(foods()[0].id);

    // One scoop in the morning and one later, under different meals, add up
    // (Chris, 2026-12-11: "They end up with the 40grams of extra protein just
    // not in one tick"). The open shake says how far along it is.
    A.foodCtx = { meal: meal };
    assert.ok(A.logFood(whey, 1, 'serving'));
    assert.strictEqual(done(A, 'shake', TODAY), false);
    A.go('today');
    assert.match(text(A.T.html()), /24 g of 40 g of protein from shakes and powder so far\./);
    A.foodCtx = { meal: '' };
    assert.ok(A.logFood(whey, 1, 'serving'));
    assert.strictEqual(done(A, 'shake', TODAY), true, 'the second scoop ticks it');
    A.go('today');
    assert.doesNotMatch(text(A.T.html()), /so far\./);
    foods().map((f) => f.id).forEach((id) => A.removeFoodEntry(id));
    assert.deepStrictEqual(both(), [false, false]);

    // A shake the client agreed to finish later sits outside breakfast: it
    // is its own row beside the meal, ticked by the protein, and ticking it
    // by hand leaves breakfast alone.
    A.T.run("state.items.filter(function (i) { return i.id === 'shake'; })[0].group = 'Daily'; render();");
    A.go('today');
    assert.ok(A.T.html().includes("toggleItem('" + meal + "'"), 'breakfast has its own row again');
    assert.match(A.T.html(), /openFoodFor\(''/);
    A.toggleItem('shake', TODAY);
    assert.deepStrictEqual(both(), [true, false]);
    A.toggleItem('shake', TODAY);
    A.foodCtx = { meal: '' };
    assert.ok(A.logFood(whey, 2, 'serving'));
    assert.deepStrictEqual(both(), [true, false]);
    A.removeFoodEntry(foods()[0].id);
    assert.deepStrictEqual(both(), [false, false]);
    A.T.run("state.items.filter(function (i) { return i.id === 'shake'; })[0].group = 'Breakfast'; render();");

    // Their own shake: one serving is logged under breakfast, and only it counts.
    A.T.run("state.recipes = [{ name: 'Brotein Shake', servings: 1, items: [], food: BeastCore.cleanFood({ name: 'Brotein Shake', own: { calories: 520, protein: 52, carbs: 60, fat: 6 } }) }];");
    A.toggleItem('shake', TODAY);
    assert.deepStrictEqual(foods().map((f) => [f.name, f.meal, f.calories]), [['Brotein Shake', meal, 520]]);
    assert.strictEqual(eaten(), 520, 'their recipe, not the plan');
    assert.deepStrictEqual(both(), [true, true]);
    A.toggleItem('shake', TODAY);
    assert.strictEqual(foods().length, 0);
    assert.deepStrictEqual(both(), [false, false]);
    // Logged from the Food tab, it ticks the shake as well.
    A.foodCtx = { meal: meal };
    assert.ok(A.logFood(C.cleanFood(A.state.recipes[0].food), 1, 'serving'));
    assert.deepStrictEqual(both(), [true, true]);
    A.removeFoodEntry(foods()[0].id);
    assert.deepStrictEqual(both(), [false, false]);

    // A picked recipe wins over the name.
    A.T.run("state.recipes.unshift({ name: 'Morning blend', servings: 1, items: [], food: BeastCore.cleanFood({ name: 'Morning blend', own: { calories: 400, protein: 40, carbs: 40, fat: 8 } }) });");
    A.T.run("openShakePick('" + meal + "','" + TODAY + "')");
    assert.match(text(A.T.sheet()), /Your shake/);
    A.pickShake(0);
    A.toggleItem('shake', TODAY);
    assert.deepStrictEqual(foods().map((f) => f.name), ['Morning blend']);
  } finally { A.confirm = real; }
});

test('rule: several foods are picked, then logged together', async () => {
  // Chris, 2026-12-11: "When you log your own food you need to be able to
  // click on more than one thing then log it. The screen closes and it ticks
  // the meal off after clicking on one item."
  const A = await open('day1Token');
  const C = A.BeastCore, meal = idOf(A, 'Breakfast');
  const put = (f) => { A.foodCtx = { meal: '' }; assert.ok(A.logFood(food(A, f), 100, 'g')); };
  put(FOODS.egg); put(FOODS.oats); put(FOODS.chicken);
  A.T.run("state.foodLog = {}; save();");
  const names = () => ((A.T.saved().foodLog || {})[TODAY] || []).map((f) => f.name).sort();

  A.T.run("openFoodAdd('" + meal + "')");
  assert.match(A.T.sheet(), /onclick="foodDone\(\)">Back</, 'nothing picked: the yellow button is Back');
  await tap(A, "togglePick('h0', this)");
  assert.deepStrictEqual(names(), [], 'a pick logs nothing');
  assert.strictEqual(done(A, meal, TODAY), false, 'and ticks nothing');
  // The tap repaints its own button in place; the test page redraws the sheet.
  A.T.run("openFoodAdd(foodCtx.meal, true)");
  assert.match(A.T.sheet(), /class="plus on" aria-pressed="true"/);
  assert.match(text(A.T.sheet()), /Add 1 to Breakfast/);
  await tap(A, "togglePick('h2', this)");
  assert.match(text(A.T.sheet()), /Add 2 to Breakfast/);
  // A second tap takes a pick back.
  await tap(A, "togglePick('h2', this)");
  await tap(A, "togglePick('h1', this)");
  assert.match(text(A.T.sheet()), /Add 2 to Breakfast/);
  // The picks last across the tabs.
  A.T.run("setFoodSheetTab('foods')");
  assert.match(text(A.T.sheet()), /Add 2 to Breakfast/);
  A.T.run("setFoodSheetTab('history')");

  await tap(A, 'logPicks()');
  // History is newest first: chicken, oats, egg. Rows 0 and 1 were picked.
  assert.deepStrictEqual(names(), ['Chicken breast, cooked', 'Rolled oats']);
  assert.ok(A.T.saved().foodLog[TODAY].every((f) => f.meal === meal));
  assert.strictEqual(done(A, meal, TODAY), true, 'the meal is ticked once, at the end');
  assert.strictEqual(A.T.sheet(), '', 'and the sheet closes');

  // A new open starts with nothing picked.
  A.T.run("openFoodAdd('" + meal + "')");
  assert.doesNotMatch(A.T.sheet(), /class="plus on"/);
  assert.ok(C);
});

test('rule: a link for another client asks before it replaces the plan on a phone', async () => {
  const other = extra => Object.assign({}, PLAN, { clientId: 'c-other' }, extra || {});

  // A setup link for someone else: nothing changes until the client chooses.
  const A = await open('mid');
  const had = A.T.saved();
  assert.strictEqual(A.importCode(A.BeastCore.encodePayload('setup', other())), true);
  assert.match(text(A.T.html()), /This link is for a different person/);
  assert.match(text(A.T.html()), /Keep my plan/);
  assert.match(text(A.T.html()), /Replace my plan/);
  assert.deepStrictEqual(A.T.saved(), had, 'the plan, the log and the keys are untouched');

  // Keep: the plan is still there and the warning is gone.
  A.T.run('keepMyPlan()');
  assert.deepStrictEqual(A.T.saved(), had);
  assert.doesNotMatch(text(A.T.html()), /different person/);
  assert.strictEqual(A.T.run('pendingImport'), null);

  // Replace: the other plan starts clean.
  A.importCode(A.BeastCore.encodePayload('setup', other()));
  A.T.run('replaceMyPlan()');
  assert.strictEqual(A.T.saved().clientId, 'c-other');
  assert.deepStrictEqual(A.T.saved().log, {});

  // An update link for someone else asks too, and never merges into this plan.
  const B = await open('mid');
  const mine = B.T.saved();
  B.importCode(B.BeastCore.encodePayload('plan', other({ items: PLAN.items.slice(0, 2) })));
  assert.match(text(B.T.html()), /This link is for a different person/);
  assert.deepStrictEqual(B.T.saved(), mine);
  B.T.run('replaceMyPlan()');
  assert.strictEqual(B.T.saved().clientId, 'c-other');
  assert.deepStrictEqual(B.T.saved().log, {}, 'not this client\u2019s history under another client\u2019s plan');

  // The same client's own links go through with no question.
  const C = await open('mid');
  const before = C.T.saved();
  C.importCode(C.BeastCore.encodePayload('plan', C.T.run('(' + JSON.stringify({ items: before.items, goals: before.goals, clientId: before.clientId }) + ')')));
  assert.doesNotMatch(text(C.T.html()), /different person/);

  // A phone still waiting for its plan takes whichever plan comes.
  const D = loadApp(null);
  D.importCode(D.BeastCore.encodePayload('setup', other()));
  assert.doesNotMatch(text(D.T.html()), /different person/);
  assert.strictEqual(D.T.saved().clientId, 'c-other');
});

// Chris, 2026-12-17: "The week fold down is not good at the bottom of the today
// tab. We should remove it... Put the points in the points info when you press
// it and put the meals in the food tab some where."
test('rule: Today has no week section; the week\'s score is on the score page and its meals are on the Food tab', async () => {
  const A = await open('mid'), C = A.BeastCore;
  const plain = Array.from(C.getWeekDates(TODAY));
  const next = C.getWeekDates(C.addDays(plain[0], 7));
  A.go('today');
  assert.doesNotMatch(text(A.T.html()), /Score and meals|Weekly Meals|grocery list|This week so far/);
  assert.match(A.T.html(), /class="hflame[^"]*" onclick="openScore\(\)"/, 'the flame opens the score page');
  A.openScore();
  const f = A.T.run('scoreFacts()');
  assert.ok(text(A.T.sheet()).includes('Done this week ' + f.week.pct + '%'), 'the week\'s percentage');
  A.closeSheet();
  A.go('food');
  assert.match(text(A.T.html()), /Weekly Meals See the meals Generate weekly grocery list/);
  A.openWeekMeals(plain[0]);
  const meals = C.weekMeals(A.T.state().items, plain);
  assert.ok(meals.length > 0);
  for (const m of meals) assert.ok(A.T.sheet().includes(m.name), m.name);
  // Next week can be read and shopped for, ahead.
  assert.ok(A.T.sheet().includes("openWeekMeals('" + next[0] + "')"));
  A.openWeekMeals(next[0]);
  assert.match(text(A.T.sheet()), /next week/);
  assert.doesNotMatch(text(A.T.sheet()), /(times|Once) this week/);
  A.openGrocery(next[0]);
  assert.match(A.T.sheet(), /class="picked" aria-pressed="true" onclick="openGrocery\('\S+'\)">Next week</);
  assert.ok(A.T.sheet().includes("openGrocery('" + plain[0] + "')"));
  // No meals on the plan: no card.
  A.T.run("state.items = state.items.filter(function (it) { return !BeastCore.isMeal(it); }); render()");
  assert.doesNotMatch(text(A.T.html()), /Weekly Meals/);
});

// Chris, 2026-12-11: "The header flame should be the same on each tab. Green
// until the day is complete then red."
test('rule: the header flame is the main colour until today is complete, then the complete colour, at any streak', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /\.hflame svg \{[^}]*fill: var\(--acc\)/);
  assert.match(html, /header\.dayup[^{]*\{ --acc: var\(--complete\)/);
  const fills = html.match(/\.hflame[^{}]*\{[^}]*fill:[^}]*\}/g) || [];
  assert.strictEqual(fills.length, 1, 'one rule colours the flame: a streak of 0 does not grey it');
});

// Chris, 2026-12-12: "Once a dot turns red because the day is complete it
// stays red. The next day the current dot is yellow and turns red when the
// day is complete... If a day is finished and it's not complete it turns blue
// and stays blue."
test('rule: each dot under the name keeps its own day\'s colour, and today\'s follows the flame', () => {
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert.match(html, /\.hdots i\.closed \{ background: var\(--complete\); \}/, 'a complete day does not change with today');
  assert.match(html, /\.hdots i\.broken \{ background: var\(--missed\); \}/);
  assert.match(html, /\.hdots i\.now \{ background: var\(--acc\); \}/, 'today is the main colour, which a complete day turns to the complete colour');
});

// Chris, 2026-12-12, asked whether a past dot should be red only when every
// item was done, like the Week tab: "Yes, every item".
test('rule: a dot under the name and that day on the Week tab always agree', async () => {
  const A = await open('mid');
  const today = A.T.run('BeastCore.todayLocal()');
  const start = A.T.run('state.profile.startDate');
  const dots = [...A.weekDots(today).matchAll(/<i class="([^"]*)"><\/i>/g)].map(m => m[1]);
  const week = A.T.run('BeastCore.getWeekDates(BeastCore.todayLocal())');
  assert.strictEqual(dots.length, 7);
  week.forEach((d, i) => {
    if (d === today) return assert.strictEqual(dots[i], 'now');
    if (d > today || d < start) return assert.strictEqual(dots[i], '');
    const pick = A.dayPickClass(d, today);
    assert.strictEqual(dots[i], /\bcomplete\b/.test(pick) ? 'closed' : pick === 'short' ? 'broken' : '', d);
  });
  // The dots do not ask the streak's rule any more.
  assert.ok(!/dayResult/.test(String(A.weekDots)));
});

// Chris, 2026-12-12: "One click to say the workout was done on time. Currently
// you have to click each exercise individually."
test('rule: one tap says a whole section was done on time, and touches only the late ticks', async () => {
  const A = await open('mid');
  // Three more exercises beside the seed's one. Three are ticked at 11:59pm,
  // so each reads Late; the fourth at 5am, on time.
  const got = A.T.run(`(function () {
    var t = BeastCore.todayLocal(), p = t.split('-');
    var at = function (h, m) { return new Date(+p[0], +p[1] - 1, +p[2], h, m).toISOString(); };
    var ex = state.items.filter(function (it) { return it.kind === 'exercise' && BeastCore.isScheduled(it, t) && BeastCore.dueByOn(it, t); })[0];
    if (!ex) return null;
    ['zz-a', 'zz-b', 'zz-c'].forEach(function (id) { state.items.push(Object.assign({}, ex, { id: id, name: 'Extra ' + id })); });
    var g = BeastCore.dayLayout(scored(), t, {}).filter(function (x) { return x.items.some(function (it) { return it.id === ex.id; }); })[0];
    if (!g || !g.name || g.items.length < 4) return null;
    var lateIds = [ex.id, 'zz-a', 'zz-b'];
    g.items.forEach(function (it) {
      BeastCore.markDone(state.log, it, t, true);
      state.log[BeastCore.logKey(it.id, t)].completedAt = lateIds.indexOf(it.id) === -1 ? at(5, 0) : at(23, 59);
    });
    render();
    return { t: t, key: String(g.name).toLowerCase(), ids: lateIds, other: 'zz-c' };
  })()`);
  assert.ok(got, 'a section with two timed items');
  const n = () => A.T.run('lateTicks(BeastCore.dayLayout(scored(), ' + JSON.stringify(got.t) + ", {}).filter(function (g) { return String(g.name || '').toLowerCase() === " + JSON.stringify(got.key) + '; })[0].items, ' + JSON.stringify(got.t) + ').length');
  assert.strictEqual(n(), got.ids.length, 'each reads Late');
  const call = "claimSectionOnTime('" + got.key + "','" + got.t + "')";
  // Shut, the finished section shows only its header (Chris, 2026-12-13).
  assert.ok(!A.T.html().includes(call), 'no button on a shut section');
  A.T.run("toggleSection(" + JSON.stringify(got.key) + ", " + JSON.stringify(got.t) + ", true)");
  assert.ok(A.T.html().includes(call), 'the button is on the open section');
  assert.ok(A.T.html().includes('Completed on time'));
  A.T.run(call);
  assert.strictEqual(n(), 0, 'none reads Late now');
  got.ids.forEach(id => assert.strictEqual(A.T.run('state.log[BeastCore.logKey(' + JSON.stringify(id) + ', ' + JSON.stringify(got.t) + ')].onTime'), true));
  if (got.other) {
    assert.notStrictEqual(A.T.run('state.log[BeastCore.logKey(' + JSON.stringify(got.other) + ', ' + JSON.stringify(got.t) + ')].onTime'), true, 'a tick that was on time is left alone');
  }
  assert.ok(!A.T.html().includes(call), 'with nothing late the button is gone');
  // One late tick keeps the row's own button and gets no section button.
  A.T.run('(function () { var k = BeastCore.logKey(' + JSON.stringify(got.ids[0]) + ', ' + JSON.stringify(got.t) + '); delete state.log[k].onTime; render(); })()');
  assert.strictEqual(n(), 1);
  assert.ok(!A.T.html().includes(call));
  // A locked past day offers nothing.
  assert.strictEqual(A.T.run("lateTicks(scored(), '2020-01-01').length"), 0);
});

// Chris, 2026-12-12, with two screenshots of the Food tab: "When the meals are
// turned off the total calories and macros should be shown. When they are
// turned on the actual meal should be shown."
test('rule: the Food tab shows the day\'s totals either way, and the actual meal when planned meals are on', async () => {
  const A = await open('day1');
  A.go('food');
  const on = text(A.T.html());
  assert.match(on, /0 Calories of 450 0 Protein of 30 g/);
  assert.match(on, /Breakfast 3 eggs, 2 slices of toast\. 8am · 450 cal · 30 g protein/, 'the meal and its numbers, not zeros');
  assert.ok(A.T.html().includes('class="mfood"'));
  // Ticked: the row says what was eaten, which is the plan.
  const meal = A.T.run("state.items.filter(function (it) { return BeastCore.isMeal(it); })[0].id");
  A.T.run("tickMeal('" + meal + "')");
  await A.T.settle();
  assert.match(text(A.T.html()), /450 Calories of 450/);
  assert.match(text(A.T.html()), /8am · 450 cal · 30 g protein/);
  A.T.run("tickMeal('" + meal + "')");
  await A.T.settle();
  // Off: the totals stay, the meal goes.
  A.T.run('togglePlannedMeals()');
  await A.T.settle();
  const off = text(A.T.html());
  assert.match(off, /0 Calories of 450 0 Protein of 30 g/);
  assert.match(off, /Breakfast Nothing logged yet/);
  assert.ok(!A.T.html().includes('class="mfood"'));
  assert.doesNotMatch(off, /3 eggs/);
  // Today's card follows (Chris: "Yes, Today too"): totals either way.
  A.go('today');
  assert.match(text(A.T.html()), /0 eaten 0 Calories of 450 0 Protein of 30 g 0 g Carbs 0 g Fat/);
  A.T.run('togglePlannedMeals()');
  await A.T.settle();
  A.go('today');
  assert.match(text(A.T.html()), /0 of 1 0 Calories of 450 0 Protein of 30 g 0 g Carbs 0 g Fat/);
});

// Chris, 2026-12-12, with a screenshot of Today: "The food total on the today
// tab should be the squares of calories and macros like on the food tab."
test('rule: Today\'s meals card shows the same four squares as the Food tab', async () => {
  const A = await open('day1');
  const squares = () => (A.T.html().match(/<div class="macros">.*?<\/div><\/div>/) || [''])[0];
  A.go('today');
  const onToday = squares();
  assert.ok(onToday, 'the squares are on Today');
  assert.match(A.T.html(), /class="toward mealbar[^"]*"[^>]*onclick="openMealsOn/, 'a tap on the card still opens the meals');
  assert.strictEqual((onToday.match(/<b>/g) || []).length, 4, 'calories, protein, carbs and fat');
  A.go('food');
  assert.strictEqual(squares(), onToday, 'one builder, so the two tabs cannot drift');
  assert.strictEqual((A.T.run('String(foodTab)').match(/macroBoxes\(/g) || []).length, 1);
  assert.strictEqual((A.T.run('String(mealBar)').match(/macroBoxes\(/g) || []).length, 1);
});

// UI review A2 (2026-12-11), picked by Chris on 2026-12-12 ("Brofessor tab").
test('rule: with coaching off, the Brofessor tab shows his portrait and the pitch as his words', async () => {
  const A = await open('day1');
  const src = A.T.run('String(coachTab)');
  const off = src.slice(src.indexOf('!coachAvailable()'), src.indexOf('pastBtn'));
  assert.match(off, /class="pitchart"><img src="icons\/brofessor\.png" alt="The Brofessor">/);
  assert.match(off, /class="pitchsay">The Brofessor isn’t home right now\. Do you want to turn on coaching and unleash the Beast\?</, 'the approved words, unchanged');
  assert.match(off, /I want coaching!/);
  assert.match(off, />YES!!</);
  assert.doesNotMatch(off, /icon\('coach'\)/, 'the small icon is gone');
});

// UI review A9 (2026-12-11): "Before" and "After" for the day arrows on Food.
test('rule: the Food tab\'s day arrows name the day they go to', async () => {
  const A = await open('day1');
  A.go('food');
  const nav = () => text((A.T.html().match(/<div class="daynav">.*?<\/div>/) || [''])[0]);
  const wd = d => A.BeastCore.localToDate(d).toLocaleDateString(undefined, { weekday: 'short' });
  const yesterday = A.BeastCore.addDays(TODAY, -1);
  assert.ok(nav().includes('‹ ' + wd(yesterday)), 'back says the weekday it goes to: ' + nav());
  assert.doesNotMatch(nav(), /Before|After/);
  assert.match(A.T.html(), /stepMealsDay\(1\)" disabled style="visibility:hidden"/, 'no forward arrow on today');
  A.T.run('stepMealsDay(-1)');
  await A.T.settle();
  assert.ok(nav().includes('Today ›'), 'forward from yesterday says Today: ' + nav());
  assert.ok(nav().includes('‹ ' + wd(A.BeastCore.addDays(TODAY, -2))));
  A.T.run('stepMealsDay(-1)');
  await A.T.settle();
  assert.ok(nav().includes(wd(yesterday) + ' ›'), 'forward from two days ago says yesterday\'s weekday');
});

// UI review part 2 (2026-12-12). L1: volt as a thin line or small icon all but
// vanished on white. F1: three ways to go back. S1: Profile had no title.
test('rule: thin accent lines use the line colour, Back is quiet beside an action, and Profile has a title and a way back', async () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
  const css = src.slice(0, src.indexOf('</style>'));
  assert.deepStrictEqual(css.match(/border: 1\.5px solid var\(--acc\)/g) || [], [], 'no outline is drawn in the fill green');
  assert.match(css, /\.shead \.back \{[^}]*color: var\(--acc-line\)/);
  assert.match(css, /\.plus \{[^}]*border: 1\.5px solid var\(--acc-line\)[^}]*color: var\(--acc-line\)/);
  assert.match(css, /\.foodquick svg\.i \{[^}]*color: var\(--acc-line\)/);
  // Chris, 2026-12-13: "The back button needs to be yellow as well." Back in
  // the food pages is the accent, and no grey Back is left there.
  assert.ok(src.includes('\'<button class="btn" onclick="foodDone()">\' + esc(W.back)'), 'Back on the add sheet is yellow');
  assert.doesNotMatch(src, /class="btn sec"[^>]*>' \+ esc\(W\.back\)/, 'no grey Back in the food pages');
  assert.match(css, /\.sheetfoot \.btn\.sec:first-child \{ margin-top: 0; \}/, 'the footer buttons keep their gap');
  // Save above Back is outlined, Back is solid (Chris, 2026-12-13).
  assert.match(css, /\.btn\.line \{[^}]*background: transparent;[^}]*var\(--acc-line\)/);
  for (const fn of ['saveOwnFood()', 'saveMealDraft()', 'saveRecipe()', 'saveFood()']) assert.match(src, new RegExp('class="btn line"[^>]*onclick="' + fn.replace(/[()]/g, '\\$&')), fn + ' is outlined');

  const A = await open('day1');
  A.go('week');
  A.go('profile');
  assert.match(A.T.html(), /<div class="shead phead"><button class="back" aria-label="Back" onclick="go\(profileFrom\)">/);
  assert.match(A.T.html(), /<div class="stitle">Profile<\/div>/);
  A.T.run('go(profileFrom)');
  await A.T.settle();
  assert.doesNotMatch(A.T.html(), /phead/, 'the arrow leaves Profile');
  assert.match(A.T.html(), /daypick/, 'and returns to the tab the gear was tapped on');
});

// Chris, 2026-12-12: "Use the electric shades of each color in dark in the light version."
test('rule: the light theme keeps the electric orange, and bars and rings fill in the accent on a dark track', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const css = src.slice(0, src.indexOf('</style>'));
  assert.doesNotMatch(css, /data-theme="light"\][^{]*\{[^}]*#C2410C[^}]*--(nav-on|complete-ink)|--(nav-on|complete-ink): #C2410C/, 'no browner orange in light under the volt accent');
  assert.ok(css.includes(':root[data-theme="light"], :root[data-theme="light"][data-accent="volt"] { --nav-on: #FF5A1F; }'));
  assert.ok(css.includes(':root[data-theme="light"] { --track: #0B0D10; }'));
  assert.match(css, /\.bar \{[^}]*background: var\(--track\)/);
  assert.doesNotMatch(css, /\.bar i \{[^}]*var\(--acc-line\)/);
  assert.strictEqual((src.match(/stroke="var\(--acc\)" stroke-width="8"/g) || []).length, 1, 'the ring');
});

test('rule: the intake send screen keeps Send in reach and reads times and dates in words; Back is yellow on Which meal; a food with a serving reads in it', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, 'index.html'), 'utf8');
  const css = src.slice(0, src.indexOf('</style>'));
  // V1: Send is pinned.
  assert.match(css, /\.revsend \{[^}]*position: sticky;[^}]*bottom: 0/);
  assert.ok(src.includes('<div class="revsend"><button class="btn" onclick="submitIntake()">'));
  // V4: Change is a full-size tap target.
  assert.match(css, /\.revhead \.lnk \{[^}]*min-height: 44px/);
  // V3: a time and a date are put in words.
  assert.ok(src.includes("if (f.type === 'time' && BeastCore.clockWords) v = BeastCore.clockWords(v);"));
  assert.ok(src.includes("if (f.type === 'date') v = answerDate(v);"));
  assert.strictEqual(require('./beast-core.js').clockWords('06:30'), '6:30am');
  // The meal picker's Back is the yellow button (Chris, 2026-12-15, over F5),
  // and Search, Scan and Photo wear the yellow ring.
  assert.ok(src.includes('sheetExit(W.back));'));
  assert.ok(!src.includes('sheetExit(W.back, true));'));
  assert.match(css, /\.foodquick button \{[^}]*border: 1\.5px solid var\(--acc-line\)/);
  assert.ok(src.includes("'<div class=\"sheetexit\"><button class=\"btn' + (quiet ? ' sec' : '') + '\""));
  // R1: the serving, when there is one.
  assert.ok(src.includes("sv ? FOOD_WORDING.per + sv.label + ': '"));
  assert.ok(src.includes("per: 'Per '"));
});

/* Nothing a client types into the intake is lost (Chris, 2026-12-12: "It's
   really important the client doesn't lose any info they've entered. It
   takes a long time and they may have to do it in two sittings."). */
const WHO = (clientId, draft) => ({ '/intake/who': { body: { ok: true, name: 'Vince Test', clientId, draft: draft || null, prior: null } },
  '/intake/draft': { body: { ok: true } } });

test('intake: Start over on the texted-code screen erases nothing without a yes', async () => {
  const A = loadApp(null, { routes: WHO('vince') });
  await A.T.settle();
  A.T.run("startIntake({ name: 'Vince Test', token: 'bmi_a' }); intake.intro = false; setAnswer('weight', '196'); intake.postFailed = true; makeIntakeCode();");
  assert.ok(A.T.html().includes('onclick="eraseIntake()"'), 'Start over asks first');
  assert.ok(!A.T.html().includes('onclick="clearIntake()">Start over'));
  A.T.confirmAnswer = false;
  A.T.click('eraseIntake()');
  assert.strictEqual(A.T.confirms, 1);
  assert.strictEqual(A.T.run('intake.answers.weight'), '196', 'a no keeps every answer');
  assert.match(A.T.store.get('bm2.intake'), /196/);
  A.T.confirmAnswer = true;
  A.T.click('eraseIntake()');
  assert.strictEqual(A.T.run('intake'), null, 'a yes erases');
  assert.ok(!A.T.store.has('bm2.intake'));
});

test('intake: Not now keeps a changed form, Profile picks it up, and an untouched one just closes', async () => {
  const A = await open('mid');
  // Opened and put down untouched: nothing to keep.
  A.startIntakeUpdate();
  A.T.click('skipIntake()');
  assert.strictEqual(A.T.run('intake'), null);
  // Changed, then Not now: kept, out of the way, and saved on the phone.
  A.startIntakeUpdate();
  A.T.run("setAnswer('stress', 'high')");
  A.T.click('skipIntake()');
  assert.strictEqual(A.T.run('intake.parked'), true);
  assert.ok(A.T.toasts.some(t => /Finish it any time from Profile/.test(t)));
  assert.match(A.T.store.get('bm2.intake'), /"stress":"high"/);
  assert.ok(!/Step 1 of/.test(text(A.T.html())), 'the plan is back on screen');
  A.go('profile');
  assert.ok(A.T.html().includes('onclick="resumeIntake()"'));
  assert.match(A.T.html(), /Finish my answers/);
  // Update my answers never replaces the form under way.
  A.startIntakeUpdate();
  assert.strictEqual(A.T.run('intake.answers.stress'), 'high');
  assert.strictEqual(A.T.run('intake.parked'), false);
  assert.match(text(A.T.html()), /Step 1 of/);
  // The routine asked again: answers typed and Not now are kept too.
  A.T.run("intake = null; startRoutineAgain(); setAnswer('workWake', '06:00')");
  A.T.click('skipRoutine()');
  assert.strictEqual(A.T.run('intake.parked'), true);
  assert.strictEqual(A.T.run('intake.answers.workWake'), '06:00');
});

test('intake: a new link for the same client carries the unsent answers, both copies of a form are kept, and somebody else gets none', async () => {
  const A = loadApp(null, { routes: WHO('vince') });
  await A.T.settle();
  await A.T.run("openIntakeLink('bmi_one')");
  A.T.run("intake.intro = false; setAnswer('weight', '196'); setAnswer('goals', 'lose fat'); intake.step = 4; saveIntake();");
  // Chris sends a new link: the form opens where they were, with every answer.
  await A.T.run("openIntakeLink('bmi_two')");
  assert.strictEqual(A.T.run('intake.token'), 'bmi_two');
  assert.strictEqual(A.T.run('intake.answers.weight'), '196');
  assert.strictEqual(A.T.run('intake.answers.goals'), 'lose fat');
  assert.strictEqual(A.T.run('intake.step'), 4);
  assert.ok(A.T.toasts.some(t => /Picked up where you left off/.test(t)));
  // The same link with a server copy holding other answers: both are kept.
  A.T.routes = WHO('vince', { answers: { sleepHours: '7 to 8', weight: '190' }, step: 2, at: '2026-12-12T10:00:00Z' });
  await A.T.run("openIntakeLink('bmi_two')");
  assert.strictEqual(A.T.run('intake.answers.sleepHours'), '7 to 8', 'the server copy adds its answers');
  assert.strictEqual(A.T.run('intake.answers.goals'), 'lose fat', 'the phone keeps its own');
  // A link for somebody else on this phone never takes them.
  A.T.routes = WHO('dana');
  await A.T.run("openIntakeLink('bmi_three')");
  assert.strictEqual(A.T.run('intake.answers.weight'), undefined);
  assert.strictEqual(A.T.run('intake.answers.goals'), undefined);
});

test('intake: putting the app away sends the answers still waiting to be saved', async () => {
  const A = loadApp(null, { routes: WHO('vince') });
  await A.T.settle();
  await A.T.run("openIntakeLink('bmi_one')");
  A.T.run("intake.intro = false; setAnswer('weight', '196')");
  A.T.fetches.length = 0;
  A.document.visibilityState = 'hidden';
  A.T.docListeners.visibilitychange.forEach(fn => fn());
  await A.T.settle();
  const sent = A.T.fetches.filter(f => /\/intake\/draft$/.test(f.path));
  assert.strictEqual(sent.length, 1, 'sent at once, not after the wait');
  assert.strictEqual(sent[0].keepalive, true, 'and it finishes after the page is gone');
  assert.match(JSON.stringify(sent[0].body), /196/);
  // Nothing waiting: nothing sent.
  A.T.fetches.length = 0;
  A.T.docListeners.visibilitychange.forEach(fn => fn());
  await A.T.settle();
  assert.strictEqual(A.T.fetches.filter(f => /\/intake\/draft$/.test(f.path)).length, 0);
});

// ── Say it instead (Chris, 2026-12-12) ─────────────────────────────────────

async function sayApp(sayRoute) {
  const A = loadApp(null, { routes: Object.assign(WHO('vince'), { '/intake/say': sayRoute }) });
  await A.T.settle();
  await A.T.run("openIntakeLink('bmi_one')");
  A.T.run("intake.intro = false");
  // The welcome's consents come before the form; answered as a client does.
  A.T.routes['/consent'] = { body: { ok: true } };
  await answerWelcome(A);
  A.T.run("intake.intro = false; intake.step = intakeSections().findIndex(s => s.title === 'Your work day'); setAnswer('job', 'at a desk'); render()");
  return A;
}

test('intake: Say it instead fills the blanks from the words, keeps every tap, and says what to check', async () => {
  const A = await sayApp({ body: { ok: true, values: { workWake: '5:30am', job: 'driving', workBed: '10:30pm' }, guessed: ['workWake'] } });
  assert.match(A.T.html(), /onclick="openSay\(\)"[^>]*>.*Rather talk\? Say it instead/);
  A.T.click('openSay()');
  assert.match(A.T.sheet(), /Your work day, in your own words/);
  assert.match(A.T.sheet(), /Tap the box, then the microphone on your keyboard, and talk\. Say when you wake up/);
  assert.match(A.T.sheet(), /The Brofessor’s AI reads what you say to fill in the form\. Your coach sees your answers too\./);
  // Typing keeps the words on the phone at once.
  A.T.type('say-text', 'I get up at 5:30 and go to bed at 10:30.');
  assert.match(A.T.store.get('bm2.intake'), /"workSaid":"I get up at 5:30 and go to bed at 10:30\."/);
  A.T.fetches.length = 0;
  A.T.click('fillFromSaid()');
  await A.T.settle();
  const call = A.T.fetches.find(f => /\/intake\/say$/.test(f.path));
  assert.deepStrictEqual(call.body, { token: 'bmi_one', title: 'Your work day', text: 'I get up at 5:30 and go to bed at 10:30.' });
  assert.strictEqual(A.T.run('intake.answers.workWake'), '5:30am');
  assert.strictEqual(A.T.run('intake.answers.workBed'), '10:30pm');
  assert.strictEqual(A.T.run('intake.answers.job'), 'at a desk', 'a tap is never changed by the words');
  assert.strictEqual(A.T.sheet(), '', 'the sheet closes on the filled step');
  // The note names what it filled, not just a count (Chris, 2026-12-13).
  assert.match(A.T.html(), /Filled from what you said: wake up, [^<]+\./);
  assert.match(A.T.html(), /Each one is marked below\./);
  assert.match(A.T.html(), /A guess, check it: wake up\./);
  assert.match(A.T.html(), /You didn’t say: /);
  // Each filled question is marked beside its label; the guess says so.
  assert.strictEqual((A.T.html().match(/class="saytag/g) || []).length, 2);
  assert.match(A.T.html(), /id="need-workWake"><label>[^<]*<span class="saytag guess">A guess<\/span>/);
  assert.match(A.T.html(), /id="need-workBed"><label>[^<]*<span class="saytag">Filled in<\/span>/);
  assert.ok(!/id="need-job"><label>[^<]*<span class="saytag/.test(A.T.html()), 'a tap it kept is not marked');
  // The next step has no note and no marks.
  A.T.click('intakeStep(1)');
  assert.ok(!/Filled from what you said/.test(A.T.html()));
  assert.ok(!/class="saytag/.test(A.T.html()));
});

test('intake: Say it instead keeps the words when it cannot fill, and is not on the prescription page', async () => {
  const A = await sayApp({ status: 503, body: { error: 'This can’t fill in your answers right now. Your words are saved. Tap your answers instead.' } });
  A.T.click('openSay()');
  A.T.click('fillFromSaid()');
  assert.match(A.T.sheet(), /Say or type something first\./, 'nothing to send');
  A.T.type('say-text', 'Up at 6.');
  A.T.click('fillFromSaid()');
  await A.T.settle();
  assert.match(A.T.sheet(), /Your words are saved\. Tap your answers instead\./);
  assert.strictEqual(A.T.run('intake.answers.workSaid'), 'Up at 6.');
  assert.strictEqual(A.T.run('intake.answers.workWake'), undefined);
  A.T.run("closeSheet(); setAnswer('ancillariesYes', 'yes'); intake.step = intakeSections().findIndex(s => s.title === 'Your prescription'); render()");
  assert.ok(!A.T.html().includes('openSay()'), 'the prescription page is taps only');
  // A form with no link (the texted-code fallback) has no button.
  A.T.run("intake.token = null; intake.step = 0; render()");
  assert.ok(!A.T.html().includes('openSay()'));
});

test('intake: Say it instead shows the crisis line with the button to text the coach', async () => {
  const A = await sayApp({ body: { ok: true, values: {}, guessed: [], notice: 'Call or text 988.', boss: '+15035551234' } });
  A.T.click('openSay()');
  A.T.type('say-text', 'words');
  A.T.click('fillFromSaid()');
  await A.T.settle();
  assert.match(A.T.sheet(), /Call or text 988\./);
  assert.match(A.T.sheet(), /sms:\+15035551234/);
  assert.match(A.T.sheet(), /Text The Brofessor’s Boss/);
});

// Chris, 2026-12-12: "Send the form again" opened in a browser that already
// holds the same client's plan. I'm in recorded the consents, the plan took
// the answers (and cleared the held copy), and the welcome came straight back.
test('intake: the welcome on a new intake link does not come back for a client whose plan is on this phone', async () => {
  const A = await open('mid', { routes: Object.assign({}, ROUTES, WHO('c-test')) });
  assert.strictEqual(A.state.clientId, 'c-test');
  await A.T.run("openIntakeLink('bmi_again')");
  A.T.run('intake.intro = false; render()');
  // The plan here already has this client's welcome, so it is not asked again.
  assert.doesNotMatch(text(A.T.html()), /Before you start/i);
  // A plan whose welcome is out of date asks; I'm in then goes through to the form.
  A.T.run('state.welcomeVersion = 0; render()');
  assert.match(text(A.T.html()), /Before you start/i);
  await answerWelcome(A);
  assert.doesNotMatch(text(A.T.html()), /Before you start/i, 'the welcome does not come back after I’m in');
  assert.match(text(A.T.html()), /Step 1 of/);
});

test('intake: the step bar has one segment per step, the done ones and this one lit', async () => {
  const A = await sayApp({ body: { ok: true, values: {} } });
  const n = A.T.run('intakeSections().length'), at = A.T.run('intake.step');
  const seg = (A.T.html().match(/<div class="qseg">(.*?)<\/div>/) || [])[1] || '';
  assert.strictEqual((seg.match(/<i/g) || []).length, n);
  assert.strictEqual((seg.match(/class="done"/g) || []).length, at);
  assert.strictEqual((seg.match(/class="now"/g) || []).length, 1);
  assert.match(text(A.T.html()), new RegExp('Step ' + (at + 1) + ' of ' + n));
});

test('intake: arrows at the top move a step, with none where there is nowhere to go', async () => {
  const A = await sayApp({ body: { ok: true, values: {} } });
  const n = A.T.run('intakeSections().length');
  A.T.run('intake.step = 0; render()');
  assert.match(A.T.html(), /aria-label="Back a step" onclick="intakeStep\(-1\)" hidden>/, 'no way back from step 1');
  assert.match(A.T.html(), /aria-label="Next step" onclick="intakeStep\(1\)">/);
  A.T.run('intake.step = 2; render()');
  A.T.click('intakeStep(-1)');
  assert.strictEqual(A.T.run('intake.step'), 1);
  A.T.run('intake.step = ' + (n - 1) + '; render()');
  assert.match(A.T.html(), /aria-label="Next step" onclick="intakeStep\(1\)" hidden>/, 'the last step goes on by its own button');
  assert.match(A.T.html(), /aria-label="Back a step" onclick="intakeStep\(-1\)">/);
});

// Chris, 2026-12-13: Week folded into Today (option 2), a Workout tab in its place.
test('Workout tab: today\'s session ticks like Today, a tile a day, what\'s coming up, and the lifts with their best', async () => {
  const A = await open('mid');
  A.T.run(`state.items.push(BeastCore.normalizeItem({ id: 'zz-sq', kind: 'exercise', name: 'Test squat', freq: 'daily',
      detail: { metric: 'sets_reps_weight', target: { sets: 3, reps: 5, weight: 185 } } }));
    state.log[BeastCore.logKey('zz-sq', BeastCore.addDays(BeastCore.todayLocal(), -2))] = { done: true, values: { sets: 3, reps: 5, weight: 205 } };
    state.log[BeastCore.logKey('zz-sq', BeastCore.addDays(BeastCore.todayLocal(), -1))] = { done: true, values: { sets: 3, reps: 5, weight: 195 }, asPlanned: true };
    save();`);
  A.go('workout');
  const html = A.T.html();
  assert.ok(html.includes("onclick=\"go('workout')\""), 'Workout is on the tab bar');
  assert.ok(!html.includes("go('week')"), 'Week is not');
  assert.ok(html.includes("toggleItem('zz-sq','" + TODAY + "')"), 'today\'s session has the row to tick');
  const week = (html.match(/<div class="wweek">([\s\S]*?)<\/div>/) || [])[1] || '';
  assert.strictEqual((week.match(/<button /g) || []).length, 7, 'a tile a day');
  assert.match(text(html), /Coming up/);
  assert.ok(html.includes('onclick="openLifts()"'), 'the lifts are a button');
  assert.doesNotMatch(text(html), /205 lb/, 'and not a list on the tab');
  assert.strictEqual(badText(A.T.screen()), null);
  // Ticked here, done on Today too: the same row.
  A.toggleItem('zz-sq', TODAY);
  assert.strictEqual(done(A, 'zz-sq', TODAY), true);
  A.go('today');
  assert.strictEqual(A.BeastCore.isDone(A.T.saved().log, 'zz-sq', TODAY), true);
});

test('search results sit under a big yellow "Search results", and the history list keeps its small grey head', async () => {
  // Chris, 2026-12-15: "The word "found" is hard to see. Let's change it to "search results" and make it bigger in yellow."
  const A = await open('mid');
  const r = JSON.parse(A.T.run(`(function () {
    foodChoices.r = [{ food: BeastCore.cleanFood({ key: 'usda:7', name: 'Cereal, crunch', brand: '', src: 'usda', per100: { calories: 398, protein: 4, carbs: 82, fat: 6 } }) }];
    return JSON.stringify([foodPickList('r', FOOD_WORDING.found), foodChoices.m.length ? foodPickList('m', FOOD_WORDING.recent) : '<h3>none</h3>']);
  })()`));
  assert.match(r[0], /^<h3 class="found">Search results<\/h3>/);
  assert.match(r[1], /^<h3>/);
  assert.match(HTML, /\.foodpick h3\.found \{ font: 700 22px\/1\.1 var\(--display\); [^}]*color: var\(--acc-ink\)/);
});

test('typing a search hides the tabs and lists, and the x brings them back', async () => {
  // Chris, 2026-12-15: "When you search for food the tabs should be hidden. Only show the new Search Results. Keep the search button and still have the results show up in real time."
  const A = await open('mid');
  A.openFoodAdd();
  assert.match(A.T.sheet(), /<div id="food-tabs">/);
  assert.match(A.T.sheet(), /<button class="go"/, 'the search button stays');
  A.T.el('food-q').value = 'Cereal';
  A.queueFoodSearch();
  assert.strictEqual(A.T.el('food-tabs').hidden, true);
  assert.strictEqual(A.T.el('food-tabbody').hidden, true);
  assert.strictEqual(A.T.el('food-clear').hidden, false);
  A.stopFoodSearchTimer();
  // A redraw with the words still in the box (a tab switch, a pick) stays in search mode.
  A.openFoodAdd(undefined, true);
  assert.match(A.T.sheet(), /<div id="food-tabs" hidden>/);
  assert.match(A.T.sheet(), /<div id="food-tabbody" hidden>/);
  A.T.el('food-q').value = 'Cereal';
  A.clearFoodSearch();
  assert.strictEqual(A.T.el('food-q').value, '');
  assert.strictEqual(A.T.el('food-tabs').hidden, false);
  assert.strictEqual(A.T.el('food-tabbody').hidden, false);
  assert.strictEqual(A.T.el('food-clear').hidden, true);
});

test('Scan a barcode is a big button ringed in yellow', () => {
  // Chris, 2026-12-15: "The scan a barcode button should be bigger and outlined in yellow."
  const rule = (HTML.match(/\n\.scanbar \{[^}]*\}/) || [''])[0];
  assert.match(rule, /height: 56px/);
  assert.match(rule, /border: 1\.5px solid var\(--acc-line\)/);
  assert.match(rule, /font-size: 19px/);
});

test('every "Enter it yourself" button has the yellow ring', async () => {
  // Chris, 2026-12-14: "The enter it yourself button should have a yellow border."
  const A = await open('mid');
  assert.match(A.T.run('foodFootHtml()'), /class="btn sec own"/);
  assert.match(HTML, /\.btn\.sec\.own \{ border: 1\.5px solid var\(--acc-line\); \}/);
  const plain = HTML.match(/<button class="btn sec"[^>]*onclick="openFoodOwn\(\)"/g) || [];
  assert.deepStrictEqual(plain, [], 'no enter-it-yourself button without the ring');
  assert.strictEqual((HTML.match(/class="btn sec own"[^>]*onclick="openFoodOwn\(\)"/g) || []).length, 3);
});

test('a finished section plays the power-up as it folds, and only the last tick does', async () => {
  // Chris, 2026-12-14: "It should play a sound when the section collapses when it's completed."
  const A = await open('mid');
  const r = JSON.parse(A.T.run(`(function () {
    var T = BeastCore.todayLocal(), heard = [];
    ['zz-a', 'zz-b'].forEach(function (id) { state.items.push(BeastCore.normalizeItem({ id: id, kind: 'exercise', name: 'Test lift ' + id, freq: 'daily', detail: { metric: 'sets_reps', target: { sets: 3, reps: 8 } } })); });
    var g = BeastCore.dayLayout(state.items, T, {}).filter(function (x) { return x.items.some(function (it) { return it.id === 'zz-a'; }); })[0];
    var owed = g.items.filter(function (it) { return !it.optional; });
    owed.forEach(function (it) { delete state.log[BeastCore.logKey(it.id, T)]; });
    var keep = { pop: Sound.pop, chime: Sound.chime, growl: Sound.growl, levelUp: Sound.levelUp, motion: motionOK };
    Sound.pop = function () { heard.push('pop'); }; Sound.chime = function () { heard.push('chime'); };
    Sound.growl = function () { heard.push('growl'); }; Sound.levelUp = function () { heard.push('levelUp'); };
    motionOK = function () { return false; };   // reduced motion: shuts, and sounds, at once
    toggleItem(owed[0].id, T);
    var first = heard.slice();
    owed.slice(1, -1).forEach(function (it) { state.log[BeastCore.logKey(it.id, T)] = { done: true, at: Date.now() }; });
    heard.length = 0; toggleItem(owed[owed.length - 1].id, T);
    var last = heard.slice();
    Sound.pop = keep.pop; Sound.chime = keep.chime; Sound.growl = keep.growl; Sound.levelUp = keep.levelUp; motionOK = keep.motion;
    return JSON.stringify({ first: first, last: last });
  })()`));
  assert.ok(!r.first.includes('levelUp'), 'a tick that leaves sets to do: no power-up');
  assert.ok(r.last.includes('levelUp'), 'the tick that finishes the section: the power-up (' + r.last.join(', ') + ')');
  const fold = A.T.run('foldHeldSection.toString()');
  assert.match(fold, /cheer\('section'\)/, 'with motion it plays as the section folds');
  assert.match(A.T.run('Sound.levelUp.toString()'), /lastGrowl < 2500/, 'a perfect day\'s growl is not talked over');
});

test('Workout tab: the finished workout shuts with "Section complete", and a tap opens it', async () => {
  // Chris, 2026-12-14: "The workout should collapse when complete on the workout tab."
  const A = await open('mid');
  A.go('workout');
  const due = JSON.parse(A.T.run(`JSON.stringify(trainingItems().filter(function (it) { return BeastCore.isAvailable(it, BeastCore.todayLocal()); }).map(function (it) { return it.id; }))`));
  assert.ok(due.length > 0, 'the seed trains today');
  assert.match(A.T.html(), /class="group-label[^"]*" aria-expanded="true"/, 'open while sets are left');
  A.T.run(`trainingItems().forEach(function (it) { if (BeastCore.isAvailable(it, BeastCore.todayLocal())) state.log[BeastCore.logKey(it.id, BeastCore.todayLocal())] = { done: true, at: Date.now() }; }); save(); render();`);
  let html = A.T.html();
  assert.match(html, /class="group-label shut complete[^"]*" aria-expanded="false"/, 'shut once every set is ticked');
  assert.match(text(html), /Section complete/);
  for (const id of due) assert.ok(!html.includes("toggleItem('" + id + "','" + TODAY + "')"), id + ' is folded away');
  assert.match(text(html), /This week/, 'the rest of the tab is still there');
  const head = onclicks(html).find(h => /^toggleSection\(/.test(h));
  assert.strictEqual(await press(A, head), null);
  html = A.T.html();
  assert.ok(html.includes("toggleItem('" + due[0] + "','" + TODAY + "')"), 'a tap opens it again');
});

test('Today\'s day strip: another day shows that day\'s list and a way back; the tab reopens on today', async () => {
  const A = await open('mid');
  A.go('today');
  assert.ok(A.T.html().includes('class="daystrip"'));
  assert.match(text(A.T.html()), /Send my day|Sent today/);
  const y = A.BeastCore.addDays(TODAY, -1);
  A.pickDay(y);
  assert.match(text(A.T.html()), /Back to today/);
  assert.doesNotMatch(text(A.T.html()), /Send my day|Sent today/, 'Send my day is today\'s');
  assert.ok(A.T.html().includes(' sel" onclick="pickDay(\'' + y + '\')"'));
  A.thisWeek();
  assert.doesNotMatch(text(A.T.html()), /Back to today/);
  A.pickDay(y); A.go('today');
  assert.doesNotMatch(text(A.T.html()), /Back to today/, 'the Today tab opens on today');
  // An old way in to the Week tab lands on Today.
  A.go('week');
  assert.strictEqual(A.T.run('tab'), 'today');
});

test('every button gives under a finger and springs back, even when the press redraws it', () => {
  const css = HTML.slice(0, HTML.indexOf('</style>'));
  const SEL = 'button:not(:disabled), [role="button"], a[onclick], summary';
  assert.ok(css.includes(':where(' + SEL + '):active { transform: scale(var(--press, .94)); }'), 'held down, anything tappable shrinks');
  assert.ok(css.includes(':where(button, [role="button"], a[onclick], summary).spring { animation: btnspring'), 'let go, it springs');
  const calm = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.ok(calm.includes(':where(button, [role="button"], a[onclick], summary).spring,'), 'reduced motion turns the spring off');
  assert.ok(calm.includes(':where(' + SEL + '):active { transform: none; }'), 'and the press');
  const fn = HTML.slice(HTML.indexOf('function pressSpring(e)'), HTML.indexOf("document.addEventListener('click', pressSpring, true);"));
  assert.match(fn, /getAttribute\('onclick'\) === oc && twins\[i\]\.textContent === words/, 'a redrawn button (water, say) is found again by its onclick and words');
  assert.match(HTML, /document\.addEventListener\('click', pressSpring, true\);/, 'listens before the tap redraws the screen');
  // "More from the label" is a summary; it presses and buzzes like a button.
  assert.ok(HTML.includes("var PRESSABLE = 'button, [role=\"button\"], a[onclick], summary, a[href], input:not([type=\"file\"]), select, textarea';"));
  assert.ok(HTML.includes('<details class="morefields"><summary>'));
});
// Chris, 2026-12-13: "When you click on the score it needs to give your weekly
// and all-time total and how much until you get to your next rank."
test('the score page: today, this week and all time, the next rank, and more', async () => {
  const A = await open('mid');
  A.go('today');
  const h = A.T.html();
  assert.match(h, /class="ring tapscore"[^>]*onclick="openScore\(\)"/, 'the ring opens it');
  assert.match(h, /class="figs tapscore"[^>]*onclick="openScore\(\)"/, 'the numbers open it');
  assert.match(h, /class="rankline" onclick="openScore\(\)"/, 'the rank line opens it');
  assert.doesNotMatch(h, /<span>Today<\/span><\/div><\/div><\/div>/, 'the ring carries no word');
  A.openScore();
  const p = A.T.run('progress()');
  const f = A.T.run('scoreFacts()');
  const s = text(A.T.sheet());
  assert.ok(s.includes(p.points.toLocaleString() + ' All time'), 'the all-time total');
  assert.ok(s.includes(Number(f.week.points).toLocaleString() + ' This week'), 'the week');
  assert.ok(s.includes(Number(f.today.points).toLocaleString() + ' Today'), 'today');
  assert.ok(f.next ? s.includes(f.toNext.toLocaleString() + ' points to ' + f.next.rank) : s.includes('top rank'), 'how far the next rank is');
  for (const w of ['Streak', 'Best streak', 'Full days this week', 'Ticked today']) assert.ok(s.includes(w), w);
  assert.match(A.T.sheet(), /<button class="scorerank" onclick="openRanks\(\)">/, 'the rank opens the ladder');
  assert.match(A.T.sheet(), /<div class="sheetexit"><button class="btn" onclick="closeSheet\(\)">Back<\/button>/, 'a yellow Back');
  assert.doesNotMatch(s, /NaN|undefined|null/);
});
// Chris, 2026-12-13: say how many points a day can give and what on time earns.
test('the score page says the most today can give, and the rules page every way to earn', async () => {
  const A = await open('mid');
  A.go('today');
  A.openScore();
  const f = A.T.run('scoreFacts()');
  const P = A.BeastCore.POINTS;
  assert.strictEqual(f.most, Math.max(f.today.points, f.today.scheduled * (P.base + P.onTime) + f.today.scheduledCore * P.perfectDay));
  const s = text(A.T.sheet());
  assert.ok(s.includes(f.today.points.toLocaleString() + ' Today of ' + f.most.toLocaleString()), 'today out of the most');
  assert.ok(s.includes('Each item is worth 100 points, 200 on time.'), 'what an item is worth');
  if (f.bonus) assert.ok(s.includes('Tick every key item for a ' + f.bonus + '-point bonus.'));
  A.openRanks();
  const r = text(A.T.sheet());
  assert.ok(r.includes('within ' + A.BeastCore.ON_TIME_GRACE + ' minutes of its due time'), 'the grace is told');
  assert.ok(r.includes('The most a day can give is 200 for each item due'), 'the most a day gives');
  const pw = A.T.run('progress()').perfectWeek;
  if (pw > 0) {
    assert.ok(r.includes('Getting started') && r.includes(A.BeastCore.startPoints({ intake: 'x' }, pw) + ' points each'), 'setup points');
    assert.ok(r.includes('a weekly step is worth ' + A.BeastCore.stepValue('w', pw) + ' points, a monthly step ' + A.BeastCore.stepValue('m', pw) + ' points.'), 'goal step points, each with its unit');
  }
  assert.doesNotMatch(s + r, /NaN|undefined/);
});
// Chris, 2026-12-13: "tally the regular points and do an extra bonus animation
// for anything ticked that earns bonus points so they know", then "Build 1 and
// 2 and 4. I've been wanting to do an ape growl."
test('a tick shows what it earned: the item, the on-time bonus and the perfect day, adding up to the day', async () => {
  const A = await open('mid');
  const C = A.BeastCore;
  const S = () => A.T.state();
  for (const it of C.scheduledOn(A.T.run('scored()'), TODAY)) if (done(A, it.id, TODAY)) A.toggleItem(it.id, TODAY);
  const day = () => C.dayResult(A.T.run('scored()'), S().log, TODAY);
  const all = C.scheduledOn(A.T.run('scored()'), TODAY);
  const keys = all.filter(i => i.core), plain = all.filter(i => !i.core);
  A.T.run('window.__rw = []; var __rn = rewardNow; rewardNow = function (r) { __rw.push(r); __rn(r); }');
  let seen = 0;
  for (const it of plain.concat(keys)) {
    const before = day().points;
    A.toggleItem(it.id, TODAY);
    const rw = A.T.run('__rw[__rw.length - 1]');
    assert.ok(rw, 'a reward for ' + it.name);
    assert.strictEqual(rw.base + rw.onTime + rw.perfect, day().points - before, 'the floats add up to the day for ' + it.name);
    assert.strictEqual(rw.onTime > 0, C.isOnTime(it, C.entryFor(S().log, it.id, TODAY), TODAY));
    if (rw.perfect) seen++;
  }
  assert.strictEqual(seen, 1, 'the perfect day shows once, on the last key item');
  assert.strictEqual(day().perfectBonus > 0, true);
  // Taking a tick back earns nothing.
  A.toggleItem(keys[0].id, TODAY);
  assert.ok(!A.T.run('__rw[__rw.length - 1]'));
});
// Chris, 2026-12-18: "when points are earned I want the same effects as now but
// I want the count to go up by 1 and sound like a slot machine."
// Then: "The point counter takes too long. I like the sound but it needs to go
// quicker."
test('rule: points count up quickly, slowing to ones at the end, with the slot machine for as long as the count runs', async () => {
  const A = await open('mid');
  // One frame at a time, as a phone draws them.
  const r = JSON.parse(A.T.run(`(function () {
    var seen = [], rung = [];
    motionOK = function () { return true; };
    Sound.slot = function (ms) { rung.push(ms); };
    rollers = []; rollAt = null; pointRoll.left = 0;
    var el = { textContent: '' };
    rollUp(el, 100, 'on time');
    seen.push(el.textContent);
    for (var t = 0, i = 0; i < 400 && rollers.length; i++) { t += 1000 / 60; rollFrame(t); seen.push(el.textContent); }
    return JSON.stringify({ seen: seen, tick: rollMs(170), big: rollMs(1500) });
  })()`));
  const nums = r.seen.map(s => Number(/^\+(\d+) on time$/.exec(s)[1])), steps = nums.slice(1).map((n, i) => n - nums[i]);
  assert.strictEqual(nums[nums.length - 1], 100, 'it lands on the points earned');
  assert.ok(steps.every((s, i) => s > 0 && (!i || s <= steps[i - 1])), 'always up, and only ever slowing: ' + steps);
  assert.ok(steps.slice(-14).every(s => s === 1), 'the last ones go by one at a time');
  assert.ok(r.tick > 400 && r.tick < 900, 'a tick is under a second: ' + r.tick);
  assert.ok(r.big < 1500, 'the biggest day is quick too: ' + r.big);
  // A tick rolls exactly what the day gained; a second one adds to it.
  const two = JSON.parse(A.T.run(`(function () {
    var today = BeastCore.todayLocal(), out = [], rung = [];
    motionOK = function () { return true; };
    Sound.slot = function (ms) { rung.push(ms); };
    rollers = []; rollAt = null; pointRoll.left = 0;
    var open = BeastCore.scheduledOn(scored(), today).filter(function (i) { return !BeastCore.isMeal(i) && !BeastCore.isShake(i); });
    open.forEach(function (i) { if (BeastCore.isDone(state.log, i.id, today)) toggleItem(i.id, today); });
    var day = function () { return BeastCore.dayResult(scored(), state.log, today).points; }, start = day();
    toggleItem(open[0].id, today); out.push([pointRoll.left, day() - start]);
    toggleItem(open[1].id, today); out.push([pointRoll.left, day() - start]);
    var asLong = rung[rung.length - 1] === rollMs(pointRoll.left);
    toggleItem(open[1].id, today); out.push([pointRoll.left, 0]);
    return JSON.stringify({ out: out, rung: rung.length, asLong: asLong });
  })()`));
  for (const [left, gained] of two.out) assert.strictEqual(left, gained, 'what is still to roll is what was earned');
  assert.ok(two.out[0][0] > 0);
  assert.strictEqual(two.rung, 2, 'the machine starts for each tick, never for an untick');
  assert.ok(two.asLong, 'the sound lasts as long as the count');
});
// Chris, 2026-12-18: "I want to change the tone as you go down the different
// tabs. I like the slot machine noise but it gets repetitive."
test('the slot machine climbs a key for each section down the day, and changes its tune for each tick in one', async () => {
  const A = await open('mid');
  const r = JSON.parse(A.T.run(`(function () {
    var today = BeastCore.todayLocal(), rung = [], folds = [];
    Sound.slot = function (ms, tone) { rung.push(tone); };
    Sound.levelUp = function (key) { folds.push(key); };
    motionOK = function () { return false; };   // the fold sounds at once
    scored().forEach(function (i) { delete state.log[BeastCore.logKey(i.id, today)]; });
    var out = BeastCore.dayLayout(scored(), today, { supplements: (state.intakeAnswers || {}).supplementsWhen }).map(function (g) {
      rung = []; folds = [];
      g.items.forEach(function (i) { if (!BeastCore.isDone(state.log, i.id, today)) toggleItem(i.id, today); });
      return { name: g.name, rung: rung, folds: folds };
    }).filter(function (g) { return g.rung.length; });
    var meal = BeastCore.scheduledOn(scored(), today).filter(BeastCore.isMeal)[0], tick = slotTone(meal.id, today).key;
    toggleItem(meal.id, today); rung = [];
    go('food'); tickMeal(meal.id);
    return JSON.stringify({ out: out, meal: [tick, rung[0] && rung[0].key] });
  })()`));
  assert.ok(r.out.length >= 3, 'a day of several sections');
  r.out.forEach((g, n) => {
    for (const t of g.rung) assert.strictEqual(t.key, g.rung[0].key, g.name + ' keeps one key');
    for (const k of g.folds) assert.strictEqual(k, g.rung[0].key, g.name + ': the power-up is in the same key');
    if (n && r.out.length <= 10) assert.ok(g.rung[0].key > r.out[n - 1].rung[0].key, g.name + ' is higher than ' + r.out[n - 1].name);
    for (let i = 1; i < g.rung.length; i++) assert.notStrictEqual(g.rung[i].run % 4, g.rung[i - 1].run % 4, g.name + ': a new tune each tick');
  });
  assert.strictEqual(r.meal[1], r.meal[0], 'a meal ticked on the Food tab sounds as it does on Today');
});
test('a plan saved before points were multiplied keeps its rank, and is converted once', async () => {
  const A = await open('mid');
  const before = A.T.run('JSON.stringify([progress().level.level, state.perfectWeek])');
  // As 2.53.10 left it on the phone.
  A.T.run(`var old = JSON.parse(localStorage.getItem(KEY) || JSON.stringify(state)); old = JSON.parse(JSON.stringify(state)); delete old.pointsScale; old.perfectWeek /= 10; localStorage.setItem(KEY, JSON.stringify(old)); load();`);
  assert.strictEqual(A.T.run('JSON.stringify([progress().level.level, state.perfectWeek])'), before);
  A.T.run('save(); load(); save(); load();');
  assert.strictEqual(A.T.run('JSON.stringify([progress().level.level, state.perfectWeek])'), before, 'opened again, nothing moves');
});
test('points that come with logged food, or with "Completed on time", get the same show', async () => {
  const A = await open('mid');
  const r = JSON.parse(A.T.run(`(function () {
    var today = BeastCore.todayLocal(), got = [], rn = rewardNow;
    rewardNow = function (x) { got.push(x); rn(x); };
    var it = BeastCore.scheduledOn(scored(), today).filter(BeastCore.isMeal)[0];
    if (BeastCore.isDone(state.log, it.id, today)) toggleItem(it.id, today);
    var day = function () { return BeastCore.dayResult(scored(), state.log, today).points; }, a = day();
    got = [];
    go('food'); tickMeal(it.id);
    var gained = day() - a, rw = got[got.length - 1];
    return JSON.stringify({ n: got.length, gained: gained, shown: rw && rw.base + rw.onTime + rw.perfect });
  })()`));
  assert.ok(r.gained > 0);
  assert.strictEqual(r.n, 1, 'once');
  assert.strictEqual(r.shown, r.gained);
});
test('a new best on a lift is called out, and a matching or lighter day is not', async () => {
  // An earlier day 10 lb under, at or over today's planned weight.
  for (const [diff, best] of [[-10, true], [0, false], [10, false]]) {
    const A = await open('mid');
    const C = A.BeastCore, log = A.state.log;
    const it = A.state.items.find(i => i.kind === 'exercise' && C.isScheduled(i, TODAY) && i.detail && i.detail.target && i.detail.target.weight);
    assert.ok(it, 'a lift with a weight today');
    for (const k of Object.keys(log)) if (k.indexOf(it.id + '|') === 0) delete log[k];
    const tg = it.detail.target, d = C.addDays(TODAY, -2);
    C.markDone(log, it, d, true);
    C.entryFor(log, it.id, d).values = { sets: tg.sets, reps: tg.reps, weight: tg.weight + diff };
    A.T.run("window.__said = []; bigReward = function (a, b, c) { __said.push([a, b, c].join(' | ')); }; toast = function (m) { __said.push(m); }");
    if (!done(A, it.id, TODAY)) A.toggleItem(it.id, TODAY);
    A.saveAsPlanned(it.id, TODAY);
    const said = A.T.run('__said.join(" ; ")');
    // Chris, 2026-12-18: The Brofessor says it, in these words.
    assert.strictEqual(/That\u2019s a PR Broseph!! .*Well Done!!/.test(said), best, diff + ' lb: ' + said);
    if (best) assert.match(said, new RegExp(tg.weight + ' lb'), 'the best carries its unit');
  }
  // The first time a lift is logged there is nothing to beat.
  const A = await open('mid');
  assert.strictEqual(A.T.run('liftBestBefore(null, BeastCore.todayLocal())'), null);
});
test('streaks call out at 3, 7, 14, 30 and 100 days, each in a bro voice', async () => {
  const A = await open('mid');
  assert.strictEqual(JSON.stringify(A.T.run('STREAK_MARKS')), '[3,7,14,30,100]');
  const W = A.T.run('REWARD_WORDING');
  for (const n of [3, 7, 14, 30, 100]) {
    assert.ok(W.streak[n], 'a line for ' + n);
    assert.doesNotMatch(W.streak[n], /\u2014/, 'no em dash');
  }
  // The ids for 7 and 30 days are the ones already seen by every client.
  assert.match(A.T.run('checkMilestones.toString()'), /'streak' \+ n/);
});
test('the next rank shows "in reach today" only when today can still earn it', async () => {
  const A = await open('mid');
  const p = A.T.run('progress()');
  const r = A.BeastCore.dayResult(A.T.run('scored()'), A.T.state().log, TODAY), P = A.BeastCore.POINTS;
  const left = r.scheduled * (P.base + P.onTime) + r.scheduledCore * P.perfectDay - r.points;
  const reach = gap => A.T.run('rankInReach(progress(), { points: progress().points + ' + gap + ' }, BeastCore.todayLocal())');
  if (left > 0) assert.strictEqual(reach(left), true);
  assert.strictEqual(reach(left + 1), false);
  assert.strictEqual(A.T.run('rankInReach(progress(), null, BeastCore.todayLocal())'), false, 'no next rank, nothing in reach');
  assert.ok(p.points >= 0);
});
test('Profile has a Sounds switch that turns the growl and the pops off', async () => {
  const A = await open('mid');
  A.go('profile');
  const h = A.T.html();
  assert.match(h, /<label>Sounds<\/label>/);
  assert.match(h, /onclick="setPref\('sound','off'\)">Off</);
  assert.strictEqual(A.T.run('soundOn()'), true, 'on to start');
  A.T.run("setPref('sound','off')");
  assert.strictEqual(A.T.run('soundOn()'), false);
  // The sounds and the buzz never break a tick, with or without them.
  const it = A.T.state().items.find(i => A.BeastCore.isScheduled(i, TODAY));
  const was = done(A, it.id, TODAY);
  A.toggleItem(it.id, TODAY);
  assert.strictEqual(done(A, it.id, TODAY), !was);
});// Chris, 2026-12-14: part 3 of the gamification ideas, "Badges and recap".
test('badges: a phone gets the badges its history earned quietly, then celebrates new ones and keeps them', async () => {
  const A = await open('mid');
  const S = A.state;
  assert.match(S.badgesSince, /^\d{4}-\d{2}-\d{2}$/, 'the day badges started on this phone');
  assert.ok(S.badgesSince <= TODAY);
  const earned = A.T.run('JSON.stringify(badgesEarned())');
  const sorted = o => JSON.stringify(Object.keys(o).sort().map(k => [k, o[k]]));
  assert.strictEqual(sorted(S.badges), sorted(JSON.parse(earned)), 'the history is kept as it stands');
  // Something earned from now on is celebrated, once.
  A.T.run("window.__said = []; bigReward = function (a, b, c) { __said.push([a, b, c].join(' | ')); }; toast = function (m) { __said.push(m); }");
  S.weightLog = {};
  for (let i = 0; i < 29; i++) S.weightLog[A.BeastCore.addDays(TODAY, -i)] = 200;
  assert.strictEqual(A.T.run('JSON.stringify(checkBadges())'), '[]', '29 weigh-ins earn nothing');
  S.weightLog[A.BeastCore.addDays(TODAY, -29)] = 200;
  assert.strictEqual(A.T.run('JSON.stringify(checkBadges())'), '["weighins30"]');
  assert.strictEqual(S.badges.weighins30, TODAY, 'earned on the 30th weigh-in');
  assert.match(A.T.run('__said.join(" ; ")'), /Badge earned \| 30 weigh-ins/);
  assert.strictEqual(A.T.run('JSON.stringify(checkBadges())'), '[]', 'celebrated once');
  // A badge never goes away, even when the days behind it do.
  S.weightLog = {};
  A.T.run('checkBadges()');
  assert.strictEqual(S.badges.weighins30, TODAY);
});
test('badges: food logged 7 days in a row, and the workouts counted by day', async () => {
  const A = await open('mid');
  const S = A.state, C = A.BeastCore;
  S.foodLog = {};
  const food = d => { S.foodLog[d] = [{ id: d, name: 'Eggs', calories: 140 }]; };
  for (let i = 1; i <= 6; i++) food(C.addDays(TODAY, -i));
  food(C.addDays(TODAY, -9));                            // a gap breaks the run
  assert.strictEqual(A.T.run('badgesEarned().food7'), undefined, '6 days in a row are not 7');
  food(TODAY);
  assert.strictEqual(A.T.run('badgesEarned().food7'), TODAY);
  // Workouts: one a day however many lifts were ticked.
  const lifts = S.items.filter(i => i.kind === 'exercise');
  assert.ok(lifts.length, 'the seed has lifts');
  const start = C.programStart(A.T.run('scored()'));
  let days = 0;
  for (let d = start; d <= TODAY; d = C.addDays(d, 1)) {
    if (lifts.some(i => { const e = C.entryFor(S.log, i.id, d); return e && e.done; })) days++;
  }
  assert.strictEqual(A.T.run('badgesEarned().workouts10') !== undefined, days >= 10, days + ' workout days');
});
test('badges: the shelf on the score page and Profile shows every badge, earned ones with the day', async () => {
  const A = await open('mid');
  A.state.badges = { perfect1: TODAY };
  A.openScore();
  const s = text(A.T.sheet());
  const W = A.T.run('BADGE_WORDING');
  assert.ok(s.includes('Badges') && s.includes('1 of 9'), 'how many of how many');
  for (const id of A.T.run('BADGE_ORDER')) assert.ok(s.includes(W.list[id].title), W.list[id].title);
  assert.strictEqual((s.match(/Not yet/g) || []).length, 8, 'the rest are not yet earned');
  A.T.run('closeSheet()');
  A.go('profile');
  assert.match(A.T.html(), /class="ach on"/);
  for (const v of [W.earned, W.locked].concat(Object.values(W.list).flatMap(b => [b.title, b.text]))) assert.doesNotMatch(v, /—/);
});
test('the recap when the day is sent adds up to the day, and says what tomorrow holds', async () => {
  const A = await open('mid');
  const C = A.BeastCore;
  const f = A.T.run('recapFacts(BeastCore.todayLocal())');
  assert.strictEqual(f.base + f.onTime + f.perfect, f.r.points, 'the lines add up to the points today');
  assert.strictEqual(f.streak, A.T.run('progress()').streak + (f.r.gate === 'closed' ? 1 : 0), 'a complete today joins the streak');
  const html = A.T.run('recapHtml(BeastCore.todayLocal())');
  const t = text(html);
  assert.ok(t.includes(f.r.points.toLocaleString() + ' Points today'), t);
  if (f.tomorrow) assert.match(t, /Tomorrow: \d+ items?/);
  assert.doesNotMatch(t, /NaN|undefined|—/);
  const W = A.T.run('RECAP_WORDING');
  assert.ok(t.includes(f.r.completed >= f.r.scheduled ? W.good : W.short), 'a warm line either way');
  assert.match(W.good, /^YO!!/); assert.match(W.short, /^Hey bro/);
  // Sent without a client token: the recap sits on the Ready to send sheet.
  A.state.clientToken = '';
  A.T.run('openSendDay(); sendDay()');
  assert.ok(text(A.T.sheet()).includes('Points today'), 'the recap on the send sheet');
  // The complete-day screen carries it too.
  assert.match(A.T.run('showCompleteDay.toString()'), /recapHtml\(BeastCore\.todayLocal\(\), true\)/, 'the recap on the complete day');
  assert.match(A.T.run('postDay.toString()'), /recapHtml\(report\.date\)/, 'and on the Sent sheet');
  assert.strictEqual(C.dayResult(A.T.run('scored()'), A.state.log, TODAY).points, f.r.points);
});

// Chris, 2026-12-14: "Is every button that's clickable animated with the same
// level of animation? They should all be uniform ... Clicking on the macros in
// the today tab brings up the food tab so they should be animated."
test('everything tappable presses the same way: no plain div or span with a tap of its own', () => {
  // Every element drawn with an onclick that is not a button must say it is
  // one (role="button"), or be a link, so the press reaches it. The sheet's
  // backdrop and the hidden size readout are not controls.
  const tags = HTML.match(/<(div|span|li|section|img|p|b|i|td|tr|h[1-6]|label)\b[^>]*\sonclick=[^>]*>/g) || [];
  const bare = tags.filter(t => !/role="button"/.test(t) && !/class="modal/.test(t) && !/sizeTap\(\)/.test(t));
  assert.deepStrictEqual(bare, [], 'every tappable card says it is a button');
  assert.match(HTML, /class="toward mealbar[^>]*role="button"/, 'the macros card on Today');
  assert.match(HTML, /class="ring tapscore" role="button"/, 'the score ring');
  assert.match(HTML, /class="mhit" role="button" tabindex="0"/, 'a meal row');
});
test('a press gives about the same distance on a small button and a full-width card', async () => {
  const A = await open('mid');
  const give = (w, h) => A.T.run(`(function () { var v = {}, el = { style: { setProperty: function (k, x) { v[k] = x; } }, getBoundingClientRect: function () { return { width: ${w}, height: ${h} }; } }; pressSize(el); return [v['--press'], v['--bulge']]; })()`);
  const small = give(44, 44), card = give(390, 120), mid = give(200, 48);
  assert.strictEqual(small[0], '0.920', 'a small icon: 8%, the most');
  assert.strictEqual(card[0], '0.969', 'a full-width card: 12 px over 390');
  assert.strictEqual(mid[0], '0.940', 'a 200 px button: 12 px over 200');
  assert.strictEqual(card[1], '1.015', 'the spring overshoots by half the give');
  for (const [w, p] of [[44, small], [390, card], [200, mid]]) {
    const px = w * (1 - Number(p[0])) / 2;
    assert.ok(px >= 1.7 && px <= 6.1, w + ' px wide gives ' + px.toFixed(1) + ' px a side');
  }
});
test('every press buzzes once, and a tick from that press does not buzz again', async () => {
  // Chris, 2026-12-14: the water buttons sprang but did not buzz.
  const A = await open('mid');
  const r = JSON.parse(A.T.run(`(function () {
    var got = [];
    window.BeastNative = { haptic: function (k) { got.push(k); } };
    var el = { disabled: false, isConnected: false, textContent: '+ 8 oz', getAttribute: function () { return null; } };
    var tap = function () { pressSpring({ target: { closest: function () { return el; } } }); };
    tap();                          // a water button: one light buzz
    var water = got.slice();
    tap(); cheer('tick');           // a tick row: still one
    var tick = got.slice(water.length);
    tap(); cheer('big');            // a press that earns a badge: the press, then the big one
    var big = got.slice(water.length + tick.length);
    pressBuzzAt = 0; got.length = 0; cheer('tick');   // a tick with no press (a swipe): its own buzz
    var alone = got.slice();
    el.disabled = true; got.length = 0; tap();          // a greyed-out button: nothing
    delete window.BeastNative;
    return JSON.stringify({ water: water, tick: tick, big: big, alone: alone, off: got.slice() });
  })()`));
  assert.deepStrictEqual(r.water, ['light'], 'a water button buzzes');
  assert.deepStrictEqual(r.tick, ['light'], 'a tick buzzes once, not twice');
  assert.deepStrictEqual(r.big, ['light', 'success'], 'a big moment still buzzes after the press');
  assert.deepStrictEqual(r.alone, ['light'], 'a tick with no press still buzzes');
  assert.deepStrictEqual(r.off, [], 'a disabled button does not buzz');
});

/* ── the workout, set by set (2.55.0; Chris, 2026-12-18) ───────────────── */
const UPPER = `(function () {
  var day = (BeastCore.localToDate(BeastCore.todayLocal()).getDay() + 6) % 7;
  var made = BeastCore.programItems({ id: 'p', name: 'Upper', sessions: [{ name: 'Upper A',
    exercises: ['Dumbbell bench press: 2 x 8-15', 'Cable row: 2 x 12-20', 'Lateral raise: 2 x 12-20'], core: ['Crunches', 'Reverse crunches'] }], week: [0] }, [day]);
  state.items = state.items.filter(function (i) { return i.kind !== 'exercise'; })
    .concat(made.items.map(function (i, n) { return BeastCore.normalizeItem(Object.assign({ id: 'up' + n, addedAt: '2026-01-01' }, i)); }));
  state.log[BeastCore.logKey('up1', BeastCore.addDays(BeastCore.todayLocal(), -7))] = { done: true, completedAt: new Date(Date.now() - 7 * 86400000).toISOString(), values: { sets: 2, reps: 10, weight: 60 } };
  save(); render();
})()`;
const upper = async () => { const A = await open('mid'); A.T.run(UPPER); return A; };
const setsSaved = (A, id) => (A.T.saved().setLog || {})[A.BeastCore.logKey(id, TODAY)];

test('sets: last time starts each set, the last work set ticks the exercise once, and the rest is 3 minutes', async () => {
  const A = await upper();
  A.openWorkout(TODAY, 'up1');
  let seen = text(A.T.overlay());
  assert.match(seen, /Upper A Exercise 1 of 3/);
  assert.match(seen, /Warm up first 3 to 4 sets of 5 to 8 reps/);
  assert.match(seen, /2 work sets of 8 to 15 reps Rest 3 minutes between sets/);
  assert.match(seen, /Set 1 of 2 Last time: 60 lbs × 10 reps/, 'a day logged before sets were kept still counts as last time');
  assert.match(seen, /each dumbbell/);
  assert.strictEqual(setsSaved(A, 'up1'), undefined, 'nothing is written until a set is logged');
  assert.deepStrictEqual([A.wo.draft.weight, A.wo.draft.reps], [60, 10]);
  A.woNudge('weight', 1);
  A.woNudge('reps', 1);
  A.logSet();
  assert.deepStrictEqual(setsSaved(A, 'up1'), [{ reps: 11, weight: 65 }]);
  assert.strictEqual(done(A, 'up1', TODAY), false, 'one set of two is not the exercise');
  assert.strictEqual(A.rest.until - A.Date.now(), 180000);
  assert.match(text(A.T.overlay()), /65 lbs × 11 reps Last time: 60 lbs × 10 reps \+5 lbs, \+1 rep/);
  assert.match(text(A.T.overlay()), /3:00 Then set 2/);
  assert.strictEqual(A.wo.draft.weight, 65, 'the next set starts at this workout\'s weight');
  const before = A.BeastCore.dayResult(A.scored(), A.state.log, TODAY).points;
  A.logSet();
  assert.strictEqual(done(A, 'up1', TODAY), true);
  const after = A.BeastCore.dayResult(A.scored(), A.state.log, TODAY).points;
  assert.ok(after > before, 'the points are paid');
  assert.strictEqual(A.rest, null, 'no rest after the last set: core comes next');
  assert.deepStrictEqual(A.T.saved().log[A.BeastCore.logKey('up1', TODAY)].values, { sets: 2, reps: 11, weight: 65 });
  assert.match(text(A.T.overlay()), /New best 65 lbs × 11 reps Before: 2 × 10 at 60 lb/);
  assert.match(text(A.T.overlay()), /Next: Core, set 1/);
  // A set past the plan pays nothing more.
  A.addSet();
  A.logSet();
  assert.strictEqual(setsSaved(A, 'up1').length, 3);
  assert.strictEqual(A.BeastCore.dayResult(A.scored(), A.state.log, TODAY).points, after);
  assert.strictEqual(badText(A.T.screen()), null);
});

test('sets: a set can be put right or removed, and unticking the exercise loses none of them', async () => {
  const A = await upper();
  A.openWorkout(TODAY, 'up1');
  A.logSet(); A.logSet();
  A.editSet(1);
  A.woType('weight', '72.5');
  A.logSet();
  assert.deepStrictEqual(setsSaved(A, 'up1')[0], { reps: 10, weight: 72.5 });
  assert.strictEqual(A.rest, null, 'putting a set right starts no clock');
  A.closeWorkout();
  assert.match(text(A.itemCard(A.findItem('up1'), TODAY)), /Edit your sets Set 1: 72\.5 lbs × 10 reps Set 2: 60 lbs × 10 reps/);
  A.toggleItem('up1', TODAY);
  assert.strictEqual(done(A, 'up1', TODAY), false);
  assert.strictEqual(setsSaved(A, 'up1').length, 2, 'the sets are still there');
  A.toggleItem('up1', TODAY);
  assert.deepStrictEqual(A.T.saved().log[A.BeastCore.logKey('up1', TODAY)].values, { sets: 2, reps: 10, weight: 72.5 }, 'ticked again with its numbers');
  A.openWorkout(TODAY, 'up1');
  A.editSet(2);
  A.removeSet();
  assert.strictEqual(setsSaved(A, 'up1').length, 1);
  assert.strictEqual(A.T.saved().log[A.BeastCore.logKey('up1', TODAY)].values.sets, 1);
});

test('sets: no weight entered is asked for, never saved as a set; 0 is an answer', async () => {
  const A = await upper();
  A.openWorkout(TODAY, 'up2');
  assert.match(text(A.T.overlay()), /First time/);
  assert.match(text(A.T.overlay()), /tap to enter your weight/);
  A.logSet();
  assert.strictEqual(setsSaved(A, 'up2'), undefined);
  assert.match(text(A.T.overlay()), /Enter the weight you used, or 0 for no weight\./);
  for (const bad of ['', 'abc', '9999', '-5']) { A.woType('weight', bad); A.logSet(); assert.strictEqual(setsSaved(A, 'up2'), undefined, bad); }
  A.woType('weight', '0');
  A.logSet();
  assert.deepStrictEqual(setsSaved(A, 'up2'), [{ reps: 12 }]);
  A.woType('reps', '');
  A.logSet();
  assert.match(text(A.T.overlay()), /Enter how many reps you did\./);
  assert.strictEqual(setsSaved(A, 'up2').length, 1);
});

test('sets: the workout runs from the warm-up through the core work, a skipped step comes back, and it ends', async () => {
  const A = await upper();
  A.go('workout');
  assert.match(text(A.T.html()), /Start workout/);
  const html = A.T.html(), at = s => html.indexOf(s);
  assert.ok(at('Core: Crunches / Reverse crunches, set 1') < at('Cable row'), 'core sits between the exercises on the Workout tab, as on Today');
  A.openWorkout(TODAY);
  const names = [];
  let skipped = false;
  for (let i = 0; A.wo && i < 20; i++) {
    const it = A.findItem(A.wo.id);
    names.push(it.name);
    assert.strictEqual(badText(A.T.screen()), null);
    if (!skipped && it.id === 'up2') { skipped = true; A.woOn(); continue; }
    if (A.BeastCore.setPlan(it)) { for (let n = 0; n < 2; n++) { A.woType('weight', '50'); A.logSet(); } A.woOn(); }
    else A.doneStep();
  }
  assert.strictEqual(A.wo, null, 'the workout closes after the last step');
  assert.strictEqual(names[0], 'Band warm-up');
  assert.strictEqual(names[1], 'Dumbbell bench press');
  assert.match(names[2], /^Core/);
  assert.strictEqual(names[names.length - 1], 'Cable row', 'the skipped one comes back at the end');
  assert.ok(A.workoutSteps(TODAY).every(i => done(A, i.id, TODAY)));
  assert.ok(!/(Start|Continue) workout/.test(text(A.T.html())), 'nothing left to start');
});

test('sets: the countdown is set going once, at three seconds, and +30 sec or Skip stops it', async () => {
  const A = await upper();
  A.T.run("var heard = []; Sound.rest = function (s) { heard.push(Math.round(s * 10) / 10); }; Sound.restStop = function () { heard.push('stop'); };");
  A.openWorkout(TODAY, 'up1');
  A.logSet();
  A.T.clock.t += 170000; A.restTick();
  assert.deepStrictEqual([...A.heard], [], 'nothing at ten seconds');
  A.T.clock.t += 7000; A.restTick(); A.restTick();
  assert.deepStrictEqual([...A.heard], [3]);
  A.moreRest();
  assert.deepStrictEqual([...A.heard], [3, 'stop']);
  A.T.clock.t += 30000; A.restTick();
  assert.deepStrictEqual([...A.heard], [3, 'stop', 3], 'and it counts down again');
  A.T.clock.t += 3000; A.restTick();
  assert.strictEqual(A.rest, null);
  assert.strictEqual(A.heard.length, 3, 'run out by itself, the bell rings on');
  A.setPref('sound', 'off');
  A.startRest(A.findItem('up1'), 2);
  A.T.clock.t += 178000; A.restTick();
  assert.strictEqual(A.heard.length, 3, 'Sounds off: no countdown');
});

test('sets: the rest clock runs on the time of day, +30 sec adds to it, and a past day cannot be opened', async () => {
  const A = await upper();
  A.openWorkout(TODAY, 'up1');
  A.logSet();
  A.T.clock.t += 60000;
  A.moreRest();
  assert.strictEqual(A.rest.until - A.Date.now(), 150000);
  A.T.clock.t += 600000;   // the phone slept through it
  const heard = A.T.toasts.length;
  A.restTick();
  assert.strictEqual(A.rest, null);
  assert.strictEqual(A.T.toasts.length, heard);
  A.closeWorkout();
  A.openWorkout(A.BeastCore.addDays(TODAY, -1), 'up1');
  assert.strictEqual(A.wo, null);
});

/* ── what to lift today (2.56.0) ───────────────────────────────────────── */
const lastWeek = (A, id, sets) => { A.state.setLog = A.state.setLog || {}; A.state.setLog[A.BeastCore.logKey(id, A.BeastCore.addDays(TODAY, -7))] = sets; };
test('target: the top of the range on both sets opens the next weight, and the sets open on it', async () => {
  const A = await upper();
  lastWeek(A, 'up1', [{ reps: 15, weight: 60 }, { reps: 15, weight: 60 }]);
  A.openWorkout(TODAY, 'up1');
  const seen = text(A.T.overlay());
  assert.match(seen, /Today’s target Go up to 65 lbs You got 15 reps on every set last time\. Get at least 8 reps/);
  assert.match(seen, /go for at least 8 reps/);
  assert.deepStrictEqual([A.wo.draft.weight, A.wo.draft.reps], [65, 8]);
  A.woNudge('weight', -1);
  assert.doesNotMatch(text(A.T.overlay()), /go for at least/, 'another weight: back to the plan');
  assert.match(text(A.T.overlay()), /the plan is 8 to 15 reps/);
});
test('target: one more rep is asked for but never filled in, and the top earns next time\'s weight', async () => {
  const A = await upper();
  lastWeek(A, 'up1', [{ reps: 14, weight: 60 }, { reps: 14, weight: 60 }]);
  A.openWorkout(TODAY, 'up1');
  const seen = text(A.T.overlay());
  assert.match(seen, /Stay at 60 lbs Go for 15 reps on every set\. Get 15 reps on every set and you go up to 65 lbs\./);
  assert.deepStrictEqual([A.wo.draft.weight, A.wo.draft.reps], [60, 14], 'the reps open on what was done');
  A.woNudge('reps', 1); A.logSet();
  assert.doesNotMatch(text(A.T.overlay()), /Today’s target/, 'out of the way once the work starts');
  A.woNudge('reps', 1); A.logSet();
  assert.match(text(A.T.overlay()), /Next time Go up to 65 lbs/);
});
test('target: a first time finds a weight, an assisted lift counts down, and the trainer\'s week leads', async () => {
  const A = await upper();
  A.openWorkout(TODAY, 'up2');   // up2 may be the core set: the first lift with no history
  const fresh = A.workoutSteps(TODAY).filter(i => A.BeastCore.setPlan(i) && i.id !== 'up1')[0];
  A.goStep(fresh.id);
  assert.match(text(A.T.overlay()), /Find your weight Start light/);
  fresh.name = 'Assisted pull-up';
  lastWeek(A, fresh.id, [{ reps: 20, weight: 50 }, { reps: 20, weight: 50 }]);
  A.goStep(fresh.id);
  assert.match(text(A.T.overlay()), /Drop to 45 lbs of help/);
  A.T.run("window.__pr = []; bigReward = function (a) { __pr.push(a); }; toast = function (a) { __pr.push(a); }");
  A.wo.draft.weight = 60; A.logSet(); A.wo.draft.weight = 60; A.logSet();
  assert.strictEqual(A.T.run('__pr.filter(function (x) { return /PR/.test(x); }).length'), 0, 'more help is never a PR');
  const it = A.findItem('up1');
  it.byWeek = [{ week: 1, text: 'Deload: 50 lbs today' }];
  A.goStep('up1');
  assert.match(text(A.T.overlay()), /Deload: 50 lbs today/);
  assert.doesNotMatch(text(A.T.overlay()), /Today’s target/);
});

/* ── one exercise's progress (2.57.0) ──────────────────────────────────── */
const liftPage = A => { const el = A.T.run("document.getElementById('liftpage')"); return el ? text(el.innerHTML) : ''; };
test('progress: a lift\'s card opens its page: best, start, sessions, what is next, and every day', async () => {
  const A = await upper(), C = A.BeastCore;
  A.state.setLog = {};
  [[21, 50, 12], [14, 55, 10], [9, 60, 15]].forEach(([ago, w, r]) => {
    const d = C.addDays(TODAY, -ago), sets = [{ reps: r, weight: w }, { reps: r, weight: w }];
    A.state.setLog[C.logKey('up1', d)] = sets;
    A.state.log[C.logKey('up1', d)] = { done: true, completedAt: d + 'T12:00:00Z', values: C.setsValues(sets) };
  });
  delete A.state.log[C.logKey('up1', C.addDays(TODAY, -7))];
  A.openLifts();
  assert.match(A.T.run("document.getElementById('liftpage').innerHTML"), /onclick="openLift\('up1'\)"/);
  A.openLift('up1');
  const seen = liftPage(A);
  assert.match(seen, /60 lbs Best 15 reps 50 lbs Started at 12 reps 3 Sessions since/);
  assert.match(seen, /Your best set each day, in lbs 60 lbs × 15 reps/, 'the line opens on the last session');
  assert.match(seen, /Next time Go up to 65 lbs/);
  assert.match(seen, /Every session .*60 lbs × 15 reps, 60 lbs × 15 reps .*50 lbs × 12 reps, 50 lbs × 12 reps/);
  A.go('today');
  assert.strictEqual(A.T.run("document.getElementById('liftpage')"), null, 'another tab shuts it');
});
test('progress: a lift dropped from the plan keeps its record, and one brought back starts from its last time', async () => {
  const A = await upper(), C = A.BeastCore;
  const old = A.findItem('up1');
  A.state.past = C.normalizePast([Object.assign({}, old, { endedAt: TODAY })]);
  A.state.items = A.state.items.filter(i => i.id !== 'up1');
  A.openLifts();
  assert.match(liftPage(A), /Every lift Dumbbell bench press/);
  A.openLift('up1');
  assert.match(liftPage(A), /60 lb/);
  assert.doesNotMatch(liftPage(A), /Next time/, 'it is not on the plan');
  A.closeLift();
  A.state.items.push(C.normalizeItem(Object.assign({}, old, { id: 'back1', addedAt: TODAY })));
  assert.strictEqual((liftPage(A).split('Every lift')[1].match(/Dumbbell bench press/g) || []).length, 1, 'one card, not two');
  A.go('workout');
  A.openWorkout(TODAY, 'back1');
  assert.match(text(A.T.overlay()), /Last time: 60 lbs × 10 reps/);
});

// Chris, 2026-12-26: "just be a clickable button. It should include how
// they've progressed over time with each lift, PRs, etc."
test('Track Your Lifts: the PRs, every lift\'s gain, and Back to the list from a lift', async () => {
  const A = await upper(), C = A.BeastCore;
  A.state.setLog = {}; A.state.log = {};
  A.openLifts();
  assert.match(liftPage(A), /Track Your Lifts Your lifts show here once you save/);
  const put = (id, ago, w, r) => {
    const d = C.addDays(TODAY, -ago), sets = [{ reps: r, weight: w }];
    A.state.setLog[C.logKey(id, d)] = sets;
    A.state.log[C.logKey(id, d)] = { done: true, completedAt: d + 'T12:00:00Z', values: C.setsValues(sets) };
  };
  put('up1', 60, 50, 12); put('up1', 45, 50, 14); put('up1', 14, 60, 9); put('up1', 7, 55, 10);
  A.state.items.push(C.normalizeItem({ id: 'wu', kind: 'exercise', name: 'Band warm-up', freq: 'daily', detail: { metric: 'duration', target: { minutes: 8 } } }));
  A.state.log[C.logKey('wu', C.addDays(TODAY, -3))] = { done: true, values: { minutes: 8 } };
  A.openLifts();
  const seen = liftPage(A);
  assert.match(seen, /1 Lifts exercise 2 PRs since you started 1 New PRs last 30 days/);
  assert.match(seen, /Latest PRs Dumbbell bench press 60 lbs × 9 reps .*?\+10 lbs Dumbbell bench press 50 lbs × 14 reps .*?\+2 reps Every lift/, 'newest first, each with its gain');
  assert.match(seen, /Every lift Dumbbell bench press \+10 lbs since .*? Best: 60 lbs × 9 reps 2 PRs · Last: /);
  assert.match(seen, /Warm-up and cardio Band warm-up Best: 8 min/, 'kept, and not called a lift');
  assert.doesNotMatch(seen, /as planned/);
  A.openLift('up1');
  assert.match(liftPage(A), /Your PRs .*?\+10 lbs 60 lbs × 9 reps .*?\+2 reps 50 lbs × 14 reps Every session/);
  A.closeLift();
  assert.match(liftPage(A), /Track Your Lifts/, 'Back from a lift is the list');
  A.closeLift();
  assert.strictEqual(A.T.run("document.getElementById('liftpage')"), null, 'then the tab');
  A.openLift('up1'); A.closeLift();
  assert.strictEqual(A.T.run("document.getElementById('liftpage')"), null, 'opened on its own, Back shuts it');
  A.openLifts(); A.openLift('up1'); A.go('today');
  assert.strictEqual(A.T.run("document.getElementById('liftpage')"), null, 'another tab shuts both');
});

// Chris, 2026-12-18: "Go through all of the new pages and make sure the
// haptics, animation, and sound works on every button and item you can press."
// Then: "Add it to the rest of the app".
test('press: every press clicks, once, and not over a sound the press makes itself', async () => {
  const A = await open('mid');
  const r = JSON.parse(A.T.run(`(function () {
    var heard = [], n = 0, late = [], real = setTimeout;
    Sound.wake = function () {}; Sound.plays = function () { return n; };
    Sound.tap = function (way) { n++; heard.push(way || 'tap'); };
    setTimeout = function (f) { late.push(f); };
    var press = function (oc, work) {
      heard.length = 0; late = [];
      pressSound(oc);
      if (work) work();
      late.forEach(function (f) { f(); });
      return heard.join();
    };
    var out = { skip: press('woOn()'), more: press("woNudge('weight',1)"), less: press("woNudge('weight',-1)"), add: press('addSet()'),
      log: press('logSet()', function () { n++; }), box: press(null) };
    setPref('sound', 'off');
    out.off = press('woOn()');
    setTimeout = real;
    return JSON.stringify(out);
  })()`));
  assert.deepStrictEqual(r, { skip: 'tap', more: 'up', less: 'down', add: 'up', log: '', box: 'tap', off: '' });
});
test('press: links, number boxes and the chart answer a press as buttons do, and nothing moves with Reduce Motion', () => {
  assert.match(HTML, /var PRESSABLE = '[^\n]*a\[href\], input[^\n]*select, textarea/, 'links and boxes buzz and spring');
  assert.match(HTML, /onpointerdown="liftPick\(event\)"/);
  const pick = HTML.slice(HTML.indexOf('function liftPick('), HTML.indexOf('function liftAt('));
  assert.match(pick, /buzz\('light'\);\s+if \(soundOn\(\)\) Sound\.tap\('day'\)/, 'each day on the chart is felt and heard');
  const still = HTML.slice(HTML.indexOf('@media (prefers-reduced-motion: reduce) {\n  .rankline') === -1 ? HTML.indexOf('.rankline .reach { animation: none; }') : HTML.indexOf('@media (prefers-reduced-motion: reduce) {\n  .rankline')).slice(0, 900);
  for (const c of ['.wo.in', '.wobody.tabin', '.woset.hit', '.worest.in', '.woerr', '.liftchart .now', '.wostep .v.bump']) assert.ok(still.includes(c), c);
});
