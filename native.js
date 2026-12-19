/* The native shell's side of the app (native app brief, 2026-09-25).

   Loaded by index.html on the web and in the iPhone app alike. On the web it
   does nothing: BeastNative.isNative is false and ready resolves at once.
   Inside the app (Capacitor) it does three things:

   1. Storage. iOS may clear a web view's localStorage when the phone is low
      on space, so every bm2.* key is also written to Capacitor Preferences,
      and Preferences is read back into localStorage before the app boots.
      The app keeps using localStorage as it always has.
   2. Links. A tapped plan or intake link opens the app instead of Safari;
      onLink hands the app the link, as if it had been pasted.
   3. Notifications. Apple push (enablePush), and reminders the phone
      schedules by itself for due-by times (setReminders).

   A classic script, like beast-core.js, so the app's inline handlers and
   boot code can see window.BeastNative. */
(function () {
  'use strict';

  var cap = window.Capacitor;
  var isNative = !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());

  function plugin(name) {
    if (!isNative) return null;
    try { return cap.registerPlugin ? cap.registerPlugin(name) : (cap.Plugins || {})[name] || null; }
    catch (e) { return (cap.Plugins || {})[name] || null; }
  }

  var OURS = /^bm2\./;
  var Prefs = plugin('Preferences');
  var App = plugin('App');

  // localStorage is the app's working copy; Preferences is the one iOS keeps.
  function mirror() {
    var proto = window.Storage && Storage.prototype;
    if (!proto || proto.__bmMirrored) return;
    var set = proto.setItem, remove = proto.removeItem;
    proto.setItem = function (k, v) {
      set.call(this, k, v);
      if (this === window.localStorage && OURS.test(k)) Prefs.set({ key: k, value: String(v) }).catch(function () {});
    };
    proto.removeItem = function (k) {
      remove.call(this, k);
      if (this === window.localStorage && OURS.test(k)) Prefs.remove({ key: k }).catch(function () {});
    };
    proto.__bmMirrored = true;
  }

  async function restore() {
    var got = await Prefs.keys();
    var keys = (got && got.keys || []).filter(function (k) { return OURS.test(k); });
    if (keys.length) {
      // Preferences wins: it is the copy that survives. Every value is read
      // first and written in one go, so the app never sees half of them.
      var vals = [];
      for (var i = 0; i < keys.length; i++) {
        var r = await Prefs.get({ key: keys[i] });
        if (r && r.value !== null && r.value !== undefined) vals.push([keys[i], r.value]);
      }
      var changed = vals.some(function (kv) { return localStorage.getItem(kv[0]) !== kv[1]; });
      vals.forEach(function (kv) { localStorage.setItem(kv[0], kv[1]); });
      // The app already started without them (the 3-second wait ran out):
      // start it again on the kept copy rather than let it run on the other.
      if (timedOut && changed) location.reload();
    } else {
      // First run of a build with this file: whatever the web view holds
      // goes to Preferences once.
      for (var j = 0; j < localStorage.length; j++) {
        var k = localStorage.key(j);
        if (OURS.test(k)) await Prefs.set({ key: k, value: localStorage.getItem(k) });
      }
    }
  }

  // Boot waits for this, never for long: after 3 seconds the app starts on
  // what the web view holds rather than hang on a blank screen. Writes reach
  // Preferences only once the restore has finished, so an app started early
  // can never overwrite the kept copy with an empty one (CTO, 2026-09-25).
  var timedOut = false;
  var restored = !isNative || !Prefs ? Promise.resolve() : restore().catch(function () {}).then(mirror);
  var ready = !isNative || !Prefs ? Promise.resolve() : Promise.race([
    restored,
    new Promise(function (res) { setTimeout(function () { timedOut = true; res(); }, 3000); })
  ]);

  // A link can arrive before the app has booted (the tap that launched it)
  // or while it is open. A launch can report the same tap twice (the launch
  // URL and the open event), so one link inside 5 seconds counts once; the
  // same link tapped again later opens again. Links that come before the
  // app is listening wait for it.
  var linkFns = [], waiting = [], seen = {};
  function deliver(url) {
    if (!url) return;
    var now = Date.now();
    if (seen[url] && now - seen[url] < 5000) return;
    seen[url] = now;
    if (!linkFns.length) { waiting.push(url); return; }
    linkFns.forEach(function (fn) { try { fn(url); } catch (e) {} });
  }
  function onLink(fn) {
    linkFns.push(fn);
    waiting.splice(0).forEach(function (url) { try { fn(url); } catch (e) {} });
    if (!App) return;
    App.getLaunchUrl().then(function (r) { if (r && r.url) deliver(r.url); }).catch(function () {});
  }
  if (App) App.addListener('appUrlOpen', function (e) { deliver(e && e.url); });

  // Apple push (native app brief). Asks iOS for permission, then for this
  // phone's device token, which the app gives to the push worker. Resolves
  // with the token, or rejects with a plain reason: 'denied' when the client
  // said no, 'unavailable' off the iPhone app, or iOS's own error.
  var Push = plugin('PushNotifications');
  function enablePush() {
    if (!Push) return Promise.reject(new Error('unavailable'));
    return Push.requestPermissions().then(function (p) {
      if (!p || p.receive !== 'granted') throw new Error('denied');
      return new Promise(function (resolve, reject) {
        var done = false, handles = [];
        var finish = function (fn, v) {
          if (done) return;
          done = true;
          handles.forEach(function (h) { Promise.resolve(h).then(function (x) { if (x && x.remove) x.remove(); }); });
          fn(v);
        };
        handles.push(Push.addListener('registration', function (t) { finish(resolve, t && t.value); }));
        handles.push(Push.addListener('registrationError', function (e) { finish(reject, new Error((e && e.error) || 'registration failed')); }));
        setTimeout(function () { finish(reject, new Error('no answer from iOS')); }, 15000);
        Push.register();
      });
    });
  }

  // Reminders the phone shows by itself (local notifications). The app
  // hands over the whole list each time, [{ at: 'YYYY-MM-DDTHH:MM', text }]:
  // everything waiting is cancelled and the list scheduled in its place, so
  // a ticked item's reminder goes and a new plan's times take over. Calls
  // run one after another, never across each other. Resolves with how many
  // are waiting; never rejects. Without permission nothing is scheduled.
  var Local = plugin('LocalNotifications');
  var REMINDER_TITLE = 'Beast Mode';
  var REST_ID = 901;   // the end of the rest between two sets, on its own
  var reminderQueue = Promise.resolve(0);
  function localTime(at) {
    var m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(String(at || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], 0, 0) : null;
  }
  function setReminders(list) {
    if (!Local) return Promise.resolve(0);
    var wanted = (Array.isArray(list) ? list : []).map(function (r) {
      return { when: localTime(r && r.at), text: String((r && r.text) || '') };
    }).filter(function (r) { return r.when && r.text; });
    reminderQueue = reminderQueue.then(function () {
      // Read the clock here, not when the call was queued: iOS refuses the
      // whole list if one time has already passed.
      wanted = wanted.filter(function (r) { return r.when.getTime() > Date.now() + 5000; }).slice(0, 60);
      return Local.getPending().then(function (p) {
        // The end of a rest between sets is not one of these, and stays.
        var ids = ((p && p.notifications) || []).filter(function (n) { return n.id !== REST_ID; }).map(function (n) { return { id: n.id }; });
        return ids.length ? Local.cancel({ notifications: ids }) : null;
      }).then(function () {
        if (!wanted.length) return 0;
        return Local.checkPermissions().then(function (perm) {
          if (!perm || perm.display !== 'granted') return 0;
          return Local.schedule({ notifications: wanted.map(function (r, i) {
            return { id: i + 1, title: REMINDER_TITLE, body: r.text, schedule: { at: r.when, allowWhileIdle: true } };
          }) }).then(function () { return wanted.length; });
        });
      });
    }).catch(function () { return 0; });
    return reminderQueue;
  }

  /* The end of the rest between two sets (2.55.0), for a phone that is locked
     or in another app by then: one notification at `at` (ms since 1970), in
     place of any before it. With no time, only takes back the one waiting.
     iOS plays nothing for a notification that names no sound, so it names the
     app's own bell unless Sounds is off. `silent` keeps it off the screen
     while the app is open, where the app rings the bell itself.
     Never asks for permission; without it nothing is scheduled. */
  function restAlert(at, text, sound) {
    if (!Local) return Promise.resolve(false);
    reminderQueue = reminderQueue.then(function () {
      return Local.cancel({ notifications: [{ id: REST_ID }] }).catch(function () {});
    }).then(function () {
      if (!at || at <= Date.now() + 1000) return null;
      return Local.checkPermissions().then(function (perm) {
        if (!perm || perm.display !== 'granted') return null;
        var n = { id: REST_ID, title: REMINDER_TITLE, body: String(text || ''), silent: true, schedule: { at: new Date(at), allowWhileIdle: true } };
        if (sound) n.sound = 'rest-bell.wav';
        return Local.schedule({ notifications: [n] });
      });
    }).catch(function () {}).then(function () { return 0; });
    return reminderQueue;
  }

  /* 4. Haptics (2.52.0, Chris: "Build 1 and 2 and 4"). A light tap for a
     tick, a firmer one for a bonus, the success buzz for a big moment. In the
     app it is the Taptic Engine; on the web, a phone that can vibrate does a
     short one, and an iPhone in Safari does nothing. A shell built before the
     plugin was added has no Haptics, and falls back the same way. */
  var Haptics = plugin('Haptics');
  var IMPACT = { light: 'LIGHT', medium: 'MEDIUM', heavy: 'HEAVY' };
  var BUZZ = { light: 12, medium: 25, heavy: [30, 40, 60], success: [20, 60, 40] };
  function haptic(kind) {
    kind = BUZZ[kind] ? kind : 'light';
    try {
      if (Haptics && kind === 'success' && Haptics.notification) { Haptics.notification({ type: 'SUCCESS' }).catch(function () {}); return; }
      if (Haptics && Haptics.impact) { Haptics.impact({ style: IMPACT[kind] || 'HEAVY' }).catch(function () {}); return; }
      if (navigator.vibrate) navigator.vibrate(BUZZ[kind]);
    } catch (e) { /* no haptics on this phone */ }
  }

  var api = { isNative: isNative, ready: ready, onLink: onLink, enablePush: enablePush, setReminders: setReminders, restAlert: restAlert, haptic: haptic,
    // The app's own build number (hardening item 40), sent with the daily
    // status so the server knows which build a phone runs. '' on the web,
    // and until iOS has answered.
    build: '' };
  if (App && typeof App.getInfo === 'function') {
    try {
      App.getInfo().then(function (r) {
        if (r && r.build !== undefined && r.build !== null) api.build = String(r.build);
      }).catch(function () {});
    } catch (e) { /* an older shell without it: the build stays empty */ }
  }
  window.BeastNative = api;
})();
