/* ==========================================================================
   Beast Mode Core
   --------------------------------------------------------------------------
   The shared data contract for the client app (index.html, here) and the
   trainer dashboard (served by the private brofessor-coach worker at
   dash.thebrofessor.coach, which loads this same file from the app).

   Classic script, not an ES module: it publishes one global, window.BeastCore,
   so the 100+ inline onclick handlers in both apps keep resolving against
   window. The export tail at the bottom lets Node's test runner require this
   same file unchanged.

   Both apps must call into this file rather than reimplementing any of it.
   A log key or metric name written inline in an HTML file is how the two apps
   drifted apart before, and it is what the grep guard looks for.
   ========================================================================== */

var BeastCore = (function () {
  'use strict';

  // Bumped whenever the contract changes. Each app declares the version it was
  // built against and checks it at boot. GitHub Pages serves with a 600s cache
  // and no revalidation, so a phone can hold new HTML against an old core.
  var VERSION = '2.58.2';

  // Payload schema version. An app receiving a higher number refuses the
  // import instead of guessing at a shape it does not know.
  var PAYLOAD_VERSION = 2;

  // ── Vocabulary ────────────────────────────────────────────────────────────

  // 'ancillary' is appended rather than inserted: the wire format encodes kind
  // as an index into this list, so reordering it would silently rewrite every
  // item in a payload.
  // 'meal' (2.26.0) is appended for the same reason. A phone on an older core
  // reads its index as a habit: a tick with the meal's name and no food.
  var KINDS = ['exercise', 'supplement', 'habit', 'ancillary', 'meal'];
  var FREQS = ['daily', 'weekly', 'flexible', 'monthly'];

  // These names are the ones brofessor-methods.md already tells the coach to
  // use. Renaming them would silently invalidate every plan draft he writes.
  // Only 'checkbox' is gone from the old list, because a tap now completes any
  // item whatever its kind.
  var METRICS = [
    'reps', 'sets_reps', 'sets_reps_weight',
    'duration', 'sets_duration', 'distance_time', 'makes_attempts', 'notes'
  ];

  // Which numbers a metric asks for, in display order. Both apps read this
  // rather than hardcoding field names, so a new metric is a one-line change
  // here instead of an edit in three files.
  var TARGET_FIELDS = {
    reps:             [{ key: 'reps', label: 'Reps' }],
    sets_reps:        [{ key: 'sets', label: 'Sets' }, { key: 'reps', label: 'Reps' }],
    sets_reps_weight: [{ key: 'sets', label: 'Sets' }, { key: 'reps', label: 'Reps' }, { key: 'weight', label: 'Weight' }],
    duration:         [{ key: 'minutes', label: 'Min' }, { key: 'seconds', label: 'Sec' }],
    sets_duration:    [{ key: 'sets', label: 'Sets' }, { key: 'minutes', label: 'Min' }, { key: 'seconds', label: 'Sec' }],
    distance_time:    [{ key: 'distance', label: 'Distance' }, { key: 'minutes', label: 'Min' }, { key: 'seconds', label: 'Sec' }],
    makes_attempts:   [{ key: 'makes', label: 'Makes' }, { key: 'attempts', label: 'Attempts' }],
    notes:            []
  };

  var METRIC_LABELS = {
    reps: 'Reps', sets_reps: 'Sets x Reps', sets_reps_weight: 'Sets x Reps x Weight',
    duration: 'Duration', sets_duration: 'Sets x Duration',
    distance_time: 'Distance and Time', makes_attempts: 'Makes / Attempts',
    notes: 'Free text notes'
  };

  function metricLabel(metric) { return METRIC_LABELS[metric] || metric; }
  function targetFields(metric) { return TARGET_FIELDS[metric] || []; }

  function clock(t) {
    var m = Number(t.minutes) || 0, s = Number(t.seconds) || 0;
    if (!m && !s) return '';
    if (!s) return m + ' min';
    if (!m) return s + ' sec';
    return m + ':' + pad2(s);
  }

  // Every weight in Beast Mode is in pounds.
  var WEIGHT_UNIT = 'lb';

  // "3 x 12 @ 135" / "20 min" / "1.5 in 12:30" / "" when nothing is set.
  // With `display`, the client-facing form: "3 × 12 at 135 lb". The plain form
  // is what the dashboard and the coach already read, so it does not change.
  function formatTarget(detail, display) {
    if (!detail || !detail.target) return '';
    var t = detail.target;
    var x = display ? ' × ' : ' x ';
    switch (detail.metric) {
      case 'reps':             return t.reps ? t.reps + ' reps' : '';
      case 'sets_reps':        return (t.sets && t.reps) ? t.sets + x + t.reps : '';
      case 'sets_reps_weight':
        if (!t.sets || !t.reps) return '';
        if (!t.weight) return t.sets + x + t.reps;
        return t.sets + x + t.reps + (display ? ' at ' + t.weight + ' ' + WEIGHT_UNIT : ' @ ' + t.weight);
      case 'duration':         return clock(t);
      case 'sets_duration':    return (t.sets && clock(t)) ? t.sets + x + clock(t) : '';
      case 'distance_time':
        if (!t.distance) return '';
        return clock(t) ? t.distance + ' in ' + clock(t) : String(t.distance);
      case 'makes_attempts':   return t.attempts ? (t.makes || 0) + ' / ' + t.attempts : '';
      default:                 return '';
    }
  }

  // Hyphenated, matching the shipped app and the seven labels in
  // brofessor-methods.md section 6. 'custom' is gone: it needed a second
  // free-text field, and 'as-needed' plus the item note covers it.
  var TIMINGS = [
    'morning', 'pre-workout', 'intra-workout', 'post-workout',
    'evening', 'before-bed', 'with-meals', 'as-needed'
  ];

  // What a client reads for each timing, after the amount: "5 g, <label>".
  // Display only. The names above are the contract and never change here.
  var TIMING_LABELS = {
    'morning':       'in the morning',
    'pre-workout':   'before your workout',
    'intra-workout': 'during your workout',
    'post-workout':  'after your workout',
    'evening':       'in the evening',
    'before-bed':    'before bed',
    'with-meals':    'with a meal',
    'as-needed':     'when you need it'
  };

  // A timing with no label still reads sensibly: 'pre-workout' -> 'Pre workout'.
  function timingLabel(t) {
    if (TIMING_LABELS[t]) return TIMING_LABELS[t];
    var s = String(t || '').replace(/-/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // Monday-aligned. DAYS[0] is Monday so weekday maths matches getWeekDates().
  var DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  // ── Scoring constants ─────────────────────────────────────────────────────

  /* Every point is worth ten of what it was before 2.54.0 (Chris, 2026-12-18:
     "I want to multiply all the points by 10"). The rounding steps below are
     ten times theirs too, so ranks, bars and shares stand exactly where they
     stood. Numbers written down before then (a saved plan, a status or a
     report from an app not yet updated) carry no scale and are multiplied
     once, where they are read. */
  var POINTS_SCALE = 10;
  var POINTS = {
    base: 100,         // every completed item
    onTime: 100,       // completed on its own date, within ON_TIME_GRACE of dueBy
    perfectDay: 100    // multiplied by the day's scheduled core count
  };
  // What to multiply points by when they come with this scale mark.
  function scaleOf(mark) { return mark === POINTS_SCALE ? 1 : POINTS_SCALE; }

  // A saved plan's own points, brought to today's scale once. The mark is
  // what stops a second time. Changes the state it is given, and returns it.
  function scaleSavedPoints(st) {
    if (!st || typeof st !== 'object' || st.pointsScale === POINTS_SCALE) return st;
    var up = function (o, k) { if (o && typeof o[k] === 'number') o[k] *= POINTS_SCALE; };
    up(st, 'perfectWeek');
    if (st.ladder && typeof st.ladder === 'object') {
      up(st.ladder, 'week');
      Object.keys(st.ladder.fixed || {}).forEach(function (k) { up(st.ladder.fixed, k); });
    }
    if (st.stepLog && typeof st.stepLog === 'object') Object.keys(st.stepLog).forEach(function (k) { up(st.stepLog[k], 'points'); });
    st.pointsScale = POINTS_SCALE;
    return st;
  }

  // Multiples of the client's snapshotted perfectWeek.
  var LEVELS = [
    { level: 1, rank: 'Lil Bro',         multiple: 0 },
    { level: 2, rank: 'Bro',             multiple: 1 },
    { level: 3, rank: 'Big Bro',         multiple: 3 },
    { level: 4, rank: 'Broton Beam',     multiple: 8 },
    { level: 5, rank: 'Chief Brologist', multiple: 16 }
  ];

  // ── Dates ─────────────────────────────────────────────────────────────────
  // Every date in this file is a local 'YYYY-MM-DD' string. toISOString() is
  // never used for a calendar date: it converts to UTC and rolls the day over
  // for anyone west of Greenwich in the evening.

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function todayLocal() {
    return dateToLocal(new Date());
  }

  function dateToLocal(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  // 'YYYY-MM-DD' -> Date at local midnight. Splitting the string avoids
  // new Date('2026-09-19') being parsed as UTC midnight.
  function localToDate(ymd) {
    var p = String(ymd).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  // Local calendar date an ISO timestamp falls on, in the reader's timezone.
  function localDateOf(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    return isNaN(d.getTime()) ? null : dateToLocal(d);
  }

  function addDays(ymd, n) {
    var d = localToDate(ymd);
    d.setDate(d.getDate() + n);
    return dateToLocal(d);
  }

  // 0 = Monday ... 6 = Sunday.
  function weekdayIndex(ymd) {
    return (localToDate(ymd).getDay() + 6) % 7;
  }

  function mondayOf(ymd) {
    return addDays(ymd, -weekdayIndex(ymd));
  }

  // The seven local dates of the week containing ymd, Monday first.
  function getWeekDates(ymd) {
    var mon = mondayOf(ymd);
    var out = [];
    for (var i = 0; i < 7; i++) out.push(addDays(mon, i));
    return out;
  }

  function daysBetween(fromYmd, toYmd) {
    var ms = localToDate(toYmd).getTime() - localToDate(fromYmd).getTime();
    return Math.round(ms / 86400000);
  }

  // The day of the program on a date, the start date being day 1. Never
  // below 1: a phone whose date is before the start (a clock set back, a
  // flight west on day 1) once showed "Day -2" and sent a status the server
  // refused. The header and the status both read it from here.
  function dayNumber(startYmd, todayYmd) {
    var n = daysBetween(startYmd, todayYmd) + 1;
    return n >= 1 ? n : 1;
  }

  // Inclusive list of local dates.
  function datesBetween(fromYmd, toYmd) {
    var out = [];
    var n = daysBetween(fromYmd, toYmd);
    for (var i = 0; i <= n; i++) out.push(addDays(fromYmd, i));
    return out;
  }

  // 'HH:MM' -> minutes since local midnight, or null.
  function minutesOfDay(hhmm) {
    if (!hhmm) return null;
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
    if (!m) return null;
    var h = Number(m[1]), min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }

  function formatDueBy(hhmm) {
    var mins = minutesOfDay(hhmm);
    if (mins === null) return '';
    var h = Math.floor(mins / 60), m = mins % 60;
    var ampm = h >= 12 ? 'pm' : 'am';
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + (m ? ':' + pad2(m) : '') + ampm;
  }

  // ── Escaping ──────────────────────────────────────────────────────────────
  // Both apps render trainer- and model-supplied strings into HTML. Phase 4
  // pastes LLM-generated JSON straight into the trainer app, so these live
  // here rather than being redefined per file.

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function escHTMLAttr(s) { return escapeHtml(s); }
  function escText(s) { return String(s == null ? '' : s).replace(/[<>]/g, ''); }

  // The editable detail fields per kind, so the trainer builds its form from
  // here rather than branching on a kind name. Exercise is absent on purpose:
  // its metric drives a cascade into targetFields(), which has its own shape.
  var DETAIL_FIELDS = {
    exercise: [],
    supplement: [
      { key: 'dosage', label: 'Dosage', type: 'text' },
      { key: 'timing', label: 'Timing', type: 'select', options: TIMINGS }
    ],
    ancillary: [
      { key: 'dose', label: 'Dose', type: 'text', hint: '7.5mg' },
      { key: 'prescriber', label: 'Prescriber', type: 'text' },
      { key: 'followUp', label: 'Next follow-up', type: 'text', hint: 'YYYY-MM-DD' }
    ],
    habit: [],
    // A meal (2.26.0; Chris, 2026-12-03: "Adding meals throughout the day").
    // The item's name is the dish, its group the meal of the day, its dueBy
    // the time. Calories and protein are the two numbers a client is held to
    // (methods section 3), so those are the two a meal carries.
    meal: [
      { key: 'food', label: 'Food and portions', type: 'text', hint: '5 oz cooked chicken breast, 2 cups cooked white rice' },
      { key: 'calories', label: 'Calories', type: 'text', hint: '700' },
      { key: 'protein', label: 'Protein, g', type: 'text', hint: '56' },
      // Carbs and fat (2.30.0; Chris, 2026-12-04: "It should track protein,
      // carbs, and fat with calories"). Optional, so older plans stay valid.
      { key: 'carbs', label: 'Carbs, g', type: 'text', hint: '80' },
      { key: 'fat', label: 'Fat, g', type: 'text', hint: '14' },
      { key: 'swap1', label: 'Swap 1', type: 'text' },
      { key: 'swap2', label: 'Swap 2', type: 'text' },
      // What to buy for one serving, for the grocery list (2.29.0): each
      // ingredient as amount, unit, name, split by ";".
      { key: 'ingredients', label: 'Ingredients, for the grocery list', type: 'text', hint: '5 oz cooked chicken breast; 2 cups cooked white rice; 1 cup broccoli' }
    ]
  };
  var MAX_MEAL_TEXT = 600, MAX_MEAL_CALORIES = 5000, MAX_MEAL_PROTEIN = 400, MAX_MEAL_CARBS = 800, MAX_MEAL_FAT = 400;

  function detailFields(kind) { return DETAIL_FIELDS[kind] || []; }

  function isMeal(it) { return !!it && it.kind === 'meal'; }
  /* The shake is part of its meal (Chris, 2026-12-10). Every plan has a
     "Protein shake" habit in the Breakfast group beside the Breakfast meal.
     They were two ticks that knew nothing of each other, so logging a shake
     under breakfast ticked the meal and left the shake open. Now they are
     linked: the shake's partner is the meal in its own group, and the
     meal's partner is that shake. Ticking the shake ticks the meal, and the
     planned breakfast eaten is the shake had. Nothing in the plan changes,
     and each still scores as its own item.

     The point of the shake is the extra protein, not the drink (Chris,
     2026-12-11: "Some people don't like shakes"). So a shake or protein
     powder logged at any time of day ticks it, once those foods add up to
     SHAKE_MIN_PROTEIN grams. Other food never ticks it. */
  var SHAKE_MIN_PROTEIN = 40;   // grams (Chris, 2026-12-11). Two scoops of whey pass, one does not.
  function isShakeFood(f) {
    return !!f && !isPlanFood(f) && /\b(shakes?|whey|casein|isolate|protein (powder|drink|blend))\b/i.test(String(f.name || ''));
  }
  // Grams of protein from shakes and powders on one day. `keys` names more
  // foods that count: the client's own shake recipe, whatever it is called.
  function shakeProtein(foodLog, ymd, keys) {
    var sum = 0;
    dayFoods(foodLog, ymd).forEach(function (f) {
      if (isShakeFood(f) || (keys && f.key && keys[f.key] === true)) sum += Number(f.protein) || 0;
    });
    return Math.round(sum);
  }
  function isShakeName(name) { return /\bshakes?\b/i.test(String(name || '')); }
  function isShake(it) { return !!it && it.kind === 'habit' && isShakeName(it.name); }
  function mealPartner(items, it, ymd) {
    var want = isMeal(it) ? isShake : isShake(it) ? isMeal : null;
    var group = it ? String(it.group || '').trim().toLowerCase() : '';
    if (!want || !group) return null;
    var found = (items || []).filter(function (x) {
      return x && x.id !== it.id && want(x) && String(x.group || '').trim().toLowerCase() === group && isAvailable(x, ymd);
    });
    return found[0] || null;
  }
  // A whole number in range, or 0 for "not given".
  function mealNumber(v, max) {
    var n = Math.round(Number(v));
    return isFinite(n) && n > 0 && n <= max ? n : 0;
  }
  // "760 calories, 46 g protein". Every number carries its unit.
  function mealLine(it) {
    var d = (it && it.detail) || {}, parts = [];
    if (d.calories) parts.push(d.calories + ' calories');
    if (d.protein) parts.push(d.protein + ' g protein');
    if (d.carbs) parts.push(d.carbs + ' g carbs');
    if (d.fat) parts.push(d.fat + ' g fat');
    return parts.join(', ');
  }
  function mealSwaps(it) {
    var d = (it && it.detail) || {};
    return [d.swap1, d.swap2].filter(function (s) { return s && String(s).trim(); });
  }
  // The whole meal plan in plain lines, for the coach: every meal, when it is
  // eaten, what is in it and what it can be swapped for.
  function mealLines(items) {
    return (items || []).filter(isMeal).map(function (it) {
      var when = it.freq === 'daily' ? 'every day'
        : it.freq === 'weekly' ? it.days.map(function (d) { return DAYS[d]; }).join(' ')
        : it.freq;
      var swaps = mealSwaps(it);
      return (it.group ? it.group + ', ' : '') + when + (it.dueBy ? ', by ' + formatDueBy(it.dueBy) : '') + ': ' + it.name +
        (it.detail.food ? '. ' + it.detail.food : '') + (mealLine(it) ? ' (' + mealLine(it) + ')' : '') +
        (swaps.length ? '. Swaps: ' + swaps.map(function (s, i) { return (i + 1) + ') ' + s; }).join(' ') : '');
    });
  }
  /* What a day's meals add up to, and how much of it is eaten.

     With a food log (2.30.0) the eaten side is what the client really ate:
     a planned meal that is ticked, with nothing else logged, counts as
     planned; foods logged under a meal count in its place. Logging those
     foods does not by itself mark the plan eaten (2.40.0): once other
     foods are there, the plan's own numbers stay out even if the tick is
     on, and a plan line left beside them is not added on top. A food logged
     under no meal adds to the day. `logged` is how many foods were logged;
     `extra` how many of those sit under no planned meal. Eaten can run
     past planned. The meal item itself is never removed. */
  function mealTotals(items, log, ymd, foodLog, overrides, countPlans) {
    // Missing means the plan counts, which is how the Food tab starts.
    var t = { meals: 0, eaten: 0, calories: 0, protein: 0, carbs: 0, fat: 0,
      caloriesEaten: 0, proteinEaten: 0, carbsEaten: 0, fatEaten: 0, logged: 0, extra: 0 };
    var foods = dayFoods(foodLog, ymd), under = {};
    var add = function (m) {
      t.caloriesEaten += Number(m.calories) || 0; t.proteinEaten += Number(m.protein) || 0;
      t.carbsEaten += Number(m.carbs) || 0; t.fatEaten += Number(m.fat) || 0;
    };
    (items || []).forEach(function (it) {
      if (!isMeal(it) || !isAvailable(it, ymd)) return;
      under[it.id] = true;
      t.meals++;
      // A swap applied for this day changes the plan's numbers for this day
      // only. With no override this is the meal's own detail, as before.
      var on = mealOnDay(it, null, overrides, ymd);
      t.calories += on.calories; t.protein += on.protein;
      t.carbs += on.carbs || 0; t.fat += on.fat || 0;
      var own = foods.filter(function (f) { return f.meal === it.id; });
      var planKey = planFoodKey(it.id);
      // Plans off: a checked plan is kept in the log, but it adds nothing.
      if (countPlans === false) {
        var realOnly = own.filter(function (f) { return f && f.key !== planKey; });
        if (realOnly.length) { t.eaten++; realOnly.forEach(add); }
        return;
      }
      var plan = mealPlanState(own, it.id, isDone(log, it.id, ymd));
      var realOwn = own.filter(function (f) { return f && f.key !== planKey; });
      if (realOwn.length || plan.count) t.eaten++;
      // Food logged under the meal always counts (2.47.0), on top of the
      // plan when the plan was ticked as eaten.
      realOwn.forEach(add);
      if (plan.count) {
        // At most one plan line counts, whatever the log holds.
        var line = own.filter(function (f) { return f && f.key === planKey; });
        if (line.length) add(line[0]);
        else add(on);
      }
    });
    foods.forEach(function (f) {
      // A checked plan stays in the log when the switch is off. It is not
      // food the person logged, so it is not a logged line either.
      if (countPlans === false && isPlanFood(f)) return;
      t.logged++;
      if (!under[f.meal]) { t.extra++; add(f); }
    });
    ['caloriesEaten', 'proteinEaten', 'carbsEaten', 'fatEaten'].forEach(function (k) { t[k] = Math.round(t[k]); });
    return t;
  }

  function sumFoodMacros(list) {
    var s = { calories: 0, protein: 0, carbs: 0, fat: 0 };
    (list || []).forEach(function (f) {
      if (!f) return;
      s.calories += Number(f.calories) || 0;
      s.protein += Number(f.protein) || 0;
      s.carbs += Number(f.carbs) || 0;
      s.fat += Number(f.fat) || 0;
    });
    ['calories', 'protein', 'carbs', 'fat'].forEach(function (k) { s[k] = Math.round(s[k]); });
    return s;
  }
  // "7:30am · 700 cal · 56 g protein · 96 g carbs · 9 g fat". What was eaten
  // only: no target, and every word written out. Whole numbers.
  function mealEatenLine(when, macros) {
    var n = function (v) { return Math.round(Number(v) || 0); };
    var m = macros || {};
    var bits = n(m.calories) + ' cal \u00B7 ' + n(m.protein) + ' g protein \u00B7 ' +
      n(m.carbs) + ' g carbs \u00B7 ' + n(m.fat) + ' g fat';
    when = when == null ? '' : String(when);
    return when ? when + ' \u00B7 ' + bits : bits;
  }
  /* The planned meal on one row (2.40.0). `foods` are the lines logged under
     that meal. The plan stays on screen, and its numbers count, only while
     nothing else is logged. Logging other foods does not mark the plan
     eaten, and there is no separate "ate the plan" control after that, so
     the description is hidden and the plan's numbers are left out. A tick
     with nothing else logged still means the plan was eaten. The meal item
     in the plan is not touched. */
  /* The plan line (2.42.0): the one entry in a day's food log that stands for
     "I ate the planned meal". It holds the plan's exact numbers as they were
     when the meal was ticked. The core owns it: its key is written here and
     nowhere else, a meal has at most one, and it counts only while the meal
     is ticked and nothing else is logged under it. Before 2.42.0 the key was
     written inline in nine places and nothing owned the line, so it could be
     copied, doubled or left behind after an untick. */
  var PLAN_FOOD_PREFIX = 'plan|';
  function planFoodKey(mealId) { return PLAN_FOOD_PREFIX + (mealId || ''); }
  function isPlanFood(f) { return !!(f && typeof f.key === 'string' && f.key.indexOf(PLAN_FOOD_PREFIX) === 0); }
  // The day's log without that meal's plan line. Returns the same log.
  function dropPlanFood(foodLog, ymd, mealId) {
    var log = foodLog && typeof foodLog === 'object' ? foodLog : {};
    var list = log[ymd];
    if (!mealId || !Array.isArray(list)) return log;
    var key = planFoodKey(mealId);
    var next = list.filter(function (f) { return !f || f.key !== key; });
    if (next.length === list.length) return log;
    if (next.length) log[ymd] = next; else delete log[ymd];
    return log;
  }
  // What the person logged under a meal themselves: everything but the plan line.
  function realMealFoods(foodLog, ymd, mealId) {
    return mealFoods(foodLog, ymd, mealId).filter(function (f) { return f && !isPlanFood(f); });
  }
  function mealPlanState(foods, mealId, done, countPlans) {
    var key = planFoodKey(mealId);
    var list = Array.isArray(foods) ? foods.filter(function (f) { return f && typeof f === 'object'; }) : [];
    var beside = list.filter(function (f) { return f.key !== key; });
    // The tick is the one meaning of "dealt with" (2.42.0). A plan line left
    // behind by an untick marks nothing.
    var marked = !!done;
    // The switch is off: hide every plan and count none. The mark itself stays.
    if (countPlans === false) return { show: false, count: false, marked: marked };
    // The tick decides (Chris, 2026-12-11). A meal ticked as planned keeps
    // its plan line, and food logged after that counts on top of it. Food
    // logged with no plan line stands in place of the plan.
    var count = marked && (list.length > beside.length || beside.length === 0);
    return { show: beside.length === 0 || count, count: count, marked: marked };
  }
  // Default is on. Only an explicit false turns planned meals off.
  function plansOn(prefs) {
    return !prefs || prefs.plannedMeals !== false;
  }
  // The small "of N" under a day number. Those numbers are the planned
  // meals added up. The phone has no separate calorie or macro target for
  // the day, so with the switch off there is no goal line to show.
  function dayGoal(totals, countPlans) {
    if (countPlans === false || !totals) return null;
    var goal = {
      calories: Math.round(Number(totals.calories) || 0),
      protein: Math.round(Number(totals.protein) || 0),
      carbs: Math.round(Number(totals.carbs) || 0),
      fat: Math.round(Number(totals.fat) || 0)
    };
    if (!(goal.calories || goal.protein || goal.carbs || goal.fat)) return null;
    return goal;
  }
  // The numbers for one meal row: logged foods, or the plan when that is
  // what was eaten, or zeros when the meal is still open.
  function mealEatenTotals(foods, mealId, done, planNumbers, countPlans) {
    var plan = mealPlanState(foods, mealId, done, countPlans);
    var key = planFoodKey(mealId);
    var list = Array.isArray(foods) ? foods : [];
    var real = list.filter(function (f) { return f && f.key !== key; });
    if (!plan.count) return sumFoodMacros(real);
    var line = list.filter(function (f) { return f && f.key === key; });
    var p = planNumbers || {};
    return sumFoodMacros(real.concat(line.length ? line.slice(0, 1) : [{
      calories: Number(p.calories) || 0, protein: Number(p.protein) || 0,
      carbs: Number(p.carbs) || 0, fat: Number(p.fat) || 0
    }]));
  }

  /* ── The food log (2.30.0) ───────────────────────────────────────────────
     Chris, 2026-12-04: "We need to be able to log the actual food items they
     eat with the macros or it's not relevant."

     A FOOD is what the search or the client gives:
       { key, name, brand, src: 'usda' | 'own',
         per100: { calories, protein, carbs, fat } | null,   per 100 g
         serving: { grams, label } | null,                   the label's serving
         own: { calories, protein, carbs, fat } | null }     per serving, typed in
     A food has per100, or own, or both never: per100 for a found food, own
     for one the client typed from a label.

     An ENTRY is one food eaten on one day, with its numbers worked out:
       { id, meal, key, name, brand, qty, unit, amount, calories, protein,
         carbs, fat, at }
     `meal` is the planned meal's item id it was eaten in place of, or '' for
     a snack or extra. The phone keeps entries as { '<date>': [entry, ...] }. */
  var FOOD_UNITS = ['g', 'oz', 'serving'];
  var GRAMS_PER_OZ = 28.3495;
  var MAX_FOOD_NAME = 120, MAX_FOOD_GRAMS = 5000, MAX_FOOD_SERVINGS = 50, FOOD_LOG_DAYS = 35, FOOD_RECENTS = 40;

  function macroSet(m, maxCal) {
    if (!m || typeof m !== 'object') return null;
    var n = function (v, max) { v = Number(v); return isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : null; };
    var out = { calories: n(m.calories, maxCal), protein: n(m.protein, 1000), carbs: n(m.carbs, 1000), fat: n(m.fat, 1000) };
    return out.calories === null || out.protein === null || out.carbs === null || out.fat === null ? null : out;
  }
  // A food rebuilt field by field, or null when it is not one.
  /* More nutrients (2.31.0; Chris, 2026-12-06, after comparing MyFitnessPal).
     A food may carry any of these beside its four main numbers: per 100 g
     for a food with per100, per serving for one entered by hand. They are
     optional, so a day's total covers only the foods that list them, and
     the app says how many did. */
  var MORE_NUTRIENTS = [
    { key: 'fiber', label: 'Fiber', unit: 'g' },
    { key: 'sugar', label: 'Sugar', unit: 'g' },
    { key: 'satFat', label: 'Saturated fat', unit: 'g' },
    { key: 'sodium', label: 'Sodium', unit: 'mg' },
    { key: 'potassium', label: 'Potassium', unit: 'mg' },
    { key: 'calcium', label: 'Calcium', unit: 'mg' },
    { key: 'iron', label: 'Iron', unit: 'mg' },
    { key: 'cholesterol', label: 'Cholesterol', unit: 'mg' },
    { key: 'vitaminC', label: 'Vitamin C', unit: 'mg' },
    { key: 'vitaminD', label: 'Vitamin D', unit: 'mcg' }
  ];
  // The extra nutrients given, cleaned, or null when there are none.
  function moreSet(m) {
    if (!m || typeof m !== 'object') return null;
    var out = {}, any = false;
    MORE_NUTRIENTS.forEach(function (n) {
      var v = m[n.key];
      if (v === null || v === undefined || v === '') return;
      v = Number(v);
      if (isFinite(v) && v >= 0 && v <= 100000) { out[n.key] = Math.round(v * 10) / 10; any = true; }
    });
    return any ? out : null;
  }
  function scaleMore(more, k) {
    if (!more) return null;
    var out = {};
    Object.keys(more).forEach(function (key) { out[key] = Math.round(more[key] * k * 10) / 10; });
    return out;
  }
  /* A day's extra nutrients: { totals: { fiber: 12.5, ... }, withMore, foods }.
     `withMore` of the `foods` logged listed any; a nutrient no food listed is
     absent from totals, so it is never shown as 0. */
  function dayMore(foodLog, ymd, countPlans) {
    var list = dayFoods(foodLog, ymd), totals = {}, withMore = 0;
    if (countPlans === false) list = list.filter(function (f) { return !isPlanFood(f); });
    list.forEach(function (f) {
      var m = moreSet(f.more);
      if (!m) return;
      withMore++;
      Object.keys(m).forEach(function (key) { totals[key] = Math.round(((totals[key] || 0) + m[key]) * 10) / 10; });
    });
    return { totals: totals, withMore: withMore, foods: list.length };
  }
  function cleanFood(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var name = String(raw.name == null ? '' : raw.name).replace(/\s+/g, ' ').trim().slice(0, MAX_FOOD_NAME);
    if (!name) return null;
    var brand = String(raw.brand == null ? '' : raw.brand).replace(/\s+/g, ' ').trim().slice(0, 60);
    var per100 = macroSet(raw.per100, 900), own = per100 ? null : macroSet(raw.own, MAX_MEAL_CALORIES);
    if (!per100 && !own) return null;
    var serving = null;
    if (per100 && raw.serving && typeof raw.serving === 'object') {
      var g = Number(raw.serving.grams);
      if (isFinite(g) && g > 0 && g <= 2000) serving = { grams: Math.round(g * 10) / 10, label: String(raw.serving.label == null ? '' : raw.serving.label).trim().slice(0, 40) };
    }
    var src = per100 && (raw.src === 'usda' || raw.src === 'off') ? raw.src : 'own';
    var more = moreSet(raw.more);
    var key = typeof raw.key === 'string' && /^[a-z0-9|:._ -]{1,140}$/i.test(raw.key) ? raw.key
      : 'own|' + (name + '|' + brand).toLowerCase().replace(/[^a-z0-9|]+/g, '-');
    var food = { key: key, name: name, brand: brand, src: src, per100: per100, serving: serving, own: own };
    if (more) food.more = more;
    // USDA portion sizes (2.40.0). Optional. An older server omits them.
    if (per100) {
      var portions = cleanPortions(raw.portions);
      if (portions.length) food.portions = portions;
    }
    return food;
  }
  function cleanPortions(raw) {
    if (!Array.isArray(raw)) return [];
    var out = [];
    raw.forEach(function (p) {
      if (!p || typeof p !== 'object') return;
      var label = String(p.label == null ? '' : p.label).replace(/\s+/g, ' ').trim().slice(0, 40);
      var grams = Number(p.grams);
      if (!label || !isFinite(grams) || grams <= 0 || grams > 2000) return;
      out.push({ label: label, grams: Math.round(grams * 10) / 10 });
    });
    return out;
  }
  // The units a food can be logged in.
  function foodUnits(food) {
    if (!food) return [];
    if (food.own) return ['serving'];
    return food.serving ? ['serving', 'g', 'oz'] : ['g', 'oz'];
  }
  // Where the amount sheet starts. A serving (grams, and a label when the
  // food has one) starts at one of those. Anything else that is weighed
  // starts at 100 g, as it always has. A food the client typed is one serving.
  function foodDefaultAmount(food) {
    var serving = food && food.serving;
    if (serving && Number(serving.grams) > 0) return { unit: 'serving', qty: 1 };
    var unit = (foodUnits(food)[0]) || 'g';
    return { unit: unit, qty: unit === 'g' ? 100 : 1 };
  }
  // What an amount of a food comes to, or null when the amount is no good.
  // `more` is on the result only when the food lists extra nutrients.
  function withMore(m, more) { if (more) m.more = more; return m; }
  function foodMacros(food, qty, unit) {
    qty = Number(qty);
    if (!food || !isFinite(qty) || qty <= 0 || foodUnits(food).indexOf(unit) === -1) return null;
    var r1 = function (v) { return Math.round(v * 10) / 10; };
    if (food.own) {
      if (qty > MAX_FOOD_SERVINGS) return null;
      return withMore({ grams: null, calories: Math.round(food.own.calories * qty), protein: r1(food.own.protein * qty), carbs: r1(food.own.carbs * qty), fat: r1(food.own.fat * qty) }, scaleMore(food.more, qty));
    }
    if (unit === 'serving' && qty > MAX_FOOD_SERVINGS) return null;
    var grams = unit === 'g' ? qty : unit === 'oz' ? qty * GRAMS_PER_OZ : qty * food.serving.grams;
    if (grams > MAX_FOOD_GRAMS) return null;
    var k = grams / 100;
    return withMore({ grams: r1(grams), calories: Math.round(food.per100.calories * k), protein: r1(food.per100.protein * k), carbs: r1(food.per100.carbs * k), fat: r1(food.per100.fat * k) }, scaleMore(food.more, k));
  }
  // "150 g", "5 oz", "2 servings (1 slice each)". Every number carries its unit.
  function foodAmountText(food, qty, unit) {
    var q = String(Math.round(Number(qty) * 100) / 100);
    if (unit !== 'serving') return q + ' ' + unit;
    var label = food && food.serving && food.serving.label ? food.serving.label : '';
    return q + (Number(qty) === 1 ? ' serving' : ' servings') + (label ? ' (' + label + (Number(qty) === 1 ? '' : ' each') + ')' : '');
  }
  // "0.5" reads as a half. Anything else is the number.
  function portionQtyText(qty) {
    var n = Math.round(Number(qty) * 100) / 100;
    if (n === 0.5) return '\u00BD';
    return String(n);
  }
  // "1 medium", "1/2 cup" (the label already says the one), "2 medium", "2 × 1/2 cup".
  function portionAmountLabel(qty, label) {
    var named = /^\d/.test(label);
    if (Number(qty) === 1) return named ? label : '1 ' + label;
    return portionQtyText(qty) + (named ? ' \u00D7 ' : ' ') + label;
  }
  /* Chips for the amount sheet (2.40.0). A search result's `portions` come
     first, in order. Grams and ounces always follow a weighed food. With no
     portions, a label serving already on the food is the first chip (the old
     serving), then grams and ounces. A food with neither is grams and ounces
     only. A food typed from a label stays one serving, as it always has. */
  function foodPortionChoices(food) {
    var out = [];
    if (!food) return out;
    if (food.own && !food.per100) {
      out.push({ key: 'serving', label: 'serving', kind: 'own', step: 1, min: 0.5, qty: 1, least: 0.1, most: 50 });
      return out;
    }
    if (!food.per100) return out;
    if (food.portions && food.portions.length) {
      food.portions.forEach(function (p, i) {
        out.push({ key: 'p' + i, label: p.label, kind: 'portion', grams: p.grams, step: 1, min: 0.5, qty: 1, least: 0.1, most: 50 });
      });
    } else if (food.serving && Number(food.serving.grams) > 0) {
      var label = food.serving.label ? String(food.serving.label) : (food.serving.grams + ' g');
      out.push({ key: 'serving', label: label, kind: 'portion', grams: Number(food.serving.grams), step: 1, min: 0.5, qty: 1, least: 0.1, most: 50 });
    }
    out.push({ key: 'g', label: 'g', kind: 'g', grams: 1, step: 10, min: 10, qty: 100, least: 1, most: 5000 });
    out.push({ key: 'oz', label: 'oz', kind: 'oz', grams: GRAMS_PER_OZ, step: 1, min: 1, qty: 1, least: 0.1, most: 176 });
    return out;
  }
  /* A typed amount (2.43.0). The stepper moves in tens of grams from 10 and
     in whole ounces, so 5 g of creatine or 137 g of chicken could not be
     logged. `min` and `step` are still the stepper's; a typed amount may be
     anything from `least` to `most`. Returns the number, or null when what
     was typed is not an amount: blank, zero, words, too many decimals, or
     out of range. A comma is read as a decimal point. */
  function parsePortionQty(text, choice) {
    var t = String(text == null ? '' : text).trim().replace(',', '.');
    if (!choice || !/^(\d{1,4}(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
    var n = Number(t);
    if (!isFinite(n) || n <= 0) return null;
    var least = Number(choice.least) > 0 ? Number(choice.least) : Number(choice.min) || 0;
    var most = Number(choice.most) > 0 ? Number(choice.most) : Infinity;
    if (n + 1e-9 < least || n > most) return null;
    return n;
  }
  /* The stepper's next amount. It keeps to its own grid, so a typed 137 g
     goes to 140 or 130, and it never goes under the stepper's own floor. */
  function stepPortionQty(choice, qty, dir) {
    if (!choice) return null;
    var step = Number(choice.step) || 1, q = Number(qty) || 0;
    var next = dir > 0 ? (Math.floor(q / step + 1e-9) + 1) * step : (Math.ceil(q / step - 1e-9) - 1) * step;
    next = Math.round(next * 100) / 100;
    if (next < choice.min) next = q > choice.min ? choice.min : Math.min(q, choice.min);
    if (Number(choice.most) > 0 && next > choice.most) next = choice.most;
    return next;
  }
  /* The serving and count a logged entry was saved at (2.43.0), so changing
     it opens on its own amount. An entry keeps grams and the words it was
     logged with ("2 medium bananas"); the choice whose words match is the
     one it was logged as. Failing that, its own unit and amount. */
  function entryPortionPick(food, entry) {
    if (!food || !entry) return null;
    var choices = foodPortionChoices(food), qty = Number(entry.qty), i;
    if (!(qty > 0)) return null;
    if (entry.unit === 'g') {
      for (i = 0; i < choices.length; i++) {
        var c = choices[i];
        if (c.kind !== 'portion' || !(c.grams > 0)) continue;
        var n = Math.round(qty / c.grams * 100) / 100;
        if (n > 0 && portionAmountLabel(n, c.label) === entry.amount) return { key: c.key, qty: n };
      }
    }
    for (i = 0; i < choices.length; i++) {
      if (choices[i].key === entry.unit || (entry.unit === 'serving' && choices[i].kind === 'own')) return { key: choices[i].key, qty: qty };
    }
    return null;
  }
  // What one chip at one count comes to. Null when the amount is no good.
  // A portion is saved as its grams plus a label such as "1 medium".
  function foodPortionPreview(food, choiceKey, qty) {
    var choices = foodPortionChoices(food), choice = null, i;
    for (i = 0; i < choices.length; i++) if (choices[i].key === choiceKey) choice = choices[i];
    if (!choice) return null;
    qty = Number(qty);
    var least = Number(choice.least) > 0 ? Number(choice.least) : choice.min;
    if (!isFinite(qty) || qty + 1e-9 < least) return null;
    if (Number(choice.most) > 0 && qty > choice.most) return null;
    var macros = null, grams = null, unit, saveQty, amount, sizeLine = '';
    if (choice.kind === 'g') {
      macros = foodMacros(food, qty, 'g');
      if (!macros) return null;
      grams = macros.grams; unit = 'g'; saveQty = qty; amount = foodAmountText(food, qty, 'g');
      sizeLine = Math.round(grams) + ' g';
    } else if (choice.kind === 'oz') {
      macros = foodMacros(food, qty, 'oz');
      if (!macros) return null;
      grams = macros.grams; unit = 'oz'; saveQty = qty; amount = foodAmountText(food, qty, 'oz');
      sizeLine = portionQtyText(qty) + ' oz = ' + Math.round(grams) + ' g';
    } else if (choice.kind === 'own') {
      macros = foodMacros(food, qty, 'serving');
      if (!macros) return null;
      unit = 'serving'; saveQty = qty; amount = foodAmountText(food, qty, 'serving');
    } else {
      macros = foodMacros(food, qty * choice.grams, 'g');
      if (!macros) return null;
      grams = macros.grams; unit = 'g'; saveQty = macros.grams;
      amount = portionAmountLabel(qty, choice.label);
      sizeLine = amount + ' = ' + Math.round(grams) + ' g';
    }
    var whole = function (v) { return Math.round(Number(v) || 0); };
    return {
      choice: choice, qty: qty, grams: grams, unit: unit, saveQty: saveQty, amount: amount,
      calories: macros.calories, protein: macros.protein, carbs: macros.carbs, fat: macros.fat,
      sizeLine: sizeLine,
      macroLine: whole(macros.calories) + ' calories \u00B7 ' + whole(macros.protein) + ' g protein \u00B7 ' +
        whole(macros.carbs) + ' g carbs \u00B7 ' + whole(macros.fat) + ' g fat',
      more: macros.more || null
    };
  }
  // One entry for the log, or null. `opts`: { meal, id, at }.
  function foodEntry(food, qty, unit, opts) {
    food = cleanFood(food);
    var m = foodMacros(food, qty, unit);
    if (!m) return null;
    opts = opts || {};
    var amount = foodAmountText(food, qty, unit);
    if (opts.amount) {
      var custom = String(opts.amount).replace(/\s+/g, ' ').trim().slice(0, 80);
      if (custom) amount = custom;
    }
    var entry = { id: String(opts.id || newId()), meal: opts.meal ? String(opts.meal) : '', key: food.key, name: food.name, brand: food.brand,
      qty: Math.round(Number(qty) * 100) / 100, unit: unit, amount: amount,
      calories: m.calories, protein: m.protein, carbs: m.carbs, fat: m.fat, at: opts.at || null };
    if (m.more) entry.more = m.more;
    return entry;
  }
  function dayFoods(foodLog, ymd) {
    var list = foodLog && foodLog[ymd];
    return Array.isArray(list) ? list.filter(function (f) { return f && typeof f === 'object' && f.name; }) : [];
  }
  // The foods logged in place of one planned meal ('' for the extras).
  function mealFoods(foodLog, ymd, mealId) {
    return dayFoods(foodLog, ymd).filter(function (f) { return (f.meal || '') === (mealId || ''); });
  }
  // Both change the log in place, as markDone does, and drop days older
  // than FOOD_LOG_DAYS so the phone's storage stays small.
  function addFood(foodLog, ymd, entry) {
    if (!foodLog || !entry) return foodLog;
    (foodLog[ymd] = Array.isArray(foodLog[ymd]) ? foodLog[ymd] : []).push(entry);
    var keep = addDays(ymd, -FOOD_LOG_DAYS);
    Object.keys(foodLog).forEach(function (d) { if (d < keep) delete foodLog[d]; });
    return foodLog;
  }
  function removeFood(foodLog, ymd, id) {
    if (!foodLog || !Array.isArray(foodLog[ymd])) return foodLog;
    foodLog[ymd] = foodLog[ymd].filter(function (f) { return f && f.id !== id; });
    if (!foodLog[ymd].length) delete foodLog[ymd];
    return foodLog;
  }
  /* The foods a client has logged before, newest first, each with the amount
     it was last logged at: [{ food, qty, unit, last }]. A new list is
     returned; the newest FOOD_RECENTS are kept. */
  function rememberFood(recents, food, qty, unit, ymd, pick) {
    food = cleanFood(food);
    var list = (Array.isArray(recents) ? recents : []).filter(function (r) { return r && r.food && (!food || r.food.key !== food.key); });
    if (food && foodMacros(food, qty, unit)) {
      var row = { food: food, qty: Number(qty), unit: unit, last: ymd };
      // The chip last used (a USDA portion, grams, or ounces), when we know it.
      if (pick && typeof pick === 'object' && pick.key) {
        var pq = Number(pick.qty);
        if (isFinite(pq) && pq > 0) row.pick = { key: String(pick.key).slice(0, 16), qty: Math.round(pq * 100) / 100 };
      }
      list.unshift(row);
    }
    return list.slice(0, FOOD_RECENTS);
  }
  // "248 calories, 46 g protein, 0 g carbs, 5 g fat"
  function macroLine(m) {
    var n = function (v) { return Math.round(Number(v) || 0); };
    return n(m.calories) + ' calories, ' + n(m.protein) + ' g protein, ' + n(m.carbs) + ' g carbs, ' + n(m.fat) + ' g fat';
  }
  /* A swap picked for a day (2.28.0, meals stage 2). The phone keeps
     picks as { '<item id>|<date>': 1 or 2 }, the log's own key. A swap is
     written to match the meal's numbers (methods 7B), so a pick changes the
     food shown and never the calories or protein. */
  function mealPick(it, picks, ymd) {
    if (!isMeal(it) || !picks) return 0;
    var n = Number(picks[it.id + '|' + ymd]);
    return (n === 1 || n === 2) && mealSwaps(it)[n - 1] ? n : 0;
  }
  // What the client is eating for that meal that day: the plan's food, or
  // the swap they picked.
  function mealFood(it, picks, ymd, overrides) {
    if (!isMeal(it)) return '';
    var o = overrides && overrides[it.id + '|' + ymd];
    if (o && o.food != null && String(o.food).trim()) return String(o.food);
    var n = mealPick(it, picks, ymd);
    return n ? String(mealSwaps(it)[n - 1]) : String(((it && it.detail) || {}).food || '');
  }
  // The dish and the numbers for one meal on one day. An applied swap
  // (overrides['<id>|<date>']) wins for that day. Anything else is the plan,
  // or the swap they picked, and the numbers stay the plan's.
  function mealOnDay(it, picks, overrides, ymd) {
    if (!isMeal(it)) return null;
    var base = it.detail || {};
    var o = overrides && overrides[it.id + '|' + ymd];
    if (o && typeof o === 'object') {
      return {
        food: mealFood(it, picks, ymd, overrides),
        calories: mealNumber(o.calories, MAX_MEAL_CALORIES),
        protein: mealNumber(o.protein, MAX_MEAL_PROTEIN),
        carbs: mealNumber(o.carbs, MAX_MEAL_CARBS),
        fat: mealNumber(o.fat, MAX_MEAL_FAT),
        swapped: true
      };
    }
    return {
      food: mealFood(it, picks, ymd),
      calories: base.calories || 0, protein: base.protein || 0,
      carbs: base.carbs || 0, fat: base.fat || 0, swapped: false
    };
  }
  // Today's meals for the coach: which are eaten, and any swap picked.
  // With a food log, a meal says what was eaten in its place, each extra
  // food has a line, and the last line is the day's total so far.
  function mealDayLines(items, log, picks, ymd, foodLog, overrides, countPlans) {
    var foodText = function (f) { return f.name + (f.brand ? ' (' + f.brand + ')' : '') + ', ' + f.amount + ': ' + macroLine(f); };
    var planFood = isPlanFood;
    var meals = (items || []).filter(function (it) { return isMeal(it) && isAvailable(it, ymd); });
    var lines = meals.map(function (it) {
      var n = mealPick(it, picks, ymd), own = mealFoods(foodLog, ymd, it.id);
      var on = mealOnDay(it, picks, overrides, ymd);
      var head = (it.group ? it.group + ': ' : '') + it.name;
      var real = own.filter(function (f) { return !planFood(f); });
      // Switch off: a checked plan is not "eaten", and its line is not food.
      if (countPlans === false) {
        if (real.length) return head + ', logged: ' + real.map(foodText).join('; ');
        return head + ', nothing logged';
      }
      if (real.length) return head + ', ate something else. ' + real.map(foodText).join('; ');
      if (on && on.swapped) {
        return head + ', swapped to ' + on.food + ' (' + Math.round(on.calories) + ' calories, ' +
          Math.round(on.protein) + ' g protein)' + (isDone(log, it.id, ymd) ? ', eaten' : ', not yet');
      }
      return head + (n ? ', swap ' + n + ' picked (' + mealFood(it, picks, ymd) + ')' : '') +
        (isDone(log, it.id, ymd) ? ', eaten' : ', not yet');
    });
    var ids = {};
    meals.forEach(function (it) { ids[it.id] = true; });
    dayFoods(foodLog, ymd).filter(function (f) {
      if (ids[f.meal]) return false;
      if (countPlans === false && planFood(f)) return false;
      return true;
    }).forEach(function (f) { lines.push('Also logged: ' + foodText(f)); });
    // The coach is told the switch is off (2.42.0). Without this every meal
    // read as "not yet" and it chased meals the person never meant to tick.
    if (countPlans === false && meals.length) {
      lines.unshift('Planned meals are switched off on this phone. They log their own food and do not tick the planned meals, so a meal with nothing logged is not a missed meal.');
    }
    var t = mealTotals(items, log, ymd, foodLog, overrides, countPlans);
    if (t.logged) {
      var eaten = 'Eaten so far today: ' + macroLine({ calories: t.caloriesEaten, protein: t.proteinEaten, carbs: t.carbsEaten, fat: t.fatEaten });
      if (countPlans !== false && t.meals) {
        eaten += '. Planned for the day: ' + t.calories + ' calories, ' + t.protein + ' g protein' +
          (t.carbs || t.fat ? ', ' + t.carbs + ' g carbs, ' + t.fat + ' g fat' : '');
      }
      lines.push(eaten + '.');
    }
    return lines;
  }
  /* The week's meals, for shopping and prep (meals stage 3): each different
     meal once, with how many times it comes up in those dates. Two items
     with the same food (a work-day and a day-off copy) count as one. */
  function weekMeals(items, dates) {
    var out = [], at = {};
    (items || []).filter(isMeal).forEach(function (it) {
      var times = (dates || []).filter(function (d) { return isAvailable(it, d); }).length;
      if (!times) return;
      var key = String(it.detail.food || it.name).trim().toLowerCase();
      if (at[key] === undefined) {
        at[key] = out.length;
        out.push({ name: it.name, group: it.group || '', food: String(it.detail.food || ''), times: 0 });
      }
      out[at[key]].times += times;
    });
    return out;
  }
  /* The grocery list (2.29.0; Chris, 2026-12-04: "Yes, add ingredients").
     A meal's detail.ingredients is what one serving takes, written
     "3 whole eggs; 1/2 cup liquid egg whites; 1 cup dry rolled oats". The
     amount and unit are read off the front of each; the rest is the name.
     The same name in the same unit is added up across the week. Anything
     with no amount in front is listed as written, with how many times. */
  var GROCERY_UNITS = { oz: 'oz', ounce: 'oz', ounces: 'oz', lb: 'lb', lbs: 'lb', pound: 'lb', pounds: 'lb', g: 'g', gram: 'g', grams: 'g',
    cup: 'cup', cups: 'cup', tbsp: 'tbsp', tablespoon: 'tbsp', tablespoons: 'tbsp', tsp: 'tsp', teaspoon: 'tsp', teaspoons: 'tsp',
    scoop: 'scoop', scoops: 'scoop', slice: 'slice', slices: 'slice', can: 'can', cans: 'can' };
  var GROCERY_PLURAL = { cup: 'cups', scoop: 'scoops', slice: 'slices', can: 'cans' };

  // "1 1/2 cups cooked rice" -> { qty: 1.5, unit: 'cup', name: 'cooked rice' }
  function parseIngredient(text) {
    var t = String(text == null ? '' : text).trim().replace(/\.$/, '').trim();
    if (!t) return null;
    var m = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s+(.+)$/.exec(t);
    if (!m) return { qty: null, unit: '', name: t };
    var q = m[1], qty;
    if (q.indexOf('/') !== -1) {
      var parts = q.split(/\s+/), frac = parts[parts.length - 1].split('/');
      if (!Number(frac[1])) return { qty: null, unit: '', name: t };
      qty = (parts.length > 1 ? Number(parts[0]) : 0) + Number(frac[0]) / Number(frac[1]);
    } else qty = Number(q);
    var rest = m[2].trim(), first = rest.split(/\s+/)[0].toLowerCase();
    var unit = GROCERY_UNITS[first] || '';
    if (unit && rest.length > first.length) rest = rest.slice(first.length).trim();
    else unit = '';
    return { qty: qty, unit: unit, name: rest };
  }

  // 3.5 -> "3 1/2", 0.25 -> "1/4", 35 -> "35", 2.3 -> "2.3"
  function groceryAmount(qty) {
    var whole = Math.floor(qty + 1e-9), part = qty - whole;
    var fr = [[0.25, '1/4'], [1 / 3, '1/3'], [0.5, '1/2'], [2 / 3, '2/3'], [0.75, '3/4']].filter(function (f) { return Math.abs(part - f[0]) < 0.02; })[0];
    if (Math.abs(part) < 0.02) return String(whole);
    if (fr) return (whole ? whole + ' ' : '') + fr[1];
    return String(Math.round(qty * 10) / 10);
  }

  /* Everything the plan's meals take over those dates:
     [{ key, name, amount, times }]. `amount` is the summed amount with its
     unit ("35 oz", "3 1/2 cups", "21"), or '' for an ingredient written with
     no amount. Sorted by name. Meals with no ingredients add nothing. */
  function groceryList(items, dates) {
    var at = {}, out = [];
    (items || []).filter(isMeal).forEach(function (it) {
      var times = (dates || []).filter(function (d) { return isAvailable(it, d); }).length;
      if (!times) return;
      String(it.detail.ingredients || '').split(/[;\n]/).forEach(function (raw) {
        var p = parseIngredient(raw);
        if (!p) return;
        var key = (p.qty === null ? '?' : p.unit) + '|' + p.name.toLowerCase();
        if (at[key] === undefined) { at[key] = out.length; out.push({ key: key, name: p.name, unit: p.unit, qty: p.qty === null ? null : 0, times: 0 }); }
        var row = out[at[key]];
        row.times += times;
        if (p.qty !== null) row.qty += p.qty * times;
      });
    });
    return out.map(function (r) {
      var amount = '';
      if (r.qty !== null) {
        var unit = r.unit ? (r.qty > 1.001 && GROCERY_PLURAL[r.unit] ? GROCERY_PLURAL[r.unit] : r.unit) : '';
        amount = groceryAmount(r.qty) + (unit ? ' ' + unit : '');
      }
      return { key: r.key, name: r.name.charAt(0).toUpperCase() + r.name.slice(1), amount: amount, times: r.times };
    }).sort(function (a, b) { return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : a.name.toLowerCase() > b.name.toLowerCase() ? 1 : 0; });
  }
  function usesMetric(kind) { return kind === KINDS[0]; }   // exercise

  // What an item shows under its name, by kind. Keeps every app out of the
  // business of knowing which detail fields a kind carries.
  function detailLine(it) {
    var d = it.detail || {};
    if (usesMetric(it.kind)) return formatTarget(d);
    if (isMeal(it)) return mealLine(it);
    var first = detailFields(it.kind)[0];
    return (first && d[first.key]) ? String(d[first.key]) : '';
  }

  // The line a client reads under an item: how much, then when. Never the
  // item kind. "3 × 10 at 35 lb" / "5g, in the morning" / "Before bed".
  // A weekly amount, split into what goes in each time (Chris, 2026-12-01):
  // "200 mg a week", taken daily, reads "About 28.6 mg each day (200 mg a
  // week)"; "5 mg a week" on Monday and Thursday reads "2.5 mg each time, Mon
  // and Thu (5 mg a week)". The dose is the prescriber's and stays as
  // recorded: this only divides it by the item's own schedule. Anything not
  // written as "<amount> <unit> a week" is shown as it was written.
  var WEEKLY_DOSE = /^\s*(\d+(?:\.\d+)?)\s*(mg|mcg|ml|iu|units?)\s+(?:a|per)\s+week\b/i;
  var TIMES_WORDS = { 2: 'twice a week', 3: '3 times a week', 4: '4 times a week', 5: '5 times a week', 6: '6 times a week' };

  function doseEach(it) {
    var m = WEEKLY_DOSE.exec(String((it && it.detail && it.detail.dose) || ''));
    if (!m) return null;
    var n = it.freq === 'daily' ? 7 : it.freq === 'weekly' ? (it.days || []).length
      : it.freq === 'flexible' ? Number(it.timesPerWeek) || 0 : 0;
    var weekly = Number(m[1]);
    if (!(n >= 1) || !(weekly > 0)) return null;
    var each = weekly / n;
    var shown = Number(each.toFixed(each >= 10 ? 1 : 2));
    return { each: shown, exact: Math.abs(shown - each) < 1e-9, unit: m[2], weekly: weekly, times: n };
  }

  function doseLine(it) {
    var d = doseEach(it);
    if (!d || d.times === 1) return '';
    var amount = (d.exact ? '' : 'About ') + d.each + ' ' + d.unit;
    var week = ' (' + d.weekly + ' ' + d.unit + ' a week)';
    if (it.freq === 'daily') return amount + ' each day' + week;
    var when = it.freq === 'weekly'
      ? it.days.map(function (i) { return DAYS[i]; }).join(', ').replace(/, ([^,]*)$/, ' and $1')
      : (TIMES_WORDS[d.times] || d.times + ' times a week');
    return amount + ' each time, ' + when + week;
  }

  // `opts.batched`: the item is shown in the phone's Supplements section,
  // where the supplements are taken together (2.24.0). The section says when,
  // so a time of day is left off: magnesium there must not read "in the
  // evening" (Chris, 2026-12-01). "With a meal" and "when you need it" are
  // not times of day and stay.
  var KEPT_WHEN_BATCHED = ['with-meals', 'as-needed'];

  function itemSummary(it, opts) {
    var d = (it && it.detail) || {};
    var parts = [];
    var amount = usesMetric(it.kind) ? formatTarget(d, true) : (doseLine(it) || detailLine(it));
    if (amount) parts.push(amount);
    if (d.timing && !(opts && opts.batched && KEPT_WHEN_BATCHED.indexOf(d.timing) === -1)) parts.push(timingLabel(d.timing));
    var s = parts.join(', ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  // ── Ids ───────────────────────────────────────────────────────────────────
  // '|' is the log key separator, so it can never appear in an id.

  function newId() {
    return 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function isValidId(id) {
    return typeof id === 'string' && id.length > 0 && id.indexOf('|') === -1;
  }

  // ── Log keys ──────────────────────────────────────────────────────────────
  // Keyed on the absolute local date. Week/day numbers are derived for display
  // only: the old '{id}|w{week}d{day}' form was anchored to a startDate that
  // both migrateState and goal agreement reset, silently remapping every key.

  function logKey(itemId, ymd) {
    if (!isValidId(itemId)) throw new Error('Invalid item id for log key: ' + itemId);
    return itemId + '|' + ymd;
  }

  function parseLogKey(key) {
    var i = String(key).indexOf('|');
    if (i === -1) return null;
    return { id: key.slice(0, i), date: key.slice(i + 1) };
  }

  // ── Normalizers ───────────────────────────────────────────────────────────

  // Defaults for `core` when a payload or a Brofessor draft omits it.
  // Habits default to gating because the ones Chris assigns are the
  // non-negotiables: Zone 2, steps, water, protein, weigh-in. Exercises do not,
  // because a training day flattens into six or more separate taps and the last
  // accessory would break a streak. Supplements do not, because a missed
  // multivitamin is not a missed day.
  // An ancillary defaults non-core on purpose. Its timing belongs to the
  // prescriber, clients shift an injection day by a day fairly often, and a
  // streak broken by that would punish something the plan does not control.
  // Chris can set it core per client.
  var DEFAULT_CORE_BY_KIND = {
    exercise: false,
    supplement: false,
    habit: true,
    ancillary: false,
    meal: false
  };

  function normalizeItem(raw, opts) {
    opts = opts || {};
    var it = raw || {};
    var kind = KINDS.indexOf(it.kind) !== -1 ? it.kind : 'habit';
    var freq = FREQS.indexOf(it.freq) !== -1 ? it.freq : 'daily';
    var days = Array.isArray(it.days) ? it.days.filter(function (d) {
      return Number.isInteger(d) && d >= 0 && d <= 6;
    }) : [];

    // A weekly item with no chosen days has no day obligation, which is what
    // 'flexible' already means. Collapsing it here removes a second shape that
    // every scheduling and scoring rule would otherwise have to special-case.
    var timesPerWeek = Number(it.timesPerWeek) > 0 ? Math.floor(Number(it.timesPerWeek)) : 1;
    if (freq === 'weekly' && days.length === 0) {
      freq = 'flexible';
    }
    if (freq === 'daily' || freq === 'weekly') timesPerWeek = 0;

    var core = typeof it.core === 'boolean' ? it.core : !!DEFAULT_CORE_BY_KIND[kind];
    // Flexible and monthly items land on no particular day, so they cannot
    // gate one. Forced here so no caller has to remember it.
    if (freq === 'flexible' || freq === 'monthly') core = false;
    // An optional item (2.27.0; Chris, 2026-12-03: "an optional preworkout")
    // shows on its days and earns points when ticked, and owes nothing: it is
    // never scheduled, so it cannot gate a day, break a streak, lower the
    // day's percentage or count toward the perfect week.
    var optional = it.optional === true;
    if (optional) core = false;

    var detail = it.detail && typeof it.detail === 'object' ? it.detail : {};
    if (kind === 'exercise') {
      detail = {
        metric: METRICS.indexOf(detail.metric) !== -1 ? detail.metric : 'sets_reps',
        target: detail.target && typeof detail.target === 'object' ? detail.target : {}
      };
    } else if (kind === 'supplement') {
      detail = {
        dosage: detail.dosage == null ? '' : String(detail.dosage),
        timing: TIMINGS.indexOf(detail.timing) !== -1 ? detail.timing : 'morning'
      };
    } else if (kind === 'ancillary') {
      // Prescribed: GLP-1s, TRT, thyroid, blood pressure. The item's own freq,
      // days and dueBy hold when it is taken, so detail holds only the clinical
      // facts. Dose belongs to the prescriber and is recorded, never set here.
      detail = {
        dose: detail.dose == null ? '' : String(detail.dose),
        prescriber: detail.prescriber == null ? '' : String(detail.prescriber),
        followUp: detail.followUp == null ? '' : String(detail.followUp)
      };
    } else if (kind === 'meal') {
      var mealText = function (v) { return v == null ? '' : String(v).trim().slice(0, MAX_MEAL_TEXT); };
      detail = {
        food: mealText(detail.food),
        calories: mealNumber(detail.calories, MAX_MEAL_CALORIES),
        protein: mealNumber(detail.protein, MAX_MEAL_PROTEIN),
        carbs: mealNumber(detail.carbs, MAX_MEAL_CARBS),
        fat: mealNumber(detail.fat, MAX_MEAL_FAT),
        swap1: mealText(detail.swap1),
        swap2: mealText(detail.swap2),
        ingredients: mealText(detail.ingredients)
      };
    } else {
      detail = {};
    }

    var out = {
      id: isValidId(it.id) ? it.id : newId(),
      name: it.name == null ? '' : String(it.name),
      kind: kind,
      group: it.group == null ? '' : String(it.group),
      core: core,
      optional: optional,
      freq: freq,
      days: freq === 'weekly' ? days.slice().sort(function (a, b) { return a - b; }) : [],
      timesPerWeek: timesPerWeek,
      dueBy: minutesOfDay(it.dueBy) === null ? '' : String(it.dueBy).trim(),
      goalId: it.goalId == null ? '' : String(it.goalId),
      notes: it.notes == null ? '' : String(it.notes),
      trainerNotes: it.trainerNotes == null ? '' : String(it.trainerNotes),
      // An item never exists before the date it entered the plan. Without this
      // an added item makes every earlier day retroactively incomplete and the
      // streak evaluates to zero on the first backward step.
      addedAt: it.addedAt || opts.addedAt || todayLocal(),
      detail: detail,
      // Finding the time (goals brief 4i, 4k, 4l). `swap` is the item's place
      // in its block's order of habit changes (0: starts with the plan); the
      // client's pace turns it into a start date, set only on the phone
      // (scheduleSwaps). `steps` are a moving target's later times, each with
      // its own swap number and, once scheduled, its frozen start date `at`.
      swap: posInt(it.swap),
      block: posInt(it.block) || 1,
      replaces: it.replaces == null ? '' : String(it.replaces).trim().slice(0, MAX_REPLACES),
      steps: normalizeSteps(it.steps),
      // The exercise's video (a YouTube id from my boss's library, methods
      // section 4) and the words that change by week of the block, such as
      // Zone 2's minutes. Neither touches scoring.
      video: videoIdOf(it.video),
      byWeek: normalizeByWeek(it.byWeek)
    };
    // The schedules the item had before (2.45.0), only when it has any, so an
    // item never changed keeps the shape it always had.
    var was = normalizeWas(it.was);
    if (was.length) out.was = was;
    // The day the item left the plan, on an ended item only.
    if (YMD.test(String(it.endedAt || ''))) out.endedAt = it.endedAt;
    return out;
  }

  // ── Exercise videos ───────────────────────────────────────────────────────
  // Stored as the 11-character YouTube id, never a whole address, so nothing
  // but a YouTube video can ride in on a plan. A draft may give the id or any
  // of YouTube's link shapes.
  var VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  function videoIdOf(v) {
    var t = String(v == null ? '' : v).trim();
    if (VIDEO_ID.test(t)) return t;
    var m = /^https:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/)([A-Za-z0-9_-]{11})(?:[&?#\/][^\s]*)?$/.exec(t) ||
      /^https:\/\/youtu\.be\/([A-Za-z0-9_-]{11})(?:[?#][^\s]*)?$/.exec(t);
    return m ? m[1] : '';
  }
  function videoUrl(id) {
    return VIDEO_ID.test(String(id || '')) ? 'https://www.youtube.com/watch?v=' + id : '';
  }

  // The library in the methods file, as { 'exercise name in lower case': id }.
  // It reads the table rows "| Exercise | https://www.youtube.com/watch?v=… |".
  function videoLibraryFrom(text) {
    var lib = {};
    String(text || '').split('\n').forEach(function (line) {
      var cells = line.split('|').map(function (c) { return c.trim(); });
      if (cells.length < 4 || !cells[1]) return;
      // A link only: an 11-letter word in another table is not a video.
      var id = /^https:\/\//.test(cells[2]) ? videoIdOf(cells[2]) : '';
      if (id) lib[cells[1].toLowerCase()] = id;
    });
    return lib;
  }

  // Gives each item the library's video for its name, where it has none of
  // its own. The name must match a library entry exactly, whatever the
  // capitals, so "Leg press" is found and "Leg press, light" is left alone.
  function fillVideos(items, library) {
    var lib = library || {};
    return (items || []).map(function (it) {
      if (!it || it.video) return it;
      var id = lib[String(it.name || '').trim().toLowerCase()];
      return id && videoIdOf(id) ? Object.assign({}, it, { video: videoIdOf(id) }) : it;
    });
  }

  // ── Words that change by week ─────────────────────────────────────────────
  // [{ week, text }]: from that week of the item's block, the app shows the
  // text under the item's name ("25 minutes"). Weeks count from the block's
  // start whatever the client's pace, and nothing is judged or scored.
  var MAX_BYWEEK_TEXT = 60, MAX_BYWEEK = 12;
  function normalizeByWeek(list) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    return list.filter(function (w) {
      if (!w || typeof w !== 'object' || !posInt(w.week) || !String(w.text == null ? '' : w.text).trim()) return false;
      if (seen[posInt(w.week)]) return false;
      seen[posInt(w.week)] = true;
      return true;
    }).map(function (w) {
      return { week: posInt(w.week), text: String(w.text).trim().slice(0, MAX_BYWEEK_TEXT) };
    }).sort(function (a, b) { return a.week - b.week; }).slice(0, MAX_BYWEEK);
  }

  // The text in force on a date. Before the first listed week (or before the
  // block starts) it is the first entry, so the item never shows nothing.
  function weekTextOn(item, ymd, planStart) {
    var list = (item && item.byWeek) || [];
    if (!list.length) return '';
    var start = blockStartOf(planStart || item.addedAt || ymd, item.block);
    var week = Math.floor(daysBetween(start, ymd) / 7) + 1;
    var best = list[0];
    list.forEach(function (w) { if (w.week <= week) best = w; });
    return best.text;
  }

  var MAX_REPLACES = 300;

  function posInt(v) {
    var n = Number(v);
    return isFinite(n) && n >= 1 ? Math.floor(n) : 0;
  }

  function normalizeSteps(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (s) {
      return s && typeof s === 'object' && posInt(s.swap) && minutesOfDay(s.dueBy) !== null;
    }).map(function (s) {
      return {
        swap: posInt(s.swap),
        dueBy: String(s.dueBy).trim(),
        label: s.label == null ? '' : String(s.label),
        at: /^\d{4}-\d\d-\d\d$/.test(String(s.at || '')) ? s.at : ''
      };
    }).sort(function (a, b) { return a.swap - b.swap; });
  }

  function normalizeItems(list, opts) {
    if (!Array.isArray(list)) return [];
    var seen = {};
    return list.map(function (raw) {
      var it = normalizeItem(raw, opts);
      while (seen[it.id]) it.id = newId();   // ids must be unique within a plan
      seen[it.id] = true;
      return it;
    });
  }

  function normalizeGoals(goals) {
    if (!Array.isArray(goals)) return [];
    return goals.map(function (g) {
      if (typeof g === 'string') return { id: newId(), text: g, term: 'short', completed: false };
      var out = {
        id: isValidId(g && g.id) ? g.id : newId(),
        text: g && g.text != null ? String(g.text) : '',
        term: g && g.term === 'long' ? 'long' : 'short',
        completed: !!(g && g.completed)
      };
      // Goals with steps (goals brief 4a, 4k.4). A goal without a measure
      // keeps exactly the shape it always had.
      if (!g || typeof g !== 'object') return out;
      var key = goalKeyOf(g.key);
      if (key) out.key = key;
      if (g.why != null && String(g.why).trim()) out.why = String(g.why).trim();
      var m = normalizeMeasure(g.measure);
      if (m) {
        out.measure = m;
        out.block = posInt(g.block) || 1;
        out.months = normalizeGoalSteps(g.months, m.kind, 'n');
        out.weeks = normalizeGoalSteps(g.weeks, m.kind, m.kind === 'habit' ? 'swap' : 'n');
        // Earlier blocks' weekly steps, kept until they are judged: a new
        // block's draft can land before the last week of the old one ends
        // (CTO, step 1 review). A habit step carries the window it was placed
        // in, since the new block renumbers its swaps.
        if (Array.isArray(g.past)) {
          out.past = g.past.filter(function (p) { return p && posInt(p.block); }).map(function (p) {
            return {
              block: posInt(p.block),
              weeks: normalizeGoalSteps(p.weeks, m.kind, m.kind === 'habit' ? 'swap' : 'n').map(function (s, i) {
                var raw = (p.weeks || []).filter(function (x) { return x && posInt(x[m.kind === 'habit' ? 'swap' : 'n']); })
                  .sort(function (a, b) { var k = m.kind === 'habit' ? 'swap' : 'n'; return a[k] - b[k]; })[i] || {};
                if (m.kind === 'habit' && /^\d{4}-\d\d-\d\d$/.test(String(raw.from || '')) && isValidId(raw.item)) {
                  s.from = raw.from; s.item = raw.item;
                }
                return s;
              })
            };
          });
        }
      }
      if (typeof g.agreedAt === 'string' && g.agreedAt) out.agreedAt = g.agreedAt;
      return out;
    }).filter(function (g) { return g.text.trim() !== ''; });
  }

  // A goal's key is the short name the Brofessor gives it in a draft
  // ("weight", "sleep"). Items point at it, and imports match on it, so a
  // goal keeps its id and its step history from one block to the next.
  function goalKeyOf(k) {
    var s = String(k == null ? '' : k).trim().toLowerCase();
    return /^[a-z0-9][a-z0-9-]{0,23}$/.test(s) ? s : '';
  }

  var MEASURES = ['weight', 'waist', 'bodyfat', 'fit', 'habit', 'report'];
  var NUMERIC_MEASURES = ['weight', 'waist', 'bodyfat'];
  // How clothes fit, least to most progress.
  var FIT_SCALE = ['tighter', 'same', 'looser'];

  function numOrNull(v) {
    if (v === '' || v == null) return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  function normalizeMeasure(m) {
    if (!m || typeof m !== 'object' || MEASURES.indexOf(m.kind) === -1) return null;
    var out = { kind: m.kind, by: /^\d{4}-\d\d-\d\d$/.test(String(m.by || '')) ? m.by : '' };
    if (NUMERIC_MEASURES.indexOf(m.kind) !== -1) {
      out.start = numOrNull(m.start);
      out.target = numOrNull(m.target);
      if (m.rateReason != null && String(m.rateReason).trim()) out.rateReason = String(m.rateReason).trim();
    } else if (m.kind === 'fit') {
      out.item = m.item == null ? '' : String(m.item).trim();
      out.target = FIT_SCALE.indexOf(m.target) !== -1 ? m.target : 'looser';
    } else {
      out.target = m.target == null ? '' : String(m.target);
    }
    return out;
  }

  // A goal's steps: months are numbered from the plan's start; weeks from the
  // block's start, or, for a habit goal, by the swap they belong to (4k.2).
  function normalizeGoalSteps(list, kind, by) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (s) { return s && typeof s === 'object' && posInt(s[by]); }).map(function (s) {
      var out = {};
      out[by] = posInt(s[by]);
      out.target = NUMERIC_MEASURES.indexOf(kind) !== -1 ? numOrNull(s.target)
        : kind === 'habit' ? (posInt(s.target) || null)
        : kind === 'fit' ? (FIT_SCALE.indexOf(s.target) !== -1 ? s.target : null)
        : (s.target == null ? '' : String(s.target));
      out.text = s.text == null ? '' : String(s.text);
      return out;
    }).sort(function (a, b) { return a[by] - b[by]; });
  }

  // The id or key an item's goalId may name.
  function goalLink(g) { return (g && (g.key || g.id)) || ''; }

  // A plan update's goals, matched to the ones the client already has: by
  // key first, then by the words for a goal without one. A matched goal keeps
  // its id, whether it is completed, and when it was agreed; its steps and
  // measure come from the update. `changed` names the goals whose card must
  // be agreed again (goals brief 4f).
  function mergeGoals(existing, incoming, prevItems) {
    var byKey = {}, byText = {};
    (existing || []).forEach(function (g) {
      if (g.key) byKey[g.key] = g;
      byText[matchKey(g.text)] = g;
    });
    var used = {}, added = [], changed = [];
    var goals = normalizeGoals(incoming || []).map(function (g) {
      var prev = (g.key && byKey[g.key]) || (!g.key && byText[matchKey(g.text)]) || null;
      if (!prev || used[prev.id]) { added.push(g.text); return g; }
      used[prev.id] = true;
      var out = Object.assign({}, g, { id: prev.id, completed: !!prev.completed });
      if (prev.agreedAt) out.agreedAt = prev.agreedAt;
      // A new block: the old block's weekly steps move to `past`, to be judged
      // when their weeks end. Only the last two blocks are kept; anything
      // older has long since been judged.
      if (g.measure && prev.measure && (g.block || 1) !== (prev.block || 1)) {
        var moved = { block: prev.block || 1, weeks: (prev.weeks || []).map(function (s) {
          var c = Object.assign({}, s);
          if (prev.measure.kind === 'habit') {
            var w = habitWindow(prevItems || [], prev, s.swap, prev.block || 1);
            if (w) { c.from = w.from; c.item = w.item.id; }
          }
          return c;
        }) };
        out.past = (prev.past || []).concat([moved]).filter(function (p) { return p.block >= (g.block || 1) - 2; });
        out = normalizeGoals([out])[0];
      } else if (prev.past) {
        out.past = prev.past;
      }
      var shape = function (x) { return JSON.stringify([x.text, x.why || '', x.measure || null, x.months || [], x.weeks || [], x.block || 1]); };
      if (shape(out) !== shape(prev)) { changed.push(out.id); delete out.agreedAt; }
      if (out.completed !== !!prev.completed) out.completed = !!prev.completed;
      return out;
    });
    var removed = (existing || []).filter(function (g) { return !used[g.id]; }).map(function (g) { return g.text; });
    return { goals: goals, added: added, changed: changed, removed: removed };
  }

  // ── Scheduling ────────────────────────────────────────────────────────────

  // ── The schedule an item had (2.45.0) ─────────────────────────────────────
  /* A day that is over is judged by the plan it had (Chris, 2026-12-09: a new
     plan moved his training week by a day, and Monday and Tuesday, both done,
     turned to missed and ended a streak). An item kept across a plan update
     keeps its id, so its ticks survive; what it owed did not. `was` holds the
     schedules the item had before: each entry is the days, frequency, streak
     flag and optional flag in force on every day before `until`. Written on
     the phone when an update lands (keepSchedule), read by everything that
     asks what a day owed (scheduleOn). A plan link never carries it. */
  var YMD = /^\d{4}-\d\d-\d\d$/;

  function scheduleOf(item) {
    return {
      freq: item.freq,
      days: item.freq === 'weekly' ? (item.days || []).slice() : [],
      core: item.core === true,
      optional: item.optional === true
    };
  }

  function normalizeWas(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (p) {
      return p && YMD.test(String(p.until || '')) && FREQS.indexOf(p.freq) !== -1;
    }).map(function (p) {
      var days = p.freq === 'weekly' && Array.isArray(p.days) ? p.days.filter(function (d) {
        return Number.isInteger(d) && d >= 0 && d <= 6;
      }).sort(function (a, b) { return a - b; }) : [];
      return { until: p.until, freq: p.freq, days: days, core: p.core === true, optional: p.optional === true };
    }).sort(function (a, b) { return a.until < b.until ? -1 : a.until > b.until ? 1 : 0; });
  }

  // The schedule in force on a date: the earliest past one that had not ended
  // by then, or the item as it is now.
  function scheduleOn(item, ymd) {
    var was = item.was;
    if (was && was.length) {
      for (var i = 0; i < was.length; i++) if (ymd < was[i].until) return was[i];
    }
    return item;
  }

  function sameSchedule(a, b) {
    var x = scheduleOf(a), y = scheduleOf(b);
    return x.freq === y.freq && x.core === y.core && x.optional === y.optional &&
      JSON.stringify(x.days) === JSON.stringify(y.days);
  }

  /* `next` replaces `prev` (the same item, by id) today. Returns `next`
     carrying the schedules `prev` had. Days before today keep what they owed;
     today and later follow the new plan. A second update on the same day
     leaves the first one's record alone, so the days before today still read
     the schedule they really had. */
  function keepSchedule(prev, next, today) {
    today = today || todayLocal();
    var was = normalizeWas(prev && prev.was);
    if (prev && !sameSchedule(prev, next) && !was.some(function (p) { return p.until === today; })) {
      var s = scheduleOf(prev);
      s.until = today;
      was.push(s);
    }
    // A record that ends before the item began says nothing.
    was = was.filter(function (p) { return p.until > next.addedAt; });
    var out = Object.assign({}, next);
    if (was.length) out.was = was; else delete out.was;
    return out;
  }

  /* An item that leaves the plan is kept as ended (2.45.0; Chris,
     2026-12-09: a removed item must not stop earning points for the days it
     was on the plan). `endedAt` is the first day it no longer exists. Ended
     items live beside the plan on the phone, never in it, so nothing that
     reads today's plan can show one. Scoring a past day reads both lists. */
  function normalizePast(list) {
    if (!Array.isArray(list)) return [];
    return list.map(function (raw) { return normalizeItem(raw); }).filter(function (it) {
      return it.endedAt && it.endedAt > it.addedAt;
    });
  }

  // `prev` was the plan and `next` replaces it today. Returns the ended items:
  // the ones already kept, plus each item of `prev` that `next` dropped. An
  // item added and dropped on the same day never had a day, so it is not kept.
  function retire(prev, next, past, today) {
    today = today || todayLocal();
    var live = {};
    (next || []).forEach(function (it) { live[it.id] = true; });
    var out = normalizePast(past);
    (prev || []).forEach(function (it) {
      if (live[it.id] || it.addedAt >= today) return;
      out.push(normalizeItem(Object.assign({}, it, { endedAt: today })));
    });
    return out;
  }

  function existsOn(item, ymd) {
    if (item.endedAt && ymd >= item.endedAt) return false;   // left the plan that day
    return ymd >= item.addedAt;          // 'YYYY-MM-DD' sorts lexicographically
  }

  // True when the item carries a day obligation on this date. Flexible and
  // monthly items are tappable but never owe a specific day, so they are false.
  function onItsDay(item, ymd) {
    if (!existsOn(item, ymd)) return false;
    var s = scheduleOn(item, ymd);
    if (s.freq === 'daily') return true;
    if (s.freq === 'weekly') return s.days.indexOf(weekdayIndex(ymd)) !== -1;
    return false;
  }
  // An optional item is on the day's list and never owed (2.27.0).
  function isScheduled(item, ymd) {
    return !scheduleOn(item, ymd).optional && onItsDay(item, ymd);
  }

  // True when the item can be ticked on this date at all.
  function isAvailable(item, ymd) {
    if (!existsOn(item, ymd)) return false;
    var f = scheduleOn(item, ymd).freq;
    if (f === 'flexible' || f === 'monthly') return true;
    return onItsDay(item, ymd);
  }

  // Everything owed that day is ticked, and something was owed (2.27.0: the
  // complete day). Optional, flexible and monthly items do not count.
  function dayComplete(items, log, ymd) {
    var due = scheduledOn(items || [], ymd);
    return due.length > 0 && due.every(function (it) { var e = entryFor(log, it.id, ymd); return !!(e && e.done); });
  }

  /* How a week went, or is going (Chris, 2026-12-04: "a weekly progress on
     that tab", and a past week "should show you how you did"). Counts only
     the days up to today, so a week in progress is judged on what has come
     due. `days` is how many of those days had anything owed. */
  function weekProgress(items, log, dates, today) {
    var out = { scheduled: 0, done: 0, pct: 0, completeDays: 0, days: 0, points: 0 };
    (dates || []).forEach(function (d) {
      if (d > today) return;
      var due = scheduledOn(items || [], d);
      if (due.length) out.days++;
      out.scheduled += due.length;
      out.done += due.filter(function (it) { var e = entryFor(log, it.id, d); return !!(e && e.done); }).length;
      if (dayComplete(items, log, d)) out.completeDays++;
      out.points += dayResult(items || [], log, d).points;
    });
    out.pct = out.scheduled ? Math.round((out.done / out.scheduled) * 100) : 0;
    return out;
  }

  function scheduledOn(items, ymd) {
    return items.filter(function (it) { return isScheduled(it, ymd); });
  }

  function scheduledCoreOn(items, ymd) {
    return scheduledOn(items, ymd).filter(function (it) { return scheduleOn(it, ymd).core; });
  }

  // ── The order of the day ──────────────────────────────────────────────────
  // Chris, 2026-12-01: "The entire day should be laid out in the order that
  // you click things off." Until 2.24.0 the screen kept the plan's order, so
  // a day read Morning, Training, Daily, Legs Day, Evening. Now the day is
  // laid out here, from what each item is, so a plan already on a phone reads
  // correctly with nothing re-made:
  //   1. First thing: the wake-up and the weigh-in at the head of Morning;
  //   2. Supplements, in the order they are taken (all but one timed to the
  //      workout, which sits in the workout on a day that has one: the
  //      optional second pre-workout, later in the day), then
  //      Rx, everything prescribed (Chris, 2026-12-01: "in the morning before
  //      fasted cardio with the rest of the supplements so you get it done
  //      and don't forget"). A client who said at intake that they take
  //      their supplements at night gets Supplements just before Evening;
  //   3. Morning, the rest of it (Zone 2 and on), then the plan's other
  //      sections by time of day (Breakfast, Lunch, ...);
  //   4. the workout as ONE section named for the day: every section holding
  //      an exercise that day is folded in (the every-workout items could not
  //      sit in "Legs Day", since an item has one group). Exercises in plan
  //      order, then the workout's habits, a timed one (the post-workout
  //      shake) last;
  //   5. Evening;
  //   6. All day: what is ticked at the end, just above Send my day.
  // A section name this does not know keeps its name and sits after Evening.
  var FIRST_AT = 8, SUPPLEMENTS_AT = 10, RX_AT = 12, MORNING_AT = 14, WORKOUT_AT = 40, SUPPLEMENTS_NIGHT_AT = 59,
    UNKNOWN_AT = 65, ALL_DAY_AT = 90;
  var SECTION_ORDER = {
    'morning': MORNING_AT, 'wake up': FIRST_AT, 'breakfast': 20, 'lunch': 30, 'midday': 30, 'afternoon': 35,
    'dinner': 50, 'evening': 60, 'night': 62, 'bed': 62, 'bedtime': 62,
    // Straight after the workout and before dinner (Chris, 2026-12-03: the
    // post-workout shake sits outside the workout).
    'after the workout': 42, 'after training': 42, 'post-workout': 42,
    // The meal before training, and a snack: after lunch, before the workout.
    'pre-workout meal': 36, 'before the workout': 36, 'snack': 35
  };
  var ALL_DAY_NAMES = ['daily', 'all day', 'nutrition', 'anytime', 'every day'];
  var SECTION_WORDS = { first: 'First thing', supplements: 'Supplements', rx: 'Rx', allDay: 'All day', workout: 'Workout' };
  // Done before anything is swallowed, so they stay above Supplements.
  var FIRST_THING = /^(wake[\s-]?up|weigh[\s-]?in)\b/i;

  var WORKOUT_TIMINGS = ['pre-workout', 'intra-workout', 'post-workout'];

  // Core work done between the exercises of a workout (2.25.1; Chris,
  // 2026-12-03: "list the core work in between each exercise", "a tick
  // each"). The plan writes each as its own item named "Core: <movement>" in
  // the day's workout section, and the day shows them between the lifts.
  function isCoreWork(it) {
    return !!it && it.kind !== 'exercise' && it.kind !== 'supplement' && /^core:\s*\S/i.test(String(it.name || ''));
  }

  // The lifts with the core work between them. The core items fill the last
  // gaps, one each, in plan order: three of them on a day of a warm-up and
  // four lifts sit between the lifts, and the gap after the warm-up is left.
  // More core items than gaps: the rest follow the last lift.
  function weaveCore(lifts, cores) {
    if (!cores.length || lifts.length < 2) return lifts.concat(cores);
    var gaps = lifts.length - 1, first = Math.max(0, gaps - cores.length), out = [], k = 0;
    lifts.forEach(function (it, i) {
      out.push(it);
      if (i < gaps && i >= first && k < cores.length) out.push(cores[k++]);
    });
    return out.concat(cores.slice(k));
  }

  // The order supplements are taken in across a day.
  var TAKEN_ORDER = ['morning', 'with-meals', 'pre-workout', 'intra-workout', 'post-workout', 'evening', 'before-bed', 'as-needed'];

  function stableSort(list, cmp) {
    return list.map(function (v, i) { return { v: v, i: i }; })
      .sort(function (a, b) { return cmp(a.v, b.v) || a.i - b.i; })
      .map(function (x) { return x.v; });
  }

  function daysAWeek(it) {
    return it.freq === 'daily' ? 7 : it.freq === 'weekly' ? it.days.length : 8;
  }

  // [{ name, kind, items }] for the items a client can tick on a date.
  // kind: 'plan' | 'first' | 'workout' | 'supplements' | 'rx' | 'allDay'.
  // opts.supplements: 'night' when the client takes them at night (the
  // intake's supplementsWhen); anything else is the morning.
  function dayLayout(items, ymd, opts) {
    var supAt = opts && opts.supplements === 'night' ? SUPPLEMENTS_NIGHT_AT : SUPPLEMENTS_AT;
    var due = (items || []).filter(function (it) { return isAvailable(it, ymd); });
    var workoutGroups = {}, training = false;
    due.forEach(function (it) { if (it.kind === 'exercise') { workoutGroups[it.group] = true; training = true; } });

    var sections = [], byKey = {};
    function put(key, name, kind, at, it) {
      if (!byKey[key]) { byKey[key] = { name: name, kind: kind, at: at, items: [] }; sections.push(byKey[key]); }
      byKey[key].items.push(it);
    }
    due.forEach(function (it) {
      var g = String(it.group || '').trim(), low = g.toLowerCase();
      if (it.kind === 'supplement') {
        if (training && WORKOUT_TIMINGS.indexOf(it.detail.timing) !== -1) return put('#workout', SECTION_WORDS.workout, 'workout', WORKOUT_AT, it);
        return put('#sup', SECTION_WORDS.supplements, 'supplements', supAt, it);
      }
      if (it.kind === 'ancillary') return put('#rx', SECTION_WORDS.rx, 'rx', RX_AT, it);
      if (workoutGroups[it.group]) return put('#workout', SECTION_WORDS.workout, 'workout', WORKOUT_AT, it);
      if (ALL_DAY_NAMES.indexOf(low) !== -1) return put('#all', SECTION_WORDS.allDay, 'allDay', ALL_DAY_AT, it);
      put('g:' + low, g, 'plan', SECTION_ORDER[low] || UNKNOWN_AT, it);
    });

    // The head of Morning (wake up, weigh-in) becomes First thing, so the
    // supplements and Rx land between it and the fasted cardio.
    var am = byKey['g:morning'];
    if (am) {
      var head = 0;
      while (head < am.items.length && FIRST_THING.test(am.items[head].name)) head++;
      if (head) {
        sections.push({ name: SECTION_WORDS.first, kind: 'first', at: FIRST_AT, items: am.items.slice(0, head) });
        am.items = am.items.slice(head);
        if (!am.items.length) sections.splice(sections.indexOf(am), 1);
      }
    }

    var w = byKey['#workout'];
    if (w) {
      // Named for the day: the section of the exercise done on the fewest
      // days ("Legs Day", one day, over "Training", five).
      var lead = null;
      w.items.forEach(function (it) {
        if (it.kind === 'exercise' && it.group && (!lead || daysAWeek(it) < daysAWeek(lead))) lead = it;
      });
      if (lead) w.name = lead.group;
      var due2 = function (it) { return minutesOfDay(dueByOn(it, ymd)); };
      // Pre-workout leads, the lifts, then the workout's habits and anything
      // taken during it, a timed habit (the post-workout shake), then
      // anything taken after.
      var rank = function (it) {
        if (it.kind === 'supplement') return it.detail.timing === 'pre-workout' ? -1 : it.detail.timing === 'post-workout' ? 3 : 1;
        return it.kind === 'exercise' ? 0 : due2(it) === null ? 1 : 2;
      };
      var cores = w.items.filter(isCoreWork);
      w.items = stableSort(w.items.filter(function (it) { return !isCoreWork(it); }), function (a, b) {
        return rank(a) - rank(b) || (rank(a) === 2 ? due2(a) - due2(b) : 0);
      });
      if (cores.length) {
        var lifts = w.items.filter(function (it) { return it.kind === 'exercise'; });
        var at = w.items.indexOf(lifts[0]);
        var rest = w.items.filter(function (it) { return it.kind !== 'exercise'; });
        var woven = weaveCore(lifts, cores);
        // Whatever led the lifts (pre-workout) still leads; the rest follows.
        w.items = at > 0 ? rest.slice(0, at).concat(woven, rest.slice(at)) : woven.concat(rest);
      }
    }
    var s = byKey['#sup'];
    if (s) {
      s.items = stableSort(s.items, function (a, b) {
        return TAKEN_ORDER.indexOf(a.detail.timing) - TAKEN_ORDER.indexOf(b.detail.timing);
      });
    }
    return stableSort(sections, function (a, b) { return a.at - b.at; }).map(function (x) {
      return { name: x.name, kind: x.kind, items: x.items };
    });
  }

  // ── Completion ────────────────────────────────────────────────────────────

  function entryFor(log, itemId, ymd) {
    return log[logKey(itemId, ymd)] || null;
  }

  function isDone(log, itemId, ymd) {
    var e = entryFor(log, itemId, ymd);
    return !!(e && e.done);
  }

  // A tick only counts toward its own date when it happened on that date.
  // This is what stops back-filling from repairing a broken streak, without
  // needing any stored per-day state.
  function isSameDay(entry, ymd) {
    return !!(entry && entry.done && localDateOf(entry.completedAt) === ymd);
  }

  // The due time in force on a date. A moving target's later steps take over
  // on their own start dates, so a past day is always judged against the time
  // it had then and a point once earned is never taken back (goals brief 4k.3).
  function dueByOn(item, ymd) {
    var best = null;
    ((item && item.steps) || []).forEach(function (s) {
      if (!s.at || s.at > ymd) return;
      if (!best || s.at > best.at || (s.at === best.at && s.swap > best.swap)) best = s;
    });
    return best ? best.dueBy : ((item && item.dueBy) || '');
  }

  // A tick is on time up to 30 minutes after the due time (Chris, 2026-12-01:
  // awake at 5:00am, in the app at 5:02am, must not read Late). The app only
  // knows when the tick was made, not when the thing was done, so the client
  // can also say a late tick was done on time (claimOnTime): ticks are on
  // their honour already. Neither reaches a tick made on another day.
  var ON_TIME_GRACE = 30;

  function isOnTime(item, entry, ymd) {
    if (!isSameDay(entry, ymd)) return false;
    var due = minutesOfDay(dueByOn(item, ymd));
    if (due === null) return true;          // no dueBy means it can never be late
    if (entry.onTime === true) return true;
    var d = new Date(entry.completedAt);
    return (d.getHours() * 60 + d.getMinutes()) <= due + ON_TIME_GRACE;
  }

  // "I did it on time". Sits beside the entry's values, as asPlanned does.
  function claimOnTime(log, item, ymd) {
    var e = log[logKey(item.id, ymd)];
    if (!isSameDay(e, ymd)) return false;
    e.onTime = true;
    return true;
  }

  function markDone(log, item, ymd, done, values) {
    var key = logKey(item.id, ymd);
    if (!done) { delete log[key]; return log; }
    log[key] = {
      done: true,
      completedAt: new Date().toISOString(),
      values: values && typeof values === 'object' ? values : {}
    };
    return log;
  }

  // ── Day results ───────────────────────────────────────────────────────────

  // gate:
  //   'closed'  every scheduled core item was completed on the day itself
  //   'broken'  at least one scheduled core item was missed
  //   'neutral' no core items were scheduled; holds a streak without extending
  // The three ways a day can end. `neutral` is a day with no core item
  // scheduled: it holds the streak without adding to it.
  var GATES = { closed: 'closed', broken: 'broken', neutral: 'neutral' };

  function dayResult(items, log, ymd) {
    var core = scheduledCoreOn(items, ymd);
    var gate = GATES.neutral;
    if (core.length) {
      gate = core.every(function (it) {
        return isSameDay(entryFor(log, it.id, ymd), ymd);
      }) ? GATES.closed : GATES.broken;
    }

    var points = 0;
    var completed = 0;
    items.forEach(function (it) {
      if (!isAvailable(it, ymd)) return;
      var e = entryFor(log, it.id, ymd);
      if (!e || !e.done) return;
      completed++;
      points += POINTS.base;
      if (isOnTime(it, e, ymd)) points += POINTS.onTime;
    });

    var bonus = gate === 'closed' ? POINTS.perfectDay * core.length : 0;

    return {
      date: ymd,
      gate: gate,
      scheduled: scheduledOn(items, ymd).length,
      scheduledCore: core.length,
      completed: completed,
      points: points + bonus,
      perfectBonus: bonus
    };
  }

  function programStart(items) {
    if (!items.length) return null;
    return items.reduce(function (min, it) {
      return (min === null || it.addedAt < min) ? it.addedAt : min;
    }, null);
  }

  // ── Streak ────────────────────────────────────────────────────────────────

  // Walks backward from yesterday. Today is excluded because a day is not
  // judged until it ends; including it shows a client a zero every morning.
  function currentStreak(items, log, today) {
    today = today || todayLocal();
    var start = programStart(items);
    if (!start) return 0;

    var n = 0;
    var d = addDays(today, -1);
    while (d >= start) {
      var gate = dayResult(items, log, d).gate;
      if (gate === 'broken') break;
      if (gate === 'closed') n++;
      d = addDays(d, -1);
    }
    return n;
  }

  function bestStreak(items, log, today) {
    today = today || todayLocal();
    var start = programStart(items);
    if (!start) return 0;

    var best = 0, run = 0;
    datesBetween(start, addDays(today, -1)).forEach(function (d) {
      var gate = dayResult(items, log, d).gate;
      if (gate === 'broken') run = 0;
      else if (gate === 'closed') { run++; if (run > best) best = run; }
    });
    return best;
  }

  // ── Points and levels ─────────────────────────────────────────────────────

  function totalPoints(items, log, today) {
    today = today || todayLocal();
    var start = programStart(items);
    if (!start) return 0;
    return datesBetween(start, today).reduce(function (sum, d) {
      return sum + dayResult(items, log, d).points;
    }, 0);
  }

  // Base plus on-time for everything a full week owes. The perfect-day bonus
  // is deliberately excluded: it is a step function that collapses
  // nonlinearly at less than perfect adherence, and collapses harder on
  // bigger plans, which made the ladder steeper for clients with more items.
  function perfectWeek(items) {
    var perItem = POINTS.base + POINTS.onTime;
    return items.reduce(function (sum, it) {
      if (it.optional) return sum;         // owed nothing, so not in the perfect week
      if (it.endedAt) return sum;          // left the plan (2.45.0)
      if (it.freq === 'daily') return sum + 7 * perItem;
      if (it.freq === 'weekly') return sum + it.days.length * perItem;
      if (it.freq === 'flexible') return sum + it.timesPerWeek * perItem;
      return sum;                          // monthly contributes nothing
    }, 0);
  }

  function roundTo500(n) { return Math.round(n / 500) * 500; }

  // `fixed` holds the thresholds a client has already reached, which never
  // move again (goals brief 4l.5); the tiers above them rescale with the
  // ladder. A rescaled tier is never below the one beneath it.
  function levelThresholds(pw, fixed) {
    var prev = -1;
    return LEVELS.map(function (l) {
      var f = fixed && fixed[l.level];
      var pts = typeof f === 'number' ? f : roundTo500(l.multiple * pw);
      if (pts < prev) pts = prev;
      prev = pts;
      return { level: l.level, rank: l.rank, points: pts };
    });
  }

  // `pw` is the perfectWeek snapshotted at goal agreement, so a later plan
  // update cannot move the ladder under a client who has not lost a point.
  // With goals that have steps it is the ladder's week (ladderWeek).
  function levelFor(points, pw, earnedLevel, fixed) {
    var tiers = levelThresholds(pw, fixed);
    var reached = tiers[0];
    tiers.forEach(function (t) { if (points >= t.points) reached = t; });
    // Ratchet: a rank once earned is never lost.
    if (earnedLevel && earnedLevel > reached.level) {
      reached = tiers[earnedLevel - 1] || reached;
    }
    return reached;
  }

  /* The level-up for the two big first tasks (first-client path, step 5;
     Chris, 2026-09-24): Beast Mode on the home screen, and the intake sent.
     Each is a badge kept for good, and each is worth one perfect day's
     points, a seventh of the plan's perfect week, so it is the same share of
     the ladder on any plan. Earned before a plan exists; the points count
     once a plan does. `starts` is { intake: iso, reminders: iso, coach: iso }.

     2.23.0 (Chris, 2026-11-28): "Home screen" is gone. The iPhone app is
     always on the home screen, so that badge rewarded nothing. In its place
     are two things a client chooses to do: turning reminders on, and a first
     message to The Brofessor. Unlike the intake, both can be earned after
     the plan starts. An old `install` date left in a saved plan is ignored. */
  var STARTS = ['intake', 'reminders', 'coach'];

  /* Badges held on the phone before a plan belong to one client, like the
     held welcome: they count only for a plan or a waiting phone carrying the
     same client id, and only within the life of an intake link (CTO,
     2026-09-24). No id on either side means someone else's. */
  function heldStartsFit(held, clientId, today) {
    if (!held || typeof held !== 'object' || !held.clientId || !clientId || held.clientId !== clientId) return false;
    var at = STARTS.map(function (k) { return held[k]; }).filter(function (v) { return typeof v === 'string' && v; }).sort().pop();
    if (!at) return false;
    var age = daysSince(at, today);
    return age !== null && age >= 0 && age <= HELD_WELCOME_DAYS;
  }

  function startPoints(starts, pw) {
    if (!starts || typeof starts !== 'object' || !(pw > 0)) return 0;
    var each = Math.round(pw / 7 / 100) * 100;
    return STARTS.filter(function (k) { return typeof starts[k] === 'string' && starts[k]; }).length * each;
  }

  // `opts.stepLog` adds the points of steps already judged, each stored with
  // its value when it was written (4l.6). `opts.ladder` ({ week, fixed }) is
  // the ladder snapshotted at agreement and each recommit; without one the
  // ladder is the perfect week, as before goals had steps.
  function progress(items, log, opts) {
    opts = opts || {};
    var today = opts.today || todayLocal();
    var pw = opts.perfectWeek || perfectWeek(items);
    // A plan with nothing in it has no perfect week and no points to give.
    var pts = totalPoints(items, log, today) + startPoints(opts.starts, perfectWeek(items) ? pw : 0) +
      stepPoints(opts.stepLog);
    var ladder = opts.ladder && opts.ladder.week > 0 ? opts.ladder : null;
    var lw = ladder ? ladder.week : pw;
    return {
      points: pts,
      perfectWeek: pw,
      ladderWeek: lw,
      streak: currentStreak(items, log, today),
      bestStreak: bestStreak(items, log, today),
      level: levelFor(pts, lw, opts.earnedLevel, ladder && ladder.fixed)
    };
  }

  // ── Goals with steps and finding the time ─────────────────────────────────
  // (goals brief, draft 3, sections 4a, 4i, 4k and 4l)

  // How fast a client's habit changes arrive. The client picks it; the plan
  // sets the changes and their order.
  var PACES = ['slower', 'standard', 'faster'];
  var DEFAULT_PACE = 'standard';
  var BLOCK_DAYS = 28;              // a block is four weeks, and so is a month
  var WEIGHT_MARGIN = 0.3;          // lb: the scale moves this much with water (Chris)
  var STATUS_MAX_STEPS = 6;         // step results in one status (4l.4)

  function paceOf(p) { return PACES.indexOf(p) !== -1 ? p : DEFAULT_PACE; }

  // The week of its block a swap starts in, from its number and the pace.
  function startWeekFor(swap, pace) {
    var n = posInt(swap) || 1;
    var p = paceOf(pace);
    if (p === 'slower') return 1 + 2 * (n - 1);
    if (p === 'faster') return 1 + Math.floor((n - 1) / 2);
    return n;
  }

  function blockStartOf(planStart, block) {
    return addDays(planStart, BLOCK_DAYS * ((posInt(block) || 1) - 1));
  }

  // A swap's start date, never before today (4l.1): a late draft or a faster
  // pace can never reopen a day that has closed.
  function swapDate(swap, o) {
    var d = addDays(blockStartOf(o.planStart, o.block), 7 * (startWeekFor(swap, o.pace) - 1));
    return d > o.today ? d : o.today;
  }

  // Dates every swap item and every moving-target step. Anything already
  // started (a date on or before today, found in `o.prev` by id) keeps its
  // date for good, so a pace change moves only what is still to come (4l.1,
  // 4l.2). The phone is the only caller: a date on the wire is ignored (4l.9).
  function scheduleSwaps(items, o) {
    o = o || {};
    var today = o.today || todayLocal();
    var planStart = o.planStart || today;
    var pace = paceOf(o.pace);
    var prevById = {};
    (o.prev || []).forEach(function (p) { if (p && p.id) prevById[p.id] = p; });
    return (items || []).map(function (it) {
      var prev = prevById[it.id];
      var ctx = { planStart: planStart, block: it.block || 1, pace: pace, today: today };
      var out = Object.assign({}, it);
      if (it.swap) {
        out.addedAt = prev && prev.addedAt && prev.addedAt <= today ? prev.addedAt : swapDate(it.swap, ctx);
      } else if (prev && prev.addedAt > today) {
        // No longer a swap (renumbered into a started change, or made a plain
        // item): it starts today rather than staying hidden (CTO, step 1).
        out.addedAt = today;
      }
      if (it.steps && it.steps.length) {
        var prevSteps = {};
        ((prev && prev.steps) || []).forEach(function (s) { prevSteps[s.swap] = s; });
        out.steps = it.steps.map(function (s) {
          var ps = prevSteps[s.swap];
          var at = ps && ps.at && ps.at <= today ? ps.at : swapDate(s.swap, ctx);
          return Object.assign({}, s, { at: at });
        });
      }
      return out;
    });
  }

  // Points for a step, from the perfect week snapshotted at first agreement:
  // a weekly step is one perfect day, a monthly step one perfect week.
  function stepValue(kind, pw) {
    if (!(pw > 0)) return 0;
    return kind === 'm' ? Math.round(pw / 100) * 100 : Math.round(pw / 7 / 100) * 100;
  }

  function stepPoints(stepLog) {
    if (!stepLog || typeof stepLog !== 'object') return 0;
    return Object.keys(stepLog).reduce(function (sum, k) {
      var r = stepLog[k];
      return sum + (r && r.result === 'hit' && r.points > 0 ? r.points : 0);
    }, 0);
  }

  // The ladder's week: the whole block's perfect week plus what its goals'
  // steps could pay in a week, so a client with three goals needs more points
  // for each rank than one with one goal, and all climb at about the same
  // rate (Chris, 2026-09-25: harder ranks; 4k.6, 4l.10).
  function ladderWeek(items, goals, pw) {
    var steps = (goals || []).reduce(function (sum, g) {
      if (!g.measure) return sum;
      var w = (g.weeks && g.weeks.length) ? stepValue('w', pw) : 0;
      var m = (g.months && g.months.length) ? stepValue('m', pw) / 4 : 0;
      return sum + w + m;
    }, 0);
    return Math.round(perfectWeek(items || []) + steps);
  }

  // A new ladder at agreement or recommit. The thresholds of every rank the
  // client has already reached stay where they were (4l.5).
  function ladderSnapshot(week, prev, earnedLevel) {
    var fixed = {};
    if (prev && prev.week > 0) {
      var old = levelThresholds(prev.week, prev.fixed);
      old.forEach(function (t) { if (t.level <= (earnedLevel || 1)) fixed[t.level] = t.points; });
    }
    return { week: Math.round(week), fixed: fixed };
  }

  // What the rank bar shows: the rank, the next one, how far, as 0 to 100.
  function rankProgress(points, ladderWk, earnedLevel, fixed) {
    var tiers = levelThresholds(ladderWk, fixed);
    var level = levelFor(points, ladderWk, earnedLevel, fixed);
    var next = tiers.filter(function (t) { return t.level > level.level; })[0] || null;
    if (!next) return { level: level, next: null, toNext: 0, pct: 100 };
    var floor = level.points;
    var span = next.points - floor;
    var pct = span > 0 ? Math.round(((points - floor) / span) * 100) : 100;
    return { level: level, next: next, toNext: Math.max(0, next.points - points), pct: Math.max(0, Math.min(100, pct)) };
  }

  // ── Judging steps ─────────────────────────────────────────────────────────
  // The phone is the one place a step is judged (4k.5). Each result is
  // written once into state.stepLog with its points and never worked out
  // again. Keys (4l.8): goalId|block|w|n for a week, goalId|0|m|n for a
  // month (months run from the plan's start), goalId|block|s|swap for a
  // habit step, which the pace does not move.

  function stepKey(goalId, block, kind, n) { return goalId + '|' + block + '|' + kind + '|' + n; }

  function average(list) {
    if (!list.length) return null;
    var s = list.reduce(function (a, b) { return a + b; }, 0) / list.length;
    return Math.round(s * 100) / 100;
  }

  // The reading a step is judged on, or null when there is none.
  function readingFor(kind, from, to, st) {
    var days = datesBetween(from, to);
    if (kind === 'weight') {
      var wl = st.weightLog || {};
      return average(days.map(function (d) { return Number(wl[d]); }).filter(function (n) { return isFinite(n) && n > 0; }));
    }
    var ml = st.measureLog || {};
    var found = null;
    days.forEach(function (d) {
      var r = ml[d];
      if (r && r[kind] !== undefined && r[kind] !== null && r[kind] !== '') found = r[kind];
    });
    return found;
  }

  function goalRises(g) {
    var m = g.measure || {};
    if (typeof m.start === 'number' && typeof m.target === 'number') return m.target > m.start;
    return true;
  }

  function hitFor(kind, value, target, rises) {
    if (kind === 'fit') return FIT_SCALE.indexOf(value) >= FIT_SCALE.indexOf(target);
    var margin = kind === 'weight' ? WEIGHT_MARGIN : 0;
    return rises ? value >= target - margin : value <= target + margin;
  }

  // Every step that has ended and has no result yet, judged in date order.
  // Catches up after days the app was not opened (4k.9). `st` is the app's
  // state: items, log, goals, weightLog, measureLog, stepLog, stepAnswers,
  // perfectWeek and profile.startDate. Returns new records; writes nothing.
  function judgeSteps(st, today) {
    today = today || todayLocal();
    st = st || {};
    var planStart = st.profile && st.profile.startDate;
    if (!planStart || !st.goalsAgreedAt) return [];
    var done = st.stepLog || {};
    var answers = st.stepAnswers || {};
    var pw = st.perfectWeek || 0;
    var out = [];
    var add = function (key, rec) { if (!done[key]) out.push(Object.assign({ key: key, sent: false }, rec)); };

    (st.goals || []).forEach(function (g) {
      var m = g.measure;
      if (!m) return;
      // This block's weekly steps, and any earlier block's still to judge.
      var blocks = [{ block: g.block || 1, weeks: g.weeks || [], current: true }].concat(g.past || []);
      blocks.forEach(function (b) {
        var block = b.block;
        var bStart = blockStartOf(planStart, block);
        if (m.kind === 'habit') {
          (b.weeks || []).forEach(function (s) {
            // The current block finds its change by swap number; a past
            // block's step kept the window it was placed in.
            var found = b.current ? habitWindow(st.items || [], g, s.swap, block)
              : (s.from && s.item ? { from: s.from, item: itemById(st.items, s.item) || { id: s.item, past: true } } : null);
            if (!found) return;                      // its change has not been placed yet
            var end = addDays(found.from, 6);
            if (!(today > end)) return;
            var count = datesBetween(found.from, end).filter(function (d) {
              return (found.item.past || isAvailable(found.item, d)) && isDone(st.log || {}, found.item.id, d);
            }).length;
            var target = s.target || 1;
            var hit = count >= target;
            add(stepKey(g.id, block, 's', s.swap), { goal: g.id, kind: 's', n: s.swap, block: block, end: end,
              result: hit ? 'hit' : 'missed', value: count, target: target, points: hit ? stepValue('w', pw) : 0 });
          });
        } else {
          (b.weeks || []).forEach(function (s) {
            var from = addDays(bStart, 7 * (s.n - 1)), end = addDays(from, 6);
            var rec = judgeOne(g, m.kind, s, from, end, stepKey(g.id, block, 'w', s.n), today, st, answers);
            if (rec) add(rec.key, Object.assign(rec.body, { goal: g.id, kind: 'w', n: s.n, block: block, end: end,
              points: rec.body.result === 'hit' ? stepValue('w', pw) : 0 }));
          });
        }
      });
      (g.months || []).forEach(function (s) {
        var end = addDays(planStart, BLOCK_DAYS * s.n - 1);
        // A month's weight is the average of its last week; a measurement is
        // the latest in the month.
        var from = m.kind === 'weight' || m.kind === 'habit' ? addDays(end, -6) : addDays(end, -(BLOCK_DAYS - 1));
        var rec = m.kind === 'habit'
          ? judgeHabitMonth(g, s, from, end, stepKey(g.id, 0, 'm', s.n), today, st)
          : judgeOne(g, m.kind, s, from, end, stepKey(g.id, 0, 'm', s.n), today, st, answers);
        if (rec) add(rec.key, Object.assign(rec.body, { goal: g.id, kind: 'm', n: s.n, block: 0, end: end,
          points: rec.body.result === 'hit' ? stepValue('m', pw) : 0 }));
      });
    });
    return out.sort(function (a, b) { return a.end < b.end ? -1 : a.end > b.end ? 1 : 0; });
  }

  function itemById(items, id) {
    for (var i = 0; i < (items || []).length; i++) if (items[i].id === id) return items[i];
    return null;
  }

  // The item a habit step counts, and the week it runs: the change with that
  // swap number in the goal's block, or a moving target's step of that number.
  function habitWindow(items, g, swap, block) {
    var link = goalLink(g);
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.goalId !== link && it.goalId !== g.id) continue;
      if ((it.block || 1) !== block) continue;
      if (it.swap === swap) return { item: it, from: it.addedAt };
      for (var j = 0; j < (it.steps || []).length; j++) {
        var s = it.steps[j];
        if (s.swap === swap && s.at) return { item: it, from: s.at };
      }
    }
    return null;
  }

  // One outcome step. Weight with no weigh-ins is a miss; a tape, a scale or
  // a pair of jeans that was not checked that week is skipped, not missed
  // (Measure day is every 14 days). A "Did you hit it?" step waits one more
  // day for its answer.
  function judgeOne(g, kind, s, from, end, key, today, st, answers) {
    if (kind === 'report') {
      var a = answers[key];
      if (a !== true && a !== false) {
        if (!(today > addDays(end, 1))) return null;
        return { key: key, body: { result: 'missed', value: null, target: s.target } };
      }
      if (!(today > end) && a !== true) return null;
      return { key: key, body: { result: a ? 'hit' : 'missed', value: a, target: s.target } };
    }
    if (!(today > end)) return null;
    // A step with no usable target is closed as skipped, never left open.
    if (s.target === null || s.target === undefined || s.target === '') {
      return { key: key, body: { result: 'skipped', value: null, target: null } };
    }
    var value = readingFor(kind, from, end, st);
    if (value === null || value === undefined) {
      return { key: key, body: { result: kind === 'weight' ? 'missed' : 'skipped', value: null, target: s.target } };
    }
    return { key: key, body: { result: hitFor(kind, value, s.target, goalRises(g)) ? 'hit' : 'missed', value: value, target: s.target } };
  }

  // A habit goal's month, judged on its last week: the days on which every
  // one of the goal's items that was due got done.
  function judgeHabitMonth(g, s, from, end, key, today, st) {
    if (!(today > end) || !s.target) return null;
    var link = goalLink(g);
    var mine = (st.items || []).filter(function (it) { return it.goalId === link || it.goalId === g.id; });
    var count = datesBetween(from, end).filter(function (d) {
      var due = mine.filter(function (it) { return isScheduled(it, d); });
      return due.length > 0 && due.every(function (it) { return isDone(st.log || {}, it.id, d); });
    }).length;
    return { key: key, body: { result: count >= s.target ? 'hit' : 'missed', value: count, target: s.target } };
  }

  // The results still to reach the server, oldest first, at most six a status.
  function unsentSteps(stepLog) {
    var log = stepLog || {};
    return Object.keys(log).map(function (k) { return log[k]; })
      .filter(function (r) { return r && !r.sent; })
      .sort(function (a, b) { return a.end < b.end ? -1 : a.end > b.end ? 1 : 0; })
      .slice(0, STATUS_MAX_STEPS);
  }

  // ── Which build a phone runs, and what went wrong on it ───────────────────
  // (hardening items 40 to 42, 2026-12-06.) The status carries the core's
  // version, so the server knows which build each phone runs and can ask an
  // old one to update, and a count of the errors the app caught that day.

  // '2.32.0' as [2, 32, 0]; '2.32' and '2' read with zeros. Null for
  // anything else, so a stray string is never compared as a version.
  function versionParts(v) {
    var m = /^(\d{1,5})(?:\.(\d{1,5}))?(?:\.(\d{1,5}))?$/.exec(typeof v === 'string' ? v.trim() : '');
    return m ? [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)] : null;
  }
  // -1 when a is older than b, 1 when newer, 0 when the same, by number
  // ('2.9.0' is older than '2.10.0'). Null when either cannot be read.
  function compareVersions(a, b) {
    var x = versionParts(a), y = versionParts(b);
    if (!x || !y) return null;
    for (var i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  }
  // Whether a phone on `have` is behind `min`. False when either is missing
  // or unreadable: an app that says nothing is never told to update on a guess.
  function versionOlder(have, min) { return compareVersions(have, min) === -1; }

  // The native build number, as the iPhone app reports it: a short plain
  // token, or null.
  function cleanBuild(v) {
    var s = typeof v === 'number' && isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : '';
    return /^[A-Za-z0-9._-]{1,24}$/.test(s) ? s : null;
  }

  // One error, as it is kept and sent: the error's own message and where it
  // was thrown, 'message (file.js:123)', cut short. Only the file's name is
  // kept, never the address it came from. Nothing of the client's state.
  var ERROR_MAX = 160;
  var ERROR_COUNT_MAX = 9999;
  // An error's message can quote what it choked on, which may be the
  // client's own words ('Unexpected token 'h', "hello my secret words" is
  // not valid JSON'). So anything in quotes goes, and so does any run of 20
  // or more characters with no space, which is what a token or a code looks
  // like. What is left is the shape of the error, enough to find it. A long
  // name ('BeastCore.someLongFunctionName') is lost with the rest; the file
  // and line still say where.
  var ERROR_GONE = '...';
  var ERROR_QUOTED = '"' + ERROR_GONE + '"';
  function scrubErrorText(text) {
    var s = String(text === undefined || text === null ? '' : text).replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
    // Quoted in pairs: "x", `x`, curly quotes, and 'x' when the opening
    // quote does not sit inside a word (an apostrophe is left alone). Then a
    // quote that opens and never closes (the message was cut): to the end.
    var GONE = '\u0001';
    s = s.replace(/"[^"]*"|`[^`]*`|\u201c[^\u201d]*\u201d|\u2018[^\u2019]*\u2019/g, GONE);
    s = s.replace(/(^|[^A-Za-z0-9])'[^']*'/g, function (all, before) { return before + GONE; });
    s = s.replace(/["`\u201c\u2018].*$/, GONE);
    s = s.replace(/(^|[^A-Za-z0-9])'.*$/, function (all, before) { return before + GONE; });
    s = s.replace(/[^\s\u0001]{20,}/g, ERROR_GONE);
    s = s.replace(/\u0001/g, ERROR_QUOTED);
    return s.replace(/\s+/g, ' ').trim();
  }
  var ERROR_PLACE = /^[A-Za-z0-9._-]{1,40}(?::\d{1,7})?$/;
  // Joins a scrubbed message and its place, the place kept whole.
  function errorJoin(msg, where) {
    var tail = where ? ' (' + where + ')' : '';
    return (msg.slice(0, Math.max(0, ERROR_MAX - tail.length)).trim() + tail).slice(0, ERROR_MAX);
  }
  function errorLine(message, file, line) {
    var msg = scrubErrorText(message) || 'Error';
    var name = String(file || '').split(/[?#]/)[0].split('/').pop();
    if (!ERROR_PLACE.test(name)) name = '';
    var where = name ? name + (posInt(line) ? ':' + posInt(line) : '') : '';
    return errorJoin(msg, where);
  }
  // A line that came from somewhere else (the status a phone sent): scrubbed
  // the same way, so nothing but an error's shape reaches the coach's side
  // whatever the phone's version or whoever holds its token. A closing
  // '(file.js:123)' is kept as it is.
  function scrubErrorLine(text) {
    var s = String(text === undefined || text === null ? '' : text).replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
    var m = /^(.*?)\s*\(([^()\s]+)\)$/.exec(s);
    if (m && ERROR_PLACE.test(m[2])) return errorJoin(scrubErrorText(m[1]) || 'Error', m[2]);
    return errorJoin(scrubErrorText(s), '');
  }
  // The day's errors after one more: { date, count, last }. A new day starts
  // the count again.
  function noteError(errors, today, line) {
    var same = errors && errors.date === today && posInt(errors.count);
    return { date: today, count: Math.min(ERROR_COUNT_MAX, (same ? posInt(errors.count) : 0) + 1), last: String(line || '').slice(0, ERROR_MAX) };
  }
  // What the status says of them: { count, last } for today's, else null.
  function errorsOn(errors, today) {
    if (!errors || errors.date !== today || !posInt(errors.count)) return null;
    return { count: Math.min(ERROR_COUNT_MAX, posInt(errors.count)), last: String(errors.last || '').slice(0, ERROR_MAX) };
  }
  function cleanErrors(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.count !== 'number' || !isFinite(raw.count) || raw.count < 1) return null;
    return { count: Math.min(ERROR_COUNT_MAX, Math.floor(raw.count)),
      last: typeof raw.last === 'string' ? scrubErrorLine(raw.last.slice(0, ERROR_MAX * 4)) : '' };
  }

  // Whether a form field holds something other than what was drawn into it:
  // text typed, a box ticked, another choice picked, a file chosen. Both
  // apps ask before a redraw or a reload that would take it away. Reads only
  // what a browser keeps on the element (value beside defaultValue, and so
  // on), so anything shaped like one can be handed in.
  function fieldChanged(el) {
    if (!el) return false;
    var tag = String(el.tagName || '').toUpperCase();
    var type = String(el.type || '').toLowerCase();
    if (tag === 'SELECT') {
      var options = el.options;
      if (!options || !options.length) return false;
      if (el.multiple) {
        for (var i = 0; i < options.length; i++) if (!!options[i].selected !== !!options[i].defaultSelected) return true;
        return false;
      }
      // Drawn with no option marked, a list shows its first.
      var drawn = 0;
      for (var j = 0; j < options.length; j++) if (options[j].defaultSelected) { drawn = j; break; }
      return el.selectedIndex !== drawn;
    }
    if (type === 'checkbox' || type === 'radio') return !!el.checked !== !!el.defaultChecked;
    if (type === 'file') return !!(el.files && el.files.length);
    if (type === 'hidden' || type === 'button' || type === 'submit' || type === 'reset' || type === 'image') return false;
    return String(el.value === undefined || el.value === null ? '' : el.value) !==
      String(el.defaultValue === undefined || el.defaultValue === null ? '' : el.defaultValue);
  }

  // The chat kept on the phone: the newest messages only. The server keeps
  // a consented client's chats; the phone's copy is for reading back.
  var COACH_LOG_KEEP = 400;
  function trimCoachLog(log) {
    var list = Array.isArray(log) ? log : [];
    return list.length > COACH_LOG_KEEP ? list.slice(list.length - COACH_LOG_KEEP) : list;
  }

  // ── Daily status ──────────────────────────────────────────────────────────
  // What the phone sends the server about the day (routine change loop brief,
  // 3a): the numbers already on the client's screen, nothing else. Built here
  // so the app and the worker share one vocabulary; checked here so the
  // worker refuses anything that is not this shape.

  // Version 2 adds the steps block (goals brief 4k.5, 4l.4). A status without
  // it still goes as version 1, so a server that predates it reads it as ever.
  var STATUS_VERSION = 2;
  var STATUS_FIELDS = ['streak', 'bestStreak', 'points', 'dayPoints', 'level', 'scheduled', 'done', 'scheduledCore', 'doneCore', 'day'];

  function statusPayload(state, opts) {
    opts = opts || {};
    var items = (state && state.items) || [];
    var log = (state && state.log) || {};
    var today = opts.today || todayLocal();
    var p = progress(items, log, { today: today, perfectWeek: state && state.perfectWeek, earnedLevel: state && state.earnedLevel,
      starts: state && state.starts, stepLog: state && state.stepLog, ladder: state && state.ladder });
    var due = scheduledOn(items, today);
    var core = scheduledCoreOn(items, today);
    var doneOf = function (list, d) { return list.filter(function (it) { return isDone(log, it.id, d || today); }).length; };
    var y = addDays(today, -1);
    var yr = dayResult(items, log, y);
    var tr = dayResult(items, log, today);
    var start = programStart(items);
    var out = {
      v: 1,
      date: today,
      tz: opts.tz || '',
      scale: POINTS_SCALE,
      streak: p.streak,
      bestStreak: p.bestStreak,
      points: p.points,
      dayPoints: tr.points,
      rank: p.level.rank,
      level: p.level.level,
      scheduled: due.length,
      done: doneOf(due),
      scheduledCore: core.length,
      doneCore: doneOf(core),
      gate: tr.gate,
      yesterday: start && y >= start
        // Done out of what was scheduled, as today's `done` is. dayResult's
        // `completed` also counts a flexible item ticked that day, which put
        // done above scheduled on a full day, and the server refused every
        // status that carried it (2.25.1; Chris's roster stood still from
        // 2026-11-30).
        ? { date: y, gate: yr.gate, done: doneOf(scheduledOn(items, y), y), scheduled: yr.scheduled, points: yr.points }
        : null,
      startDate: start || null,
      day: start ? dayNumber(start, today) : null,
      pushId: opts.pushId || null,
      // Where the app is running: the home screen, or a browser tab. On
      // iPhone only the home-screen app keeps a plan and can be pushed to,
      // so Chris needs to see who has finished installing (loop brief 3e).
      standalone: opts.standalone === true ? true : opts.standalone === false ? false : null,
      // The native iPhone app (native app brief, 2026-09-25): the roster
      // shows it apart from the web app on the home screen.
      native: opts.native === true ? true : null,
      sharing: opts.sharing !== false,
      nudges: opts.nudges === true ? true : opts.nudges === false ? false : null,
      // Which build this phone runs (item 40): the core's version, and the
      // iPhone app's own build number when it is known.
      core: VERSION,
      build: cleanBuild(opts.build),
      // Errors the app caught today (item 41): a count and the last one's
      // message and place. Null on a day with none.
      errors: errorsOn(state && state.errors, today)
    };
    // Step results and the pace, only when the app asks for them: the server
    // stores them from build step 6, and a result is marked sent only after
    // the server has said yes (4l.4).
    if (opts.steps) {
      out.v = 2;
      out.steps = {
        pace: paceOf(state && state.pace),
        outcomes: unsentSteps(state && state.stepLog).map(function (r) {
          return { key: r.key, goal: r.goal, kind: r.kind, n: r.n, block: r.block, end: r.end,
            result: r.result, value: r.value === undefined ? null : r.value, target: r.target === undefined ? null : r.target, points: r.points || 0 };
        })
      };
    }
    return out;
  }

  var STEP_KINDS = ['w', 'm', 's'];
  var STEP_RESULTS = ['hit', 'missed', 'skipped'];

  // A steps block from the phone, checked field by field. Anything off the
  // shape refuses the whole status, as the rest of validateStatus does.
  // `by`: what its points are multiplied by (scaleOf), 1 when left out.
  function validateSteps(raw, by) {
    if (!raw || typeof raw !== 'object') return { error: 'Bad steps.' };
    if (PACES.indexOf(raw.pace) === -1) return { error: 'Bad pace.' };
    if (!Array.isArray(raw.outcomes) || raw.outcomes.length > STATUS_MAX_STEPS) return { error: 'Bad step outcomes.' };
    var small = function (v) {
      return v === null || typeof v === 'boolean' || (typeof v === 'number' && isFinite(v) && Math.abs(v) < 100000) ||
        (typeof v === 'string' && v.length <= 40);
    };
    var outcomes = [];
    for (var i = 0; i < raw.outcomes.length; i++) {
      var o = raw.outcomes[i];
      if (!o || typeof o !== 'object' || !isValidId(o.goal) || o.goal.length > 64) return { error: 'Bad step goal.' };
      if (STEP_KINDS.indexOf(o.kind) === -1 || STEP_RESULTS.indexOf(o.result) === -1) return { error: 'Bad step result.' };
      if (!posInt(o.n) || o.n !== posInt(o.n) || o.n > 999) return { error: 'Bad step number.' };
      if (typeof o.block !== 'number' || o.block !== Math.floor(o.block) || o.block < 0 || o.block > 99) return { error: 'Bad step block.' };
      if (!/^\d{4}-\d\d-\d\d$/.test(String(o.end || ''))) return { error: 'Bad step date.' };
      if (o.key !== stepKey(o.goal, o.block, o.kind, o.n)) return { error: 'Bad step key.' };
      if (!small(o.value) || !small(o.target)) return { error: 'Bad step value.' };
      if (typeof o.points !== 'number' || o.points < 0 || o.points !== Math.floor(o.points) || o.points > STATUS_MAX_POINTS) return { error: 'Bad step points.' };
      outcomes.push({ key: o.key, goal: o.goal, kind: o.kind, n: o.n, block: o.block, end: o.end,
        result: o.result, value: o.value, target: o.target, points: o.points * (by || 1) });
    }
    return { ok: true, steps: { pace: raw.pace, outcomes: outcomes } };
  }

  // The local calendar date now in a zone, or null if the zone is unknown.
  function todayIn(tz, now) {
    try {
      var parts = {};
      new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(now || new Date()).forEach(function (p) { parts[p.type] = p.value; });
      return parts.year + '-' + parts.month + '-' + parts.day;
    } catch (e) { return null; }
  }

  // Shape, vocabulary and bounds. Returns { ok, status } or { error }. A
  // plan link gets forwarded, so the token behind a status can leak: nothing
  // here trusts the phone. With opts.now the date must be today or a day
  // either side in the claimed zone, so a stray date cannot pin the roster.
  var STATUS_MAX_COUNT = 1000;      // items in a day
  var STATUS_MAX_POINTS = 100000000;
  var STATUS_MAX_DAYS = 3660;       // ten years of streak or program

  // A phone's date can stand before its plan's start date: a clock set back,
  // a flight west on day 1. Up to this many days the status is taken, as
  // day 1; further out it is refused.
  var STATUS_START_AHEAD_DAYS = 7;

  var RANKS_BEFORE = { 'Bro Bro': 'Big Bro' };
  function validateStatus(raw, opts) {
    opts = opts || {};
    if (!raw || typeof raw !== 'object') return { error: 'The status is missing.' };
    if (Number(raw.v) > STATUS_VERSION) return { error: 'That status needs a newer server.' };
    var ymd = /^\d{4}-\d\d-\d\d$/;
    var whole = function (v, max) { return typeof v === 'number' && isFinite(v) && v >= 0 && Math.floor(v) === v && v <= max; };
    var out = {};
    if (!ymd.test(String(raw.date || '')) || isNaN(localToDate(raw.date).getTime())) return { error: 'The status needs a date.' };
    out.date = raw.date;
    if (raw.tz !== undefined && raw.tz !== null && raw.tz !== '') {
      if (typeof raw.tz !== 'string' || raw.tz.length > 64 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(raw.tz) || !todayIn(raw.tz, opts.now)) return { error: 'Bad time zone.' };
      out.tz = raw.tz;
    } else out.tz = '';
    if (opts.now) {
      var today = todayIn(out.tz || 'UTC', opts.now);
      if (daysBetween(today, out.date) > 1 || daysBetween(out.date, today) > 1) return { error: 'That date is not today.' };
    }
    // The start date is read first: when it is a few days after the status
    // date, the day is 1 whatever was sent (an app before 2.32.0 sent 0 or a
    // negative number there, and was refused for it).
    out.startDate = ymd.test(String(raw.startDate || '')) && !isNaN(localToDate(raw.startDate).getTime()) ? raw.startDate : null;
    var span = out.startDate ? daysBetween(out.startDate, out.date) + 1 : null;
    if (span !== null && span < 1 - STATUS_START_AHEAD_DAYS) return { error: 'Bad startDate.' };
    var early = span !== null && span < 1;
    var limits = { streak: STATUS_MAX_DAYS, bestStreak: STATUS_MAX_DAYS, points: STATUS_MAX_POINTS, dayPoints: STATUS_MAX_POINTS,
      level: LEVELS.length, scheduled: STATUS_MAX_COUNT, done: STATUS_MAX_COUNT, scheduledCore: STATUS_MAX_COUNT, doneCore: STATUS_MAX_COUNT, day: STATUS_MAX_DAYS };
    for (var i = 0; i < STATUS_FIELDS.length; i++) {
      var k = STATUS_FIELDS[i], v = raw[k];
      if (k === 'day' && early) { out[k] = 1; continue; }
      if (v === null || v === undefined) { out[k] = null; continue; }
      if (!whole(v, limits[k])) return { error: 'Bad ' + k + '.' };
      out[k] = v;
    }
    // An app from before 2.54.0 sends no scale: its points are a tenth.
    var by = scaleOf(raw.scale);
    if (out.points !== null) out.points *= by;
    if (out.dayPoints !== null) out.dayPoints *= by;
    if (out.done !== null && out.scheduled !== null && out.done > out.scheduled) return { error: 'Bad done.' };
    if (out.doneCore !== null && out.scheduledCore !== null && out.doneCore > out.scheduledCore) return { error: 'Bad doneCore.' };
    if (out.startDate) {
      // A streak cannot be longer than the program. On a phone whose date
      // is before the start, the days already lived are not known: no more
      // than the days the date can be out by.
      var most = early ? STATUS_START_AHEAD_DAYS : span;
      if (out.streak !== null && out.streak > most) return { error: 'Bad streak.' };
      if (out.bestStreak !== null && out.bestStreak > most) return { error: 'Bad bestStreak.' };
    }
    if (raw.rank !== undefined && raw.rank !== null) {
      // The vocabulary is LEVELS; nothing else reaches the digest as a rank.
      // A rank's earlier name is read as today's, so an app that has not
      // updated yet is not refused (rank 3 was 'Bro Bro' until 2.22.0).
      var rankNow = Object.prototype.hasOwnProperty.call(RANKS_BEFORE, raw.rank) ? RANKS_BEFORE[raw.rank] : raw.rank;
      var known = LEVELS.some(function (l) { return l.rank === rankNow; });
      if (!known) return { error: 'Bad rank.' };
      out.rank = rankNow;
    } else out.rank = null;
    if (!GATES[raw.gate]) return { error: 'Bad gate.' };
    out.gate = raw.gate;
    if (raw.yesterday) {
      var yv = raw.yesterday;
      if (typeof yv !== 'object' || yv.date !== addDays(out.date, -1) || !GATES[yv.gate] ||
          !whole(yv.done, STATUS_MAX_COUNT) || !whole(yv.scheduled, STATUS_MAX_COUNT) || !whole(yv.points, STATUS_MAX_POINTS)) {
        return { error: 'Bad yesterday.' };
      }
      // An app from before 2.25.1 counts a flexible item in yesterday's done,
      // so it can stand one or two above scheduled. Read as a full day, not
      // refused: refusing it dropped the whole status, today's numbers too.
      out.yesterday = { date: yv.date, gate: yv.gate, done: Math.min(yv.done, yv.scheduled), scheduled: yv.scheduled, points: yv.points * by };
    } else out.yesterday = null;
    out.pushId = typeof raw.pushId === 'string' && isValidId(raw.pushId) && raw.pushId.length <= 64 ? raw.pushId : null;
    out.standalone = raw.standalone === true ? true : raw.standalone === false ? false : null;
    out.native = raw.native === true ? true : null;
    out.sharing = raw.sharing !== false;
    out.nudges = raw.nudges === true ? true : raw.nudges === false ? false : null;
    // The build and the day's errors are a help, never a reason to refuse
    // the day's numbers: anything off the shape reads as not said. An app
    // from before 2.32.0 sends none of them.
    out.core = versionParts(raw.core) ? raw.core.trim() : null;
    out.build = cleanBuild(raw.build);
    out.errors = cleanErrors(raw.errors);
    if (raw.steps !== undefined && raw.steps !== null) {
      var sv = validateSteps(raw.steps, by);
      if (sv.error) return { error: sv.error };
      out.steps = sv.steps;
    }
    return { ok: true, status: out };
  }

  // ── Payload codec ─────────────────────────────────────────────────────────

  var PREFIXES = { setup: 'BMNEW', plan: 'BMPLAN', report: 'BMREPORT', ask: 'BMASK', intake: 'BMINTAKE' };

  // is.gd rejects a long URL past about 5,000 characters and TinyURL is no
  // more generous. A 40-item plan sits close enough to matter, so the trainer
  // app warns before it tries to shorten.
  var SHARE_LIMITS = { maxUrl: 5000, warnUrl: 4500 };

  function shareUrlLength(baseUrl, code) {
    return String(baseUrl).length + '#import='.length + String(code).length;
  }

  /* iPhone only: a plan opened from a tapped link lands in Safari, and the
     home-screen app has its own storage, so the plan must be pasted there
     once. Doing the welcome in Safari first would mean answering it twice
     and recording two consents, so a fresh phone is sent to install before
     the welcome starts. A client who has already answered the welcome, or
     who has ticked anything, is left alone: stranding someone mid-program
     would cost them their history, which lives in the browser they used.
     An intake link counts the same as a plan (first-client path, 4a): the
     install happens once, up front, and the form is answered in the app. */
  function needsInstallFirst(o) {
    o = o || {};
    return !!(o.ios && !o.standalone && (o.hasPlan || o.intakeLink) && !o.welcomeDone && !o.hasHistory && !o.skipped);
  }

  /* The welcome answered before the intake is held on the phone until the
     plan arrives (first-client path, 4b). It stands only for the person who
     answered it: the same intake link, or the plan of the same client id,
     under the wording in force, within the life of an intake link. Anything
     else asks again: a phone or browser can be shared, and consent is the
     record that matters (CTO, 2026-09-23). */
  var HELD_WELCOME_DAYS = 90;

  function welcomeStamp() {
    return WELCOME.version + '|' + CONSENTS[1].version + '|' + CONSENTS[2].version;
  }

  function heldWelcomeFits(held, o) {
    o = o || {};
    if (!held || typeof held !== 'object' || held.stamp !== welcomeStamp()) return false;
    var age = daysSince(held.at, o.today);
    if (age === null || age < 0 || age > HELD_WELCOME_DAYS) return false;
    if (o.intakeToken) return held.intakeToken === o.intakeToken;
    if (o.clientId) return !!held.clientId && held.clientId === o.clientId;
    return false;
  }

  /* Only real Safari on an iPhone can add an app to the home screen, and only
     Safari has the buttons the install screen draws. Chrome and Firefox on
     iOS, and the browsers inside Instagram, Gmail and the rest, are iPhones
     by user agent and cannot follow a word of it, so they are never sent
     there. `standaloneFlag` is whether navigator.standalone exists at all,
     which the in-app web views generally lack. */
  function iosSafari(ua, standaloneFlag) {
    var s = String(ua || '');
    if (!/iPad|iPhone|iPod/.test(s)) return false;
    if (/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|FBAN|FBAV|Instagram|Line\/|Twitter|LinkedInApp/i.test(s)) return false;
    return standaloneFlag !== false;
  }

  /* Anything a client has done in this browser: ticks, agreed goals, a weigh
     in, a word with the coach. Any of it means their history lives here, so
     they are never sent away from it (needsInstallFirst). Wider than the log
     alone, because the welcome version moves and a client who has only
     weighed in would otherwise be treated as brand new. */
  function hasAppHistory(state) {
    if (!state || typeof state !== 'object') return false;
    var some = function (o) { return !!o && typeof o === 'object' && Object.keys(o).length > 0; };
    return some(state.log) || some(state.weightLog) || !!state.goalsAgreedAt ||
      (Array.isArray(state.coachLog) && state.coachLog.length > 0);
  }

  // What a pasted message holds: a long link's code, or a short link's slug.
  // On iPhone the home-screen app cannot receive a tapped link (links open
  // in Safari, whose storage it does not share), so the client pastes the
  // text they were sent and the app takes it from there. Whole messages are
  // fine; the longer match wins when both are present.
  function linkFromText(text) {
    var t = String(text || '');
    // An intake link, pasted into the home-screen app after Safari opened it
    // (the same iPhone limit the plan link has). The token is spent on send.
    var i = /[#&]intake=(bmi_[0-9a-f]{36})/.exec(t);
    if (i) return { intake: i[1] };
    var m = /[#&]import=([^\s&"'<>]+)/.exec(t);
    if (m) {
      var code = m[1];
      try { code = decodeURIComponent(code); } catch (e) { /* as pasted */ }
      return { code: code };
    }
    var s = /\/p\/([A-Za-z0-9]+)/.exec(t);   // the server's slug alphabet, any case
    if (s) return { slug: s[1].toLowerCase() };
    var bare = extractCode(t);
    var known = Object.keys(PREFIXES).some(function (k) { return bare.indexOf(PREFIXES[k]) === 0; });
    return known ? { code: bare } : null;
  }

  // ── Wire format ───────────────────────────────────────────────────────────
  // Items travel with one-letter keys and indexed enums. This is 28% smaller
  // after compression, which is the difference between a 40-item plan fitting
  // through a URL shortener and not. Nothing outside this section sees the
  // compact shape: pack on the way out, unpack on the way in.

  function packItem(it) {
    var o = {
      i: it.id,
      n: it.name,
      k: KINDS.indexOf(it.kind),
      f: FREQS.indexOf(it.freq),
      a: it.addedAt,
      // Always written. `core` defaults differ by kind, so omitting a false
      // value would let an explicitly non-core habit come back gating.
      c: it.core ? 1 : 0
    };
    if (it.optional) o.O = 1;
    if (it.group) o.g = it.group;
    if (it.days && it.days.length) o.d = it.days;
    if (it.timesPerWeek) o.t = it.timesPerWeek;
    if (it.dueBy) o.u = it.dueBy;
    if (it.goalId) o.G = it.goalId;
    if (it.notes) o.o = it.notes;
    if (it.trainerNotes) o.r = it.trainerNotes;
    if (it.detail && Object.keys(it.detail).length) o.x = it.detail;
    if (it.swap) o.w = it.swap;
    if (it.block && it.block !== 1) o.b = it.block;
    if (it.replaces) o.p = it.replaces;
    if (it.steps && it.steps.length) o.s = it.steps.map(function (s) { return [s.swap, s.dueBy, s.label || '', s.at || '']; });
    if (it.video) o.V = it.video;
    if (it.byWeek && it.byWeek.length) o.y = it.byWeek.map(function (w) { return [w.week, w.text]; });
    return o;
  }

  // A plan that uses swaps, moving targets or goals with steps goes out as
  // version 3, which an app from before them refuses with its readable
  // message instead of putting every change on day one (goals brief 4k.7).
  // Anything else still goes as version 2.
  var PAYLOAD_STEPS = 3;
  function needsStepsVersion(data) {
    var items = Array.isArray(data.items) ? data.items : [];
    var goals = Array.isArray(data.goals) ? data.goals : [];
    return items.some(function (it) { return it && (it.swap || (it.steps && it.steps.length) || it.w || it.s); }) ||
      goals.some(function (g) { return g && g.measure; });
  }

  function unpackItem(o) {
    if (!o || typeof o !== 'object') return null;
    // Tolerate an already-expanded item, so a hand-written draft still loads.
    if (o.name !== undefined || o.kind !== undefined) return o;
    return {
      id: o.i, name: o.n,
      kind: KINDS[o.k] || 'habit',
      freq: FREQS[o.f] || 'daily',
      addedAt: o.a,
      core: o.c === 1,
      optional: o.O === 1,
      group: o.g || '',
      days: o.d || [],
      timesPerWeek: o.t || 0,
      dueBy: o.u || '',
      goalId: o.G || '',
      notes: o.o || '',
      trainerNotes: o.r || '',
      detail: o.x || {},
      swap: o.w || 0,
      block: o.b || 1,
      replaces: o.p || '',
      steps: Array.isArray(o.s) ? o.s.map(function (s) {
        return Array.isArray(s) ? { swap: s[0], dueBy: s[1], label: s[2] || '', at: s[3] || '' } : s;
      }) : [],
      video: o.V || '',
      byWeek: Array.isArray(o.y) ? o.y.map(function (w) {
        return Array.isArray(w) ? { week: w[0], text: w[1] } : w;
      }) : []
    };
  }

  function lz() {
    return (typeof LZString !== 'undefined') ? LZString
         : (typeof global === 'object' && global.LZString) ? global.LZString
         : null;
  }

  function b64encode(s) {
    if (typeof btoa === 'function') return btoa(unescape(encodeURIComponent(s)));
    return Buffer.from(s, 'utf8').toString('base64');
  }

  function b64decode(s) {
    if (typeof atob === 'function') return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, 'base64').toString('utf8');
  }

  function encodePayload(kind, data) {
    var prefix = PREFIXES[kind];
    if (!prefix) throw new Error('Unknown payload kind: ' + kind);
    var wire = Object.assign({}, data, { v: needsStepsVersion(data) ? PAYLOAD_STEPS : PAYLOAD_VERSION });
    if (Array.isArray(wire.items)) wire.items = wire.items.map(packItem);
    var body = JSON.stringify(wire);
    var L = lz();
    if (L && L.compressToEncodedURIComponent) {
      return prefix + 'Z:' + L.compressToEncodedURIComponent(body);
    }
    return prefix + ':' + b64encode(body);
  }

  // Clients paste whole text messages, not bare codes. This pulls the code out
  // of surrounding prose so the trainer never has to tell anyone to trim it.
  function extractCode(text) {
    var t = String(text || '').trim();
    var best = null;
    Object.keys(PREFIXES).forEach(function (k) {
      // Built from PREFIXES, so a new payload kind is picked up here for free.
      var re = new RegExp(PREFIXES[k] + 'Z?:[^\\s]+');
      var m = re.exec(t);
      if (m && (!best || m[0].length > best.length)) best = m[0];
    });
    return best || t;
  }

  function decodePayload(code) {
    var s = String(code || '').trim();
    var kinds = Object.keys(PREFIXES);
    for (var i = 0; i < kinds.length; i++) {
      var k = kinds[i], p = PREFIXES[k];
      var compressed = s.indexOf(p + 'Z:') === 0;
      var plain = s.indexOf(p + ':') === 0;
      if (!compressed && !plain) continue;

      var raw = s.slice((compressed ? p + 'Z:' : p + ':').length);
      var json;
      try {
        if (compressed) {
          var L = lz();
          if (!L) throw new Error('LZString unavailable');
          json = L.decompressFromEncodedURIComponent(raw);
        } else {
          json = b64decode(raw);
        }
      } catch (e) {
        return { ok: false, error: 'That link is damaged. Ask for a new one.' };
      }
      if (!json) return { ok: false, error: 'That link is damaged. Ask for a new one.' };

      var data;
      try { data = JSON.parse(json); }
      catch (e) { return { ok: false, error: 'That link is damaged. Ask for a new one.' }; }

      if (Number(data.v) > PAYLOAD_STEPS) {
        return { ok: false, error: 'That link needs a newer version of Beast Mode. Reload the app and try again.' };
      }
      if (Array.isArray(data.items)) {
        data.items = normalizeItems(data.items.map(unpackItem).filter(Boolean));
      }
      if (data.goals !== undefined) data.goals = normalizeGoals(data.goals);
      return { ok: true, kind: k, data: data };
    }
    return { ok: false, error: 'That does not look like a Beast Mode link.' };
  }

  // ── Trainer backup ────────────────────────────────────────────────────────
  // The dashboard is the only copy of every client, plan, intake and report.
  // A client can always be re-sent a link; the trainer has no such fallback,
  // so the roster gets a file.

  var BACKUP_TYPE = 'beast-mode-trainer-backup';

  function buildBackup(db, coreVersion) {
    return {
      type: BACKUP_TYPE,
      v: PAYLOAD_VERSION,
      core: coreVersion || VERSION,
      exportedAt: new Date().toISOString(),
      clients: (db && db.clients) || []
    };
  }

  function backupFilename(now) {
    return 'beast-mode-backup-' + dateToLocal(now || new Date()) + '.json';
  }

  // Strict, because the thing on the other side of a bad restore is every
  // client Chris has.
  function readBackup(text) {
    var data;
    try { data = typeof text === 'string' ? JSON.parse(text) : text; }
    catch (e) { return { ok: false, error: 'That file is not valid JSON.' }; }

    if (!data || typeof data !== 'object') {
      return { ok: false, error: 'That file is not a Beast Mode backup.' };
    }
    if (data.type !== BACKUP_TYPE) {
      return { ok: false, error: 'That is not a trainer backup. Trainer backups start with "' + BACKUP_TYPE + '".' };
    }
    if (Number(data.v) > PAYLOAD_VERSION) {
      return { ok: false, error: 'That backup was made by a newer version of Beast Mode.' };
    }
    if (!Array.isArray(data.clients)) {
      return { ok: false, error: 'That backup has no client list.' };
    }

    var clients = data.clients.map(function (c) {
      return Object.assign({}, c, {
        id: isValidId(c && c.id) ? c.id : newId(),
        name: c && c.name ? String(c.name) : 'Unnamed',
        items: normalizeItems(c && c.items),
        goals: normalizeGoals(c && c.goals),
        profile: (c && c.profile) || {},
        reports: (c && c.reports) || {}
      });
    });

    return { ok: true, clients: clients, exportedAt: data.exportedAt || null, core: data.core || null };
  }

  // What a restore would do, worked out before anything is written.
  function backupDiff(current, incoming) {
    var byId = {};
    (current || []).forEach(function (c) { byId[c.id] = c; });
    var add = [], overlap = [];
    (incoming || []).forEach(function (c) {
      (byId[c.id] ? overlap : add).push(c.name);
    });
    var onlyHere = (current || []).filter(function (c) {
      return !(incoming || []).some(function (i) { return i.id === c.id; });
    }).map(function (c) { return c.name; });
    return { add: add, overlap: overlap, onlyHere: onlyHere };
  }

  function daysSince(iso, today) {
    if (!iso) return null;
    var d = localDateOf(iso);
    return d ? daysBetween(d, today || todayLocal()) : null;
  }

  // ── Reminders ─────────────────────────────────────────────────────────────
  // The server is told only which clock times to ping a phone at. Which items
  // are due, and their names, are worked out on the device when the push
  // arrives, so no plan data has to leave it.

  // Distinct dueBy times across a plan, earliest first.
  // A moving target's later times are slots from the start, so a step that
  // begins weeks later still has its reminder; dueAtSlot picks the one in
  // force on the day (goals brief 4l.3).
  function reminderSlots(items) {
    var seen = {};
    (items || []).forEach(function (it) {
      if (it.dueBy && minutesOfDay(it.dueBy) !== null) seen[it.dueBy] = true;
      (it.steps || []).forEach(function (s) { if (minutesOfDay(s.dueBy) !== null) seen[s.dueBy] = true; });
    });
    return Object.keys(seen).sort();
  }

  // What is still outstanding at a given slot on a given date. Anything already
  // done is left out, so a client who finished early is not nagged.
  function dueAtSlot(items, log, ymd, slot, foodLog, countPlans) {
    return (items || []).filter(function (it) {
      if (dueByOn(it, ymd) !== slot) return false;
      if (!isAvailable(it, ymd)) return false;
      // Switch off: checking the plan does not finish the meal. It is still
      // due until food is logged under it.
      if (countPlans === false && isMeal(it)) {
        var real = mealFoods(foodLog, ymd, it.id).filter(function (f) {
          return f && !isPlanFood(f);
        });
        return !real.length;
      }
      return !isDone(log, it.id, ymd);
    });
  }

  // "Zone 2 and 2 more, due by 8am" / "Zone 2, due by 8am"
  function reminderText(due, slot) {
    if (!due.length) return '';
    var head = due[0].name;
    var rest = due.length - 1;
    return head + (rest ? ' and ' + rest + ' more' : '') +
      (slot ? ', due by ' + formatDueBy(slot) : '');
  }

  // The iPhone app's reminders: the phone schedules its own notifications, so
  // no server is involved. One for each due time that still has something
  // outstanding, from now for `days` days, earliest first, at most `max`
  // (iOS keeps 64 waiting per app). Today's leave out what is ticked; later
  // days cannot know, so the app calls this again on every open and tick.
  function localReminders(items, log, opts) {
    opts = opts || {};
    var now = opts.now || new Date();
    var today = dateToLocal(now);
    var nowMin = now.getHours() * 60 + now.getMinutes();
    var days = opts.days > 0 ? Math.floor(opts.days) : 7;
    var max = opts.max > 0 ? Math.floor(opts.max) : 60;
    var slots = reminderSlots(items);
    var out = [];
    for (var d = 0; d < days && out.length < max; d++) {
      var ymd = addDays(today, d);
      for (var i = 0; i < slots.length && out.length < max; i++) {
        var slot = slots[i];
        if (d === 0 && minutesOfDay(slot) <= nowMin) continue;
        if (inQuietHours(slot, opts.quiet)) continue;
        var due = dueAtSlot(items, log || {}, ymd, slot, opts.foodLog, opts.countPlans);
        if (due.length) out.push({ date: ymd, slot: slot, text: reminderText(due, slot) });
      }
    }
    return out;
  }

  // Quiet hours may wrap past midnight, so the comparison is split rather than
  // a single range check.
  function inQuietHours(hhmm, quiet) {
    if (!quiet || !quiet.from || !quiet.to) return false;
    var t = minutesOfDay(hhmm), a = minutesOfDay(quiet.from), b = minutesOfDay(quiet.to);
    if (t === null || a === null || b === null) return false;
    return a <= b ? (t >= a && t < b) : (t >= a || t < b);
  }

  // ── Daily report ──────────────────────────────────────────────────────────
  // One day, sent back to the trainer. Only that day's entries travel, so a
  // report stays small enough for SMS however long the client has been going.

  function buildReport(items, log, date, opts) {
    opts = opts || {};
    var day = dayResult(items, log, date);
    var due = items.filter(function (it) { return isAvailable(it, date); });

    var entries = {};
    var onTime = 0, done = 0;
    due.forEach(function (it) {
      var e = entryFor(log, it.id, date);
      if (!e || !e.done) return;
      done++;
      if (isOnTime(it, e, date)) onTime++;
      entries[it.id] = { n: it.name, t: e.completedAt || null };
    });

    // The day's weigh-in and meals go with it (2.28.0), so the dashboard
    // shows them. Both are left out when the day has none.
    var extra = {};
    var lb = validWeight(opts.weight);
    if (lb !== null) extra.weight = lb;
    var mt = mealTotals(items, log, date, opts.foodLog, opts.mealOverrides, opts.countPlans);
    // The calorie and macro goals on this object are the planned meals added
    // up. With the switch off they are not the day's goal.
    if (opts.countPlans === false) {
      mt.calories = 0;
      mt.protein = 0;
      mt.carbs = 0;
      mt.fat = 0;
      // Said out loud (2.42.0), so the dashboard can tell "plans off" from
      // "ate nothing". Only ever true; left out when plans are on.
      mt.plansOff = true;
    }
    if (mt.meals || mt.logged) extra.meals = mt;

    return Object.assign({
      date: date,
      name: opts.name || '',
      gratitude: String(opts.gratitude || '').trim(),
      entries: entries,
      stats: {
        scheduled: due.length,
        done: done,
        onTime: onTime,
        core: day.scheduledCore,
        gate: day.gate,
        scale: POINTS_SCALE,
        dayPoints: day.points,
        points: opts.points != null ? opts.points : totalPoints(items, log, date),
        streak: opts.streak != null ? opts.streak : currentStreak(items, log, addDays(date, 1)),
        rank: opts.rank || ''
      }
    }, extra);
  }

  // Percentages for the trainer's history view. Guards the empty day, since a
  // rest day with nothing scheduled is 100% rather than a divide by zero.
  function reportSummary(r) {
    var s = r.stats || {};
    var pct = function (n, d) { return d ? Math.round((n / d) * 100) : 100; };
    return {
      date: r.date,
      completion: pct(s.done, s.scheduled),
      onTime: pct(s.onTime, s.done),
      done: s.done,
      scheduled: s.scheduled,
      gate: s.gate,
      // A report from before 2.54.0 has no scale: its points are a tenth.
      points: s.points === undefined ? undefined : s.points * scaleOf(s.scale),
      dayPoints: s.dayPoints === undefined ? undefined : s.dayPoints * scaleOf(s.scale),
      streak: s.streak,
      rank: s.rank,
      gratitude: r.gratitude || '',
      weight: validWeight(r.weight),
      meals: r.meals && typeof r.meals === 'object' && (r.meals.meals > 0 || r.meals.logged > 0) ? r.meals : null
    };
  }

  // ── Intake ────────────────────────────────────────────────────────────────
  // The field list is the one brofessor-project-instructions.md tells the coach
  // to ask for before writing a plan, so a finished intake pastes into the
  // Project with no gaps left for Chris to fill by hand.

  // Beast Mode is for adults only (learning plan D8). The intake is the one
  // way a new client arrives, so it is where an under-18 is turned away.
  var MIN_AGE = 18;

  // Whole years between a 'YYYY-MM-DD' birthday and today, or null when the
  // birthday is missing or not a real date.
  function ageOn(birthday, today) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthday || '').trim());
    if (!m) return null;
    var t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today || todayLocal());
    var years = Number(t[1]) - Number(m[1]);
    if (t[2] + t[3] < m[2] + m[3]) years--;   // birthday not reached yet this year
    return years >= 0 ? years : null;
  }

  // True when either the stated age or the birthday says under MIN_AGE. A blank
  // answer is not a block: Chris sees the intake before any plan is made.
  function isUnderAge(answers, today) {
    var a = answers || {};
    var stated = (a.age === '' || a.age == null) ? null : Number(a.age);
    if (stated !== null && !isNaN(stated) && stated < MIN_AGE) return true;
    var fromBirthday = ageOn(a.birthday, today);
    return fromBirthday !== null && fromBirthday < MIN_AGE;
  }

  // True when nothing says how old they are: no readable date of birth and
  // no stated age (version 1). The coach opens the moment a first intake is
  // sent, so a blank is not allowed through (intake review, 2026-09-24).
  function ageUnknown(answers, today) {
    var a = answers || {};
    var stated = (a.age === '' || a.age == null) ? NaN : Number(a.age);
    return isNaN(stated) && ageOn(a.birthday, today) === null;
  }

  // ── Songs ────────────────────────────────────────────────────────────────
  // The Brofessor writes a song as its own line, "Song: Artist - Title"
  // (methods 6c). The app puts a Play button beside it that searches the
  // client's own music service: a search needs no account and no
  // permission, and a slightly wrong title still finds the song.

  // The song on a line of coach text, or null. A list mark or number in
  // front ("- ", "3. ") is allowed; anything after the song is not a song.
  function songOf(line) {
    var m = /^\s*(?:[-*•]\s*|\d+[.)]\s*)?song:\s*(\S.*?)\s*$/i.exec(String(line || ''));
    return m && m[1].length <= 200 ? m[1] : null;
  }

  // A song inside an item's notes, where it follows other words on the same
  // line ("Hands off the rails. Song: Dr. Dre, The Next Episode"). Returns
  // the notes without the song and the song itself, or null. Only the last
  // "Song:" counts, and the song runs to the end of its line.
  function songInNotes(notes) {
    var text = String(notes == null ? '' : notes).replace(/\r\n?/g, '\n');
    if (text.length > 2000) return null;
    // "Song:" opens a line or follows the end of a sentence, so "Pick a
    // song: anything upbeat" is left as plain words.
    var m = /(^|\n|[.!?][ \t]+)song:[ \t]*(\S[^\n]*?)[ \t]*(?=\n|$)(?![\s\S]*(?:\n|[.!?][ \t]+)song:)/i.exec(text);
    if (!m || m[2].length > 200) return null;
    var rest = (text.slice(0, m.index + m[1].length) + text.slice(m.index + m[0].length)).replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
    return { song: m[2], notes: rest };
  }

  /* A coach reply, read for display (Chris, 2026-12-04: "Conversations
     with the Brofessor look amateur. They are hard to read"). The model
     writes light markdown, and the app was showing the marks as typed:
     "1. **Walk it out.**". These two read the marks so the app can draw
     them; they produce no HTML, so nothing here can inject any.

     replyBlocks: the reply as blocks, in order:
       { type: 'p', lines: [text, ...] }        a paragraph
       { type: 'h', text }                       a heading line (# ...)
       { type: 'ol', items: [{ n, text }] }      numbered steps
       { type: 'ul', items: [{ text }] }         bullets
     replyInline: one line as [{ b: true|false, t: text }], bold read from
     **...** and stray emphasis marks dropped. */
  function replyBlocks(text) {
    var lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
    var out = [], cur = null;
    var flush = function () { if (cur) out.push(cur); cur = null; };
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      if (!line.trim()) { flush(); return; }
      var m;
      if ((m = /^\s{0,3}(\d{1,2})[.)]\s+(.+)$/.exec(line))) {
        if (!cur || cur.type !== 'ol') { flush(); cur = { type: 'ol', items: [] }; }
        cur.items.push({ n: Number(m[1]), text: m[2] });
        return;
      }
      if ((m = /^\s{0,3}[-*\u2022]\s+(.+)$/.exec(line))) {
        if (!cur || cur.type !== 'ul') { flush(); cur = { type: 'ul', items: [] }; }
        cur.items.push({ text: m[1] });
        return;
      }
      if ((m = /^\s{0,3}#{1,4}\s+(.+)$/.exec(line))) {
        flush();
        out.push({ type: 'h', text: m[1].replace(/\s*#+\s*$/, '') });
        return;
      }
      // An indented line under a list item carries that item on.
      if (cur && (cur.type === 'ol' || cur.type === 'ul') && /^\s{2,}\S/.test(line)) {
        var last = cur.items[cur.items.length - 1];
        last.text += ' ' + line.trim();
        return;
      }
      if (!cur || cur.type !== 'p') { flush(); cur = { type: 'p', lines: [] }; }
      cur.lines.push(line.trim());
    });
    flush();
    return out;
  }
  function replyInline(text) {
    var s = String(text == null ? '' : text), out = [], re = /\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g, at = 0, m;
    var plain = function (t) {
      // Lone emphasis marks around a word or phrase are dropped, not shown.
      t = t.replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s).,!?;:]|$)/g, '$1$2').replace(/\*\*/g, '').replace(/`([^`\n]+)`/g, '$1');
      if (t) out.push({ b: false, t: t });
    };
    while ((m = re.exec(s))) {
      plain(s.slice(at, m.index));
      out.push({ b: true, t: m[1] || m[2] });
      at = m.index + m[0].length;
    }
    plain(s.slice(at));
    return out;
  }

  // Several songs for one item (2.24.0; Chris, 2026-12-01: "The song
  // selection has been the same everyday"): the plan writes them after one
  // "Song:", split by " | ". Returns { songs, notes } or null.
  function songsInNotes(notes) {
    var text = String(notes == null ? '' : notes).replace(/\r\n?/g, '\n');
    if (text.length > 2000) return null;
    var m = /(^|\n|[.!?][ \t]+)song:[ \t]*(\S[^\n]*?)[ \t]*(?=\n|$)(?![\s\S]*(?:\n|[.!?][ \t]+)song:)/i.exec(text);
    if (!m) return null;
    var songs = [];
    m[2].split(/\s+\|\s+/).forEach(function (x) {
      x = x.trim();
      if (x && x.length <= 200 && songs.indexOf(x) === -1) songs.push(x);
    });
    if (!songs.length) return null;
    var rest = (text.slice(0, m.index + m[1].length) + text.slice(m.index + m[0].length)).replace(/[ \t]+\n/g, '\n').replace(/\n{2,}/g, '\n').trim();
    return { songs: songs, notes: rest };
  }

  // The song for a day: the list turns one a day, and a song the client
  // disliked (votes[song] === 'down') is never played. null when every song
  // is disliked. The same day always gives the same song.
  // The order is fixed by the whole list (2.28.0; Chris, 2026-12-03: "It
  // can't just rotate 5 songs"): a day lands on its own place in the list,
  // and a disliked song gives way to the next one that is not. So one
  // dislike changes that song's days and no others, and a plan with a song
  // for every day of the block plays each once.
  function songForDay(songs, ymd, votes) {
    var all = songs || [], len = all.length;
    if (!len) return null;
    var n = daysBetween('2026-01-05', ymd);
    var at = ((n % len) + len) % len;
    for (var i = 0; i < len; i++) {
      var x = all[(at + i) % len];
      if (!(votes && votes[x] === 'down')) return x;
    }
    return null;
  }

  // What the coach is told: liked and disliked, newest first, 20 each.
  function songVoteLists(votes) {
    var out = { liked: [], disliked: [] };
    Object.keys(votes || {}).reverse().forEach(function (k) {
      var to = votes[k] === 'up' ? out.liked : votes[k] === 'down' ? out.disliked : null;
      if (to && to.length < 20) to.push(k.slice(0, 200));
    });
    return out;
  }

  // ── the weigh-in's number (2.25.0) ─────────────────────────────────────────
  // Chris, 2026-12-02: "A client needs to be able to enter their weight at
  // the daily weigh in. The Brofessor should track the weight." The number
  // goes in weightLog, which the goal steps already read.
  var WEIGHT_MIN = 50, WEIGHT_MAX = 700;   // lb: outside this is a typing slip

  function isWeighIn(it) {
    return !!it && /^weigh[\s-]?in\b/i.test(String(it.name || ''));
  }

  // A weight in pounds to one decimal, or null when it is not one.
  function validWeight(v) {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    var n = Number(v);
    if (!isFinite(n) || n < WEIGHT_MIN || n > WEIGHT_MAX) return null;
    return Math.round(n * 10) / 10;
  }

  // What the coach is told: the latest weigh-in, the last 14, and the average
  // of the last 7 days beside the 7 before. A day's reading moves with water,
  // so the averages are what a change is judged on. Null with no weigh-ins.
  function weightSummary(weightLog, today) {
    var wl = weightLog || {};
    var days = Object.keys(wl).filter(function (d) {
      return /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today && validWeight(wl[d]) !== null;
    }).sort().reverse();
    if (!days.length) return null;
    var avg = function (from, to) {
      var got = days.filter(function (d) { return d >= from && d <= to; }).map(function (d) { return validWeight(wl[d]); });
      if (!got.length) return null;
      return Math.round(got.reduce(function (a, b) { return a + b; }, 0) / got.length * 10) / 10;
    };
    return {
      unit: WEIGHT_UNIT,
      latest: { date: days[0], lb: validWeight(wl[days[0]]) },
      week: avg(addDays(today, -6), today),
      weekBefore: avg(addDays(today, -13), addDays(today, -7)),
      days: days.slice(0, 14).map(function (d) { return { date: d, lb: validWeight(wl[d]) }; })
    };
  }

  // The search for a song in the client's service, by the intake's answer.
  // No answer, "something else" or no music: YouTube Music, which plays in
  // any browser without an account.
  var SONG_SEARCH = {
    'Spotify': 'https://open.spotify.com/search/',
    'Apple Music': 'https://music.apple.com/us/search?term=',
    'Amazon Music': 'https://music.amazon.com/search/',
    'YouTube Music': 'https://music.youtube.com/search?q='
  };
  function songSearchUrl(service, song) {
    var base = SONG_SEARCH[String(service || '')] || SONG_SEARCH['YouTube Music'];
    return base + encodeURIComponent(String(song || '').replace(/\s+-\s+/, ' '));
  }

  // Apple Music opens a search link on its Search tab with the words gone
  // (Chris, on his phone, 2026-09-24), so for Apple Music the app asks
  // Apple's public song search for the song's own page first. The answer is
  // trusted only when it is a music.apple.com address.
  function appleSongLookupUrl(song) {
    return 'https://itunes.apple.com/search?entity=song&limit=1&country=us&term=' +
      encodeURIComponent(String(song || '').replace(/\s+-\s+/, ' '));
  }
  function appleSongLink(result) {
    var r = result && result.results && result.results[0];
    var url = r && typeof r.trackViewUrl === 'string' ? r.trackViewUrl : '';
    return /^https:\/\/music\.apple\.com\/[^\s"'<>]+$/.test(url) ? url : '';
  }

  /* A returning client's earlier answers that the form today can show as
     they were given (Chris, 2026-09-24): a re-sent form starts with them.
     A tap question keeps an answer only if it is one of today's options; a
     time only if it is a time in words from the wheel ('5:30pm'); a date,
     number or height only in its own shape. Typed answers to questions that
     are now taps (version 2) stay out, so no chip is shown picked that the
     client never tapped. The name comes from the link, not from here. */
  function answersThatFit(answers) {
    var a = answers || {}, out = {};
    var DUNNO = 'don’t know';
    intakeFields().forEach(function (f) {
      var v = a[f.key];
      if (blank(v) || f.key === 'firstName' || f.key === 'lastName') return;
      var s = String(v).trim(), ok;
      if (f.type === 'choice') ok = f.options.indexOf(s) >= 0;
      else if (f.type === 'yesno') ok = YESNO.indexOf(s) >= 0;
      else if (f.type === 'multi') ok = picksOf(s).length > 0 && picksOf(s).every(function (p) { return f.options.indexOf(p) >= 0; });
      else if (f.type === 'time') ok = /^(\d{1,2}(:\d{2})?(am|pm)|noon|midnight)$/.test(s);
      else if (f.type === 'date') ok = /^\d{4}-\d{2}-\d{2}$/.test(s);
      else if (f.type === 'number' || f.type === 'height') ok = /^\d+(\.\d+)?$/.test(s) || (f.dunno && s === DUNNO);
      else ok = true;   // a typed box: the client's own words still fit
      if (ok) out[f.key] = s;
    });
    return out;
  }

  // A name as typed on the dashboard, split for the form's two boxes:
  // the first word, and the rest ("Mary Ann Smith" -> "Mary", "Ann Smith").
  function nameParts(name) {
    var words = String(name || '').trim().split(/\s+/).filter(Boolean);
    return { first: words[0] || '', last: words.slice(1).join(' ') };
  }

  // Height from the two wheels, and back: 6 ft 2 in is 74 inches, stored as
  // '74' so everything that read inches still does (Chris, 2026-09-24).
  function inchesOf(feet, inches) {
    var f = parseInt(feet, 10), i = parseInt(inches, 10);
    // No feet, no height: inches alone would be a 2-inch client (CTO).
    if (isNaN(f) || f <= 0) return '';
    return String((isNaN(f) ? 0 : f) * 12 + (isNaN(i) ? 0 : i));
  }
  function feetInchesOf(total) {
    var t = parseFloat(total);
    if (isNaN(t) || t <= 0) return { feet: '', inches: '' };
    var r = Math.round(t);
    return { feet: String(Math.floor(r / 12)), inches: String(r % 12) };
  }
  // '74' -> '6 ft 2 in (74 in)', for the summary and the coach. Anything
  // that is not a number of inches is shown as it was typed.
  function heightWords(v) {
    var s = String(v == null ? '' : v).trim();
    if (!/^\d+(\.\d+)?$/.test(s)) return s;
    var fi = feetInchesOf(s);
    return fi.feet + ' ft ' + fi.inches + ' in (' + Math.round(parseFloat(s)) + ' in)';
  }

  // The keys of the required fields among those shown that are still blank.
  function missingRequired(fields, answers) {
    var a = answers || {};
    return (fields || []).filter(function (f) {
      return f.required && String(a[f.key] == null ? '' : a[f.key]).trim() === '';
    }).map(function (f) { return f.key; });
  }

  // The intake's own version (loop brief 5b). Version 1 asked "Your day" in
  // three fields (wakeTime, workHours, bedTime). Version 2 asks for the
  // client's real routine, a work day and a day off, so the plan places each
  // new habit into the day they actually have. Everything that reads answers
  // takes both shapes: existing clients answered version 1. Version 3
  // (2026-09-24) is the form as taps; version 2's typed keys live on in
  // INTAKE_LEGACY. The worker refuses a version newer than it knows, so a
  // phone ahead of the worker is told, rather than having answers dropped.
  // Version 4 (2026-09-25) adds finding the time: the morning, the commute,
  // the lunch break, the screens, the time that doesn't move and the trade.
  var INTAKE_VERSION = 4;

  // Version 1's keys that are gone, kept so old answers still print (under
  // the section named) and still make a baseline. Never asked again.
  // (workHours kept its key.)
  var INTAKE_LEGACY = {
    wakeTime: { label: 'Usual wake time', section: 'Your work day', replaces: 'workWake' },
    bedTime: { label: 'Usual bed time', section: 'Your work day', replaces: 'workBed' },
    ancillaries: { label: 'Anything prescribed', section: 'Health' },
    // Version 2's test-prep screen, folded into Goals as one question (Chris, 2026-09-23).
    testEvents: { label: 'Test events', section: 'Goals' },
    testDate: { label: 'Test date', section: 'Goals' },
    testScores: { label: 'Current test scores', section: 'Goals' },
    testVenue: { label: 'Where the test is', section: 'Goals' },
    age: { label: 'Age', section: 'Personal Info' },
    // Version 2's two goal lists, one list since 2026-09-23.
    shortGoals: { label: 'Next 4 weeks', section: 'Goals' },
    longGoals: { label: 'Next 6 to 12 months', section: 'Goals' },
    // Goals as taps (intake review, Chris, 2026-09-24): these went, and
    // anything like them goes in the page's Anything else box.
    habitKeep: { label: 'What do you like most about your day?', section: 'Goals' },
    habitBreak: { label: 'What do you like least about your day?', section: 'Goals' },
    testComing: { label: 'Any fitness tests coming up? Which, and when', section: 'Goals' },
    otherGoals: { label: 'Any goals that aren’t fitness related?', section: 'Goals' },
    // The typed routine answers, before the time wheels (2026-09-24). Each
    // still fills its slot of the baseline when the new keys are blank.
    activity: { label: 'How active is that?', section: 'Your work day', always: true },
    workHours: { label: 'Leave for work, work start and end, commute', section: 'Your work day', replaces: 'workStart' },
    workMeals: { label: 'When you eat, roughly, and where', section: 'Your work day', replaces: 'workMealCount' },
    offMeals: { label: 'When you eat, roughly, and where', section: 'Your days off', replaces: 'offMealCount' },
    alcohol: { label: 'Alcohol in a normal week', section: 'Most days', replaces: 'alcoholNights' },
    caffeine: { label: 'Caffeine on a normal day', section: 'Most days', replaces: 'caffeineCount' },
    calories: { label: 'Total calories on a normal day', section: 'Most days' },
    awayNights: { label: 'Nights away from home in a normal month', section: 'Most days' },
    teeth: { label: 'How often do you brush and floss?', section: 'Health' },
    gym: { label: 'Which gym, and how far from home or work?', section: 'Training' },
    hobbies: { label: 'Hobbies that take up evenings or weekends', section: 'Training' },
    supplementsOpen: { label: 'Willing to add supplements if the plan calls for them?', section: 'Health' },
    sleep: { label: 'How do you sleep?', section: 'Health' },
    // Music's two typed boxes, one since 2026-09-24.
    bandsMusic: { label: 'Bands or artists', section: 'Music' },
    songs: { label: 'Songs', section: 'Music' },
    // Tools as yes and no, before the one set of chips (2026-09-24).
    foodAppYes: { label: 'Do you use a food-tracking app?', section: 'Tools' },
    foodApp: { label: 'Which one?', section: 'Tools', when: { key: 'foodAppYes', is: 'yes' } },
    scale: { label: 'A scale at home?', section: 'Tools' },
    treadmillYes: { label: 'Do you have a treadmill you can use?', section: 'Tools' },
    treadmill: { label: 'Where?', section: 'Tools', when: { key: 'treadmillYes', is: 'yes' } },
    hrMonitor: { label: 'A heart-rate monitor?', section: 'Tools' },
    bandsYes: { label: 'Exercise bands?', section: 'Tools' },
    bands: { label: 'Which bands?', section: 'Tools', when: { key: 'bandsYes', is: 'yes' } },
    bodyToolsYes: { label: 'Any body work tools?', section: 'Tools' },
    bodyTools: { label: 'Which body work tools?', section: 'Tools', when: { key: 'bodyToolsYes', is: 'yes' } },
    // One typed medication, before any number could be tapped (2026-09-24).
    ancName: { label: 'What is it?', section: 'Your prescription' },
    ancDose: { label: 'Dose', section: 'Your prescription' },
    ancSchedule: { label: 'When you take it', section: 'Your prescription' },
    ancSince: { label: 'How long you’ve been on it', section: 'Your prescription' },
    ancSideEffectsYes: { label: 'Any side effects?', section: 'Your prescription' },
    ancSideEffects: { label: 'What are they?', section: 'Your prescription', when: { key: 'ancSideEffectsYes', is: 'yes' } },
    // Asked as "Any side effects? If so, what?" now.
    ancPrescriber: { label: 'Who prescribes it, and the next follow-up', section: 'Your prescription' }
  };

  /* The routine questions asked for both a work day and a day off, as taps
     (intake review, Chris, 2026-09-24): times on the phone's time wheel
     (stored in words, see clockWords), the rest as chips or buttons. Each
     key is prefixed by the pass; `ask` names the question so the two days
     compare. The work day adds its fixed blocks (`work` entries). Only what
     a plan uses is asked: leave time, commute and the first thing they do
     went, and meals are "how many times", then a time and a where for each.
     Wording is draft. */
  var MAX_MEALS = 6;
  // Finding the time (Chris, 2026-09-24, goals brief 4i): the morning, the
  // commute, the lunch break and the evening's screens, so the Brofessor can
  // see where the time goes. `hours` fields go with no set work hours.
  var ROUTINE_ASKS = [
    { key: 'wake', label: 'Wake up', type: 'time' },
    { key: 'morning', type: 'multi', labelBy: { work: 'Your morning, before work', off: 'Your morning' },
      optionsBy: { work: ['coffee', 'phone', 'news', 'kids to school', 'shower', 'breakfast', 'chores', 'snooze'],
                   off: ['coffee', 'phone', 'news', 'kids', 'shower', 'breakfast', 'chores', 'sleeping in'] } },
    { key: 'commuteEach', work: true, label: 'Your commute, each way', type: 'choice',
      options: ['none', 'under 15 min', '15 to 30 min', '30 to 60 min', 'over an hour'] },
    { key: 'start', work: true, hours: true, label: 'Start work', type: 'time' },
    { key: 'end', work: true, hours: true, label: 'Finish work', type: 'time' },
    { key: 'lunch', work: true, hours: true, label: 'Your lunch break', type: 'choice',
      options: ['none', '30 min', '45 min', 'an hour or more'] },
    { key: 'mealCount', label: 'How many times do you eat?', type: 'choice', options: ['1', '2', '3', '4', '5', '6'] }
  ];
  for (var mi = 1; mi <= MAX_MEALS; mi++) {
    ROUTINE_ASKS.push({ key: 'meal' + mi, label: 'Meal ' + mi, type: 'time', meal: mi });
    ROUTINE_ASKS.push({ key: 'meal' + mi + 'Where', label: 'Meal ' + mi + ', where', hideLabel: true, type: 'choice', meal: mi, where: true });
  }
  ROUTINE_ASKS.push(
    { key: 'train', label: 'Best time to train', type: 'time' },
    { key: 'train2', label: 'Second choice', type: 'time' },
    { key: 'evening', label: 'Your evening', type: 'multi',
      options: ['dinner', 'kids', 'TV', 'phone', 'alcohol', 'gaming', 'computer', 'chores', 'a second job'] },
    { key: 'screens', label: 'Screens in the evening, about', type: 'choice',
      options: ['under 1 hour', '1 to 2 hours', '2 to 3 hours', '3+ hours'] },
    { key: 'bed', label: 'Bed time', type: 'time' }
  );

  // A work day with no set hours has no start or finish to ask.
  var NO_SET_HOURS = 'no set work hours';

  function routinePass(prefix) {
    return ROUTINE_ASKS.filter(function (f) { return prefix === 'work' || !f.work; }).map(function (f) {
      var out = { key: prefix + f.key[0].toUpperCase() + f.key.slice(1), label: f.labelBy ? f.labelBy[prefix] : f.label, type: f.type, ask: f.key };
      if (f.options) out.options = f.options;
      if (f.optionsBy) out.options = f.optionsBy[prefix];
      if (f.hideLabel) out.hideLabel = true;
      // Where each meal is eaten: work is a place only on a work day.
      if (f.where) out.options = prefix === 'work' ? ['home', 'work', 'out'] : ['home', 'out'];
      // Meal n shows once they say they eat n or more times. The app draws
      // a meal's time and its where on one line (`whereKey`, `joined`).
      if (f.meal) out.when = { key: prefix + 'MealCount', atLeast: f.meal };
      if (f.meal && !f.where) out.whereKey = prefix + 'Meal' + f.meal + 'Where';
      if (f.where) out.joined = true;
      if (f.hours) out.unless = { key: 'job', is: NO_SET_HOURS };
      return out;
    });
  }

  // The medications the prescription page lists, each with a short key for
  // its own questions (rxTestForm, rxGlpDose...). 'other' asks for a name.
  var RX_MEDS = [
    { name: 'testosterone', key: 'Test' }, { name: 'GLP-1', key: 'Glp' }, { name: 'thyroid', key: 'Thy' },
    { name: 'blood pressure', key: 'Bp' }, { name: 'cholesterol', key: 'Chol' }, { name: 'metformin', key: 'Met' },
    { name: 'antidepressant', key: 'Ad' }, { name: 'other', key: 'Other' }
  ];

  var RX_PICKS_DAYS = ['3 times a week', 'twice a week', 'weekly'];

  function rxFields(m) {
    var p = 'rx' + m.key, show = { key: 'rxMeds', picked: [m.name] };
    var title = m.name === 'GLP-1' ? 'GLP-1' : m.name.charAt(0).toUpperCase() + m.name.slice(1);
    var injected = { key: p + 'Form', is: 'injection' };
    var f = [];
    // `label` names the medication for the summary and the coach; on screen,
    // under the medication's own heading, `shortLabel` is enough. Units are
    // shown as written (`asIs`): mg and mL, not Mg and ML.
    if (m.key === 'Other') f.push({ key: p + 'Name', label: 'Other: what is it?', shortLabel: 'What is it?', type: 'text', hint: 'Semaglutide, levothyroxine' });
    f.push(
      { key: p + 'Form', label: title + ': form', shortLabel: 'Form', type: 'choice', options: ['injection', 'pill', 'gel or cream', 'patch', 'pellet'] },
      // An injection is asked as the total a week (Chris, 2026-09-24: 200 mg
      // a week, injected daily); a pill, gel or anything else as each dose,
      // the way its label reads. Two keys, so one is never read as the other.
      { key: p + 'Week', label: title + ': total a week', shortLabel: 'Total a week', type: 'number', when: injected },
      { key: p + 'Dose', label: title + ': each dose', shortLabel: 'Each dose', type: 'number', unless: injected },
      { key: p + 'Unit', label: title + ': dose unit', hideLabel: true, asIs: true, type: 'choice', options: ['mg', 'mcg', 'units', 'mL'] },
      { key: p + 'Often', label: title + ': how often', shortLabel: 'How often', type: 'choice',
        // "twice a day": metformin morning and evening (Chris, 2026-09-24).
        options: ['twice a day', 'daily', 'every other day', '3 times a week', 'twice a week', 'weekly', 'every 2 weeks', 'monthly'] },
      // The client picks the days and the time of day (Chris, 2026-12-01), so
      // the plan can say "2.5 mg, Mon and Thu". Days are asked only where
      // there are days to pick. No note under the time and no example in a
      // dose box (Chris, 2026-12-12): the page says "We will never recommend
      // changes to meds", and a preference or a grey number reads as one.
      { key: p + 'Days', label: title + ': which days', shortLabel: 'Which days work for you?', type: 'multi', asIs: true,
        options: DAYS.slice(), when: { key: p + 'Often', picked: RX_PICKS_DAYS } },
      { key: p + 'Time', label: title + ': time of day', shortLabel: 'What time of day?', type: 'choice',
        options: ['morning', 'midday', 'evening', 'before bed'] },
      { key: p + 'Since', label: title + ': on it for', shortLabel: 'On it for', type: 'choice', options: ['under 3 months', '3 to 12 months', '1 to 5 years', '5+ years'] },
      { key: p + 'Side', label: title + ': any side effects?', shortLabel: 'Any side effects?', type: 'yesno' },
      { key: p + 'SideWhat', label: title + ': what are they?', shortLabel: 'What are they?', type: 'textarea', when: { key: p + 'Side', is: 'yes' } }
    );
    // The medication's name heads its questions on screen.
    f[0].group = title;
    return f.map(function (x) { if (!x.when) x.when = show; else x.also = show; return x; });
  }

  /* A dose that seems way off (Chris, 2026-12-12: "We need to flag if
     someone enters a dose that seems way off"). For the coach's eyes only:
     the dashboard shows it so he can check with the client. The client is
     never told a dose is wrong, and nothing here sets or suggests one; the
     dose belongs to the prescriber.

     Each rule is the widest amount that is plausible for that medicine,
     form and unit, so what it catches is a typo or a wrong unit (2000 for
     200, mg for mcg). `week` rules read the total a week (injections);
     `dose` rules read each dose. A unit with no rule under a medicine that
     has rules is itself odd (testosterone in mcg). Medicines with no rules
     (blood pressure, cholesterol, antidepressant, other) are a class of
     many drugs, so only zero is flagged.
     Approved by Chris, 2026-12-12 ("Ranges are fine"). */
  var RX_DOSE_BOUNDS = {
    Test: { week: { mg: [20, 400], mL: [0.1, 2], units: [10, 200] },
            dose: { mg: [1, 500] }, skipForms: ['pellet'] },
    Glp:  { week: { mg: [0.2, 25], mcg: [20, 2500], mL: [0.05, 3], units: [1, 250] },
            dose: { mg: [1, 50] } },
    Thy:  { dose: { mcg: [5, 400], mg: [5, 300] } },
    Met:  { dose: { mg: [250, 2000] } }
  };

  // [{ med, text }] for every medicine in the answers whose amount is
  // outside its rule; [] when nothing looks off.
  function rxDoseFlags(answers) {
    var a = answers || {}, out = [];
    var picked = String(a.rxMeds == null ? '' : a.rxMeds).split('\n').map(function (s) { return s.trim(); });
    RX_MEDS.forEach(function (m) {
      if (picked.indexOf(m.name) === -1) return;
      var p = 'rx' + m.key, injected = a[p + 'Form'] === 'injection';
      var raw = injected ? a[p + 'Week'] : a[p + 'Dose'];
      if (raw === undefined || raw === null || String(raw).trim() === '') return;
      var n = Number(raw), unit = String(a[p + 'Unit'] || '').trim();
      var title = m.name === 'GLP-1' ? 'GLP-1' : m.name === 'other' && a[p + 'Name'] ? String(a[p + 'Name']).trim() : m.name.charAt(0).toUpperCase() + m.name.slice(1);
      var said = title + ': ' + String(raw).trim() + (unit ? ' ' + unit : '') + (injected ? ' a week' : ' each dose');
      var flag = function () { out.push({ med: m.name, text: said }); };
      if (!isFinite(n) || n <= 0) { flag(); return; }
      var rules = RX_DOSE_BOUNDS[m.key];
      if (!rules || !unit) return;
      if (rules.skipForms && rules.skipForms.indexOf(a[p + 'Form']) !== -1) return;
      var set = injected ? rules.week : rules.dose;
      if (!set) return;
      var b = set[unit];
      if (!b || n < b[0] || n > b[1]) flag();
    });
    return out;
  }

  // The Tools page's chips, grouped (Chris, 2026-09-24). Wording is draft.
  var TOOL_GROUPS = [
    { label: 'Tracking', options: ['MyFitnessPal', 'another food app', 'scale', 'blood pressure cuff'] },
    { label: 'Cardio', options: ['treadmill at home', 'treadmill at the gym', 'walking pad', 'Peloton', 'stationary bike', 'rower'] },
    { label: 'Watches and trackers', options: ['Apple Watch', 'Garmin', 'Fitbit', 'Samsung watch', 'Polar watch', 'Whoop', 'Oura',
      'another fitness tracker', 'heart-rate chest strap'] },
    { label: 'Bands and recovery', options: ['mini loop bands', 'long band with handles', 'foam roller', 'massage gun', 'the Stick', 'lacrosse ball'] },
    // Every lower day uses them (methods section 4; Chris, 2026-11-18).
    { label: 'Training', options: ['slant board', 'half Bosu ball'] }
  ];

  var INTAKE_SECTIONS = [
    // Chris's wording, 2026-09-23. Pounds and inches throughout; the date
    // of birth is a date field (the phone's own picker, stored YYYY-MM-DD,
    // which the adults-only check reads); sex is two buttons, not a list.
    { title: 'Personal Info', hint: 'We base our calculations from this data so be as accurate as possible.', fields: [
      { key: 'firstName', label: 'First name', type: 'text' },
      { key: 'lastName', label: 'Last name', type: 'text' },
      // Required: the adults-only check needs it (intake review, 2026-09-24).
      // `need` is what the form says when it is left blank (Chris, 2026-09-24).
      { key: 'birthday', label: 'Date of birth', type: 'date', required: true,
        need: 'Add your date of birth to keep going.' },
      { key: 'sex', label: 'Sex', type: 'choice', options: ['male', 'female'] },
      // Feet and inches on two wheels, stored as inches (Chris, 2026-09-24).
      { key: 'height', label: 'Height', type: 'height' },
      { key: 'weight', label: 'Current weight (lb)', type: 'number', hint: '196' },
      { key: 'goalWeight', label: 'Goal weight (lb)', type: 'number', hint: '185' },
      // The rate check and the goals (block 1 had to choose 205 or 210 by March).
      { key: 'goalBy', label: 'By when?', type: 'choice', options: ['3 months', '6 months', '1 year', 'no date'] },
      { key: 'waist', label: 'Waist (inches)', type: 'number', hint: '38, at the navel, relaxed' },
      // A button beside the box for an honest "I don't know" (`dunno`).
      { key: 'bodyFat', label: 'Body fat %', type: 'number', hint: '22', dunno: true },
      { key: 'maxHr', label: 'Max heart rate', type: 'number', hint: '180', dunno: true },
      // Only a hard effort counts as measured (methods, Zone 2; Chris,
      // 2026-09-24). Asked once there is a number.
      { key: 'maxHrHow', label: 'How did you get it?', type: 'choice',
        options: ['a hard all-out effort', 'my watch or app', 'not sure'],
        when: { key: 'maxHr', picked: true, except: 'don’t know' } },
      { key: 'household', label: 'Who’s at home?', type: 'choice',
        options: ['on my own', 'with a partner', 'partner and kids', 'kids', 'roommates or family'] }
    ] },
    // The page that matters most (Chris, 2026-09-23): second, while attention
    // is fresh, in its own look, and first on the summary. `lead` is The
    // Brofessor's line above the questions; Chris's wording to come.
    // Under the band, one line and then the chips: no heading, no title
    // (Chris, 2026-09-24). `noTitle` keeps the title for the summary only.
    { title: 'Goals', featured: true, noTitle: true,
      lead: 'A goal without a plan is just a wish.',
      hint: 'Choose a goal. You can pick more than one. If you have something else in mind write it below.',
      fields: [
      // Taps, not typing (intake review, Chris, 2026-09-24). A `multi` field
      // stores its picks as one line each, so every reader of a typed answer
      // (goalsFromIntake splits goals by line) still works. `none` is the
      // pick that clears the others. The words in the lists are drafts.
      // `hideLabel`: the page's own line asks it (Chris, 2026-09-24); the
      // label still names it on the summary and for the coach.
      { key: 'goals', label: 'Your goals', hideLabel: true, type: 'multi',
        options: ['lose weight', 'lose fat', 'build muscle', 'get stronger', 'more energy', 'sleep better', 'look younger',
          'better health numbers', 'pass a fitness test', 'feel better in my clothes'] },
      // Deficit size (methods 2): only for someone losing (Chris, 2026-09-24).
      { key: 'cutPace', label: 'How fast do you want to lose it?', type: 'choice',
        options: ['aggressive', 'slow'], when: { key: 'goals', picked: ['lose weight', 'lose fat'] } },
      // Surplus size (methods 2): only for someone gaining.
      { key: 'bulkStyle', label: 'You’re gaining weight. How lean?', type: 'choice',
        options: ['stay lean', 'some softness is fine'], when: { key: 'goalWeight', above: 'weight' } },
      { key: 'whyNow', label: 'Why now?', type: 'multi',
        options: ['a birthday or milestone', 'a doctor’s advice', 'an event coming up', 'tired of feeling this way', 'a fresh start', 'a test coming up'] },
      { key: 'obstacle', label: 'What has stopped you before?', type: 'multi',
        options: ['no plan', 'no time', 'travel', 'lost interest', 'injury', 'snacking', 'weekends', 'alcohol',
          'didn’t know what to eat', 'nobody holding me to it'] },
      { key: 'dietsTried', label: 'Diets you’ve tried', type: 'multi', none: 'none',
        options: ['none', 'low carb or keto', 'fasting', 'counting calories', 'a program like WW', 'meal replacements'] },
      { key: 'dietsResult', label: 'How did it go?', type: 'choice',
        options: ['worked', 'worked, then came back', 'didn’t stick', 'lost muscle'],
        when: { key: 'dietsTried', picked: true, except: 'none' } },
      { key: 'testYes', label: 'Any fitness tests coming up?', type: 'yesno' },
      { key: 'testKind', label: 'Which?', type: 'multi', options: ['military', 'police', 'fire', 'academy', 'race'],
        when: { key: 'testYes', is: 'yes' } },
      { key: 'testOn', label: 'When is it?', type: 'date', future: true, when: { key: 'testYes', is: 'yes' } },
      { key: 'goalsMore', label: 'Anything else?', type: 'textarea',
        hint: 'Your goals in your own words: 15 lb by March, look younger at 50, get the promotion' }
    ] },
    // The routine sections carry `routine: true`: they are the baseline, and
    // the ones asked again when a new plan block arrives (brief 5d).
    // No line under the title (Chris, 2026-09-24). The job is one set of
    // buttons, each a row of the activity table (methods 2); "no set work
    // hours" hides the leave, start and finish.
    // A band on each routine page, like the Goals page's (Chris's wording,
    // 2026-09-24): these three pages are where the time is found.
    { title: 'Your work day', routine: true, pass: 'work',
      lead: 'Time is the most valuable asset you have. Don’t waste it.',
      fields: [
        // "Weekdays" taps Monday to Friday at once (Chris, 2026-09-24). It is
        // a shortcut, not an answer: only the days themselves are stored.
        { key: 'workDays', label: 'Your work days', type: 'multi', none: 'no set days',
          shortcuts: { 'Weekdays': ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] },
          options: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'no set days'] },
        { key: 'job', label: 'Your work is mostly', type: 'choice',
          options: ['at a desk', 'on my feet', 'physical: lifting, carrying', 'driving', NO_SET_HOURS] }
      ].concat(routinePass('work'), [
        { key: 'workCooks', label: 'Who cooks?', type: 'choice', options: ['me', 'my partner', 'we split it', 'mostly takeout'] },
        { key: 'workMore', label: 'Anything else?', type: 'textarea', hint: 'Anything about your work day the taps missed' }
      ]) },
    // No line under the title (Chris, 2026-09-24). The days off are the
    // days not tapped as work days, so they are not asked.
    { title: 'Your days off', routine: true, pass: 'off',
      lead: 'Don’t let the weekend become your weak end.',
      fields: routinePass('off') },
    // "Most days", as taps, no line under the title (Chris, 2026-09-24).
    // Calories and nights away went (no plan used them); brushing and
    // flossing moved to Health. Steps and water keep their keys.
    { title: 'Most days', routine: true, pass: 'most',
      lead: 'Motivation is what gets you started. Habit is what keeps you going.',
      fields: [
        { key: 'steps', label: 'Steps a day', type: 'choice',
          options: ['don’t know', 'under 5,000', '5,000 to 8,000', '8,000 to 10,000', '10,000 to 12,000', '12,000 to 15,000', 'over 15,000'] },
        { key: 'water', label: 'Water a day', type: 'choice',
          options: ['under 32 oz', '32 to 64 oz', '64 to 100 oz', '100 to 150 oz', 'over 150 oz'] },
        { key: 'alcoholNights', label: 'Nights you drink alcohol', type: 'multi', none: 'none',
          options: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'none'] },
        { key: 'alcoholMost', label: 'Alcoholic drinks on your biggest night', type: 'choice', options: ['1 to 2', '3 to 4', '5 to 6', '7 to 9', '10 or more'],
          when: { key: 'alcoholNights', picked: true, except: 'none' } },
        { key: 'caffeineCount', label: 'Coffees, energy drinks or pre-workouts a day', type: 'choice', options: ['0', '1', '2', '3', '4', '5', '6+'] },
        { key: 'caffeineLast', label: 'The last one', type: 'choice', options: ['morning', 'noon', 'afternoon', 'evening'],
          when: { key: 'caffeineCount', atLeast: 1 } },
        // The Brofessor never recommends caffeine to a client with a limit
        // (Chris, 2026-09-26; methods section 3).
        { key: 'caffeineLimit', label: 'Any caffeine limit?', type: 'choice', options: ['no limit', 'keep it low', 'none at all'] },
        // The extra protein is due at the time the client agrees to finish
        // it by (Chris, 2026-12-11; methods section 3). DRAFT wording.
        { key: 'proteinWhen', label: 'When will you finish your extra protein each day?', type: 'choice',
          options: ['at breakfast', 'by lunch', 'after work', 'before bed'],
          hint: 'A protein shake, or two scoops of protein powder. All at once or split up.' },
        // Finding the time (Chris, 2026-09-24): what never moves, and what
        // the client would give up for training. Each has a box under its
        // taps so they think of everything.
        { key: 'fixedTime', label: 'Time that doesn’t move', type: 'multi', none: 'none',
          options: ['family dinner', 'kids’ bedtime', 'school run', 'church', 'a second job', 'caring for someone', 'none'] },
        { key: 'fixedMore', label: 'Time that doesn’t move: something else', hideLabel: true, type: 'text', moreOf: 'fixedTime',
          hint: 'Something else? Date night, the kids’ games' },
        { key: 'trade', label: 'What would you trade for training time?', type: 'multi', none: 'nothing',
          options: ['TV', 'phone', 'gaming', 'sleeping in', 'snooze', 'a night out', 'nothing'] },
        { key: 'tradeMore', label: 'Trade for training time: something else', hideLabel: true, type: 'text', moreOf: 'trade',
          hint: 'Something else? Happy hour, the drive-thru' },
        { key: 'mostMore', label: 'Anything else?', type: 'textarea', hint: 'Travel, shift changes, anything the taps missed' }
      ] },
    // As taps, no line under the title (Chris, 2026-09-24). The experience
    // answers match the surplus rule's "two or more years of programmed
    // lifting". The gym's name goes in Anything else; hobbies went.
    { title: 'Training', fields: [
      { key: 'experience', label: 'Training experience', type: 'choice',
        options: ['never', 'on and off, no program', 'under 2 years on a program', '2+ years on a program'] },
      { key: 'currentTraining', label: 'What you do now', type: 'multi', none: 'nothing right now',
        options: ['nothing right now', 'weights', 'walking', 'running', 'cycling', 'swimming', 'rowing', 'hiking', 'HIIT or CrossFit', 'boxing', 'classes', 'pilates', 'yoga', 'sports', 'home workouts'] },
      { key: 'trainWhere', label: 'Where you train', type: 'choice', options: ['a gym', 'home gym', 'both', 'no gym'] },
      { key: 'daysPerWeek', label: 'Days a week you can train', type: 'choice', options: ['2', '3', '4', '5', '6', '7'] },
      { key: 'sessionLength', label: 'Minutes per session', type: 'choice', options: ['30', '45', '60', '75', '90'] },
      { key: 'equipment', label: 'Equipment you can use', type: 'multi', none: 'bodyweight only',
        options: ['full gym', 'dumbbells', 'barbell and rack', 'machines', 'cables', 'kettlebells', 'bands', 'bodyweight only'] },
      { key: 'sports', label: 'Sports you play', type: 'multi', none: 'none',
        options: ['none', 'basketball', 'golf', 'soccer', 'pickleball', 'tennis', 'softball or baseball', 'volleyball', 'hockey', 'skiing or snowboarding', 'martial arts'] },
      { key: 'trainingMore', label: 'Anything else?', type: 'textarea', hint: 'Your gym’s name, how often you play, anything the taps missed' }
    ] },
    // Chris's wording, 2026-09-23: Rule One, from the methods file.
    // As taps (Chris, 2026-09-24). The injury follow-ups answer what block 1
    // left open (how long, which movements); the pre-exercise question is
    // the doctor rule's screen, and a yes reaches Chris before any plan.
    { title: 'Health', hint: 'Rule #1 - Don’t get hurt. Rule #2 - See rule #1.', fields: [
      { key: 'injuries', label: 'Injuries or anything that hurts', type: 'multi', none: 'none',
        options: ['none', 'neck', 'shoulder', 'elbow', 'wrist', 'lower back', 'hip', 'knee', 'ankle or foot'] },
      { key: 'injuryHowLong', label: 'How long has it hurt?', type: 'choice', options: ['weeks', 'months', 'years'],
        when: { key: 'injuries', picked: true, except: 'none' } },
      { key: 'injuryWhen', label: 'It hurts when', type: 'multi',
        options: ['pushing', 'pulling', 'squatting', 'overhead', 'gripping', 'running', 'stairs', 'all the time'],
        when: { key: 'injuries', picked: true, except: 'none' } },
      { key: 'injurySeen', label: 'Seen a doctor or PT about it?', type: 'yesno', when: { key: 'injuries', picked: true, except: 'none' } },
      { key: 'parq', label: 'Has a doctor told you to limit exercise, or do you get chest pain, dizziness or fainting when active?', type: 'yesno' },
      { key: 'pregnant', label: 'Pregnant, or planning to be?', type: 'yesno', when: { key: 'sex', is: 'female' } },
      { key: 'conditions', label: 'Medical conditions', type: 'multi', none: 'none',
        options: ['none', 'high blood pressure', 'high cholesterol', 'diabetes or pre-diabetes', 'heart condition', 'asthma', 'thyroid', 'sleep apnea', 'arthritis'] },
      { key: 'allergies', label: 'Food allergies', type: 'multi', none: 'none',
        options: ['none', 'dairy', 'gluten', 'nuts', 'shellfish', 'eggs', 'soy'] },
      { key: 'foodsAvoided', label: 'Foods you won’t eat', type: 'multi', none: 'none',
        options: ['none', 'vegetarian', 'vegan', 'no pork', 'no red meat', 'no fish', 'picky about vegetables'] },
      { key: 'supplements', label: 'Supplements you take now', type: 'multi', none: 'none',
        options: ['none', 'protein powder', 'creatine', 'multivitamin', 'fish oil', 'vitamin D', 'magnesium', 'pre-workout'] },
      { key: 'creatineDose', label: 'Creatine a day', type: 'choice', options: ['3 g', '5 g', '10 g', 'not sure'],
        when: { key: 'supplements', picked: ['creatine'] } },
      // Morning unless they say night (Chris, 2026-12-01); it moves the
      // Supplements section on the phone (dayLayout). DRAFT wording.
      { key: 'supplementsWhen', label: 'When do you want to take your supplements?', type: 'choice', options: ['morning', 'night'],
        hint: 'The Brofessor likes the morning, before fasted cardio. Done early, never forgotten.' },
      { key: 'sleepHours', label: 'Hours of sleep a night', type: 'choice', options: ['under 5', '5 to 6', '6 to 7', '7 to 8', '8+'] },
      { key: 'sleepHow', label: 'How you sleep', type: 'multi',
        options: ['sleep well', 'trouble falling asleep', 'wake up at night', 'wake up tired', 'snore'] },
      { key: 'stress', label: 'Stress', type: 'choice', options: ['low', 'medium', 'high'] },
      // A Brotocol in waiting (Chris, 2026-09-23); here from Most days since
      // 2026-09-24, so it is not asked again every block.
      { key: 'teethBrush', label: 'Brush your teeth', type: 'choice', options: ['once a day', 'twice a day', 'more'] },
      { key: 'teethFloss', label: 'Floss', type: 'choice', options: ['never', 'sometimes', 'every day'] },
      // Every plan has flossing, due at the time picked here (Chris,
      // 2026-09-26; methods section 1b).
      { key: 'flossWhen', label: 'When would you floss?', type: 'choice', options: ['morning', 'after lunch', 'after dinner', 'before bed'] },
      // No hint (Chris removed it, 2026-09-24).
      { key: 'ancillariesYes', label: 'Are you on anything prescribed?', type: 'yesno' }
    ] },
    // Shown only after a yes above: what the ancillary rules need (methods
    // section 6b). Any number of medications (Chris, 2026-09-24): tap each,
    // and each gets its own form, dose, how often, how long and side
    // effects. Who prescribes it and the next appointment are not asked.
    { title: 'Your prescription', when: { key: 'ancillariesYes', is: 'yes' },
      hint: 'We will never recommend changes to meds. We need to know so your plan works around it.',
      fields: [
        { key: 'rxMeds', label: 'What are you on?', type: 'multi', options: RX_MEDS.map(function (m) { return m.name; }) }
      ].concat(RX_MEDS.reduce(function (all, m) { return all.concat(rxFields(m)); }, [])) },
    // Everything The Brofessor puts in a client's hands (methods 4b, 4c, 6c),
    // as one set of chips (Chris, 2026-09-24); the MyFitnessPal note sits
    // under them. The line under the title is Chris's.
    { title: 'Tools', hint: 'None are required to start.', fields: [
      // No "none of these" (Chris, 2026-09-24): nothing tapped means nothing.
      // The chips sit under four small headings (`groups`; Chris found one
      // block of 22 too busy on his phone). `options` is every chip in order.
      { key: 'tools', label: 'What do you have now?', type: 'multi', groups: TOOL_GROUPS,
        options: TOOL_GROUPS.reduce(function (all, g) { return all.concat(g.options); }, []) },
      { key: 'toolsOpen', label: 'Willing to buy tools if the plan calls for them?', type: 'yesno' }
    ] },
    { title: 'Music', hint: 'The Brofessor can make music suggestions for your sessions.', fields: [
      // Chris's wording, 2026-09-23.
      // Buttons, YouTube Music added; the genres as chips; artists and songs
      // in one box, the only typing that does real work (Chris, 2026-09-24).
      { key: 'musicService', label: 'What music service do you use?', type: 'choice',
        options: ['Spotify', 'Apple Music', 'Amazon Music', 'YouTube Music', 'something else', 'I raw dog training'] },
      // "I raw dog training" means no music: the rest of the page steps aside.
      { key: 'musicType', label: 'What do you train to?', type: 'multi',
        options: ['hip hop', 'rock', 'metal', 'country', 'house or techno', 'EDM', 'pop', 'Latin', 'classic rock', 'R&B'],
        unless: { key: 'musicService', is: 'I raw dog training' } },
      { key: 'musicFavs', label: 'Artists and songs you train to', type: 'textarea',
        hint: 'Snoop Dogg, Lil Wayne. Hype song: Dusted ’N’ Disgusted',
        unless: { key: 'musicService', is: 'I raw dog training' } },
      { key: 'cleanOnly', label: 'Clean versions only?', type: 'yesno',
        unless: { key: 'musicService', is: 'I raw dog training' } }
    ] }
  ];

  // Every page ends with one optional box for what the taps missed (Chris,
  // 2026-09-24). Pages that word their own (Goals, Your work day) keep it;
  // the rest get this one, under a key fixed here so answers keep their name.
  var MORE_KEYS = {
    'Personal Info': 'personalMore', 'Your days off': 'offMore', 'Most days': 'mostMore', 'Training': 'trainingMore',
    'Health': 'healthMore', 'Your prescription': 'rxMore', 'Tools': 'toolsMore', 'Music': 'musicMore'
  };
  INTAKE_SECTIONS.forEach(function (s) {
    if (!MORE_KEYS[s.title] || s.fields.some(function (f) { return f.key === MORE_KEYS[s.title]; })) return;
    s.fields.push({ key: MORE_KEYS[s.title], label: 'Anything else?', type: 'textarea', hint: 'Anything the taps missed' });
  });

  /* Say it instead (Chris, 2026-12-12): a client talks a step through, using
     the phone keyboard's dictation, and the coach server asks Claude to fill
     that step's answers from the words. The client checks the step before
     going on; nothing is sent until they send the intake.
     - Tap-only, never filled from words (Chris confirmed, 2026-12-12): the
       prescription page, the pre-exercise question, pregnancy and "on
       anything prescribed?". A wrong guess there changes what the coach does.
     - Only blank answers are filled; a tap the client made always stands.
     - The client's own words are kept, one key per step (SAID_KEYS), and
       printed for the coach under the step (Chris: keep them).
     The prompts are DRAFT wording; the work day's is Chris's (approved from
     the mockup, 2026-12-12). */
  var SAY_NEVER = ['parq', 'pregnant', 'ancillariesYes'];
  var SAID_KEYS = {
    'Personal Info': 'personalSaid', 'Goals': 'goalsSaid', 'Your work day': 'workSaid', 'Your days off': 'offSaid',
    'Most days': 'mostSaid', 'Training': 'trainingSaid', 'Health': 'healthSaid', 'Tools': 'toolsSaid', 'Music': 'musicSaid'
  };
  var SAY_PROMPTS = {
    'Personal Info': 'Say your name, date of birth, height, weight now and the weight you want, by when, your waist, your body fat and max heart rate if you know them, and who’s at home.',
    'Goals': 'Say what you want to get out of this, why now, what has stopped you before, diets you’ve tried and how they went, and any fitness test coming up.',
    'Your work day': 'Say when you wake up, when you start and finish work, what kind of work, when you eat and where, when you could train, your evening and when you go to bed.',
    'Your days off': 'Say when you wake up, your morning, when you eat and where, when you could train, your evening and when you go to bed.',
    'Most days': 'Say your steps and water, the nights you drink and how much, your coffee or energy drinks, when you’d finish your extra protein, the time that doesn’t move, and what you’d trade for training time.',
    'Training': 'Say what training you’ve done before, what you do now, where you train, how many days and minutes you have, your equipment and any sports.',
    'Health': 'Say any injuries and when they hurt, medical conditions, food allergies, foods you won’t eat, supplements, your sleep, your stress, and how often you brush and floss. The questions about your doctor, pregnancy and prescriptions are taps only.',
    'Tools': 'Say what you have now: apps, a scale, a watch, cardio machines, bands, and whether you’d buy tools if the plan calls for them.',
    'Music': 'Say your music service, what you train to, artists and songs, and whether you want clean versions only.'
  };
  var SAY_MAX = 2000;   // characters of words, the same bound as any answer

  // A step's own "Anything else?" box: the client's words are kept whole
  // instead, so it is never filled from them.
  var isMoreBox = function (f) { return f.type === 'textarea' && f.label === 'Anything else?'; };

  // The questions talking can fill on a step: [{ key, label, type, options }],
  // [] for a step with none (the prescription page).
  function sayQuestions(section) {
    if (!section || !SAID_KEYS[section.title]) return [];
    return section.fields.filter(function (f) { return SAY_NEVER.indexOf(f.key) < 0 && !isMoreBox(f); })
      .map(function (f) {
        var q = { key: f.key, label: f.label, type: f.type };
        if (f.type === 'yesno') q.options = YESNO.slice();
        else if (f.options) q.options = f.options.slice();
        if (f.dunno) q.options = ['don’t know'];
        return q;
      });
  }

  var NUMBER_BOUNDS = { weight: [60, 700], goalWeight: [60, 700], waist: [15, 90], bodyFat: [2, 70], maxHr: [100, 230] };

  // One spoken answer checked against its question: the stored value, or
  // null when it is not one the form could hold.
  function sayValue(q, picks) {
    var list = (Array.isArray(picks) ? picks : [picks]).map(function (p) { return String(p == null ? '' : p).trim(); }).filter(Boolean);
    if (!list.length) return null;
    var one = list[0];
    var match = function (p) {
      var low = p.toLowerCase().replace(/'/g, '’');
      for (var i = 0; i < (q.options || []).length; i++) if (q.options[i].toLowerCase() === low) return q.options[i];
      return null;
    };
    if (q.type === 'choice' || q.type === 'yesno') return match(one);
    if (q.type === 'multi') {
      var got = [];
      list.forEach(function (p) { var m = match(p); if (m && got.indexOf(m) < 0) got.push(m); });
      if (!got.length) return null;
      var f = fieldByKey(q.key);
      // The field's "none" never stands beside a real pick.
      if (f && f.none && got.length > 1) got = got.filter(function (p) { return p !== f.none; });
      got.sort(function (x, y) { return q.options.indexOf(x) - q.options.indexOf(y); });
      return got.join('\n');
    }
    if (q.type === 'time') {
      var t = /^(\d{1,2}):(\d{2})$/.exec(one);
      if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) return null;
      return clockWords((t[1].length === 1 ? '0' : '') + t[1] + ':' + t[2]);
    }
    if (q.type === 'number') {
      if (q.options && match(one)) return match(one);   // "I don't know"
      var n = Number(one.replace(/[^0-9.]/g, ''));
      var b = NUMBER_BOUNDS[q.key] || [0, 100000];
      if (!/\d/.test(one) || !isFinite(n) || n <= b[0] || n > b[1]) return null;
      return String(n);
    }
    if (q.type === 'height') {
      var h = Number(one);
      return isFinite(h) && h >= 48 && h <= 96 ? String(Math.round(h)) : null;
    }
    if (q.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(one)) return null;
      var d = localToDate(one);
      if (isNaN(d.getTime()) || dateToLocal(d) !== one) return null;
      var today = todayLocal();
      var fd = fieldByKey(q.key);
      if (fd && fd.future ? one < today : one >= today) return null;
      return one;
    }
    if (q.type === 'text' || q.type === 'textarea') return one.slice(0, 500);
    return null;
  }

  function fieldByKey(key) {
    var all = intakeFields();
    for (var i = 0; i < all.length; i++) if (all[i].key === key) return all[i];
    return null;
  }

  // What came back from Claude, kept only where it is a real answer to a
  // question on this step: { values: { key: value }, guessed: [key] }.
  // items: [{ key, picks, guessed }].
  function sayClean(section, items) {
    var qs = sayQuestions(section), values = {}, guessed = [];
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var q = qs.filter(function (x) { return x.key === it.key; })[0];
      if (!q || values[q.key] !== undefined) return;
      var v = sayValue(q, it.picks);
      if (v === null) return;
      values[q.key] = v;
      if (it.guessed === true) guessed.push(q.key);
    });
    return { values: values, guessed: guessed };
  }

  /* The checked values into the client's answers, blanks only. A value for
     a question the merged answers would hide (meal 4 when they eat three
     times) is left out. Returns { answers, filled: [key], left: [key] }:
     left is the step's questions still blank that the client can see. */
  function sayMerge(section, answers, values) {
    var a = {}, k;
    for (k in (answers || {})) a[k] = answers[k];
    var filled = [];
    for (k in (values || {})) if (blank(a[k])) { a[k] = values[k]; filled.push(k); }
    var shown = visibleFields(section, a).map(function (f) { return f.key; });
    filled = filled.filter(function (key) {
      if (shown.indexOf(key) >= 0) return true;
      delete a[key];
      return false;
    });
    var left = sayQuestions(section).filter(function (q) { return shown.indexOf(q.key) >= 0 && blank(a[q.key]); })
      .map(function (q) { return q.key; });
    return { answers: a, filled: filled, left: left };
  }

  function intakeFields() {
    return INTAKE_SECTIONS.reduce(function (all, s) { return all.concat(s.fields); }, []);
  }

  // The routine sections alone: the short form asked again when a new plan
  // block arrives, and the part of the intake the baseline is read from.
  function routineSections() {
    return INTAKE_SECTIONS.filter(function (s) { return s.routine; });
  }

  var blank = function (v) { return v === undefined || v === null || String(v).trim() === ''; };
  var clean = function (v) { return blank(v) ? '' : String(v).trim().replace(/\s*\n+\s*/g, '; '); };

  // Which version a set of answers was given to, when the record does not
  // say: version 1 answers carry a legacy key and none of the new routine
  // keys. Nothing answered at all is the current version.
  function intakeVersionOf(answers) {
    var a = answers || {};
    var asked = function (keys) { return keys.some(function (k) { return !blank(a[k]); }); };
    var newKeys = routineSections().reduce(function (all, s) {
      return all.concat(s.fields.map(function (f) { return f.key; }));
    }, []).filter(function (k) { return k !== 'job' && k !== 'activity' && k !== 'workHours'; });
    if (asked(newKeys)) return INTAKE_VERSION;
    return asked(['wakeTime', 'bedTime']) ? 1 : INTAKE_VERSION;
  }

  // Plain text block for the coach: what Chris pastes into the Claude
  // Project, and the same words the app coach reads. Version 1 answers print
  // their routine lines under the old heading, since the new sections would
  // show them nothing.
  function formatIntakeForCoach(name, answers) {
    var a = visibleAnswers(answers);
    var v = intakeVersionOf(a);
    var out = ['INTAKE: ' + (name || 'new client'), ''];
    visibleSections(a).forEach(function (sec) {
      var fields = visibleFields(sec, a);
      if (v === 1 && sec.routine) {
        if (sec.pass !== 'work') return;
        // The three old lines, plus job and activity, under the old title.
        // workHours kept its key; only its label moved.
        var legacy = [{ key: 'job', label: 'What do you do all day?' }, { key: 'activity', label: 'How active is that?' },
          { key: 'wakeTime', label: INTAKE_LEGACY.wakeTime.label }, { key: 'workHours', label: 'Work hours' }, { key: 'bedTime', label: INTAKE_LEGACY.bedTime.label }];
        var old = legacy.filter(function (f) { return !blank(a[f.key]); })
          .map(function (f) { return f.label + ': ' + clean(a[f.key]); });
        if (old.length) { out.push('YOUR DAY'); out = out.concat(old); out.push(''); }
        return;
      }
      var lines = fields.filter(function (f) { return !blank(a[f.key]); })
        .map(function (f) {
          var val = f.type === 'time' ? clean(a[f.key])
            : f.type === 'height' ? heightWords(a[f.key])
            : f.type === 'multi' ? picksOf(a[f.key]).join(', ') : clean(a[f.key]);
          return f.label + ': ' + val;
        });
      // A gone key prints under its section: always for a section that no
      // longer asks it, and for a routine section only where the new key
      // it replaces was left blank (a version-1 bed time under a re-answer).
      // `always` prints it whatever was answered since (an activity level has
      // no new key standing in for it); `when` hides a follow-up whose own
      // question was answered No (CTO, 2026-09-24).
      Object.keys(INTAKE_LEGACY).forEach(function (k) {
        var L = INTAKE_LEGACY[k];
        if (L.section !== sec.title || blank(a[k])) return;
        if (L.when && !whenMet(L.when, a)) return;
        if (sec.routine && !L.always && !(L.replaces && blank(a[L.replaces]))) return;
        lines.push(L.label + ': ' + clean(a[k]));
      });
      // Say it instead: the client's own words, under the step they spoke to.
      if (SAID_KEYS[sec.title] && !blank(a[SAID_KEYS[sec.title]])) lines.push('In their own words: ' + clean(a[SAID_KEYS[sec.title]]));
      if (!lines.length) return;
      out.push(sec.title.toUpperCase());
      out = out.concat(lines);
      out.push('');
    });
    return out.join('\n').trim();
  }

  // The answers that stand: anything under a section or field the client's
  // other answers hide (a prescription after a No, songs after "I raw dog
  // training") is dropped, so what is stored, printed and read by the coach
  // is what the client saw on the summary. Typed text behind a flipped
  // button is kept on the phone until they send.
  function visibleAnswers(answers) {
    var a = answers || {};
    var keep = {};
    // An old answer stands only while its page does: the old typed
    // prescription goes after a No, like the new one (2026-09-24).
    var shownTitles = visibleSections(a).map(function (s) { return s.title; });
    Object.keys(INTAKE_LEGACY).forEach(function (k) {
      var sec = INTAKE_LEGACY[k].section;
      var known = INTAKE_SECTIONS.some(function (s) { return s.title === sec; });
      var L = INTAKE_LEGACY[k];
      if (L.when && !whenMet(L.when, a)) return;   // an old follow-up after its No
      if (!blank(a[k]) && (!known || shownTitles.indexOf(sec) >= 0)) keep[k] = a[k];
    });
    visibleSections(a).forEach(function (sec) {
      visibleFields(sec, a).forEach(function (f) { if (!blank(a[f.key])) keep[f.key] = a[f.key]; });
      var said = SAID_KEYS[sec.title];
      if (said && !blank(a[said])) keep[said] = a[said];
    });
    return keep;
  }

  // The yes and no a two-button question stores. The app draws the buttons
  // from this, and every `when` clause compares against it.
  var YESNO = ['yes', 'no'];

  // The sections a client sees, given their answers so far: a conditional
  // section (`when`) appears only once its question is answered that way.
  function visibleSections(answers, sections) {
    var a = answers || {};
    return (sections || INTAKE_SECTIONS).filter(function (s) { return !s.when || whenMet(s.when, a); });
  }

  // The picks of a `multi` answer: one per line.
  function picksOf(v) {
    return blank(v) ? [] : String(v).split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  // A `when` clause: `is` (the answer is exactly that), `above` (a number
  // over another answer's number: goal weight over current weight), or
  // `picked`: true for anything tapped in a multi other than `except`, or a
  // list for any one of those picks.
  function whenMet(w, a) {
    if (w.above) {
      var x = parseFloat(a[w.key]), y = parseFloat(a[w.above]);
      return !isNaN(x) && !isNaN(y) && x > y;
    }
    if (w.atLeast) { var n = parseFloat(a[w.key]); return !isNaN(n) && n >= w.atLeast; }
    if (Array.isArray(w.picked)) return picksOf(a[w.key]).some(function (p) { return w.picked.indexOf(p) >= 0; });
    if (w.picked) return picksOf(a[w.key]).some(function (p) { return p !== w.except; });
    return a[w.key] === w.is;
  }

  // The fields of a section a client sees now: a `when` field appears only
  // once its question is answered that way, and an `unless` field goes away
  // when it is. A yes/no field's options are always yes and no.
  function visibleFields(section, answers) {
    var a = answers || {};
    return section.fields.filter(function (f) {
      if (f.when && !whenMet(f.when, a)) return false;
      if (f.also && !whenMet(f.also, a)) return false;   // a second condition
      if (f.unless && a[f.unless.key] === f.unless.is) return false;
      return true;
    });
  }

  /* The baseline: the client's routine as one object, from either version of
     the answers. Every field is a trimmed string, '' when unanswered, so a
     reader never checks for undefined. `empty` is true when nothing about the
     routine was answered. Version 1 answers fill the work day's wake, hours
     and bed and nothing else. */
  function routineBaseline(answers) {
    var a = visibleAnswers(answers);
    var v = intakeVersionOf(a);
    var pick = function (key, legacy) { return clean(!blank(a[key]) ? a[key] : (legacy ? a[legacy] : '')); };
    // The tapped answers (2026-09-24) fill the same slots the typed ones
    // did, in words the day strip and the coach read: '5:30am', '7:15am,
    // 8am to 5pm'. A slot with nothing tapped falls back to the typed answer.
    // A wheel's time is stored in words already ('10:30pm', see clockWords),
    // so it reads as it is, and a typed '10:30' is never turned into morning.
    var t = function (key) { return blank(a[key]) ? '' : String(a[key]).trim(); };
    var list = function (key) { return picksOf(a[key]).join(', '); };
    var or = function (built, key, legacy) { return built || pick(key, legacy); };
    var day = function (p) {
      // '7am at home, 11am at work': the meals they said they eat, in order.
      var count = parseFloat(a[p + 'MealCount']);
      var meals = [];
      for (var i = 1; i <= MAX_MEALS && !isNaN(count) && i <= count; i++) {
        var at = t(p + 'Meal' + i), where = t(p + 'Meal' + i + 'Where');
        // '7am at home', '11am at work', '6pm out'.
        if (at || where) meals.push([at, where && (where === 'out' ? 'out' : 'at ' + where)].filter(Boolean).join(' '));
      }
      var train = [t(p + 'Train'), t(p + 'Train2')].filter(Boolean).join(', or ');
      return {
        wake: t(p + 'Wake'), meals: meals.join(', '),
        train: train, evening: list(p + 'Evening'), bed: t(p + 'Bed'),
        // Finding the time (version 4).
        morning: list(p + 'Morning'), screens: t(p + 'Screens')
      };
    };
    // A "none" or "nothing" tap and words in the box below it: the words win,
    // since the client named something (CTO, step 3).
    var joinMore = function (key, more, none) {
      var picks = picksOf(a[key]);
      if (t(more)) picks = picks.filter(function (p) { return p !== none; });
      return picks.concat(t(more) ? [t(more)] : []).join(', ');
    };
    var w = day('work'), o = day('off');
    var hours = [t('workStart'), t('workEnd')].filter(Boolean).join(' to ');
    // 'Fri, Sat; 10 or more on the biggest night', '3 a day, the last at noon'.
    var nights = list('alcoholNights');
    var drinks = nights === 'none' ? 'none'
      : [nights, t('alcoholMost') && t('alcoholMost') + ' on the biggest night'].filter(Boolean).join('; ');
    var last = t('caffeineLast');
    var caffeine = t('caffeineCount') ? t('caffeineCount') + ' a day' + (last && t('caffeineCount') !== '0' ? ', the last ' + (last === 'noon' ? 'at noon' : 'in the ' + last) : '') : '';
    var b = {
      version: v,
      job: pick('job'), activity: pick('activity'), workDays: list('workDays'),
      work: { wake: or(w.wake, 'workWake', 'wakeTime'), hours: or(hours, 'workHours'), meals: or(w.meals, 'workMeals'),
              train: or(w.train, 'workTrain'), evening: or(w.evening, 'workEvening'), bed: or(w.bed, 'workBed', 'bedTime'),
              morning: w.morning, commute: t('workCommuteEach'), lunch: t('workLunch'), screens: w.screens },
      off: { wake: or(o.wake, 'offWake'), meals: or(o.meals, 'offMeals'), train: or(o.train, 'offTrain'),
             evening: or(o.evening, 'offEvening'), bed: or(o.bed, 'offBed'),
             morning: o.morning, screens: o.screens },
      most: { steps: pick('steps'), water: pick('water'), alcohol: or(drinks, 'alcohol'), caffeine: or(caffeine, 'caffeine'),
              fixed: joinMore('fixedTime', 'fixedMore', 'none'), trade: joinMore('trade', 'tradeMore', 'nothing') },
      habitKeep: pick('habitKeep'), habitBreak: pick('habitBreak'), obstacle: pick('obstacle'),
      // Who cooks, and what the routine pages' own boxes add, so the coach
      // reads them with the routine (CTO, 2026-09-24).
      cooks: pick('workCooks'),
      notes: { work: pick('workMore'), off: pick('offMore'), most: pick('mostMore') }
    };
    b.empty = ![b.work, b.off, b.most].some(function (g) {
      return Object.keys(g).some(function (k) { return g[k] !== ''; });
    });
    return b;
  }

  // A time from the phone's wheel ('17:30') in words ('5:30pm'), which is
  // how the app stores it: a stored answer then says am or pm, and never
  // looks like a typed '10:30' that meant the evening. Anything else comes
  // back as it was, trimmed. hhmm() turns it back for the wheel.
  function clockWords(v) {
    var s = String(v == null ? '' : v).trim();
    // Two-digit hours only: the wheel always sends '05:30', and a typed
    // '5:30' could be either end of the day, so it is left as typed.
    var m = /^(\d{2}):(\d{2})$/.exec(s);
    if (!m) return s;
    var h = Number(m[1]), mm = Number(m[2]);
    if (h > 23 || mm > 59) return s;
    if (h === 12 && mm === 0) return 'noon';
    if (h === 0 && mm === 0) return 'midnight';
    return (h % 12 || 12) + (mm ? ':' + (mm < 10 ? '0' : '') + mm : '') + (h >= 12 ? 'pm' : 'am');
  }

  // A stored time back to what the wheel shows ('5:30pm' -> '17:30'); ''
  // when it cannot be read (a typed answer the wheel cannot show).
  function hhmm(v) {
    var s = String(v == null ? '' : v).trim();
    if (!/(am|pm|noon|midnight)$/i.test(s)) return /^\d{2}:\d{2}$/.test(s) ? s : '';
    var min = timeFromText(s);
    if (min === null) return '';
    var h = Math.floor(min / 60), m = min % 60;
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  // The slots of a baseline, by flat key, and how a change in each is named.
  var SLOT_LABELS = {
    workDays: 'Your work day: Work days', job: 'Your work day: Work', activity: 'Your work day: How active',
    workWake: 'Your work day: Wake', workHours: 'Your work day: Leave, work and commute', workMeals: 'Your work day: Meals',
    workTrain: 'Your work day: Could train', workEvening: 'Your work day: Evening', workBed: 'Your work day: Bed',
    offWake: 'Your days off: Wake', offMeals: 'Your days off: Meals', offTrain: 'Your days off: Could train',
    offEvening: 'Your days off: Evening', offBed: 'Your days off: Bed',
    steps: 'Most days: Steps', water: 'Most days: Water', alcohol: 'Most days: Alcohol', caffeine: 'Most days: Caffeine',
    // Version 4, finding the time.
    workMorning: 'Your work day: Morning', workCommute: 'Your work day: Commute', workLunch: 'Your work day: Lunch break',
    workScreens: 'Your work day: Screens', offMorning: 'Your days off: Morning', offScreens: 'Your days off: Screens',
    fixed: 'Most days: Time that doesn’t move', trade: 'Most days: Would trade for training'
  };
  // Slots first asked in version 4: a blank before them was never asked, so
  // a first answer is not a change (the same trap as 2026-09-23's wake time).
  // This holds for good, not only across version 3 to 4: a client who left
  // one blank and fills it in at a later block shows no change there either.
  // The price is small; the answer itself still reaches the coach (CTO, step 3).
  var NEW_SLOTS_V4 = ['workMorning', 'workCommute', 'workLunch', 'workScreens', 'offMorning', 'offScreens', 'fixed', 'trade'];

  // A baseline as one flat object keyed by the version 2 field keys.
  function flatBaseline(b) {
    var out = { workDays: b.workDays || '', job: b.job, activity: b.activity, steps: b.most.steps, water: b.most.water, alcohol: b.most.alcohol, caffeine: b.most.caffeine,
      fixed: b.most.fixed || '', trade: b.most.trade || '' };
    Object.keys(b.work).forEach(function (k) { out['work' + k[0].toUpperCase() + k.slice(1)] = b.work[k]; });
    Object.keys(b.off).forEach(function (k) { out['off' + k[0].toUpperCase() + k.slice(1)] = b.off[k]; });
    return out;
  }

  // The routine fields whose answers changed between two sets of answers:
  // [{ key, label, from, to }]. The measure of routine change (brief 5d).
  // Compared slot by slot through routineBaseline, so a first answer in the
  // old shape (wakeTime, bedTime) against a new one (workWake, workBed) is
  // not a change when the times are the same.
  function routineChanges(before, after) {
    // Slot by slot, not field by field: a tapped answer and a typed one fill
    // the same slot, and one slot (the work hours) is built from four taps.
    var b = flatBaseline(routineBaseline(before)), a = flatBaseline(routineBaseline(after));
    var TIMED = /^(work|off)(Wake|Hours|Meals|Train|Bed)$/;
    return Object.keys(SLOT_LABELS).filter(function (k) {
      if (NEW_SLOTS_V4.indexOf(k) !== -1 && !b[k]) return false;
      return TIMED.test(k) ? !sameSlot(k, b[k], a[k]) : b[k] !== a[k];
    })
      .map(function (k) { return { key: k, label: SLOT_LABELS[k], from: b[k], to: a[k] }; });
  }

  /* A clock time from the start of a free-text answer, as minutes from
     midnight, or null when none can be read. Accepts '5:30', '5:30 am',
     '6pm', '17:30', '6', 'about 6', '10.30pm'. A bare hour with no am or pm
     is read the way people write it: `opts.pm` says the field is an evening
     one (bed, evening), where '6' means 18:00 and '10' means 22:00; otherwise
     '6' is 06:00. This places a block on the day strip and never changes
     what the client wrote. */
  function timeFromText(text, opts) {
    var s = String(text || '');
    if (/\bnoon\b/i.test(s)) return 720;
    if (/\bmidnight\b/i.test(s)) return 0;
    // The first number that can be a clock time. A bare number is a clock
    // hour only when it could be one: "20 minutes" and "17" are skipped;
    // "17:30" and "6pm" are read.
    var re = /(?:^|[^\d.])(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?(?=\s|$|[,;.)])/gi;
    var m, h = null, min = 0, ap = '';
    while ((m = re.exec(s))) {
      var hh = Number(m[1]), mm = m[2] ? Number(m[2]) : 0, aa = m[3] ? m[3].replace(/\./g, '').toLowerCase() : '';
      if (!m[2] && !aa && (hh < 1 || hh > 12)) continue;
      if (hh > 24 || mm > 59) continue;
      h = hh; min = mm; ap = aa;
      break;
    }
    if (h === null) return null;
    if (ap === 'pm' && h < 12) h += 12;
    else if (ap === 'am' && h === 12) h = 0;
    else if (!ap && opts && opts.pm && h === 12) h = 0;   // "12" at bed time is midnight
    else if (!ap && opts && opts.pm && h >= 1 && h < 12) h += 12;
    if (h === 24) h = 0;
    return h * 60 + min;
  }

  // Every clock time in a slot's words, in order: '7am at home, 11am at
  // work' gives two; '5:30 pm, or 6 am' gives two. Each part is read by
  // timeFromText; parts with no time are skipped.
  function timesOf(text) {
    return String(text || '').split(/[,;\n]|\band\b|\bthen\b|\bor\b|\bto\b/i)
      .map(function (part) { return timeFromText(part); })
      .filter(function (t) { return t !== null; });
  }

  // Whether two answers for one routine slot say the same times (CTO,
  // 2026-09-24): a typed '5:30' and a tapped '5:30am' are the same wake time,
  // and a typed '8 to 5' and a tapped '8am to 5pm' the same hours. Times are
  // compared on a 12-hour clock, since a typed answer seldom says am or pm and
  // nobody's routine moves by exactly twelve hours. Work hours compare their
  // start and end only (the typed answer also carried the leave time). When
  // either side has no time to read, the words are compared instead.
  function sameSlot(key, before, after) {
    if (before === after) return true;
    var a = timesOf(before), b = timesOf(after);
    if (!a.length || !b.length) return false;
    if (key === 'workHours') { a = a.slice(-2); b = b.slice(-2); }
    if (a.length !== b.length) return false;
    return a.every(function (t, i) { return t % 720 === b[i] % 720; });
  }

  // Every submission's answers as one set, newest winning, so a routine
  // answered again on its own keeps the goals, health and habits from the
  // full intake underneath it. `rows` is newest first, each { answers }.
  function mergeIntakeAnswers(rows) {
    var out = {};
    (rows || []).slice().reverse().forEach(function (r) {
      var a = r && r.answers && typeof r.answers === 'object' ? r.answers : {};
      Object.keys(a).forEach(function (k) { if (!blank(a[k])) out[k] = a[k]; });
    });
    return out;
  }

  // Two copies of one half-finished form (the phone's and the server's, or
  // an old link's and a new one's) as one, so no answer typed into either is
  // lost (Chris, 2026-12-12: "It's really important the client doesn't lose
  // any info they've entered"). Every answer from both is kept; where both
  // hold one, the copy with more answers wins, as the one worked on longer.
  function mergeDraftAnswers(a, b) {
    var count = function (x) { return Object.keys(x || {}).filter(function (k) { return !blank(x[k]); }).length; };
    var small = count(a) > count(b) ? b : a, big = small === a ? b : a;
    var out = {};
    [small, big].forEach(function (x) {
      if (!x || typeof x !== 'object') return;
      Object.keys(x).forEach(function (k) { if (!blank(x[k])) out[k] = x[k]; });
    });
    return out;
  }

  // The routine is asked again when a new plan block arrives, and a block is
  // a change to the checklist: an item added or removed, or a due-by time
  // moved. A note edit or a re-sent link is not one. At most once a fortnight.
  var ROUTINE_AGAIN_DAYS = 14;
  function checklistChanged(before, after, today) {
    var day = today || todayLocal();
    // The time in force today: a step starting later is not a change yet.
    var key = function (it) { return it.id + '|' + dueByOn(it, day); };
    var a = (before || []).map(key).sort().join(','), b = (after || []).map(key).sort().join(',');
    return a !== b;
  }

  // The goals a client typed become the structured goals the plan carries.
  // One list since 2026-09-23: a goal with a long time frame in its own
  // words (months beyond the first block, a year, a season, a month name)
  // is a long-term goal; anything else is the next four weeks. Chris moves
  // them on the dashboard if the guess is wrong. The old two lists still read.
  // A season or a month name counts only after a time word ("by spring",
  // "before May"), so "fall asleep faster" and "I may run a 5k" stay short.
  var LONG_WORDS = /\b(by|in|before|until|till|this|next|for|through|come)\s+(the\s+)?(year|spring|summer|fall|autumn|winter|january|february|march|april|may|june|july|august|september|october|november|december)\b|\b(a|one|two|three|\d+)[\s-]*years?\b|\bnext year\b/i;
  function goalTerm(text) {
    var m = /(\d+)[\s-]*(month|months|mo)\b/i.exec(text);
    if (m) return Number(m[1]) >= 2 ? 'long' : 'short';
    var w = /(\d+)[\s-]*(week|weeks|wk|wks)\b/i.exec(text);
    if (w) return Number(w[1]) >= 5 ? 'long' : 'short';
    return LONG_WORDS.test(text) ? 'long' : 'short';
  }
  function goalsFromIntake(answers) {
    var a = answers || {};
    var mk = function (text, term) {
      return String(text || '').split('\n').map(function (s) { return s.trim(); })
        .filter(Boolean).map(function (t) { return { text: t, term: term || goalTerm(t) }; });
    };
    // Tapped goals take the term "By when?" gives them (3 months is the
    // next stretch; 6 months or a year is long); the client's own words in
    // the page's box each become a goal too (CTO, 2026-09-24).
    var by = String(a.goalBy || '');
    var tapped = /6 months|1 year/.test(by) ? 'long' : by === '3 months' ? 'short' : '';
    return normalizeGoals(mk(a.goals, tapped).concat(mk(a.goalsMore), mk(a.shortGoals, 'short'), mk(a.longGoals, 'long')));
  }

  // The intake fields that belong on the client's profile from day one.
  // The name the client typed wins over the one on the link, when they gave one.
  function profileFromIntake(name, answers) {
    var typed = [answers.firstName, answers.lastName].map(function (s) { return String(s || '').trim(); }).filter(Boolean).join(' ');
    return {
      name: typed || name || '',
      height: answers.height || '',
      weight: answers.weight || '',
      goalWeight: answers.goalWeight || '',
      birthday: answers.birthday || '',
      why: picksOf(answers.whyNow).join(', ')
    };
  }

  // ── Nutrition targets ─────────────────────────────────────────────────────
  /* The day's calories and macros, worked out from the intake by the methods
     file's own rules (section 2, Calories; section 3, Macros), so the
     arithmetic is done by code and not by the coach (Chris, 2026-12-07: "I
     also want to simplify this process"). The dashboard shows the working,
     my boss can set any number by hand, and the numbers that stand are kept
     on the client's record as `targets`. A draft's meals are then checked
     against them (mealDayCheck).

     The rules, as the methods file gives them:
     - Maintenance: Mifflin-St Jeor, times an activity multiplier set by the
       job and the training days.
     - Losing: a deficit by pounds to lose (over 50: 25 percent; 20 to 50:
       20; under 20: 15). The intake's pace moves it one row; slow in the
       bottom row is 10. A fitness test coming up caps it at 15.
     - Gaining: 5 percent for two or more years on a program or "stay lean",
       otherwise 10.
     - Floors: 1,200 calories for women, 1,500 for men.
     - Protein: 1 g per pound of goal weight. Fat: 0.35 g per pound of current
       weight. Carbs: the calories left.
     What it does not know: a GLP-1, a recomp at the same weight, or anything
     in the client's own words. Those are my boss's to set by hand. */
  var ACTIVITY_ROWS = {
    desk: { x: 1.2, label: 'desk job, trains under 3 days' },
    desk3: { x: 1.375, label: 'desk job, trains 3 to 4 days' },
    active: { x: 1.55, label: 'desk job training 5 days or more, or on their feet most of the day' },
    physical: { x: 1.725, label: 'physical job, plus training' }
  };
  var DEFICIT_ROWS = [10, 15, 20, 25];
  var CALORIE_FLOOR = { female: 1200, male: 1500 };
  var MEAL_DAY_SLACK = { calories: 50, protein: 10 };
  var FAT_PER_LB = 0.35;   // Chris, 2026-12-07: "Use 0.35 for fat"
  function roundTo(n, step) { return Math.round(n / step) * step; }
  function commas(n) { return Math.round(n).toLocaleString('en-US'); }
  function ageOn(birthday, today) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthday || ''));
    var t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(today || todayLocal()));
    if (!m || !t) return null;
    var age = Number(t[1]) - Number(m[1]);
    if (t[2] + t[3] < m[2] + m[3]) age--;
    return age >= 0 && age < 130 ? age : null;
  }
  function nutritionTargets(answers, today) {
    var a = answers || {};
    var weight = Number(a.weight), inches = Number(a.height), age = ageOn(a.birthday, today);
    var sex = a.sex === 'male' || a.sex === 'female' ? a.sex : '';
    var missing = [];
    if (!(weight > 0)) missing.push('current weight');
    if (!(inches > 0)) missing.push('height');
    if (age === null) missing.push('date of birth');
    if (!sex) missing.push('sex');
    if (missing.length) return { ok: false, missing: missing, working: [], notes: [] };

    var notes = [], working = [];
    var kg = weight / 2.2, cm = inches * 2.54;
    var bmr = 10 * kg + 6.25 * cm - 5 * age + (sex === 'male' ? 5 : -161);
    var days = Number(a.daysPerWeek) || 0, job = String(a.job || '');
    var row = /^physical/.test(job) ? ACTIVITY_ROWS.physical
      : job === 'on my feet' ? ACTIVITY_ROWS.active
      : days >= 5 ? ACTIVITY_ROWS.active : days >= 3 ? ACTIVITY_ROWS.desk3 : ACTIVITY_ROWS.desk;
    if (!job) notes.push('No job type on the intake, so it is counted as a desk job.');
    if (!days) notes.push('No training days on the intake, so none are counted.');
    var maintenance = bmr * row.x;
    working.push('Resting burn: ' + commas(bmr) + ' calories (' + (sex === 'male' ? 'man' : 'woman') + ', ' + age + ', ' +
      heightWords(inches) + ', ' + weight + ' lbs).');
    working.push('Maintenance: ' + commas(bmr) + ' x ' + row.x + ' = ' + commas(maintenance) + ' calories (' + row.label + ').');

    var goal = Number(a.goalWeight) > 0 ? Number(a.goalWeight) : 0;
    var percent = 0;
    if (!goal) notes.push('No goal weight on the intake, so this is maintenance, with protein from the current weight.');
    else if (goal < weight) {
      var toLose = weight - goal;
      var r = toLose > 50 ? 3 : toLose >= 20 ? 2 : 1, was = r;
      if (a.cutPace === 'aggressive') r = Math.min(r + 1, DEFICIT_ROWS.length - 1);
      if (a.cutPace === 'slow') r = Math.max(r - 1, 0);
      var why = commas(toLose) + ' lbs to lose is ' + DEFICIT_ROWS[was] + ' percent' +
        (r !== was ? '; the client asked for ' + a.cutPace + ', so ' + DEFICIT_ROWS[r] + ' percent' : '');
      if (a.testYes === 'yes' && r > 1) { r = 1; why += '; a fitness test is coming, so no more than ' + DEFICIT_ROWS[1] + ' percent'; }
      percent = -DEFICIT_ROWS[r];
      working.push('Deficit: ' + why + '.');
    } else if (goal > weight) {
      var lean = a.experience === '2+ years on a program' || a.bulkStyle === 'stay lean';
      percent = lean ? 5 : 10;
      working.push('Surplus: ' + percent + ' percent (' + (lean ? 'two or more years on a program, or wants to stay lean' : 'a beginner, or fine with some softness') + ').');
    } else notes.push('The goal weight is the current weight, so this is maintenance. For a recomp, set a 10 to 15 percent deficit by hand.');

    var raw = maintenance * (1 + percent / 100);
    var calories = roundTo(raw, 50);
    working.push('Calories: ' + commas(maintenance) + (percent ? (percent < 0 ? ' less ' : ' plus ') + Math.abs(percent) + ' percent' : '') +
      ' = ' + commas(raw) + ', rounded to ' + commas(calories) + ' calories.');
    var floor = CALORIE_FLOOR[sex];
    if (calories < floor) {
      notes.push('The formula gave ' + commas(calories) + ' calories, under the floor of ' + commas(floor) + ' calories. The floor is used.');
      calories = floor;
    }
    var protein = roundTo(goal || weight, 5);
    var fat = roundTo(weight * FAT_PER_LB, 5);
    var carbs = Math.max(0, roundTo((calories - protein * 4 - fat * 9) / 4, 5));
    working.push('Protein: 1 g per pound of ' + (goal ? 'goal weight (' + goal + ' lbs)' : 'current weight (' + weight + ' lbs)') + ' = ' + protein + ' g.');
    working.push('Fat: ' + FAT_PER_LB + ' g per pound of current weight (' + weight + ' lbs) = ' + fat + ' g. A guide.');
    working.push('Carbs: the calories left, ' + commas(Math.max(0, calories - protein * 4 - fat * 9)) + ' calories = ' + carbs + ' g. A guide.');
    return { ok: true, missing: [], notes: notes, working: working,
      bmr: Math.round(bmr), maintenance: Math.round(maintenance), multiplier: row.x, percent: percent,
      calories: calories, protein: protein, fat: fat, carbs: carbs };
  }
  // The four numbers as the record keeps them, or null when calories or
  // protein is missing. `by` says who set them: 'formula' or 'coach'.
  function normalizeTargets(t) {
    if (!t || typeof t !== 'object') return null;
    var n = function (v, max) { v = Math.round(Number(v)); return isFinite(v) && v > 0 && v <= max ? v : 0; };
    var calories = n(t.calories, 10000), protein = n(t.protein, 600);
    if (!calories || !protein) return null;
    return { calories: calories, protein: protein, fat: n(t.fat, 600), carbs: n(t.carbs, 1500),
      by: t.by === 'coach' ? 'coach' : 'formula' };
  }
  // The lines the coach is given with the intake, so the draft is built on
  // these numbers and they are not worked out a second time.
  function targetsLines(t) {
    t = normalizeTargets(t);
    if (!t) return [];
    return ['TARGETS (set on the dashboard. Use these numbers as they are; do not work them out again.)',
      'Calories: ' + commas(t.calories) + ' a day',
      'Protein: ' + t.protein + ' g a day']
      .concat(t.fat ? ['Fat: about ' + t.fat + ' g a day (a guide)'] : [])
      .concat(t.carbs ? ['Carbs: about ' + t.carbs + ' g a day (a guide)'] : []);
  }
  /* What each day's planned meals add up to, against the targets. One row a
     weekday, Monday first: { day, meals, calories, protein, ok }. A day is ok
     within 50 calories and 10 g of protein (methods 7B). With no targets a
     row carries its totals and ok is null. A plan with no meals gives []. */
  function mealDayCheck(items, targets, today) {
    var t = normalizeTargets(targets);
    var week = getWeekDates(today || todayLocal());
    var meals = (items || []).filter(isMeal);
    if (!meals.length) return [];
    return week.map(function (ymd, i) {
      var row = { day: DAYS[i], meals: 0, calories: 0, protein: 0, ok: null };
      meals.forEach(function (it) {
        if (!isAvailable(it, ymd)) return;
        row.meals++;
        row.calories += Number(it.detail && it.detail.calories) || 0;
        row.protein += Number(it.detail && it.detail.protein) || 0;
      });
      if (t) row.ok = Math.abs(row.calories - t.calories) <= MEAL_DAY_SLACK.calories && Math.abs(row.protein - t.protein) <= MEAL_DAY_SLACK.protein;
      return row;
    });
  }

  // ── Lifting programs (2.34.0) ─────────────────────────────────────────────
  /* Chris, 2026-12-07: "I want to build a library of programs. That I can
     pick from."

     A PROGRAM is which exercises go in which session, and the order of the
     sessions through the training week:
       { id, name, forWho, retired,
         sessions: [{ name, lower, exercises: [name, ...], core: [name, name] }],
         week: [session index, ...] }      one entry per training day, in order
     The first exercise of a session is its main lift. `lower` marks a lower
     day. `core` is the session's two movements done between exercises.

     A program need hold no sets, reps or warm-up: those are the session
     rules in the methods file, section 4, and programItems writes them the
     same way for every program. So a new program can be only a list of names.

     2.35.0 (Chris, 2026-12-07, on loading his old programs): an exercise may
     carry its own work sets, reps and a note, written on its line the way
     Chris types it, in a file or in the dashboard's editor:
         Leg press: 3 x 10 | Feet high
         Lateral raise: 3 x 12-15
         Leg curl | Slow on the way down
     programExercise reads a line. An exercise with its own numbers uses them
     in place of the session rule; one without keeps the rule. */
  var MAX_PROGRAM_NAME = 80, MAX_PROGRAM_FOR = 200, MAX_PROGRAM_SESSIONS = 7, MAX_SESSION_EXERCISES = 20;
  var MAX_EXERCISE_NOTE = 140, MAX_EXERCISE_SETS = 10, MAX_EXERCISE_REPS = 100, MAX_EXERCISE_SECONDS = 600;
  var PROGRAM_WARMUP = 'Band warm-up', PROGRAM_SLANT = 'Slant board squats';
  var PROGRAM_WARMUP_MINUTES = 8;
  // The words a client reads on a program's items. DRAFT wording, from
  // methods section 4; Chris approves.
  var PROGRAM_WORDING = {
    warmUpper: 'Upper body bands. Light, never to failure.',
    warmLower: 'Lower body bands. Light, never to failure.',
    slant: 'For leg strength and knee health. A couple of bodyweight sets to start, on the lowest incline.',
    // One warm-up wording, whether the work sets are the session rule's or
    // the exercise's own (Chris, 2026-12-07: "the client only ever sees one
    // warm-up wording"). `main` and `rest` are built from these below.
    mainWarm: 'Warm-up: 3 to 4 sets of 5 to 8 reps, starting very light and climbing.',
    restWarm: 'Warm-up: 1 to 2 sets of 5 to 8 reps.',
    mainWork: 'Then 2 work sets of 8 to 15 reps.',
    restWork: 'Then 2 work sets of 12 to 20 reps.',
    reserve: 'Two or three reps in reserve.',
    coreReps: '10 to 15 reps of each. Light. Stop a couple of reps short.',
    coreHolds: '20 to 30 seconds of each. Light.',
    coreMixed: '10 to 15 reps, or 20 to 30 seconds for the hold. Light. Stop a couple of reps short.'
  };
  PROGRAM_WORDING.main = PROGRAM_WORDING.mainWarm + ' ' + PROGRAM_WORDING.mainWork;
  PROGRAM_WORDING.rest = PROGRAM_WORDING.restWarm + ' ' + PROGRAM_WORDING.restWork;
  var PROGRAM_MAIN_REPS = 8, PROGRAM_REST_REPS = 12, PROGRAM_WORK_SETS = 2;

  function programText(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
  function isHold(name) { return /plank|hold/i.test(String(name || '')); }
  function isCalves(name) { return /calf|calves/i.test(String(name || '')); }

  /* One exercise line read: { name, sets, style, reps, repsTo, seconds,
     secondsTo, eachSide, note, bad }.
     "Leg press: 3 x 10 | Feet high" is 3 work sets of 10 reps with a note.
     The styles Chris writes (2026-12-07), after the sets:
         10            reps           8-12         a range of reps
         AMRAP         as many as possible          to failure
         30 sec        a timed set    8-10 each side
     With no numbers, sets is 0 and the session rule applies. `bad` is true
     when something follows the colon that is none of these, so
     programProblems can say so. */
  function programExercise(line) {
    var t = programText(line, 400), bar = t.indexOf('|');
    var note = bar === -1 ? '' : programText(t.slice(bar + 1), MAX_EXERCISE_NOTE);
    var head = (bar === -1 ? t : t.slice(0, bar)).trim();
    var out = { name: programText(head, MAX_PROGRAM_NAME), sets: 0, style: '', reps: 0, repsTo: 0, seconds: 0, secondsTo: 0, eachSide: false, note: note, bad: false };
    var colon = head.indexOf(':');
    if (colon === -1) return out;
    var fail = function () { out.bad = true; return out; };
    var m = /^(\d{1,2})\s*(?:x|×|sets? of|sets?)\s*(.+)$/i.exec(head.slice(colon + 1).trim());
    if (!m) return fail();
    var sets = Number(m[1]), rest = m[2].trim();
    if (sets < 1 || sets > MAX_EXERCISE_SETS) return fail();
    var side = /\s*(?:on\s+)?(?:each|per|a)\s+side$/i.exec(rest);
    if (side) rest = rest.slice(0, side.index).trim();
    var style = '', a = 0, b = 0, r;
    if (/^(?:amrap|as many(?: reps)? as possible)$/i.test(rest)) style = 'amrap';
    else if (/^(?:to )?failure$/i.test(rest)) style = 'failure';
    else if ((r = /^(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?\s*(?:s|secs?|seconds?)$/i.exec(rest))) {
      style = 'seconds'; a = Number(r[1]); b = r[2] ? Number(r[2]) : 0;
      if (a < 1 || a > MAX_EXERCISE_SECONDS || (b && (b <= a || b > MAX_EXERCISE_SECONDS))) return fail();
    } else if ((r = /^(\d{1,3})(?:\s*(?:-|–|to)\s*(\d{1,3}))?(?:\s*reps?)?$/i.exec(rest))) {
      style = 'reps'; a = Number(r[1]); b = r[2] ? Number(r[2]) : 0;
      if (a < 1 || a > MAX_EXERCISE_REPS || (b && (b <= a || b > MAX_EXERCISE_REPS))) return fail();
    } else return fail();
    out.name = programText(head.slice(0, colon), MAX_PROGRAM_NAME);
    out.sets = sets; out.style = style; out.eachSide = !!side;
    if (style === 'reps') { out.reps = a; out.repsTo = b; }
    if (style === 'seconds') { out.seconds = a; out.secondsTo = b; }
    return out;
  }

  // "3 x 8-10 each side": an exercise's own sets, the short way Chris types
  // them. Empty when it has none.
  function programExerciseDose(e) {
    if (!e || !e.sets) return '';
    var what = e.style === 'amrap' ? 'AMRAP' : e.style === 'failure' ? 'to failure'
      : e.style === 'seconds' ? e.seconds + (e.secondsTo ? '-' + e.secondsTo : '') + ' sec'
      : e.reps + (e.repsTo ? '-' + e.repsTo : '');
    return e.sets + ' x ' + what + (e.eachSide ? ' each side' : '');
  }

  // The same sets as the client reads them: "Then 3 work sets of 8 to 10
  // reps on each side."
  function programExerciseWords(e) {
    if (!e || !e.sets) return '';
    var what = e.style === 'amrap' ? 'of as many reps as possible' : e.style === 'failure' ? 'to failure'
      : e.style === 'seconds' ? 'of ' + e.seconds + (e.secondsTo ? ' to ' + e.secondsTo : '') + ' second' + (e.seconds === 1 && !e.secondsTo ? '' : 's')
      : 'of ' + e.reps + (e.repsTo ? ' to ' + e.repsTo : '') + ' rep' + (e.reps === 1 && !e.repsTo ? '' : 's');
    return 'Then ' + e.sets + ' work set' + (e.sets === 1 ? '' : 's') + ' ' + what + (e.eachSide ? ' on each side' : '') + '.';
  }

  // What the app tracks for those sets: reps and weight, or a time for a hold.
  function programExerciseDetail(e) {
    if (e.style === 'seconds') {
      return { metric: 'sets_duration', target: { sets: e.sets, minutes: Math.floor(e.seconds / 60), seconds: e.seconds % 60 } };
    }
    return { metric: 'sets_reps_weight', target: e.style === 'reps' ? { sets: e.sets, reps: e.reps } : { sets: e.sets } };
  }

  // The same exercise written back as one tidy line.
  function programExerciseLine(e) {
    if (!e || !e.name) return '';
    var dose = programExerciseDose(e);
    return e.name + (dose ? ': ' + dose : '') + (e.note ? ' | ' + e.note : '');
  }

  // A program rebuilt field by field. Never null: the editor shows what is
  // there, and programProblems says what is missing.
  function normalizeProgram(raw) {
    var p = raw && typeof raw === 'object' ? raw : {};
    var sessions = (Array.isArray(p.sessions) ? p.sessions : []).slice(0, MAX_PROGRAM_SESSIONS).map(function (s) {
      s = s && typeof s === 'object' ? s : {};
      var names = function (list, max) {
        return (Array.isArray(list) ? list : []).map(function (n) { return programText(n, MAX_PROGRAM_NAME); })
          .filter(Boolean).slice(0, max);
      };
      var lines = (Array.isArray(s.exercises) ? s.exercises : []).map(function (n) {
        return programExerciseLine(programExercise(n));
      }).filter(Boolean).slice(0, MAX_SESSION_EXERCISES);
      return { name: programText(s.name, MAX_PROGRAM_NAME), lower: s.lower === true,
        exercises: lines, core: names(s.core, 2) };
    });
    var week = (Array.isArray(p.week) ? p.week : []).map(Number).filter(function (i) {
      return Number.isInteger(i) && i >= 0 && i < sessions.length;
    }).slice(0, 7);
    // With no order given, the week is each session once.
    if (!week.length) week = sessions.map(function (s, i) { return i; }).slice(0, 7);
    var pick = function (key) { var v = programText(p[key], 40).toLowerCase(); return PROGRAM_LABELS[key].indexOf(v) !== -1 ? v : ''; };
    var part = Math.floor(Number(p.part));
    return { id: isValidId(p.id) ? String(p.id).slice(0, 100) : '', name: programText(p.name, MAX_PROGRAM_NAME),
      forWho: programText(p.forWho, MAX_PROGRAM_FOR), retired: p.retired === true, sessions: sessions, week: week,
      equipment: pick('equipment'), level: pick('level'), goal: pick('goal'),
      kind: p.kind === 'workout' ? 'workout' : 'program',
      series: programText(p.series, MAX_PROGRAM_NAME), part: part >= 1 && part <= 99 ? part : 0 };
  }

  /* How a program is sorted in the library (Chris, 2026-12-22: "organize
     them in a manner that makes sense so we can easily choose the best
     options for clients"). Labels are what a program is, not who may do it:
     whether it goes to failure is worked out from its sets (programToFailure),
     and who it suits is programFit's call, from the client's answers. A
     label left empty is "not set". `kind` is a program (a training week) or
     a single workout. `series` and `part` keep the pieces of one series
     (Phase 1 to 4, Week 1 to 4) together and in order. */
  var PROGRAM_LABELS = {
    equipment: ['gym', 'dumbbells', 'bands', 'bodyweight'],
    level: ['beginner', 'intermediate', 'advanced'],
    goal: ['muscle', 'strength', 'fat loss', 'conditioning']
  };
  // DRAFT wording; Chris approves.
  var PROGRAM_LABEL_WORDS = {
    equipment: { gym: 'Gym', dumbbells: 'Dumbbells', bands: 'Bands and balls', bodyweight: 'Bodyweight' },
    level: { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' },
    goal: { muscle: 'Muscle', strength: 'Strength', 'fat loss': 'Fat loss', conditioning: 'Conditioning' },
    kind: { program: 'Program', workout: 'Single workout' }
  };

  // True when any set goes to failure or past it: to failure, AMRAP, or a
  // note that says forced reps, negatives, drop sets or rest-pause.
  var PAST_FAILURE = /\b(?:to failure|failure|forced reps?|negatives?|drop[- ]?sets?|rest[- ]?pause)\b/i;
  function programToFailure(raw) {
    var p = normalizeProgram(raw);
    // A program can name its technique only in its title, as "Oxford Drop
    // Sets" or "Alternating Rest-Pause" do (Chris, 2026-12-22).
    if (PAST_FAILURE.test(p.name) || PAST_FAILURE.test(p.series)) return true;
    return p.sessions.some(function (s) {
      return s.exercises.some(function (line) {
        var e = programExercise(line);
        return e.style === 'failure' || e.style === 'amrap' || PAST_FAILURE.test(e.note);
      });
    });
  }

  /* What the client's questionnaire says about the programs they can do:
     { equipment: [...], days, level, age, cutting }. Empty or null where
     they did not say. */
  var EQUIPMENT_FROM = { 'full gym': 'gym', machines: 'gym', cables: 'gym', 'barbell and rack': 'gym',
    dumbbells: 'dumbbells', kettlebells: 'dumbbells', bands: 'bands', 'bodyweight only': 'bodyweight' };
  var LEVEL_FROM = { never: 'beginner', 'on and off, no program': 'beginner', 'under 2 years on a program': 'intermediate', '2+ years on a program': 'advanced' };
  function programNeeds(answers, today) {
    var a = answers || {}, have = { bodyweight: true };
    picksOf(a.equipment).forEach(function (x) { if (EQUIPMENT_FROM[x]) have[EQUIPMENT_FROM[x]] = true; });
    if (a.trainWhere === 'a gym' || a.trainWhere === 'both') have.gym = true;
    var days = Number(a.daysPerWeek), weight = Number(a.weight), goal = Number(a.goalWeight);
    return { equipment: PROGRAM_LABELS.equipment.filter(function (k) { return have[k]; }),
      days: days >= 1 && days <= 7 ? days : 0, level: LEVEL_FROM[a.experience] || '',
      age: ageOn(a.birthday, today), cutting: weight > 0 && goal > 0 && goal < weight };
  }

  /* How well a program suits a client: { fits, score, good: [...], bad: [...],
     ask: [...] } in plain words for the dashboard. It does not fit when it
     needs equipment they lack, or goes to failure for a beginner (Rule One).
     Over 45 or in a deficit, failure is still advised against but is the
     client's choice (Chris, 2026-12-22): it fits, with a line in `ask`, and
     ranks below a program that never goes to failure. Days, level and a
     full program over a single workout raise the score. A program with no
     label is not marked down for it. */
  var EQUIPMENT_OK = { gym: ['gym'], dumbbells: ['dumbbells', 'gym'], bands: ['bands'], bodyweight: ['bodyweight'] };
  function programFit(raw, answers, today) {
    var p = normalizeProgram(raw), n = programNeeds(answers, today), W = PROGRAM_LABEL_WORDS;
    var good = [], bad = [], ask = [], score = 0, days = p.week.length;
    if (p.equipment) {
      var ok = EQUIPMENT_OK[p.equipment].some(function (k) { return n.equipment.indexOf(k) !== -1; });
      if (ok) { good.push('Has the equipment'); score += 2; } else bad.push('Needs ' + W.equipment[p.equipment].toLowerCase());
    }
    if (n.days) {
      if (days === n.days) { good.push(days + (days === 1 ? ' day' : ' days') + ' a week, as asked'); score += 3; }
      else if (Math.abs(days - n.days) === 1) score += 1;
    }
    var order = PROGRAM_LABELS.level;
    if (p.level && n.level) {
      if (p.level === n.level) { good.push(W.level[p.level] + ', as their experience'); score += 2; }
      else if (order.indexOf(p.level) > order.indexOf(n.level)) bad.push(W.level[p.level] + ' is past their experience');
    }
    if (programToFailure(p)) {
      if (n.level === 'beginner') bad.push('Goes to failure, and they are a beginner');
      else {
        var why = n.age !== null && n.age > 45 ? 'over 45' : n.cutting ? 'in a deficit' : '';
        if (why) ask.push('Goes to failure, and they are ' + why + ': only if they want it');
      }
    } else { good.push('Never to failure'); score += 1; }
    // A training week is what a plan needs; a single workout is a last resort.
    if (p.kind === 'program') score += 3;
    return { fits: !bad.length, score: score, good: good, bad: bad, ask: ask };
  }

  // What stops a program being saved, in plain words. Empty when it is fine.
  function programProblems(raw) {
    var p = normalizeProgram(raw), out = [], seen = {};
    if (!p.name) out.push('Give the program a name.');
    if (!p.sessions.length) out.push('Add at least one session.');
    p.sessions.forEach(function (s, i) {
      var label = s.name || 'Session ' + (i + 1);
      if (!s.name) out.push('Session ' + (i + 1) + ' needs a name.');
      else if (seen[s.name.toLowerCase()]) out.push('Two sessions are named ' + s.name + '. Each needs its own name.');
      seen[s.name.toLowerCase()] = true;
      if (!s.exercises.length) out.push(label + ' needs at least one exercise.');
      s.exercises.forEach(function (line) {
        var e = programExercise(line);
        if (e.bad) out.push(label + ', "' + line + '": write the sets and reps after the colon, like 3 x 10, 3 x 8-12, 3 x AMRAP or 3 x 30 sec.');
        else if (!e.name) out.push(label + ': an exercise has sets and reps but no name.');
      });
      if (s.core.length === 1) out.push(label + ' has one core movement. Give two, or none.');
    });
    p.sessions.forEach(function (s, i) {
      if (s.name && p.week.indexOf(i) === -1) out.push(s.name + ' is not in the training week.');
    });
    return out;
  }

  function programDays(raw) { return normalizeProgram(raw).week.length; }

  // "Mon Upper A, Tue Lower A, Thu Upper B". Without days, the sessions in order.
  function programWeekText(raw, days) {
    var p = normalizeProgram(raw);
    var d = (Array.isArray(days) ? days : []).slice().sort(function (a, b) { return a - b; });
    return p.week.map(function (si, i) {
      return (d.length === p.week.length ? DAYS[d[i]] + ' ' : '') + p.sessions[si].name;
    }).join(', ');
  }

  /* The plan items a program makes for a client: `days` are the weekdays
     trained (0 Monday to 6 Sunday), one for each entry of the program's
     week. Per session, in the order it is done: the band warm-up, slant board
     squats on a lower day, the exercises with the main lift first, then one
     core set for each gap between two exercises. The band warm-up, slant
     board squats, the main lift and calves are core (methods 7E, Core).
     Returns { ok, errors, items }; the items carry no id. */
  function programItems(raw, days) {
    var p = normalizeProgram(raw), errors = programProblems(p);
    var d = (Array.isArray(days) ? days : []).filter(function (x, i, a) {
      return Number.isInteger(x) && x >= 0 && x <= 6 && a.indexOf(x) === i;
    }).sort(function (a, b) { return a - b; });
    if (!errors.length && d.length !== p.week.length) {
      errors.push(p.name + ' is ' + p.week.length + ' training days a week. Pick ' + p.week.length + ' days.');
    }
    if (errors.length) return { ok: false, errors: errors, items: [] };
    var W = PROGRAM_WORDING, items = [];
    p.sessions.forEach(function (s, si) {
      var on = d.filter(function (day, i) { return p.week[i] === si; });
      if (!on.length) return;
      var base = function (name, kind, core) {
        return { name: name, kind: kind, group: s.name, core: core, freq: 'weekly', days: on.slice() };
      };
      var warm = base(PROGRAM_WARMUP, 'exercise', true);
      warm.detail = { metric: 'duration', target: { minutes: PROGRAM_WARMUP_MINUTES } };
      warm.notes = s.lower ? W.warmLower : W.warmUpper;
      items.push(warm);
      var lifts = 0;
      if (s.lower) {
        var slant = base(PROGRAM_SLANT, 'exercise', true);
        slant.detail = { metric: 'sets_reps', target: { sets: PROGRAM_WORK_SETS } };
        slant.notes = W.slant;
        items.push(slant);
        lifts++;
      }
      s.exercises.forEach(function (line, i) {
        var e = programExercise(line);
        var ex = base(e.name, 'exercise', i === 0 || isCalves(e.name));
        ex.detail = e.sets ? programExerciseDetail(e)
          : { metric: 'sets_reps_weight', target: { sets: PROGRAM_WORK_SETS, reps: i === 0 ? PROGRAM_MAIN_REPS : PROGRAM_REST_REPS } };
        // Its own numbers: the usual warm-up, then the work sets as written.
        // A timed set (a plank, a carry) has no warm-up sets of reps and no
        // reps in reserve, so it says only what it is.
        ex.notes = !e.sets ? (i === 0 ? W.main : W.rest)
          : e.style === 'seconds' ? programExerciseWords(e).replace(/^Then /, '')
          : (i === 0 ? W.mainWarm : W.restWarm) + ' ' + programExerciseWords(e);
        if (e.note) ex.notes += ' ' + e.note + (/[.!?]$/.test(e.note) ? '' : '.');
        // "Reps in reserve" would contradict a set taken to its end.
        if (!e.sets || e.style === 'reps') ex.trainerNotes = W.reserve;
        items.push(ex);
        lifts++;
      });
      if (s.core.length === 2) {
        var holds = s.core.filter(isHold).length;
        for (var k = 1; k < lifts; k++) {
          var c = base('Core: ' + s.core[0] + ' / ' + s.core[1] + ', set ' + k, 'habit', false);
          c.notes = holds === 2 ? W.coreHolds : holds === 1 ? W.coreMixed : W.coreReps;
          items.push(c);
        }
      }
    });
    return { ok: true, errors: [], items: items };
  }

  // The PROGRAM block for the coach: what my boss picked, day by day.
  function programLines(raw, days) {
    var p = normalizeProgram(raw);
    if (programProblems(p).length) return [];
    var d = (Array.isArray(days) ? days : []).slice().sort(function (a, b) { return a - b; });
    var withDays = d.length === p.week.length;
    var out = ['PROGRAM MY BOSS PICKED: ' + p.name + ', ' + p.week.length + ' training days a week'];
    p.week.forEach(function (si, i) {
      var s = p.sessions[si];
      out.push((withDays ? DAYS[d[i]] : 'Day ' + (i + 1)) + ': ' + s.name + (s.lower ? ' (lower day)' : '') + '. ' +
        s.exercises.map(function (n, j) {
          var e = programExercise(n);
          return e.name + (j === 0 ? ' (main lift)' : '') +
            (e.sets ? ' ' + programExerciseDose(e) : '') + (e.note ? ' [' + e.note + ']' : '');
        }).join(', ') + '.' +
        (s.core.length === 2 ? ' Core between exercises: ' + s.core.join(', ') + '.' : ''));
    });
    return out;
  }

  /* Is this a lifting item: an exercise logged in sets, or the band warm-up.
     Zone 2, steps, a run or a test event are not. */
  function isLiftItem(it) {
    if (!it || it.kind !== 'exercise') return false;
    var m = it.detail && it.detail.metric;
    return m === 'sets_reps' || m === 'sets_reps_weight' || m === 'reps' || String(it.name || '').trim().toLowerCase() === PROGRAM_WARMUP.toLowerCase();
  }

  /* The Workout tab (2.51.0; Chris, 2026-12-13: "Any exercise they do not
     just lifting although it will be lifting focused"). Every exercise, the
     core work, and the cardio the plan writes as a habit (Zone 2 is a habit,
     with its minutes by week). A plan has no cardio flag, so cardio is known
     by its name. Steps and water are daily habits, not training. */
  var CARDIO_WORDS = /\b(zone\s*2|cardio|run|running|jog|jogging|walk|walking|incline|bike|biking|cycle|cycling|spin|swim|swimming|row|rowing|rower|hike|hiking|sprints?|hiit|intervals?|conditioning|stairs?|stair ?master|elliptical|ruck|rucking)\b/i;
  function isTraining(it) {
    if (!it) return false;
    if (it.kind === 'exercise') return true;
    if (it.kind !== 'habit' && it.kind !== 'ancillary') return false;
    if (isCoreWork(it)) return true;
    var name = String(it.name || '');
    return !/\bsteps?\b/i.test(name) && CARDIO_WORDS.test(name);
  }

  /* A day's training in the order it is done (2.55.0): the workout section as
     Today lays it out, core work between the lifts, in place of wherever its
     first item stood. Cardio outside that section keeps its own place. */
  function inTrainingOrder(items, ymd) {
    var list = items || [];
    var w = dayLayout(list, ymd).filter(function (g) { return g.kind === 'workout'; })[0];
    if (!w) return list.slice();
    var at = -1, out = [];
    list.forEach(function (it) {
      if (w.items.indexOf(it) === -1) { out.push(it); return; }
      if (at === -1) at = out.length;
    });
    return out.slice(0, at).concat(w.items, out.slice(at));
  }

  // ── Sets (2.55.0) ─────────────────────────────────────────────────────────
  /* Every work set is written down on its own (Chris, 2026-12-18: "I want to
     make the exercise tracking much more robust"). The sets live beside the
     log, in state.setLog under the log's own key, so unticking an exercise
     loses none of them: '{id}|date' -> [{ weight, reps }] or [{ seconds }].
     The log entry's `values` stay the day's summary: how many sets, and the
     best one's numbers. Weights are pounds, as everywhere. */
  // Chris, 2026-12-18: "3 min between the work sets". Methods section 4.
  var REST_SECONDS = 180;
  var MAX_DAY_SETS = 12, MAX_SET_WEIGHT = 2000;

  /* What the plan asks of an exercise logged by the set, or null for one that
     is not (a run, the band warm-up). The words come from the item's notes
     when they agree with its target, which is where a range of reps is kept:
     the target holds only the low end.
     { sets, style: 'reps' | 'seconds', weighted, low, high, weight, words, warm, note } */
  function setPlan(item) {
    if (!item || item.kind !== 'exercise' || !item.detail) return null;
    var m = item.detail.metric, t = item.detail.target || {};
    if (m !== 'sets_reps_weight' && m !== 'sets_reps' && m !== 'sets_duration') return null;
    var timed = m === 'sets_duration', unit = timed ? 'second' : 'rep';
    var sets = Math.min(MAX_DAY_SETS, Math.max(1, Math.round(Number(t.sets)) || PROGRAM_WORK_SETS));
    var low = timed ? (Number(t.minutes) || 0) * 60 + (Number(t.seconds) || 0) : Number(t.reps) || 0;
    var high = low, words = '', warm = '';
    var notes = String((songsInNotes(item.notes) || { notes: item.notes }).notes || '');
    notes = notes.replace(/Warm-up:\s*([^.]+)\.\s*/i, function (all, w) { warm = w.charAt(0).toUpperCase() + w.slice(1) + '.'; return ''; });
    notes = notes.replace(/(?:Then )?((\d+) work sets?[^.]*)\.\s*/i, function (all, w, n) {
      if (Number(n) !== sets) return '';
      var r = /\bof (\d+)(?: to (\d+))? (rep|second)s?\b/i.exec(w);
      if (r && (r[3].toLowerCase() !== unit || (low && Number(r[1]) !== low))) return '';
      if (r) { low = Number(r[1]); high = r[2] ? Number(r[2]) : low; }
      words = w;
      return '';
    });
    if (!words) words = sets + ' work set' + (sets === 1 ? '' : 's') + (low ? ' of ' + low + ' ' + unit + (low === 1 ? '' : 's') : '');
    return { sets: sets, style: timed ? 'seconds' : 'reps', weighted: m === 'sets_reps_weight', low: low, high: high,
      weight: Number(t.weight) || 0, words: words, warm: warm, note: notes.trim() };
  }

  // One set, checked. Null when it is not a set: no reps, or no time.
  function cleanSet(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var n = function (v, max) { v = Number(v); return isFinite(v) && v > 0 && v <= max ? v : 0; };
    var secs = Math.round(n(raw.seconds, 3600));
    if (secs) return { seconds: secs };
    var reps = Math.round(n(raw.reps, 500));
    if (!reps) return null;
    var out = { reps: reps }, lb = Math.round(n(raw.weight, MAX_SET_WEIGHT) * 10) / 10;
    if (lb) out.weight = lb;
    return out;
  }

  // The sets one day's numbers stand for, from before sets were kept: 2 × 10
  // at 60 lbs is two sets of 60 lbs × 10 reps.
  function setsFromValues(v) {
    if (!v) return [];
    var one = cleanSet({ weight: v.weight, reps: v.reps, seconds: v.reps ? 0 : (Number(v.minutes) || 0) * 60 + (Number(v.seconds) || 0) });
    var out = [];
    for (var i = 0; one && i < Math.min(MAX_DAY_SETS, Math.max(1, Math.round(Number(v.sets)) || 1)); i++) out.push(Object.assign({}, one));
    return out;
  }

  // The sets logged for an item on a day. A day logged before 2.55.0 reads
  // as the sets its numbers stand for.
  function setsOn(setLog, log, itemId, ymd) {
    var kept = (setLog || {})[logKey(itemId, ymd)];
    if (Array.isArray(kept)) return kept.map(cleanSet).filter(Boolean).slice(0, MAX_DAY_SETS);
    var e = entryFor(log || {}, itemId, ymd);
    return e && e.done ? setsFromValues(e.values) : [];
  }

  // The last day before `ymd` with sets on it: { date, sets }, or null.
  function lastSets(setLog, log, itemId, ymd) {
    var days = {};
    [setLog, log].forEach(function (from) {
      Object.keys(from || {}).forEach(function (k) {
        var p = parseLogKey(k);
        if (p && p.id === itemId && p.date < ymd) days[p.date] = true;
      });
    });
    var list = Object.keys(days).sort().reverse();
    for (var i = 0; i < list.length; i++) {
      var s = setsOn(setLog, log, itemId, list[i]);
      if (s.length) return { date: list[i], sets: s };
    }
    return null;
  }

  // On an assisted machine the weight is help, so less of it is the better
  // set. `less` below says so (2.56.0).
  function isAssisted(name) { return /\bassisted\b/i.test(String(name || '')); }

  // The best of some sets: the heaviest, then the most reps; or the longest.
  function bestSet(sets, less) {
    return (sets || []).reduce(function (b, s) {
      if (!b) return s;
      if (s.seconds || b.seconds) return (s.seconds || 0) > (b.seconds || 0) ? s : b;
      var d = ((s.weight || 0) - (b.weight || 0)) * (less ? -1 : 1) || s.reps - b.reps;
      return d > 0 ? s : b;
    }, null);
  }

  // The day's summary for the log entry, in the item's own fields.
  function setsValues(sets, less) {
    var b = bestSet(sets, less);
    if (!b) return {};
    if (b.seconds) return { sets: sets.length, minutes: Math.floor(b.seconds / 60), seconds: b.seconds % 60 };
    var v = { sets: sets.length, reps: b.reps };
    if (b.weight) v.weight = b.weight;
    return v;
  }

  // "65 lbs × 12 reps", "12 reps", "30 seconds": each number with its unit.
  function setLine(s) {
    if (!s) return '';
    if (s.seconds) return s.seconds + ' second' + (s.seconds === 1 ? '' : 's');
    return (s.weight ? s.weight + ' lb' + (s.weight === 1 ? '' : 's') + ' × ' : '') + s.reps + ' rep' + (s.reps === 1 ? '' : 's');
  }

  // What a set gained on the same set last time: "+5 lbs, +1 rep". Empty when
  // it gained nothing. More reps at a lighter weight is not called a gain.
  function setGain(now, was, less) {
    if (!now || !was) return '';
    if (now.seconds || was.seconds) {
      var s = (now.seconds || 0) - (was.seconds || 0);
      return now.seconds && was.seconds && s > 0 ? '+' + s + ' sec' : '';
    }
    var lb = Math.round(((now.weight || 0) - (was.weight || 0)) * 10) / 10, r = now.reps - was.reps, out = [];
    if (less) lb = -lb;
    if (lb < 0) return '';
    if (lb > 0 && less) out.push(lb + ' lb' + (lb === 1 ? '' : 's') + ' less help');
    else if (lb > 0) out.push('+' + lb + ' lb' + (lb === 1 ? '' : 's'));
    if (r > 0) out.push('+' + r + ' rep' + (r === 1 ? '' : 's'));
    return out.join(', ');
  }

  // Two dumbbells, so the weight is each one's. A goblet squat, or one named
  // as a single dumbbell, is not.
  function isPairOfDumbbells(name) {
    var n = String(name || '');
    return /\b(dumbbells?|db)\b/i.test(n) && !/\b(goblet|single|pullover)\b/i.test(n);
  }

  /* One exercise's whole record for its progress page (2.57.0). `history` is
     liftHistory's, newest first. Returns { unit, less, rows: [{ date, value,
     pr, h }] oldest first, best, first }. `value` is what the line shows: the
     day's best weight, or reps where no weight was ever used, or the time.
     Null leaves the day off the line (a weight left blank), never at zero.
     `pr`: it beat every day before it; the first day beats nothing. */
  function liftProgress(item, history) {
    var rows = (history || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    if (!item || !rows.length) return null;
    var less = isAssisted(item.name), any = function (k) { return rows.some(function (h) { return h.values[k] > 0; }); };
    var held = !!(item.detail && item.detail.metric === 'sets_duration');
    var unit = any('weight') ? 'lbs' : any('reps') ? 'reps' : any('distance') ? '' : any('minutes') || any('seconds') ? (held ? 'seconds' : 'min') : '';
    var best = null;
    rows = rows.map(function (h) {
      var v = h.values, secs = (v.minutes || 0) * 60 + (v.seconds || 0), won = liftBest(best ? [best, h] : [h], less);
      var pr = !!best && won === h;
      best = won || best;
      var n = unit === 'lbs' ? (less && v.reps > 0 ? v.weight || 0 : v.weight) : unit === 'reps' ? v.reps : unit === 'seconds' ? secs : unit === 'min' ? Math.round(secs / 6) / 10 : 0;
      return { date: h.date, value: n > 0 || (unit === 'lbs' && n === 0 && less) ? n : null, pr: pr, h: h };
    });
    return { unit: unit, less: less, rows: rows, best: best, first: rows[0].h };
  }

  // Round numbers for a chart's scale: three to five lines around the values.
  function chartTicks(values) {
    var lo = Math.min.apply(null, values), hi = Math.max.apply(null, values);
    if (lo === hi) { var pad = hi >= 20 ? 5 : 1; lo = Math.max(0, lo - pad); hi += pad; }
    var steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000], step = steps[steps.length - 1];
    for (var i = 0; i < steps.length; i++) if (Math.ceil(hi / steps[i]) - Math.floor(lo / steps[i]) <= 4) { step = steps[i]; break; }
    var out = [];
    for (var n = Math.floor(lo / step); n <= Math.ceil(hi / step); n++) out.push(Math.round(n * step * 10) / 10);
    return out;
  }

  /* What to lift today (2.56.0), from methods section 4, "Progression inside
     the range": add reps until every work set is at the top of its range, then
     add weight and drop back to the bottom. 5 pounds for the upper body, 10
     for the lower; with a pair of dumbbells it is 5 on each. An assisted
     machine gives 5 less help. `last` is the last session, { date, sets }.
     Returns { kind, weight, reps: [one for each set] } (reps hold seconds for
     a hold), or null where there is nothing to say: a first time, a plan with
     no number, slant board squats (their reps are fitted to the client), or a
     lift whose own words change by the week, which lead.
       up     every set was at the top: more weight, from the low end
       reps   the same weight, one more rep (or 5 more seconds) a set
       hold   at the top with no weight to add: do it again
       again  over two weeks away: the same as last time, when in doubt do less */
  var LOWER_LIFT = /\b(squats?|legs?|deadlifts?|rdls?|calf|calves|lunges?|hips?|glutes?|hamstrings?|quads?|step-?ups?)\b/i;
  var AWAY_DAYS = 14;
  function weightStep(name) { return LOWER_LIFT.test(String(name || '')) && !isPairOfDumbbells(name) && !isAssisted(name) ? 10 : 5; }
  function liftTarget(item, last, ymd) {
    var plan = setPlan(item);
    if (!plan || !plan.low || !last || !last.sets || !last.sets.length) return null;
    if (/\bslant board\b/i.test(item.name) || (item.byWeek && item.byWeek.length)) return null;
    var timed = plan.style === 'seconds', less = isAssisted(item.name);
    var sets = last.sets.slice(0, plan.sets).filter(function (s) { return timed ? s.seconds : s.reps; });
    if (!sets.length) return null;
    var did = function (s) { return timed ? s.seconds : s.reps; };
    var lb = plan.weighted ? bestSet(sets, less).weight || 0 : 0;
    var at = function (s) { return !!s && (!plan.weighted || (s.weight || 0) === lb); };
    var each = function (f) { var out = []; for (var i = 0; i < plan.sets; i++) out.push(f(sets[i])); return out; };
    if (daysBetween(last.date, ymd) > AWAY_DAYS) return { kind: 'again', weight: lb, reps: each(function (s) { return at(s) ? did(s) : plan.low; }) };
    if (sets.length >= plan.sets && sets.every(function (s) { return at(s) && did(s) >= plan.high; })) {
      if (!plan.weighted || (less && !lb)) return { kind: 'hold', weight: lb, reps: each(function () { return plan.high; }) };
      return { kind: 'up', weight: less ? Math.max(0, lb - 5) : lb + weightStep(item.name), reps: each(function () { return plan.low; }) };
    }
    return { kind: 'reps', weight: lb, reps: each(function (s) { return at(s) ? Math.min(plan.high, did(s) + (timed ? 5 : 1)) : plan.low; }) };
  }

  /* What a client logged for one exercise, newest first: each day it was
     ticked with numbers saved. `{ date, values, asPlanned, sets }`; `sets`
     only with a setLog and where each set was written down. */
  function liftHistory(log, item, setLog) {
    if (!item || !item.id) return [];
    var out = [];
    Object.keys(log || {}).forEach(function (k) {
      var p = parseLogKey(k);
      if (!p || p.id !== item.id) return;
      var e = log[k];
      if (!e || !e.done || !e.values) return;
      var vals = {}, any = false;
      Object.keys(e.values).forEach(function (f) {
        var n = Number(e.values[f]);
        if (e.values[f] !== '' && e.values[f] != null && isFinite(n)) { vals[f] = n; any = true; }
      });
      if (!any) return;
      var h = { date: p.date, values: vals, asPlanned: !!e.asPlanned };
      if (setLog && Array.isArray(setLog[k])) h.sets = setsOn(setLog, log, item.id, p.date);
      out.push(h);
    });
    return out.sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
  }

  /* The best of that history: the heaviest weight (more reps break a tie),
     or, logged without weight, the most reps; for time, the most minutes.
     With `less` (an assisted machine) the least help is the best.
     Null with nothing to compare. */
  function liftBest(history, less) {
    var score = function (v) {
      if (less && v.reps > 0) return [3, -(v.weight || 0), v.reps];
      if (v.weight > 0) return [3, v.weight, v.reps || 0];
      if (v.reps > 0) return [2, v.reps, v.sets || 0];
      if (v.minutes > 0 || v.seconds > 0) return [1, (v.minutes || 0) * 60 + (v.seconds || 0), 0];
      if (v.distance > 0) return [1, v.distance, 0];
      return null;
    };
    var best = null, bs = null;
    (history || []).forEach(function (h) {
      var s = score(h.values || {});
      if (!s) return;
      if (!bs || s[0] > bs[0] || (s[0] === bs[0] && (s[1] > bs[1] || (s[1] === bs[1] && s[2] > bs[2])))) { best = h; bs = s; }
    });
    return best;
  }

  /* The training days ahead: from the day after `from`, the next `count`
     days with training scheduled, looking at most `within` days ahead.
     Flexible and monthly items have no day of their own, so they are not
     listed. `{ date, name, items }`; the name is the day's workout section. */
  function trainingAhead(items, from, count, within) {
    var out = [];
    for (var i = 1; i <= (within || 28) && out.length < (count || 3); i++) {
      var d = addDays(from, i);
      var due = (items || []).filter(function (it) { return isTraining(it) && isScheduled(it, d); });
      if (!due.length) continue;
      var w = dayLayout(items, d).filter(function (g) { return g.kind === 'workout'; })[0];
      out.push({ date: d, name: w && w.name ? w.name : '', items: inTrainingOrder(due, d) });
    }
    return out;
  }

  /* A client's plan with a program put in: every item in a group that holds
     a lifting item gives way to the program's items, and everything else
     stays as it is. The answer is the whole plan as a draft's `incoming`
     list, for mergeDraft, so an exercise the client already had keeps its
     history and Chris sees what is added, changed and removed before it is
     applied. The program's items go where the first old lifting item was. */
  function withProgram(existing, programItemList) {
    var groups = {}, at = -1, out = [];
    (existing || []).forEach(function (it) { if (isLiftItem(it)) groups[it.group || ''] = true; });
    (existing || []).forEach(function (it) {
      if (groups[it.group || '']) { if (at === -1) at = out.length; return; }
      out.push(it);
    });
    if (at === -1) at = out.length;
    return out.slice(0, at).concat(programItemList || [], out.slice(at));
  }

  // ── Brofessor drafts ──────────────────────────────────────────────────────
  // A draft is hand-written JSON from the coach. It is checked strictly and
  // rejected with messages naming the offending item and field, because the
  // alternative is a silently wrong plan reaching a client's phone.

  function draftLabel(raw, i) {
    var n = raw && raw.name ? String(raw.name).trim() : '';
    return n ? '"' + n + '"' : 'item ' + (i + 1);
  }

  // `opts.planStart`: the client's plan start, when the caller knows it.
  // `opts.cutPace`: the intake's answer, 'aggressive' or 'slow', which moves
  // the loss limit one row of the deficit table.
  // The plan block inside whatever was pasted: The Brofessor's whole reply,
  // a whole plan file, or the block alone (Chris, 2026-11-28: he pasted the
  // whole file and it was refused). The first piece of JSON that is an object
  // with an "items" list wins; with none, the text goes back as it came, so
  // the usual message says what is wrong with it.
  function extractDraft(text) {
    var t = String(text || '');
    var isDraft = function (s) {
      try { var p = JSON.parse(s); return !!p && typeof p === 'object' && Array.isArray(p.items); }
      catch (e) { return false; }
    };
    if (isDraft(t)) return t;
    // Walk the text for balanced { ... } runs, minding strings, outermost first.
    for (var i = 0; i < t.length; i++) {
      if (t[i] !== '{') continue;
      var depth = 0, inStr = false, esc = false, end = -1;
      for (var j = i; j < t.length; j++) {
        var ch = t[j];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { end = j; break; } }
      }
      if (end === -1) continue;
      var piece = t.slice(i, end + 1);
      if (isDraft(piece)) return piece;
      // Not the plan: look inside it and after it, never past a later brace.
    }
    return t;
  }

  /* Why a draft's plan block could not be read, in words (2.44.0). The first
     real draft (2026-12-09) came back as a full written plan whose block did
     not parse, and "not valid JSON" did not say whether the block was
     missing, cut off, or had one mistake in it. `cut` is true when the block
     starts and never ends, which is what a reply that ran out of room looks
     like. */
  var DRAFT_FAULT = {
    none: 'This draft has no plan block. It should end with one JSON object that has an "items" list.',
    cut: 'The plan block is cut off: it starts but never ends. The draft ran out of room. Draft it again.',
    bad: 'That is not valid JSON. Check for a missing comma or bracket.',
    near: ' The mistake is near: '
  };
  function draftFault(text) {
    var t = String(text || '');
    var bad = null;
    for (var i = 0; i < t.length; i++) {
      if (t[i] !== '{') continue;
      var depth = 0, inStr = false, esc = false, end = -1;
      for (var j = i; j < t.length; j++) {
        var ch = t[j];
        if (inStr) {
          if (esc) esc = false;
          else if (ch === '\\') esc = true;
          else if (ch === '"') inStr = false;
        } else if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { end = j; break; } }
      }
      if (end === -1) {
        if (t.indexOf('"items"', i) !== -1) return { kind: 'cut', cut: true, message: DRAFT_FAULT.cut };
        continue;
      }
      var piece = t.slice(i, end + 1);
      if (piece.indexOf('"items"') !== -1 && !bad) {
        var msg = DRAFT_FAULT.bad;
        try { JSON.parse(piece); }
        catch (e) {
          var m = /position (\d+)/.exec(String(e && e.message || ''));
          if (m) {
            var at = Number(m[1]);
            var snip = piece.slice(Math.max(0, at - 40), at + 20).replace(/\s+/g, ' ').trim();
            if (snip) msg += DRAFT_FAULT.near + snip;
          }
          bad = { kind: 'bad', cut: false, message: msg };
        }
      }
      i = end;
    }
    if (bad) return bad;
    if (t.indexOf('{') === -1) return { kind: 'none', cut: false, message: /^\s*$/.test(t) ? DRAFT_FAULT.bad : DRAFT_FAULT.none };
    return { kind: 'bad', cut: false, message: DRAFT_FAULT.bad };
  }

  function validateDraft(raw, opts) {
    var errors = [];
    var parsed = raw;

    if (typeof raw === 'string') {
      var whole = raw;
      raw = extractDraft(raw);
      try { parsed = JSON.parse(raw); }
      catch (e) {
        var fault = draftFault(whole);
        return { ok: false, errors: [fault.message], items: [], goals: [], fault: fault.kind, cut: fault.cut };
      }
    }
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, errors: ['The draft should be a JSON object with an "items" list.'], items: [], goals: [] };
    }
    if (!Array.isArray(parsed.items) || !parsed.items.length) {
      return { ok: false, errors: ['The draft has no "items" list, or it is empty.'], items: [], goals: [] };
    }

    parsed.items.forEach(function (it, i) {
      var who = draftLabel(it, i);
      if (!it || typeof it !== 'object') { errors.push(who + ' is not an object.'); return; }
      if (!it.name || !String(it.name).trim()) errors.push('Item ' + (i + 1) + ' has no name.');

      if (it.kind !== undefined && KINDS.indexOf(it.kind) === -1) {
        errors.push(who + ': kind "' + it.kind + '" is not one of ' + KINDS.join(', ') + '.');
      }
      if (it.freq !== undefined && FREQS.indexOf(it.freq) === -1) {
        errors.push(who + ': freq "' + it.freq + '" is not one of ' + FREQS.join(', ') + '.');
      }
      if (it.dueBy && minutesOfDay(it.dueBy) === null) {
        errors.push(who + ': dueBy "' + it.dueBy + '" is not a 24-hour HH:MM time.');
      }
      if (it.optional !== undefined && typeof it.optional !== 'boolean') {
        errors.push(who + ': optional must be true or false.');
      }
      if (it.optional === true && it.core === true) {
        errors.push(who + ': an optional item cannot be core.');
      }
      if (it.days !== undefined) {
        if (!Array.isArray(it.days)) errors.push(who + ': days must be a list of 0 to 6, Monday first.');
        else it.days.forEach(function (d) {
          if (!Number.isInteger(d) || d < 0 || d > 6) errors.push(who + ': day "' + d + '" is not 0 to 6.');
        });
      }
      var d = it.detail || {};
      if (it.kind === 'exercise' && d.metric !== undefined && METRICS.indexOf(d.metric) === -1) {
        errors.push(who + ': metric "' + d.metric + '" is not one of ' + METRICS.join(', ') + '.');
      }
      if (it.kind === 'supplement' && d.timing !== undefined && TIMINGS.indexOf(d.timing) === -1) {
        errors.push(who + ': timing "' + d.timing + '" is not one of ' + TIMINGS.join(', ') + '.');
      }
      if (it.kind === 'ancillary' && d.followUp && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.followUp))) {
        errors.push(who + ': followUp "' + d.followUp + '" is not a YYYY-MM-DD date.');
      }
      if (it.kind === 'meal') {
        if (!d.food || !String(d.food).trim()) errors.push(who + ': a meal needs its food and portions in detail.food.');
        if (!mealNumber(d.calories, MAX_MEAL_CALORIES)) errors.push(who + ': a meal needs detail.calories, a number from 1 to ' + MAX_MEAL_CALORIES + '.');
        if (!mealNumber(d.protein, MAX_MEAL_PROTEIN)) errors.push(who + ': a meal needs detail.protein in grams, a number from 1 to ' + MAX_MEAL_PROTEIN + '.');
        [['carbs', MAX_MEAL_CARBS], ['fat', MAX_MEAL_FAT]].forEach(function (p) {
          var v = d[p[0]];
          if (v !== undefined && v !== '' && !(isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= p[1])) {
            errors.push(who + ': detail.' + p[0] + ' is grams, a number from 0 to ' + p[1] + '.');
          }
        });
        ['food', 'swap1', 'swap2', 'ingredients'].forEach(function (k) {
          if (d[k] !== undefined && (typeof d[k] !== 'string' || d[k].length > MAX_MEAL_TEXT)) {
            errors.push(who + ': detail.' + k + ' must be text under ' + MAX_MEAL_TEXT + ' characters.');
          }
        });
      }
      if (it.swap !== undefined && !(posInt(it.swap) && posInt(it.swap) === it.swap)) {
        errors.push(who + ': swap "' + it.swap + '" is not a whole number from 1.');
      }
      if (it.replaces !== undefined && (typeof it.replaces !== 'string' || it.replaces.length > MAX_REPLACES)) {
        errors.push(who + ': replaces must be text under ' + MAX_REPLACES + ' characters.');
      }
      if (it.steps !== undefined) {
        if (!Array.isArray(it.steps) || !it.steps.length) errors.push(who + ': steps must be a list.');
        else {
          if (minutesOfDay(it.dueBy) === null) errors.push(who + ': a moving target needs its first time in dueBy.');
          it.steps.forEach(function (s, j) {
            if (!s || !posInt(s.swap) || posInt(s.swap) !== s.swap) errors.push(who + ': step ' + (j + 1) + ' needs a swap number from 1.');
            if (!s || minutesOfDay(s.dueBy) === null) errors.push(who + ': step ' + (j + 1) + ' needs a 24-hour HH:MM dueBy.');
          });
        }
      }
      // A video is a YouTube link, and when the caller has my boss's library
      // (`opts.videos`) it must be one of his: the coach can invent a link
      // that looks right (methods section 4).
      if (it.video !== undefined && it.video !== null && it.video !== '') {
        var vid = videoIdOf(it.video);
        if (!vid) errors.push(who + ': video "' + it.video + '" is not a YouTube link.');
        else if (opts && opts.videos && !Object.keys(opts.videos).some(function (k) { return opts.videos[k] === vid; })) {
          errors.push(who + ': that video is not in the video library. Use the library\u2019s link, or leave video out.');
        }
      }
      if (it.byWeek !== undefined && it.byWeek !== null && !(Array.isArray(it.byWeek) && !it.byWeek.length)) {
        if (!Array.isArray(it.byWeek)) errors.push(who + ': byWeek must be a list.');
        else {
          var weeksSeen = {};
          it.byWeek.forEach(function (w, j) {
            if (!w || !posInt(w.week) || posInt(w.week) !== w.week) errors.push(who + ': byWeek entry ' + (j + 1) + ' needs a week number from 1.');
            else if (weeksSeen[w.week]) errors.push(who + ': byWeek lists week ' + w.week + ' twice.');
            else weeksSeen[w.week] = true;
            if (!w || typeof w.text !== 'string' || !w.text.trim() || w.text.length > MAX_BYWEEK_TEXT) {
              errors.push(who + ': byWeek entry ' + (j + 1) + ' needs text under ' + MAX_BYWEEK_TEXT + ' characters.');
            }
          });
          if (!weeksSeen[1]) errors.push(who + ': byWeek must start at week 1.');
        }
      }
    });

    var stepErrors = validateDraftSteps(parsed, opts);
    errors = errors.concat(stepErrors).concat(validateWake(parsed));

    if (errors.length) return { ok: false, errors: errors, items: [], goals: [] };
    var block = posInt(parsed.block) || 1;
    var goals = normalizeGoals((parsed.goals || []).map(function (g) {
      return g && typeof g === 'object' && g.measure ? Object.assign({}, g, { block: block }) : g;
    }));
    return {
      ok: true, errors: [],
      // An item names its goal by key; the key is its goalId (goals brief 4k.4).
      items: normalizeItems(parsed.items.map(function (it) {
        var o = Object.assign({}, it, { block: block });
        if (it.goal !== undefined) o.goalId = goalKeyOf(it.goal);
        delete o.goal;
        return o;
      })),
      goals: goals,
      block: block,
      budget: normalizeBudget(parsed.budget),
      profile: parsed.profile || {}
    };
  }

  // A plan written under Finding the time (anything with swaps, a budget or
  // a goal with steps) wakes the client at the same time on work days, and
  // no more than an hour later on days off (Chris, 2026-09-25: realistic,
  // people sleep in). Drafts from before carry none of it and pass as ever.
  var WAKE_NAME = /^wake[\s-]?up\b/i, WAKE_SLACK = 60;
  function isStepsDraft(parsed) {
    var items = parsed.items || [];
    return !!(Array.isArray(parsed.budget) && parsed.budget.length) ||
      items.some(function (it) { return it && (it.swap || it.steps || it.goal); }) ||
      (parsed.goals || []).some(function (g) { return g && g.measure; });
  }
  function validateWake(parsed) {
    if (!isStepsDraft(parsed)) return [];
    var wakes = (parsed.items || []).filter(function (it) { return it && WAKE_NAME.test(String(it.name || '').trim()); });
    var errs = [];
    if (!wakes.length) errs.push('Every plan needs a "Wake up" item: core, on work days, with dueBy set to the wake time (methods, Finding the time).');
    wakes.forEach(function (it) {
      if (minutesOfDay(it.dueBy) === null) errs.push('"' + it.name + '" needs its wake time in dueBy.');
    });
    // By the times, not the names (CTO, step 4): every wake item is within
    // an hour of the earliest, whatever it is called.
    var timed = wakes.filter(function (it) { return minutesOfDay(it.dueBy) !== null; });
    if (timed.length > 1) {
      var first = timed.reduce(function (a, b) { return minutesOfDay(b.dueBy) < minutesOfDay(a.dueBy) ? b : a; });
      timed.forEach(function (it) {
        if (minutesOfDay(it.dueBy) - minutesOfDay(first.dueBy) > WAKE_SLACK) {
          errs.push('"' + it.name + '" is more than an hour after "' + first.name + '". Days off wake within an hour of work days.');
        }
      });
    }
    return errs;
  }

  var BUDGET_DAYS = ['work', 'off'];
  // The most a week may move the scale, from the methods file (section 2):
  // a loss by how much there is to lose (over 50 lb, 2 lb a week; 20 to 50,
  // about 1; under 20, 0.5, up to 0.75 in the test-prep rate check), a gain
  // of half a percent of body weight. A goal whose measure gives a
  // `rateReason` (a GLP-1, a test date) is let through: the Brofessor has said
  // why, and Chris reads it.
  var MAX_GAIN_PER_WEEK = 0.005;
  // The rows of the deficit table, slowest first. The intake's pace moves a
  // client one row (methods 2): Aggressive up, Slow down.
  var LOSS_ROWS = [0.75, 1, 2];
  function maxLossPerWeek(toLose, cutPace) {
    var row = toLose > 50 ? 2 : toLose >= 20 ? 1 : 0;
    if (cutPace === 'aggressive') row = Math.min(row + 1, LOSS_ROWS.length - 1);
    if (cutPace === 'slow') row = Math.max(row - 1, 0);
    return LOSS_ROWS[row];
  }

  // How often an item can be ticked in a week.
  function timesAWeek(it) {
    if (!it) return 0;
    if (it.freq === 'weekly') return Array.isArray(it.days) ? it.days.length : 0;
    if (it.freq === 'flexible') return posInt(it.timesPerWeek) || 1;
    if (it.freq === 'monthly') return 1;
    return 7;
  }

  function normalizeBudget(list) {
    if (!Array.isArray(list)) return [];
    return list.filter(function (b) { return b && BUDGET_DAYS.indexOf(b.day) !== -1; }).map(function (b) {
      return { day: b.day, need: posInt(b.need), found: posInt(b.found),
        from: b.from == null ? '' : String(b.from), cut: b.cut == null ? '' : String(b.cut) };
    });
  }

  // The checks for goals with steps and for swaps (goals brief 4b, 4i).
  // Drafts written before them carry none of these fields and pass as before.
  function validateDraftSteps(parsed, opts) {
    opts = opts || {};
    var errors = [];
    var items = parsed.items || [];
    var goals = Array.isArray(parsed.goals) ? parsed.goals : [];
    // The plan's start: given by the caller, or, for a first block, about
    // now. A later block without one skips the checks that need it.
    var planStart = opts.planStart || ((posInt(parsed.block) || 1) === 1 ? (opts.today || todayLocal()) : null);
    if (parsed.block !== undefined && !(posInt(parsed.block) && posInt(parsed.block) === parsed.block)) {
      errors.push('block "' + parsed.block + '" is not a whole number from 1.');
    }

    // Swaps number from 1 with no gaps and no repeats, across items and the
    // steps of moving targets.
    var nums = [];
    items.forEach(function (it) {
      if (it && posInt(it.swap)) nums.push(posInt(it.swap));
      if (it && Array.isArray(it.steps)) it.steps.forEach(function (s) { if (s && posInt(s.swap)) nums.push(posInt(s.swap)); });
    });
    var sorted = nums.slice().sort(function (a, b) { return a - b; });
    sorted.forEach(function (n, i) {
      if (n !== i + 1) errors.push('Swaps must be numbered 1 to ' + sorted.length + ' with no gaps or repeats; found ' + sorted.join(', ') + '.');
    });
    if (errors.length > 1) errors = errors.filter(function (e, i, a) { return a.indexOf(e) === i; });

    // The time budget: needed when there are swaps, and it must add up.
    if (nums.length) {
      if (!Array.isArray(parsed.budget) || !parsed.budget.length) errors.push('A draft with swaps needs a "budget": the minutes the plan needs and found, for a work day and a day off.');
      else parsed.budget.forEach(function (b, i) {
        var who = 'budget ' + (i + 1);
        if (!b || BUDGET_DAYS.indexOf(b.day) === -1) { errors.push(who + ': day must be "work" or "off".'); return; }
        if (!posInt(b.need) || posInt(b.found) !== Number(b.found)) errors.push(who + ' (' + b.day + '): need and found are minutes, whole numbers.');
        else if (posInt(b.found) < posInt(b.need) && !String(b.cut || '').trim()) {
          errors.push(who + ' (' + b.day + '): found ' + b.found + ' min is less than the ' + b.need + ' min needed. Shrink the program and say what was cut in "cut".');
        }
      });
    }

    // Goals with a measure.
    var keys = {};
    goals.forEach(function (g) {
      if (!g || typeof g !== 'object' || !g.measure) return;
      var name = '"' + (g.text || 'a goal') + '"';
      var key = goalKeyOf(g.key);
      if (!key) { errors.push('Goal ' + name + ' needs a key: a short name in lower case, like "weight" or "sleep".'); return; }
      if (keys[key]) errors.push('Two goals share the key "' + key + '".');
      keys[key] = g;
      var m = g.measure;
      if (MEASURES.indexOf(m.kind) === -1) { errors.push('Goal ' + name + ': measure kind "' + m.kind + '" is not one of ' + MEASURES.join(', ') + '.'); return; }
      if (!g.why || !String(g.why).trim()) errors.push('Goal ' + name + ' needs a "why", in the client’s own words.');
      if (!/^\d{4}-\d\d-\d\d$/.test(String(m.by || ''))) errors.push('Goal ' + name + ' needs a date in measure.by (YYYY-MM-DD).');
      var months = Array.isArray(g.months) ? g.months : [];
      var weeks = Array.isArray(g.weeks) ? g.weeks : [];
      if (!months.length) errors.push('Goal ' + name + ' needs its monthly steps.');

      if (NUMERIC_MEASURES.indexOf(m.kind) !== -1) {
        var start = numOrNull(m.start), target = numOrNull(m.target);
        if (start === null || target === null) { errors.push('Goal ' + name + ' needs a start and a target number.'); return; }
        var rises = target > start, prev = start;
        months.forEach(function (s) {
          var t = numOrNull(s && s.target);
          if (t === null) { errors.push('Goal ' + name + ': month ' + (s && s.n) + ' needs a target number.'); return; }
          if (rises ? t < prev : t > prev) errors.push('Goal ' + name + ': month ' + s.n + ' (' + t + ') goes the wrong way.');
          prev = t;
        });
        if (months.length && Math.abs(numOrNull(months[months.length - 1].target) - target) > 0.01) {
          errors.push('Goal ' + name + ': the last month must reach the target, ' + target + '.');
        }
        if (m.kind === 'weight') {
          if (weeks.length !== 4 || weeks.some(function (s, i) { return !s || s.n !== i + 1 || numOrNull(s.target) === null; })) {
            errors.push('Goal ' + name + ' needs four weekly steps, weeks 1 to 4, each with a target.');
          }
          // The pace over the weeks to the goal's date when the plan's start
          // is known, else over the months given.
          var span = planStart && /^\d{4}-\d\d-\d\d$/.test(String(m.by || '')) ? daysBetween(planStart, m.by) / 7 : months.length * 4;
          var perWeek = span > 0 ? Math.abs(target - start) / span : Infinity;
          var limit = rises ? start * MAX_GAIN_PER_WEEK : maxLossPerWeek(start - target, opts.cutPace);
          if (perWeek > limit + 0.005 && !String(m.rateReason || '').trim()) {
            errors.push('Goal ' + name + ': ' + (isFinite(perWeek) ? Math.round(perWeek * 100) / 100 : 'no time') + ' lb a week is faster than the methods file allows (' +
              (Math.round(limit * 100) / 100) + ' lb a week). Give it more time or a smaller target, or say why in measure.rateReason.');
          }
        }
      }
      // The months reach the goal's date: the last one ends within four weeks
      // of it. Checked when the plan's start is known (block 1 starts about now).
      if (planStart && months.length && /^\d{4}-\d\d-\d\d$/.test(String(m.by || ''))) {
        var lastEnd = addDays(planStart, BLOCK_DAYS * months.length - 1);
        if (Math.abs(daysBetween(lastEnd, m.by)) >= BLOCK_DAYS) {
          errors.push('Goal ' + name + ': ' + months.length + ' monthly steps end on ' + lastEnd + ', not near its date, ' + m.by + '. One step every four weeks to the date.');
        }
      }
      if (m.kind === 'habit') {
        if (!weeks.length) errors.push('Goal ' + name + ' needs its weekly steps, each naming a swap.');
        weeks.forEach(function (s) {
          if (!s || nums.indexOf(posInt(s.swap)) === -1) { errors.push('Goal ' + name + ': a weekly step names swap ' + (s && s.swap) + ', which is not in this draft.'); return; }
          var its = items.filter(function (it) {
            return it && (posInt(it.swap) === s.swap || (Array.isArray(it.steps) && it.steps.some(function (x) { return x && posInt(x.swap) === s.swap; })));
          });
          var most = its.reduce(function (mx, it) { return Math.max(mx, timesAWeek(normalizeItem(it))); }, 0);
          if (!posInt(s.target) || s.target > most) {
            errors.push('Goal ' + name + ': swap ' + s.swap + '’s target must be 1 to ' + most + ' days, as often as its item can be ticked.');
          }
        });
      }
      if (m.kind === 'fit') {
        if (FIT_SCALE.indexOf(m.target) === -1) errors.push('Goal ' + name + ': a clothes goal’s target is one of ' + FIT_SCALE.join(', ') + '.');
        months.concat(weeks).forEach(function (s) {
          if (!s || FIT_SCALE.indexOf(s.target) === -1) errors.push('Goal ' + name + ': each step’s target is one of ' + FIT_SCALE.join(', ') + '.');
        });
      }
    });

    // Items point at real goals, and every goal with a measure has items.
    items.forEach(function (it, i) {
      if (it && it.goal !== undefined && !keys[goalKeyOf(it.goal)]) {
        errors.push(draftLabel(it, i) + ': goal "' + it.goal + '" is not the key of a goal with a measure in this draft.');
      }
    });
    Object.keys(keys).forEach(function (k) {
      if (!items.some(function (it) { return it && goalKeyOf(it.goal) === k; })) {
        errors.push('Goal "' + (keys[k].text || k) + '" has no items. Tie at least one with "goal": "' + k + '".');
      }
    });
    return errors;
  }

  function matchKey(name) { return String(name || '').trim().toLowerCase(); }

  // Drafts carry no ids, so incoming items are matched to what the client
  // already has by name. A matched item keeps its id and addedAt, which is
  // what makes re-importing the same draft a no-op instead of a reset that
  // wipes the client's history and streak.
  function mergeDraft(existing, incoming, today) {
    today = today || todayLocal();
    // A name can repeat in a plan (2.28.0): "Core: ..., set 1" on Monday
    // and again on Thursday. Each incoming item takes its own existing one,
    // the one on the same days first, and no existing item is taken twice.
    var byName = {};
    (existing || []).forEach(function (it) {
      var k = matchKey(it.name);
      (byName[k] = byName[k] || []).push(it);
    });
    var take = function (inc) {
      var left = byName[matchKey(inc.name)] || [];
      if (!left.length) return null;
      var days = JSON.stringify(normalizeItem(Object.assign({}, inc, { id: left[0].id })).days);
      var at = 0;
      for (var i = 0; i < left.length; i++) {
        if (JSON.stringify(left[i].days) === days) { at = i; break; }
      }
      return left.splice(at, 1)[0];
    };

    var added = [], kept = [], changed = [];
    var usedIds = {};

    var items = incoming.map(function (inc) {
      var prev = take(inc);
      if (!prev) {
        added.push(inc.name);
        return normalizeItem(Object.assign({}, inc, { id: newId(), addedAt: today }));
      }
      usedIds[prev.id] = true;
      var merged = normalizeItem(Object.assign({}, inc, { id: prev.id, addedAt: prev.addedAt }));
      var diffs = ['core', 'freq', 'dueBy', 'group', 'notes', 'trainerNotes', 'goalId', 'swap', 'block', 'replaces', 'steps'].filter(function (f) {
        return JSON.stringify(merged[f]) !== JSON.stringify(prev[f]);
      });
      // An item saved before videos and words by week has neither field,
      // which is the same as having them empty.
      if (diffs.length || !!merged.optional !== !!prev.optional || JSON.stringify(merged.detail) !== JSON.stringify(prev.detail) ||
          JSON.stringify(merged.days) !== JSON.stringify(prev.days) ||
          merged.video !== (prev.video || '') ||
          JSON.stringify(merged.byWeek) !== JSON.stringify(prev.byWeek || [])) {
        changed.push(inc.name);
      } else {
        kept.push(inc.name);
      }
      return merged;
    });

    var removed = (existing || []).filter(function (it) { return !usedIds[it.id]; })
      .map(function (it) { return it.name; });

    return { items: items, added: added, removed: removed, changed: changed, kept: kept };
  }

  // ── Coach consents ────────────────────────────────────────────────────────

  // The two consents the coach asks for (learning plan D9, approved wording in
  // section 4). The server stores the version a client agreed to; the
  // dashboard will show the wording for that version. Any change to the
  // wording needs Chris's approval and a new version, which every client sees
  // and taps again.
  var CONSENTS = {
    1: {
      version: 'c1-2026-09-22',
      // The disclosure on the welcome screen. Tapping I'm in agrees to it.
      paragraphs: [
        'The Brofessor is AI, not a person. Chats with him are saved and a human coach can read them. ' +
          'Anything he flags gets reviewed by a real person.'
      ],
      yes: 'I’m in',
      // Shown in place of the text box until I'm in is tapped (the same line
      // the worker sends when it refuses a chat without consent 1).
      locked: 'Tap “I’m in” above to start chatting. Your checklist works either way.'
    },
    2: {
      version: 'c2-2026-09-22',
      title: 'Help The Brofessor learn?',
      paragraphs: [
        'Your chats can be used to make him a better coach, with your name and details stripped out first.'
      ],
      // The same question asked in the chat, where The Brofessor is speaking:
      // the wording Chris approved on 2026-09-21, first person.
      chat: [
        'Can I use our chats to get better at coaching? Anything I learn from gets your name and personal ' +
          'details stripped out first. Saying no changes nothing about how I coach you. You can change your ' +
          'mind any time in Profile.'
      ],
      yes: 'Yes, use my chats',
      no: 'No thanks'
    }
  };

  // The welcome screen (routine change loop brief, 3c): the first thing a
  // client reads. What the app is for, then every consent as a question with
  // two buttons, then one tap. Chris's wording, 2026-09-22. Any change is a
  // new version, and every client sees the screen again.
  var WELCOME = {
    // w3: the intro paragraph cut (Chris, 2026-09-23: too many words on a phone).
    // w4: the share line (2026-12-08). It used to say nothing else leaves the
    // phone. A chat question also sends the day's snapshot, so the line says
    // so. A new version, so everyone sees the welcome again and answers it
    // against this wording. Consents 1 and 2 are unchanged.
    version: 'w4-2026-12-08',
    title: 'Welcome to Beast Mode',
    tagline: 'Unleash the Beast, one habit at a time',
    intro: '',
    features: [
      { icon: 'plan', title: 'Your plan, built for you',
        text: 'Training, food, sleep, the habits in between. Written by a real coach who knows your goals and your day.' },
      { icon: 'today', title: 'One checklist a day',
        text: 'The plan broken into things you tick off. New habits become routine one day at a time.' },
      { icon: 'fire', title: 'Streaks, points, ranks',
        text: 'Follow your plan and earn points. Keep crushing and a streak grows. Can you earn the right to be the Chief Brologist?!' },
      { icon: 'coach', title: 'Support to stick with it',
        text: 'The Brofessor, an AI coach inside the app, knows your plan and your day. Your human coach sees your progress and steps in when it matters.' }
    ],
    heading: 'Before you start',
    questions: {
      share: { title: 'Share your progress with your coach?',
        text: 'Your streak, points and rank go to your coach every day. A chat also sends your name, goals, checklist, meals and food, weight and water.',
        yes: 'Yes, share it', no: 'Keep it on my phone' },
      nudges: { title: 'Do you want to hear from The Brofessor?',
        text: 'A shout when you hit a milestone or a streak is on the line. Never late at night.',
        yes: 'Yes, hit me up', no: 'No thanks' }
      // The third question is CONSENTS[2].
    },
    button: 'I’m in',
    note: 'Answer all three to continue. You can change any of them in Profile.'
  };

  // The level-up's words (STARTS): each badge's name and line, and The
  // Brofessor's shout-out after his opener. No mention of points before a
  // plan. All Chris's wording, approved 2026-09-24.
  var STARTS_WORDING = {
    intake: { title: 'Intake done', text: 'The whole picture, handed over' },
    // DRAFT wording, awaiting Chris (2026-11-28): the two new badges' names
    // are his, their lines and `earned` are not yet approved.
    reminders: { title: 'Reminders on', text: 'Your phone has your back' },
    coach: { title: 'Met The Brofessor', text: 'First message sent' },
    earned: 'Badge earned: ',
    heading: 'Badges',
    // Its own message from The Brofessor, after the opener. Chris's wording,
    // 2026-09-24.
    // Only for both badges: a client who never put the app on the home
    // screen gets the badge and no shout (Chris, 2026-09-24: the web app
    // outside the home screen does not work right; see the native app).
    // DRAFT, awaiting Chris (2026-11-28): the approved line named the home
    // screen, which is no longer a badge. Now said to a client who finished
    // the intake and turned reminders on.
    shout: 'BANG!! It looks like you already finished your intake and turned your reminders on! ' +
      'WELL DONE!! Bonus points and a sick plan are yours.'
  };

  // The Brofessor's first message in the chat, once the welcome is done.
  // One clause differs by the answer to CONSENTS[2]. Chris's wording.
  var COACH_OPENER = {
    learning: 'Welcome to coaching. I’m The Brofessor, your guide to SHREDZVILLE. We are going to get along great ' +
      '(if you listen to everything I say) LOL!!! A few quick reminders before we go: our chats are saved and a human coach ' +
      'reads them. You’re letting me learn from them so I can coach you better. You can change your choices in Profile, any time. ' +
      'If you’re ever in a crisis, call or text 988. Now, what are we working on?',
    notLearning: 'Welcome to coaching. I’m The Brofessor, your guide to SHREDZVILLE. We are going to get along great ' +
      '(if you listen to everything I say) LOL!!! A few quick reminders before we go: our chats are saved and a human coach ' +
      'reads them. You’ve kept them out of my training, which is fine by me. You can change your choices in Profile, any time. ' +
      'If you’re ever in a crisis, call or text 988. Now, what are we working on?'
  };

  // The newest answer on file counts only if it was given to today's wording.
  // `given` is the server's record: { version, answer, at } or null.
  function consentStands(kind, given) {
    var c = CONSENTS[kind];
    return !!(c && given && given.version === c.version &&
      (given.answer === 'yes' || (kind === 2 && given.answer === 'no')));
  }

  /* What the server has on file for a client (POST /welcome/on-file) is a
     finished welcome only if all four answers stand for today's wording:
     consents 1 and 2 at their versions, and the sharing and reminder answers
     recorded with this welcome's version. Anything short of that asks again.
     A phone opening a plan with nothing held uses this to skip a welcome the
     client already answered elsewhere (Chris, 2026-09-24). */
  function welcomeOnFile(data) {
    if (!data || typeof data !== 'object' || !data.consent) return false;
    var at = function (a) { return !!a && typeof a === 'object' && a.version === WELCOME.version && typeof a.on === 'boolean'; };
    return consentStands(1, data.consent[1]) && consentStands(2, data.consent[2]) && at(data.sharing) && at(data.nudges);
  }

  // ── The Brofessor's briefing, food card and meter (2.38.0) ────────────────
  // All of it is worked out from what the phone already holds. The page draws
  // it; nothing here talks to the server.

  var COACH_CHIPS_WAITING = [
    'What happens next?',
    'What can I start on while I wait?',
    'Look at my goals. Are they good ones?'
  ];
  var WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

  // The next planned meal still open today, by the time it is due. The label
  // is the meal's group (Breakfast, Lunch) when it has one.
  function nextMealLabel(items, log, today) {
    var meals = (items || []).filter(function (it) {
      return isMeal(it) && isAvailable(it, today) && !isDone(log, it.id, today);
    });
    meals.sort(function (a, b) {
      return (minutesOfDay(a.dueBy) || 24 * 60) - (minutesOfDay(b.dueBy) || 24 * 60);
    });
    if (!meals.length) return '';
    return String(meals[0].group || meals[0].name || '').trim();
  }

  // '' when the plan has no weigh-in. Otherwise 'today', 'tomorrow', or the
  // weekday it next falls on. A weigh-in still open today is 'today'.
  function weighInWhen(items, log, today) {
    var ins = (items || []).filter(isWeighIn);
    if (!ins.length) return '';
    log = log || {};
    if (ins.some(function (it) { return isAvailable(it, today) && !isDone(log, it.id, today); })) return 'today';
    for (var i = 1; i <= 14; i++) {
      var d = addDays(today, i);
      if (ins.some(function (it) { return isAvailable(it, d); })) {
        return i === 1 ? 'tomorrow' : WEEKDAY_NAMES[weekdayIndex(d)];
      }
    }
    return '';
  }

  /* What the empty chat (or a new day) offers. `facts`:
       { waiting, proteinEaten, proteinTarget, meal, weighIn, hour }
     `protein` is null when the meal plan has no protein target.
     `weighLine` is '' when there is no weigh-in on the plan.
     `chips` is three questions. A phone still waiting for its plan gets the
     three waiting questions and nothing about a day it does not have yet. */
  function coachBriefing(facts) {
    facts = facts || {};
    if (facts.waiting) {
      return { protein: null, mealLine: '', weighLine: '', prompt: '', chips: COACH_CHIPS_WAITING.slice() };
    }
    // Planned meals off: the card counts food that was logged, and it does
    // not name the next planned meal or a protein goal from the plan.
    if (facts.plansOff) {
      var eatenOnly = Math.round(Number(facts.proteinEaten) || 0);
      if (eatenOnly < 0) eatenOnly = 0;
      var weighOff = String(facts.weighIn || '').trim();
      var hourOff = Number(facts.hour);
      if (!isFinite(hourOff)) hourOff = 12;
      var mealQOff = hourOff < 11 ? "What's for breakfast?" : hourOff < 17 ? "What's for lunch?" : "What's for dinner?";
      var chipsOff = [];
      var addOff = function (s) { if (s && chipsOff.indexOf(s) === -1 && chipsOff.length < 3) chipsOff.push(s); };
      addOff(mealQOff);
      addOff('What should I do next?');
      addOff('How is my day looking?');
      return {
        protein: { eaten: eatenOnly, target: 0, loggedOnly: true },
        mealLine: '',
        weighLine: weighOff ? 'Weigh-in ' + weighOff : '',
        prompt: '',
        chips: chipsOff
      };
    }
    var target = Math.round(Number(facts.proteinTarget) || 0);
    var eaten = Math.round(Number(facts.proteinEaten) || 0);
    if (eaten < 0) eaten = 0;
    var short = target > 0 && eaten < target;
    var meal = String(facts.meal || '').trim();
    var weigh = String(facts.weighIn || '').trim();
    var hour = Number(facts.hour);
    if (!isFinite(hour)) hour = 12;
    var mealQ = hour < 11 ? "What's for breakfast?" : hour < 17 ? "What's for lunch?" : "What's for dinner?";
    var chipMeal = meal ? 'I skipped ' + meal.charAt(0).toLowerCase() + meal.slice(1) : '';
    var chips = [];
    var add = function (s) { if (s && chips.indexOf(s) === -1 && chips.length < 3) chips.push(s); };
    if (short) add('Fix my protein');
    add(chipMeal);
    add(mealQ);
    add('What should I do next?');
    add('How is my day looking?');
    return {
      protein: target > 0 ? { eaten: eaten, target: target } : null,
      mealLine: meal ? meal + ' not ticked yet' : '',
      weighLine: weigh ? 'Weigh-in ' + weigh : '',
      prompt: short ? 'Want me to fix the protein gap?' : '',
      chips: chips
    };
  }

  // A leading count in an amount the coach wrote: "2 eggs", "1/2", "½ avocado".
  // A whole count steps by 1. Anything fractional steps by a half.
  var COACH_FRAC = { '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅛': '1/8' };
  function coachFraction(text) {
    var q = String(text || '').trim();
    var mixed = /^(\d+)\s+(\d+)\/(\d+)$/.exec(q);
    if (mixed) {
      var den = Number(mixed[3]);
      return den ? Number(mixed[1]) + Number(mixed[2]) / den : NaN;
    }
    var frac = /^(\d+)\/(\d+)$/.exec(q);
    if (frac) {
      var d = Number(frac[2]);
      return d ? Number(frac[1]) / d : NaN;
    }
    var n = Number(q);
    return isFinite(n) ? n : NaN;
  }
  function parseCoachAmount(amount) {
    var s = String(amount == null ? '' : amount).trim();
    Object.keys(COACH_FRAC).forEach(function (ch) { s = s.split(ch).join(' ' + COACH_FRAC[ch] + ' '); });
    s = s.replace(/\s+/g, ' ').trim();
    var m = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)(?:\s+(.*))?$/.exec(s);
    if (!m) return { qty: 1, step: 1, rest: s };
    var qty = coachFraction(m[1]);
    if (!(qty > 0) || qty > 10000) return { qty: 1, step: 1, rest: s };
    var whole = Math.abs(qty - Math.round(qty)) < 1e-9;
    return { qty: qty, step: whole ? 1 : 0.5, rest: (m[2] || '').trim() };
  }
  // The number in the stepper. Halves use the fraction glyph.
  function formatCoachQty(qty) {
    var q = Math.round(Number(qty) * 1000) / 1000;
    if (!isFinite(q) || q <= 0) return '1';
    var half = Math.round(q * 2) / 2;
    if (Math.abs(q - half) < 1e-6) {
      var whole = Math.floor(half + 1e-9);
      var frac = Math.abs(half - whole) > 0.2 ? 1 : 0;
      if (frac) return whole ? whole + '½' : '½';
      return String(whole);
    }
    var t = String(Math.round(q * 100) / 100);
    return t;
  }
  // New numbers for one row, always from the original estimate so stepping
  // back lands on the same calories. `base` is kept on the row.
  function scaleCoachFood(food, qty) {
    if (!food || typeof food !== 'object') return null;
    var parsed = food.base ? null : parseCoachAmount(food.amount);
    var base = food.base || {
      qty: parsed.qty, step: parsed.step, rest: parsed.rest,
      calories: Number(food.calories) || 0, protein: Number(food.protein) || 0,
      carbs: Number(food.carbs) || 0, fat: Number(food.fat) || 0
    };
    var step = base.step === 0.5 ? 0.5 : 1;
    var next = Number(qty);
    if (!isFinite(next) || next <= 0) next = step;
    next = step === 0.5 ? Math.round(next * 2) / 2 : Math.round(next);
    if (next < step) next = step;
    var k = base.qty ? next / base.qty : 1;
    var r1 = function (v) { return Math.round((Number(v) || 0) * k * 10) / 10; };
    var amount = formatCoachQty(next);
    if (base.rest) amount += ' ' + base.rest;
    return {
      name: String(food.name || ''), amount: amount, qty: next, step: step,
      calories: Math.round((Number(base.calories) || 0) * k),
      protein: r1(base.protein), carbs: r1(base.carbs), fat: r1(base.fat),
      base: base
    };
  }

  // 'n / cap today' from the usage object the coach worker already returns.
  // Hidden until both numbers are real numbers. Red once today is within
  // two of the cap (18 of 20).
  function coachMeter(usage) {
    if (!usage || typeof usage !== 'object') return null;
    var n = usage.messagesToday, cap = usage.dailyCap;
    if (typeof n !== 'number' || typeof cap !== 'number' || !isFinite(n) || !isFinite(cap) || cap <= 0) return null;
    n = Math.max(0, Math.round(n));
    cap = Math.round(cap);
    return { text: n + ' / ' + cap + ' today', warn: n >= cap - 2 };
  }

  // The messages that go with the next question. Notices never go. An unsent
  // question stays out until it succeeds, except the one this send is retrying.
  // Phone-only fields (the scale base, the unsent flag) stay on the phone.
  function coachWireMessage(m) {
    var out = { role: m.role, content: m.content };
    if (m.id) out.id = m.id;
    if (m.photo) out.photo = true;
    if (Array.isArray(m.foods) && m.foods.length) {
      out.foods = m.foods.map(function (f) {
        return { name: f.name, amount: f.amount, calories: f.calories, protein: f.protein, carbs: f.carbs, fat: f.fat };
      });
    }
    return out;
  }
  function coachHistory(log, sendingId) {
    var list = Array.isArray(log) ? log : [];
    var kept = list.filter(function (m) {
      return m && !m.notice && !m.unsent && !m.live && m.id !== sendingId;
    });
    if (sendingId) {
      var sending = null;
      list.forEach(function (m) { if (m && m.id === sendingId && !m.notice) sending = m; });
      if (sending) kept.push(sending);
    }
    return kept.slice(-20).map(coachWireMessage);
  }

  // ── Live replies, action cards (2.39.0) ───────────────────────────────────
  // The coach server speaks server-sent events when the phone asks. The page
  // paints each event; everything that decides what the bubble says lives here
  // so a chunk split in half cannot change the answer.

  var COACH_WATER_DAYS = 35, COACH_WATER_MAX = 500;

  function clonePlain(v) {
    if (v == null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return Array.isArray(v) ? [] : {}; }
  }

  // Ounces added to one day, capped, with days older than five weeks dropped.
  // A new object comes back. `water` is not changed.
  function addWaterOz(water, ymd, oz, today) {
    var copy = {};
    Object.keys(water || {}).forEach(function (k) {
      var n = Math.round(Number(water[k]));
      if (n > 0) copy[k] = n;
    });
    var keep = addDays(today || ymd, -COACH_WATER_DAYS);
    var next = (Number(copy[ymd]) || 0) + Math.round(Number(oz) || 0);
    if (!isFinite(next) || next <= 0) delete copy[ymd];
    else copy[ymd] = Math.max(0, Math.min(COACH_WATER_MAX, next));
    if (!copy[ymd]) delete copy[ymd];
    Object.keys(copy).forEach(function (d) { if (d < keep) delete copy[d]; });
    return copy;
  }

  // One event block at a time. A chunk may end in the middle of a line, and
  // one chunk may hold several events. Returns the events completed by this
  // chunk. Call it again with the next chunk.
  function coachSseParser() {
    var buf = '';
    return function (chunk) {
      buf += chunk == null ? '' : String(chunk);
      var out = [];
      while (buf) {
        var n = buf.indexOf('\n\n');
        var r = buf.indexOf('\r\n\r\n');
        var at = -1, len = 0;
        if (r !== -1 && (n === -1 || r < n)) { at = r; len = 4; }
        else if (n !== -1) { at = n; len = 2; }
        if (at === -1) break;
        var raw = buf.slice(0, at).replace(/^\uFEFF/, '');
        buf = buf.slice(at + len);
        if (!raw.trim()) continue;
        var event = 'message', dataLines = [];
        raw.split(/\r?\n/).forEach(function (line) {
          if (!line || line.charAt(0) === ':') return;
          if (line.indexOf('event:') === 0) event = line.slice(6).trim();
          else if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).replace(/^ /, ''));
        });
        var data = null;
        if (dataLines.length) {
          try { data = JSON.parse(dataLines.join('\n')); } catch (e) { data = null; }
        }
        out.push({ event: event, data: data });
      }
      return out;
    };
  }

  function coachStreamBlank() {
    return { text: '', foods: null, actions: [], done: null, error: null, notice: null, flag: '', dropped: false };
  }

  // Fold one event into the reply being painted. A crisis drops every chunk
  // and keeps only the notice. `replace` or a reply on done replaces the
  // chunks. An error drops the chunks.
  function applyCoachStream(state, ev) {
    if (!state) state = coachStreamBlank();
    if (!ev || state.dropped) return state;
    var d = ev.data && typeof ev.data === 'object' ? ev.data : {};
    if (ev.event === 'delta') {
      if (typeof d.text === 'string') state.text += d.text;
    } else if (ev.event === 'foods') {
      if (Array.isArray(d.foods)) state.foods = d.foods;
    } else if (ev.event === 'action') {
      if (d.action && typeof d.action === 'object') state.actions.push(d.action);
    } else if (ev.event === 'error') {
      state.text = '';
      state.foods = null;
      state.actions = [];
      state.error = d;
      state.dropped = true;
    } else if (ev.event === 'done') {
      state.done = d;
      if (d.flag === 'crisis') {
        state.text = '';
        state.foods = null;
        state.actions = [];
        state.dropped = true;
        state.notice = typeof d.notice === 'string' ? d.notice : '';
        state.flag = 'crisis';
      } else {
        if (d.replace === true || typeof d.reply === 'string') state.text = typeof d.reply === 'string' ? d.reply : '';
        if (Array.isArray(d.foods)) state.foods = d.foods;
        if (Array.isArray(d.actions)) state.actions = d.actions.slice();
        if (typeof d.notice === 'string' && d.notice) { state.notice = d.notice; state.flag = d.flag || ''; }
      }
    }
    return state;
  }

  function coachNum(v, max) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > max) return null;
    return Math.round(v * 10) / 10;
  }
  function coachWords(v, max) {
    return String(typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max);
  }

  // A card the phone can apply, or null when a name or a number is no good.
  // Unknown types are null too. Nothing here throws.
  function normalizeCoachAction(action) {
    if (!action || typeof action !== 'object') return null;
    if (action.type === 'log_water') {
      var oz = coachNum(action.ounces, COACH_WATER_MAX);
      if (oz === null || oz <= 0) return null;
      return { type: 'log_water', ounces: Math.round(oz) };
    }
    if (action.type === 'swap_meal') {
      var meal = coachWords(action.meal, 80), dish = coachWords(action.dish, 160), reason = coachWords(action.reason, 200);
      var calories = coachNum(action.calories, MAX_MEAL_CALORIES);
      var protein = coachNum(action.protein, MAX_MEAL_PROTEIN);
      var carbs = coachNum(action.carbs, MAX_MEAL_CARBS);
      var fat = coachNum(action.fat, MAX_MEAL_FAT);
      if (!meal || !dish || calories === null || protein === null || carbs === null || fat === null) return null;
      return {
        type: 'swap_meal', meal: meal, dish: dish, reason: reason,
        calories: Math.round(calories), protein: protein, carbs: carbs, fat: fat
      };
    }
    return null;
  }

  // The planned meal a card names: its id, or its name, or its group.
  // Two meals with the same name is no match, so the card stays off.
  function findCoachMeal(items, meal, ymd) {
    var q = String(meal == null ? '' : meal).trim();
    if (!q) return null;
    var list = (items || []).filter(function (it) { return isMeal(it) && isAvailable(it, ymd); });
    var byId = list.filter(function (it) { return it.id === q; });
    if (byId.length === 1) return byId[0];
    var ql = q.toLowerCase();
    var byName = list.filter(function (it) {
      return String(it.name || '').trim().toLowerCase() === ql || String(it.group || '').trim().toLowerCase() === ql;
    });
    return byName.length === 1 ? byName[0] : null;
  }

  // '' when Apply can run. Otherwise a short reason, and never a throw.
  function coachActionIssue(action, items, ymd) {
    if (!action || typeof action !== 'object') return 'This card cannot be applied.';
    if (action.type !== 'log_water' && action.type !== 'swap_meal') return 'This card cannot be applied.';
    if (!normalizeCoachAction(action)) {
      return action.type === 'log_water' ? 'That amount of water cannot be logged.' : 'That swap is missing something it needs.';
    }
    if (action.type === 'swap_meal' && !findCoachMeal(items, action.meal, ymd)) return 'That meal is not on today\u2019s plan.';
    return '';
  }

  function signedCount(n) {
    var v = Math.round(Number(n) || 0);
    if (v > 0) return '+' + v;
    if (v < 0) return '\u2212' + Math.abs(v);
    return '0';
  }

  // What a card shows. `from` is the dish already on that day, so the line
  // can say what changes. An applied card reads the dish from before Apply.
  function coachActionView(action, items, picks, overrides, ymd) {
    var applied = !!(action && action.applied);
    var issue = applied ? '' : coachActionIssue(action, items, ymd);
    var card = normalizeCoachAction(action);
    if (!card) return { type: action && action.type || '', title: 'Card', disabled: issue || 'This card cannot be applied.' };
    if (card.type === 'log_water') {
      return { type: 'log_water', title: 'Log water', ounces: card.ounces, line: card.ounces + ' oz', disabled: issue, compact: true };
    }
    var meal = findCoachMeal(items, card.meal, ymd);
    var from = null;
    if (meal) {
      if (applied && action.prior && action.prior.kind === 'meal') {
        var prev = action.prior.prev;
        if (prev && typeof prev === 'object') {
          from = { food: String(prev.food || ''), calories: Number(prev.calories) || 0, protein: Number(prev.protein) || 0 };
        } else {
          var base = meal.detail || {};
          from = { food: mealFood(meal, picks, ymd), calories: base.calories || 0, protein: base.protein || 0 };
        }
      } else {
        var on = mealOnDay(meal, picks, overrides, ymd);
        from = on ? { food: on.food, calories: on.calories, protein: on.protein } : null;
      }
    }
    var delta = from
      ? signedCount(card.protein - from.protein) + ' g protein \u00B7 ' + signedCount(card.calories - from.calories) + ' cal'
      : '';
    return {
      type: 'swap_meal',
      title: 'Swap ' + (meal ? (meal.group || meal.name || 'meal') : 'meal'),
      from: from && from.food ? from.food : '',
      to: card.dish,
      delta: delta,
      reason: card.reason,
      disabled: issue
    };
  }

  // Apply one card. The meal's plan for other days is not touched: the swap
  // is stored under that meal and that day. Water uses the same add the Food
  // tab uses. `prior` is enough to put the phone back exactly.
  function applyCoachAction(bag, action, ymd) {
    bag = bag || {};
    var card = normalizeCoachAction(action);
    if (!card) return { ok: false, reason: coachActionIssue(action, bag.items, ymd) || 'This card cannot be applied.' };
    if (card.type === 'log_water') {
      var before = clonePlain(bag.water || {}) || {};
      var after = addWaterOz(before, ymd, card.ounces, ymd);
      // What this card added, and to which day (2.43.0). Undo takes exactly
      // that back. Before, it restored the whole record from before the
      // card, which wiped any water logged since.
      var added = (Number(after[ymd]) || 0) - (Number(before[ymd]) || 0);
      return { ok: true, water: after, prior: { kind: 'water', day: ymd, ounces: added }, card: card };
    }
    var meal = findCoachMeal(bag.items, card.meal, ymd);
    if (!meal) return { ok: false, reason: 'That meal is not on today\u2019s plan.' };
    var key = meal.id + '|' + ymd;
    var overrides = clonePlain(bag.mealOverrides || {}) || {};
    var prev = overrides[key] ? clonePlain(overrides[key]) : null;
    overrides[key] = { food: card.dish, calories: card.calories, protein: card.protein, carbs: card.carbs, fat: card.fat };
    return { ok: true, mealOverrides: overrides, prior: { kind: 'meal', key: key, prev: prev }, card: card };
  }

  function undoCoachAction(bag, prior) {
    bag = bag || {};
    var overrides = clonePlain(bag.mealOverrides || {}) || {};
    var water = clonePlain(bag.water || {}) || {};
    if (prior && prior.kind === 'water' && prior.day && isFinite(Number(prior.ounces))) {
      var left = (Number(water[prior.day]) || 0) - Math.round(Number(prior.ounces));
      if (left > 0) water[prior.day] = left; else delete water[prior.day];
    } else if (prior && prior.kind === 'water' && prior.water && typeof prior.water === 'object') {
      // A card applied before 2.43.0 kept the whole record. Take back its
      // ounces from today's figure where the card says how many; only with
      // nothing else to go on is the old record put back.
      water = clonePlain(prior.water) || {};
    }
    if (prior && prior.kind === 'meal' && prior.key) {
      if (prior.prev) overrides[prior.key] = clonePlain(prior.prev);
      else delete overrides[prior.key];
    }
    return { mealOverrides: overrides, water: water };
  }

  // A past chat's day label, from when it started. Today and yesterday by
  // the phone's own date; anything else is a short month and day.
  function coachChatWhen(started, today) {
    var day = localDateOf(started);
    if (!day || !today) return '';
    if (day === today) return 'Today';
    if (day === addDays(today, -1)) return 'Yesterday';
    var d = localToDate(day);
    var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return months[d.getMonth()] + ' ' + d.getDate();
  }

  // ── Public surface ────────────────────────────────────────────────────────

  return {
    VERSION: VERSION,
    PAYLOAD_VERSION: PAYLOAD_VERSION,
    KINDS: KINDS, FREQS: FREQS, METRICS: METRICS, TIMINGS: TIMINGS, DAYS: DAYS,
    TIMING_LABELS: TIMING_LABELS, timingLabel: timingLabel,
    WEIGHT_UNIT: WEIGHT_UNIT, itemSummary: itemSummary,
    MIN_AGE: MIN_AGE, ageOn: ageOn, isUnderAge: isUnderAge, ageUnknown: ageUnknown, missingRequired: missingRequired, picksOf: picksOf, clockWords: clockWords, hhmm: hhmm, songOf: songOf, songSearchUrl: songSearchUrl, appleSongLookupUrl: appleSongLookupUrl, appleSongLink: appleSongLink, answersThatFit: answersThatFit, nameParts: nameParts, inchesOf: inchesOf, feetInchesOf: feetInchesOf, heightWords: heightWords, rxDoseFlags: rxDoseFlags, RX_DOSE_BOUNDS: RX_DOSE_BOUNDS,
    detailLine: detailLine, detailFields: detailFields, usesMetric: usesMetric,
    TARGET_FIELDS: TARGET_FIELDS, metricLabel: metricLabel,
    targetFields: targetFields, formatTarget: formatTarget,
    POINTS: POINTS, POINTS_SCALE: POINTS_SCALE, scaleSavedPoints: scaleSavedPoints, scaleOf: scaleOf, LEVELS: LEVELS, PREFIXES: PREFIXES,
    DEFAULT_CORE_BY_KIND: DEFAULT_CORE_BY_KIND, SHARE_LIMITS: SHARE_LIMITS,

    todayLocal: todayLocal, dateToLocal: dateToLocal, localToDate: localToDate,
    localDateOf: localDateOf, addDays: addDays, weekdayIndex: weekdayIndex,
    mondayOf: mondayOf, getWeekDates: getWeekDates, daysBetween: daysBetween,
    datesBetween: datesBetween, minutesOfDay: minutesOfDay, formatDueBy: formatDueBy,

    escapeHtml: escapeHtml, escHTMLAttr: escHTMLAttr, escText: escText,
    newId: newId, isValidId: isValidId,

    logKey: logKey, parseLogKey: parseLogKey,
    normalizeItem: normalizeItem, normalizeItems: normalizeItems, normalizeGoals: normalizeGoals,

    existsOn: existsOn, isScheduled: isScheduled, isAvailable: isAvailable,
    scheduledOn: scheduledOn, scheduledCoreOn: scheduledCoreOn,
    scheduleOn: scheduleOn, keepSchedule: keepSchedule, sameSchedule: sameSchedule,
    retire: retire, normalizePast: normalizePast,

    entryFor: entryFor, isDone: isDone, isSameDay: isSameDay, isOnTime: isOnTime,
    markDone: markDone, ON_TIME_GRACE: ON_TIME_GRACE, claimOnTime: claimOnTime,
    dayLayout: dayLayout, doseEach: doseEach, doseLine: doseLine,

    GATES: GATES, dayResult: dayResult, dayComplete: dayComplete, programStart: programStart,
    compareVersions: compareVersions, versionOlder: versionOlder, ERROR_MAX: ERROR_MAX, errorLine: errorLine, scrubErrorLine: scrubErrorLine, fieldChanged: fieldChanged, dayNumber: dayNumber, STATUS_START_AHEAD_DAYS: STATUS_START_AHEAD_DAYS,
    noteError: noteError, errorsOn: errorsOn, COACH_LOG_KEEP: COACH_LOG_KEEP, trimCoachLog: trimCoachLog,
    STATUS_VERSION: STATUS_VERSION, statusPayload: statusPayload, validateStatus: validateStatus, todayIn: todayIn,
    currentStreak: currentStreak, bestStreak: bestStreak,
    totalPoints: totalPoints, perfectWeek: perfectWeek,
    levelThresholds: levelThresholds, levelFor: levelFor, progress: progress,

    encodePayload: encodePayload, decodePayload: decodePayload, extractCode: extractCode,
    packItem: packItem, unpackItem: unpackItem, shareUrlLength: shareUrlLength, linkFromText: linkFromText, needsInstallFirst: needsInstallFirst, heldWelcomeFits: heldWelcomeFits, welcomeOnFile: welcomeOnFile, STARTS: STARTS, STARTS_WORDING: STARTS_WORDING, startPoints: startPoints, heldStartsFit: heldStartsFit, welcomeStamp: welcomeStamp, iosSafari: iosSafari, hasAppHistory: hasAppHistory,
    validateDraft: validateDraft, mergeDraft: mergeDraft,
    normalizeProgram: normalizeProgram, programExercise: programExercise, programExerciseLine: programExerciseLine, programExerciseDose: programExerciseDose, programExerciseWords: programExerciseWords, programProblems: programProblems, programDays: programDays, programWeekText: programWeekText,
    PROGRAM_LABELS: PROGRAM_LABELS, PROGRAM_LABEL_WORDS: PROGRAM_LABEL_WORDS, programToFailure: programToFailure, programNeeds: programNeeds, programFit: programFit,
    programItems: programItems, programLines: programLines, isLiftItem: isLiftItem, withProgram: withProgram,
    isTraining: isTraining, inTrainingOrder: inTrainingOrder, REST_SECONDS: REST_SECONDS, setPlan: setPlan, cleanSet: cleanSet, isAssisted: isAssisted, weightStep: weightStep, liftTarget: liftTarget, liftProgress: liftProgress, chartTicks: chartTicks,
    setsOn: setsOn, lastSets: lastSets, bestSet: bestSet, setsValues: setsValues, setLine: setLine, setGain: setGain,
    isPairOfDumbbells: isPairOfDumbbells, MAX_DAY_SETS: MAX_DAY_SETS, liftHistory: liftHistory, liftBest: liftBest, trainingAhead: trainingAhead,
    nutritionTargets: nutritionTargets, normalizeTargets: normalizeTargets, targetsLines: targetsLines, mealDayCheck: mealDayCheck,
    // Goals with steps and finding the time (goals brief, draft 3).
    PACES: PACES, DEFAULT_PACE: DEFAULT_PACE, MEASURES: MEASURES, FIT_SCALE: FIT_SCALE, BLOCK_DAYS: BLOCK_DAYS,
    WEIGHT_MARGIN: WEIGHT_MARGIN, PAYLOAD_STEPS: PAYLOAD_STEPS, STATUS_MAX_STEPS: STATUS_MAX_STEPS,
    paceOf: paceOf, startWeekFor: startWeekFor, blockStartOf: blockStartOf, scheduleSwaps: scheduleSwaps, dueByOn: dueByOn,
    goalKeyOf: goalKeyOf, goalLink: goalLink, mergeGoals: mergeGoals,
    stepKey: stepKey, stepValue: stepValue, stepPoints: stepPoints, judgeSteps: judgeSteps, unsentSteps: unsentSteps,
    ladderWeek: ladderWeek, ladderSnapshot: ladderSnapshot, rankProgress: rankProgress, validateSteps: validateSteps,
    buildBackup: buildBackup, readBackup: readBackup, backupDiff: backupDiff,
    backupFilename: backupFilename, daysSince: daysSince, BACKUP_TYPE: BACKUP_TYPE,
    reminderSlots: reminderSlots, dueAtSlot: dueAtSlot,
    reminderText: reminderText, inQuietHours: inQuietHours, localReminders: localReminders,
    videoIdOf: videoIdOf, videoUrl: videoUrl, videoLibraryFrom: videoLibraryFrom, fillVideos: fillVideos,
    normalizeByWeek: normalizeByWeek, weekTextOn: weekTextOn, songInNotes: songInNotes, songsInNotes: songsInNotes, songForDay: songForDay, songVoteLists: songVoteLists,
    extractDraft: extractDraft, draftFault: draftFault, isCoreWork: isCoreWork, isMeal: isMeal, mealLine: mealLine, mealSwaps: mealSwaps, mealLines: mealLines, mealTotals: mealTotals, mealEatenLine: mealEatenLine, mealPlanState: mealPlanState, planFoodKey: planFoodKey, isPlanFood: isPlanFood, dropPlanFood: dropPlanFood, realMealFoods: realMealFoods, mealEatenTotals: mealEatenTotals, plansOn: plansOn, dayGoal: dayGoal, mealPick: mealPick, mealFood: mealFood, mealDayLines: mealDayLines, weekMeals: weekMeals, parseIngredient: parseIngredient, groceryList: groceryList, cleanFood: cleanFood, foodUnits: foodUnits, foodDefaultAmount: foodDefaultAmount, foodMacros: foodMacros, foodAmountText: foodAmountText, foodPortionChoices: foodPortionChoices, parsePortionQty: parsePortionQty, stepPortionQty: stepPortionQty, entryPortionPick: entryPortionPick, foodPortionPreview: foodPortionPreview, portionQtyText: portionQtyText, foodEntry: foodEntry, dayFoods: dayFoods, mealFoods: mealFoods, addFood: addFood, removeFood: removeFood, rememberFood: rememberFood, macroLine: macroLine, FOOD_UNITS: FOOD_UNITS, MORE_NUTRIENTS: MORE_NUTRIENTS, dayMore: dayMore,
    weekProgress: weekProgress, replyBlocks: replyBlocks, replyInline: replyInline, isWeighIn: isWeighIn, isShake: isShake, isShakeName: isShakeName, mealPartner: mealPartner, SHAKE_MIN_PROTEIN: SHAKE_MIN_PROTEIN, isShakeFood: isShakeFood, shakeProtein: shakeProtein, validWeight: validWeight, weightSummary: weightSummary,
    nextMealLabel: nextMealLabel, weighInWhen: weighInWhen, coachBriefing: coachBriefing,
    parseCoachAmount: parseCoachAmount, formatCoachQty: formatCoachQty, scaleCoachFood: scaleCoachFood,
    coachMeter: coachMeter, coachHistory: coachHistory, mealOnDay: mealOnDay, addWaterOz: addWaterOz,
    coachSseParser: coachSseParser, coachStreamBlank: coachStreamBlank, applyCoachStream: applyCoachStream,
    normalizeCoachAction: normalizeCoachAction, findCoachMeal: findCoachMeal, coachActionIssue: coachActionIssue,
    coachActionView: coachActionView, applyCoachAction: applyCoachAction, undoCoachAction: undoCoachAction,
    coachChatWhen: coachChatWhen,
    buildReport: buildReport, reportSummary: reportSummary,
    INTAKE_VERSION: INTAKE_VERSION, INTAKE_LEGACY: INTAKE_LEGACY, INTAKE_SECTIONS: INTAKE_SECTIONS, intakeFields: intakeFields,
    routineSections: routineSections, visibleSections: visibleSections, visibleFields: visibleFields, intakeVersionOf: intakeVersionOf, routineBaseline: routineBaseline,
    routineChanges: routineChanges, timeFromText: timeFromText, mergeIntakeAnswers: mergeIntakeAnswers, mergeDraftAnswers: mergeDraftAnswers,
    ROUTINE_AGAIN_DAYS: ROUTINE_AGAIN_DAYS, checklistChanged: checklistChanged, visibleAnswers: visibleAnswers, YESNO: YESNO,
    formatIntakeForCoach: formatIntakeForCoach,
    SAY_NEVER: SAY_NEVER, SAID_KEYS: SAID_KEYS, SAY_PROMPTS: SAY_PROMPTS, SAY_MAX: SAY_MAX,
    sayQuestions: sayQuestions, sayClean: sayClean, sayMerge: sayMerge,
    goalsFromIntake: goalsFromIntake, profileFromIntake: profileFromIntake,
    CONSENTS: CONSENTS, consentStands: consentStands, WELCOME: WELCOME, COACH_OPENER: COACH_OPENER
  };
})();

if (typeof module === 'object' && module.exports) module.exports = BeastCore;
