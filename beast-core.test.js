/* Tests for beast-core.js. Run with: node --test
   No dependencies: Node's built-in test runner and assert only. */

const test = require('node:test');
const assert = require('node:assert');
const C = require('./beast-core.js');

// ── helpers ────────────────────────────────────────────────────────────────

// ISO timestamp that lands on the intended LOCAL date and time, whatever
// timezone the test machine runs in.
function at(ymd, hh, mm) {
  const p = ymd.split('-');
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), hh, mm, 0).toISOString();
}

function item(over) {
  return C.normalizeItem(Object.assign({
    id: 'x1', name: 'Zone 2', kind: 'habit', freq: 'daily',
    core: true, addedAt: '2026-09-01'
  }, over));
}

// ── dates ──────────────────────────────────────────────────────────────────

test('todayLocal returns YYYY-MM-DD', () => {
  assert.match(C.todayLocal(), /^\d{4}-\d{2}-\d{2}$/);
});

test('localToDate does not shift across timezones', () => {
  // new Date('2026-09-19') parses as UTC midnight and reads as the 18th west
  // of Greenwich. The split-string form must not.
  assert.strictEqual(C.dateToLocal(C.localToDate('2026-09-19')), '2026-09-19');
});

test('localDateOf uses the local calendar date of a timestamp', () => {
  assert.strictEqual(C.localDateOf(at('2026-09-19', 23, 30)), '2026-09-19');
  assert.strictEqual(C.localDateOf(at('2026-09-19', 0, 15)), '2026-09-19');
});

test('addDays crosses month and year boundaries', () => {
  assert.strictEqual(C.addDays('2026-09-30', 1), '2026-10-01');
  assert.strictEqual(C.addDays('2026-01-01', -1), '2025-12-31');
  assert.strictEqual(C.addDays('2028-02-28', 1), '2028-02-29'); // leap year
});

test('weekdayIndex is Monday-aligned', () => {
  assert.strictEqual(C.weekdayIndex('2026-09-14'), 0); // Monday
  assert.strictEqual(C.weekdayIndex('2026-09-20'), 6); // Sunday
});

test('getWeekDates starts on Monday regardless of the day given', () => {
  const fromSunday = C.getWeekDates('2026-09-20');
  assert.strictEqual(fromSunday[0], '2026-09-14');
  assert.strictEqual(fromSunday[6], '2026-09-20');
  assert.deepStrictEqual(C.getWeekDates('2026-09-16')[0], '2026-09-14');
});

test('daysBetween and datesBetween are inclusive and correct', () => {
  assert.strictEqual(C.daysBetween('2026-09-14', '2026-09-20'), 6);
  assert.strictEqual(C.datesBetween('2026-09-14', '2026-09-20').length, 7);
});

test('minutesOfDay parses and rejects', () => {
  assert.strictEqual(C.minutesOfDay('08:00'), 480);
  assert.strictEqual(C.minutesOfDay('24:00'), null);
  assert.strictEqual(C.minutesOfDay(''), null);
  assert.strictEqual(C.minutesOfDay('nonsense'), null);
});

test('formatDueBy renders 12-hour times', () => {
  assert.strictEqual(C.formatDueBy('08:00'), '8am');
  assert.strictEqual(C.formatDueBy('21:30'), '9:30pm');
  assert.strictEqual(C.formatDueBy('12:00'), '12pm');
  assert.strictEqual(C.formatDueBy(''), '');
});

// ── log keys ───────────────────────────────────────────────────────────────

test('log key round trips', () => {
  const k = C.logKey('abc', '2026-09-19');
  assert.strictEqual(k, 'abc|2026-09-19');
  assert.deepStrictEqual(C.parseLogKey(k), { id: 'abc', date: '2026-09-19' });
});

test('log key rejects an id containing the separator', () => {
  assert.throws(() => C.logKey('a|b', '2026-09-19'), /Invalid item id/);
});

test('normalizeItem never produces an id containing the separator', () => {
  assert.strictEqual(C.normalizeItem({ id: 'bad|id', name: 'x' }).id.indexOf('|'), -1);
});

// ── normalizers ────────────────────────────────────────────────────────────

test('normalizeItem fills defaults for a bare object', () => {
  const it = C.normalizeItem({ name: 'Floss' }, { addedAt: '2026-09-01' });
  assert.strictEqual(it.kind, 'habit');
  assert.strictEqual(it.freq, 'daily');
  assert.strictEqual(it.addedAt, '2026-09-01');
  assert.deepStrictEqual(it.days, []);
  assert.deepStrictEqual(it.detail, {});
});

test('weekly with no days collapses to flexible', () => {
  const it = C.normalizeItem({ name: 'Sauna', freq: 'weekly', days: [] });
  assert.strictEqual(it.freq, 'flexible');
  assert.strictEqual(it.timesPerWeek, 1);
});

test('core defaults by kind when a draft omits it', () => {
  // A Brofessor draft that forgets `core` must still produce a meaningful
  // streak. Habits gate; exercises and supplements do not.
  assert.strictEqual(C.normalizeItem({ name: 'Zone 2', kind: 'habit' }).core, true);
  assert.strictEqual(C.normalizeItem({ name: 'Bench', kind: 'exercise' }).core, false);
  assert.strictEqual(C.normalizeItem({ name: 'Creatine', kind: 'supplement' }).core, false);
  // An explicit value always wins over the default.
  assert.strictEqual(C.normalizeItem({ name: 'Floss', kind: 'habit', core: false }).core, false);
  assert.strictEqual(C.normalizeItem({ name: 'Squat', kind: 'exercise', core: true }).core, true);
});

test('flexible and monthly items are forced non-core', () => {
  assert.strictEqual(C.normalizeItem({ name: 'a', freq: 'flexible', core: true }).core, false);
  assert.strictEqual(C.normalizeItem({ name: 'b', freq: 'monthly', core: true }).core, false);
});

test('exercise and supplement details are coerced to their kind', () => {
  const ex = C.normalizeItem({ name: 'Bench', kind: 'exercise', detail: { metric: 'bogus' } });
  assert.strictEqual(ex.detail.metric, 'sets_reps');
  assert.deepStrictEqual(ex.detail.target, {});

  const sup = C.normalizeItem({ name: 'Creatine', kind: 'supplement', detail: { dosage: '5g', timing: 'bogus' } });
  assert.strictEqual(sup.detail.dosage, '5g');
  assert.strictEqual(sup.detail.timing, 'morning');
});

test('an invalid dueBy is dropped rather than stored', () => {
  assert.strictEqual(C.normalizeItem({ name: 'a', dueBy: '99:99' }).dueBy, '');
  assert.strictEqual(C.normalizeItem({ name: 'a', dueBy: '08:00' }).dueBy, '08:00');
});

test('normalizeItems gives every item a unique id', () => {
  const list = C.normalizeItems([{ id: 'dup', name: 'a' }, { id: 'dup', name: 'b' }]);
  assert.notStrictEqual(list[0].id, list[1].id);
});

test('normalizeGoals upgrades legacy strings and drops empties', () => {
  const goals = C.normalizeGoals(['Lose 15 lb', { text: 'Squat 315', term: 'long' }, { text: '  ' }]);
  assert.strictEqual(goals.length, 2);
  assert.strictEqual(goals[0].term, 'short');
  assert.strictEqual(goals[1].term, 'long');
  assert.ok(C.isValidId(goals[0].id));
});

// ── metrics and targets ────────────────────────────────────────────────────

test('formatTarget renders each metric and stays empty when unset', () => {
  assert.strictEqual(C.formatTarget({ metric: 'sets_reps', target: { sets: 3, reps: 12 } }), '3 x 12');
  assert.strictEqual(C.formatTarget({ metric: 'sets_reps_weight', target: { sets: 3, reps: 12, weight: 135 } }), '3 x 12 @ 135');
  assert.strictEqual(C.formatTarget({ metric: 'sets_reps_weight', target: { sets: 3, reps: 12 } }), '3 x 12');
  assert.strictEqual(C.formatTarget({ metric: 'duration', target: { minutes: 20 } }), '20 min');
  assert.strictEqual(C.formatTarget({ metric: 'duration', target: { seconds: 45 } }), '45 sec');
  assert.strictEqual(C.formatTarget({ metric: 'duration', target: { minutes: 12, seconds: 30 } }), '12:30');
  assert.strictEqual(C.formatTarget({ metric: 'sets_duration', target: { sets: 3, seconds: 45 } }), '3 x 45 sec');
  assert.strictEqual(C.formatTarget({ metric: 'distance_time', target: { distance: 1.5, minutes: 12, seconds: 30 } }), '1.5 in 12:30');
  assert.strictEqual(C.formatTarget({ metric: 'makes_attempts', target: { makes: 8, attempts: 10 } }), '8 / 10');
  assert.strictEqual(C.formatTarget({ metric: 'notes', target: {} }), '');
  assert.strictEqual(C.formatTarget({ metric: 'sets_reps', target: {} }), '');
  assert.strictEqual(C.formatTarget(null), '');
});

test('every metric has target fields and a label', () => {
  C.METRICS.forEach(m => {
    assert.ok(Array.isArray(C.targetFields(m)), m + ' has no target fields');
    assert.notStrictEqual(C.metricLabel(m), m, m + ' has no label');
  });
});

test('the vocabulary matches what brofessor-methods.md tells the coach to write', () => {
  // Renaming either list silently invalidates every plan draft. These are the
  // names the methods file uses, so they are part of the contract.
  ['reps','sets_reps','sets_reps_weight','duration','sets_duration',
   'distance_time','makes_attempts','notes'].forEach(m => {
    assert.ok(C.METRICS.indexOf(m) !== -1, 'missing metric ' + m);
  });
  ['morning','pre-workout','intra-workout','post-workout',
   'evening','before-bed','with-meals'].forEach(t => {
    assert.ok(C.TIMINGS.indexOf(t) !== -1, 'missing timing ' + t);
  });
});

// ── scheduling ─────────────────────────────────────────────────────────────

test('addedAt excludes an item from earlier dates', () => {
  const it = item({ addedAt: '2026-09-10' });
  assert.strictEqual(C.isScheduled(it, '2026-09-09'), false);
  assert.strictEqual(C.isScheduled(it, '2026-09-10'), true);
});

test('weekly items land only on their chosen days', () => {
  const it = item({ freq: 'weekly', days: [0, 2] }); // Mon, Wed
  assert.strictEqual(C.isScheduled(it, '2026-09-14'), true);  // Mon
  assert.strictEqual(C.isScheduled(it, '2026-09-15'), false); // Tue
  assert.strictEqual(C.isScheduled(it, '2026-09-16'), true);  // Wed
});

test('flexible items owe no specific day but stay tappable', () => {
  const it = item({ freq: 'flexible', timesPerWeek: 3 });
  assert.strictEqual(C.isScheduled(it, '2026-09-14'), false);
  assert.strictEqual(C.isAvailable(it, '2026-09-14'), true);
});

// ── on-time ────────────────────────────────────────────────────────────────

test('an item with no dueBy is never late', () => {
  const it = item({ dueBy: '' });
  const e = { done: true, completedAt: at('2026-09-14', 23, 59) };
  assert.strictEqual(C.isOnTime(it, e, '2026-09-14'), true);
});

test('on-time compares against that date dueBy', () => {
  const it = item({ dueBy: '08:00' });
  assert.strictEqual(C.isOnTime(it, { done: true, completedAt: at('2026-09-14', 7, 30) }, '2026-09-14'), true);
  // 2.24.0: 30 minutes after the time still counts (Chris: awake at 5:00am,
  // in the app at 5:02am).
  assert.strictEqual(C.isOnTime(it, { done: true, completedAt: at('2026-09-14', 8, 2) }, '2026-09-14'), true);
  assert.strictEqual(C.isOnTime(it, { done: true, completedAt: at('2026-09-14', 8, 30) }, '2026-09-14'), true);
  assert.strictEqual(C.isOnTime(it, { done: true, completedAt: at('2026-09-14', 8, 31) }, '2026-09-14'), false);
});

test('a late tick can be claimed as done on time, on its own day only, and the points follow', () => {
  const it = item({ dueBy: '06:45' });
  const log = {};
  log[C.logKey(it.id, '2026-09-14')] = { done: true, completedAt: at('2026-09-14', 7, 40), values: {} };
  const before = C.totalPoints([it], log, '2026-09-14');
  assert.strictEqual(C.isOnTime(it, C.entryFor(log, it.id, '2026-09-14'), '2026-09-14'), false);
  assert.strictEqual(C.claimOnTime(log, it, '2026-09-14'), true);
  assert.strictEqual(C.isOnTime(it, C.entryFor(log, it.id, '2026-09-14'), '2026-09-14'), true);
  assert.strictEqual(C.totalPoints([it], log, '2026-09-14') - before, C.POINTS.onTime);
  // Unticking and ticking again starts clean.
  C.markDone(log, it, '2026-09-14', false);
  assert.strictEqual(C.claimOnTime(log, it, '2026-09-14'), false, 'nothing to claim on an unticked item');
  // A tick made on Friday for Tuesday is never on time, claimed or not.
  log[C.logKey(it.id, '2026-09-15')] = { done: true, completedAt: at('2026-09-18', 6, 0), values: {} };
  assert.strictEqual(C.claimOnTime(log, it, '2026-09-15'), false);
  log[C.logKey(it.id, '2026-09-15')].onTime = true;
  assert.strictEqual(C.isOnTime(it, C.entryFor(log, it.id, '2026-09-15'), '2026-09-15'), false);
});

// ── the order of the day (2.24.0) ──────────────────────────────────────────

function plan() {
  const wk = d => ({ freq: 'weekly', days: d });
  const raw = [
    { name: 'Wake up', kind: 'habit', group: 'Morning', dueBy: '05:00' },
    { name: 'Weigh-in', kind: 'habit', group: 'Morning', dueBy: '06:30' },
    { name: 'Zone 2, fasted', kind: 'habit', group: 'Morning', dueBy: '06:45' },
    { name: 'Floss', kind: 'habit', group: 'Morning' },
    { name: 'Protein shake', kind: 'habit', group: 'Breakfast', dueBy: '08:30' },
    Object.assign({ name: 'Protein shake, post-workout', kind: 'habit', group: 'Training', dueBy: '17:30' }, wk([0, 1, 2, 3, 4])),
    { name: 'Steps', kind: 'habit', group: 'Daily' },
    { name: 'Calories logged', kind: 'habit', group: 'Nutrition' },
    { name: 'Lights out', kind: 'habit', group: 'Evening', dueBy: '21:30' },
    Object.assign({ name: 'Weekend drink cap', kind: 'habit', group: 'Weekend' }, wk([4, 5])),
    Object.assign({ name: 'Band warm-up', kind: 'exercise', group: 'Training' }, wk([0, 1, 2, 3, 4])),
    Object.assign({ name: 'Core between sets', kind: 'habit', group: 'Training' }, wk([0, 1, 2, 3, 4])),
    Object.assign({ name: 'Slant board squats', kind: 'exercise', group: 'Lower Days' }, wk([0, 3])),
    Object.assign({ name: 'Leg press', kind: 'exercise', group: 'Legs Day' }, wk([0])),
    Object.assign({ name: 'Leg curl', kind: 'exercise', group: 'Legs Day' }, wk([0])),
    Object.assign({ name: 'Bench press', kind: 'exercise', group: 'Push Day' }, wk([1])),
    { name: 'Magnesium', kind: 'supplement', group: 'Evening', detail: { dosage: '400 mg', timing: 'evening' } },
    Object.assign({ name: 'Pre-workout', kind: 'supplement', group: 'Training', detail: { dosage: '1 scoop', timing: 'pre-workout' } }, wk([0, 1, 2, 3, 4])),
    { name: 'Creatine', kind: 'supplement', group: 'Morning', detail: { dosage: '10 g', timing: 'morning' } },
    { name: 'Fiber gummies', kind: 'supplement', group: 'Daily', detail: { dosage: '2 gummies', timing: 'with-meals' } },
    { name: 'Testosterone', kind: 'ancillary', group: 'Rx', detail: { dose: '200 mg a week, injected daily' } }
  ];
  return raw.map((r, i) => C.normalizeItem(Object.assign({ id: 'p' + i, freq: 'daily', addedAt: '2026-09-01' }, r)));
}
const shape = (items, ymd) => C.dayLayout(items, ymd).map(s => s.name + ': ' + s.items.map(i => i.name).join(' | '));

test('the day is laid out in the order it is ticked off, the workout as one section named for the day', () => {
  // 2026-09-14 is a Monday.
  assert.deepStrictEqual(shape(plan(), '2026-09-14'), [
    'First thing: Wake up | Weigh-in',
    'Supplements: Creatine | Fiber gummies | Magnesium',
    'Rx: Testosterone',
    'Morning: Zone 2, fasted | Floss',
    'Breakfast: Protein shake',
    'Legs Day: Pre-workout | Band warm-up | Slant board squats | Leg press | Leg curl | Core between sets | Protein shake, post-workout',
    'Evening: Lights out',
    'All day: Steps | Calories logged'
  ]);
  // Tuesday: another day's name, and no slant board squats.
  assert.strictEqual(shape(plan(), '2026-09-15')[5],
    'Push Day: Pre-workout | Band warm-up | Bench press | Core between sets | Protein shake, post-workout');
});

test('a day with no workout has no workout section, and an unknown section keeps its name after Evening', () => {
  // Saturday: no training, the weekend item is on.
  assert.deepStrictEqual(shape(plan(), '2026-09-19'), [
    'First thing: Wake up | Weigh-in',
    'Supplements: Creatine | Fiber gummies | Magnesium',
    'Rx: Testosterone',
    'Morning: Zone 2, fasted | Floss',
    'Breakfast: Protein shake',
    'Evening: Lights out',
    'Weekend: Weekend drink cap',
    'All day: Steps | Calories logged'
  ]);
  // A client who takes supplements at night: just before Evening. Rx stays.
  assert.deepStrictEqual(C.dayLayout(plan(), '2026-09-19', { supplements: 'night' }).map(s => s.name),
    ['First thing', 'Rx', 'Morning', 'Breakfast', 'Supplements', 'Evening', 'Weekend', 'All day']);
  // No wake-up or weigh-in at the head of Morning: supplements lead the day.
  const bare = plan().filter(i => !/^(Wake up|Weigh-in)$/.test(i.name));
  assert.deepStrictEqual(C.dayLayout(bare, '2026-09-19').map(s => s.name).slice(0, 3), ['Supplements', 'Rx', 'Morning']);
  // Only the head of Morning moves: nothing but a wake-up leaves no Morning.
  const only = plan().filter(i => i.group !== 'Morning' || i.name === 'Wake up');
  assert.deepStrictEqual(C.dayLayout(only, '2026-09-19').map(s => s.name).slice(0, 3), ['First thing', 'Supplements', 'Rx']);
  assert.ok(C.intakeFields().some(f => f.key === 'supplementsWhen' && f.options.join() === 'morning,night'));
  assert.deepStrictEqual(C.dayLayout([], '2026-09-19'), []);
});

test('supplements taken together carry no time of day; one timed to the workout sits in the workout', () => {
  const sup = (name, timing, over) => C.normalizeItem(Object.assign({ id: name, name, kind: 'supplement', freq: 'daily',
    addedAt: '2026-09-01', detail: { dosage: '1 scoop', timing } }, over));
  const mag = sup('Magnesium', 'evening');
  assert.strictEqual(C.itemSummary(mag), '1 scoop, in the evening', 'unchanged anywhere else');
  assert.strictEqual(C.itemSummary(mag, { batched: true }), '1 scoop');
  assert.strictEqual(C.itemSummary(sup('Creatine', 'morning'), { batched: true }), '1 scoop');
  assert.strictEqual(C.itemSummary(sup('Fiber', 'with-meals'), { batched: true }), '1 scoop, with a meal');
  // The morning pre-workout is timed `morning` and listed first by the plan;
  // the optional later one is timed `pre-workout` and leads the workout.
  const items = [sup('Pre-workout', 'morning'), sup('Creatine', 'morning'), mag,
    sup('Pre-workout, second', 'pre-workout', { freq: 'weekly', days: [0] }),
    C.normalizeItem({ id: 'sq', name: 'Squat', kind: 'exercise', group: 'Legs Day', freq: 'weekly', days: [0], addedAt: '2026-09-01' })];
  assert.deepStrictEqual(shape(items, '2026-09-14'), [
    'Supplements: Pre-workout | Creatine | Magnesium', 'Legs Day: Pre-workout, second | Squat']);
  // A workout-timed supplement on a day with no workout stays with the rest.
  const rest = items.slice(0, 3).concat(sup('BCAA', 'intra-workout'));
  assert.deepStrictEqual(shape(rest, '2026-09-15'), ['Supplements: Pre-workout | Creatine | BCAA | Magnesium']);
});

test('every item of the day appears exactly once in the layout', () => {
  const items = plan();
  ['2026-09-14', '2026-09-17', '2026-09-18', '2026-09-20'].forEach(ymd => {
    const laid = C.dayLayout(items, ymd).reduce((all, s) => all.concat(s.items.map(i => i.id)), []).sort();
    const due = items.filter(i => C.isAvailable(i, ymd)).map(i => i.id).sort();
    assert.deepStrictEqual(laid, due);
  });
});

// ── a weekly dose, split (2.24.0) ──────────────────────────────────────────

test('a weekly dose reads as what goes in each time, by the item own schedule', () => {
  const rx = over => C.normalizeItem(Object.assign({ id: 'r', name: 'Rx', kind: 'ancillary', addedAt: '2026-09-01' }, over));
  assert.strictEqual(C.itemSummary(rx({ freq: 'daily', detail: { dose: '200 mg a week, injected daily' } })),
    'About 28.6 mg each day (200 mg a week)');
  assert.strictEqual(C.itemSummary(rx({ freq: 'weekly', days: [0, 3], detail: { dose: '5 mg a week, injected twice a week' } })),
    '2.5 mg each time, Mon and Thu (5 mg a week)');
  assert.strictEqual(C.itemSummary(rx({ freq: 'flexible', timesPerWeek: 2, detail: { dose: '6 mg a week, injected twice a week' } })),
    '3 mg each time, twice a week (6 mg a week)');
  assert.strictEqual(C.itemSummary(rx({ freq: 'weekly', days: [0, 2, 4], detail: { dose: '1 mg a week' } })),
    'About 0.33 mg each time, Mon, Wed and Fri (1 mg a week)');
  // Once a week, or not written as a weekly amount: shown as written.
  assert.strictEqual(C.itemSummary(rx({ freq: 'weekly', days: [0], detail: { dose: '2.5 mg a week, injected once a week' } })),
    '2.5 mg a week, injected once a week');
  assert.strictEqual(C.itemSummary(rx({ freq: 'daily', detail: { dose: '50 mcg, one pill' } })), '50 mcg, one pill');
  assert.strictEqual(C.doseEach(rx({ freq: 'daily', detail: { dose: '' } })), null);
});

test('a back-filled tick is never on time, even before the due hour', () => {
  const it = item({ dueBy: '21:00' });
  // ticked Friday morning for Tuesday: earlier than 21:00 on the clock, but
  // the wrong day.
  const e = { done: true, completedAt: at('2026-09-18', 9, 0) };
  assert.strictEqual(C.isOnTime(it, e, '2026-09-15'), false);
});

// ── day results ────────────────────────────────────────────────────────────

test('a day with every core item done same-day is closed', () => {
  const items = [item({ id: 'a' }), item({ id: 'b' })];
  const log = {
    'a|2026-09-14': { done: true, completedAt: at('2026-09-14', 7, 0) },
    'b|2026-09-14': { done: true, completedAt: at('2026-09-14', 7, 5) }
  };
  const r = C.dayResult(items, log, '2026-09-14');
  assert.strictEqual(r.gate, 'closed');
  assert.strictEqual(r.perfectBonus, 200);          // 100 x 2 core
  assert.strictEqual(r.points, 2 * 200 + 200);        // base+ontime each, plus bonus
});

test('a missed core item breaks the day', () => {
  const items = [item({ id: 'a' }), item({ id: 'b' })];
  const log = { 'a|2026-09-14': { done: true, completedAt: at('2026-09-14', 7, 0) } };
  const r = C.dayResult(items, log, '2026-09-14');
  assert.strictEqual(r.gate, 'broken');
  assert.strictEqual(r.perfectBonus, 0);
});

test('a missed non-core item does not break the day', () => {
  const items = [item({ id: 'a' }), item({ id: 'b', core: false })];
  const log = { 'a|2026-09-14': { done: true, completedAt: at('2026-09-14', 7, 0) } };
  assert.strictEqual(C.dayResult(items, log, '2026-09-14').gate, 'closed');
});

test('a day with no core items scheduled is neutral and earns no bonus', () => {
  const items = [item({ id: 'a', core: false })];
  const log = { 'a|2026-09-14': { done: true, completedAt: at('2026-09-14', 7, 0) } };
  const r = C.dayResult(items, log, '2026-09-14');
  assert.strictEqual(r.gate, 'neutral');
  assert.strictEqual(r.perfectBonus, 0);
  assert.strictEqual(r.points, 200);
});

test('a back-filled item earns base only and leaves the day broken', () => {
  const items = [item({ id: 'a' })];
  const log = { 'a|2026-09-14': { done: true, completedAt: at('2026-09-18', 9, 0) } };
  const r = C.dayResult(items, log, '2026-09-14');
  assert.strictEqual(r.points, C.POINTS.base);   // no on-time, no bonus
  assert.strictEqual(r.gate, 'broken');
});

// ── streak ─────────────────────────────────────────────────────────────────

function perfectLog(items, dates, hour) {
  const log = {};
  dates.forEach(d => items.forEach(it => {
    if (C.isScheduled(it, d)) log[C.logKey(it.id, d)] = { done: true, completedAt: at(d, hour || 7, 0) };
  }));
  return log;
}

test('today is excluded from the streak', () => {
  const items = [item({ id: 'a', addedAt: '2026-09-14' })];
  const dates = C.datesBetween('2026-09-14', '2026-09-17');
  const log = perfectLog(items, dates);
  // Nothing logged for the 18th, but the 18th is "today" and is not judged.
  assert.strictEqual(C.currentStreak(items, log, '2026-09-18'), 4);
});

test('a broken day stops the streak', () => {
  const items = [item({ id: 'a', addedAt: '2026-09-14' })];
  const log = perfectLog(items, C.datesBetween('2026-09-14', '2026-09-17'));
  delete log['a|2026-09-16'];
  assert.strictEqual(C.currentStreak(items, log, '2026-09-18'), 1); // only the 17th
});

test('back-filling a broken day does not repair the streak', () => {
  const items = [item({ id: 'a', addedAt: '2026-09-14' })];
  const log = perfectLog(items, C.datesBetween('2026-09-14', '2026-09-17'));
  log['a|2026-09-16'] = { done: true, completedAt: at('2026-09-18', 9, 0) };
  assert.strictEqual(C.currentStreak(items, log, '2026-09-18'), 1);
});

test('adding an item mid-program does not zero an existing streak', () => {
  const zone2 = item({ id: 'a', addedAt: '2026-09-14' });
  const log = perfectLog([zone2], C.datesBetween('2026-09-14', '2026-09-17'));
  // Chris sends an update on the 17th adding a second core item.
  const floss = item({ id: 'b', addedAt: '2026-09-17' });
  log['b|2026-09-17'] = { done: true, completedAt: at('2026-09-17', 22, 0) };
  assert.strictEqual(C.currentStreak([zone2, floss], log, '2026-09-18'), 4);
});

test('bestStreak remembers the longest run', () => {
  const items = [item({ id: 'a', addedAt: '2026-09-01' })];
  const log = perfectLog(items, C.datesBetween('2026-09-01', '2026-09-14'));
  delete log['a|2026-09-10'];
  assert.strictEqual(C.bestStreak(items, log, '2026-09-15'), 9); // 1st-9th
});

// ── perfectWeek and levels ─────────────────────────────────────────────────

test('perfectWeek counts each frequency correctly', () => {
  const items = [
    item({ id: 'a', freq: 'daily' }),                      // 7 x 200
    item({ id: 'b', freq: 'weekly', days: [0, 2, 4] }),    // 3 x 200
    item({ id: 'c', freq: 'flexible', timesPerWeek: 2 }),  // 2 x 200
    item({ id: 'd', freq: 'monthly' })                     // 0
  ];
  assert.strictEqual(C.perfectWeek(items), (7 + 3 + 2) * 200);
});

test('perfectWeek excludes the perfect-day bonus so the ladder stays linear', () => {
  const small = [item({ id: 'a' })];
  const big = Array.from({ length: 10 }, (_, i) => item({ id: 'i' + i }));
  // Ten times the items means exactly ten times the perfect week.
  assert.strictEqual(C.perfectWeek(big), 10 * C.perfectWeek(small));
});

test('level thresholds follow the multiples and round to 500', () => {
  const t = C.levelThresholds(16600);
  assert.deepStrictEqual(t.map(x => x.rank),
    ['Lil Bro', 'Bro', 'Big Bro', 'Broton Beam', 'Chief Brologist']);
  assert.strictEqual(t[0].points, 0);
  assert.strictEqual(t[1].points, 16500);     // 16600 rounded to nearest 500
  assert.strictEqual(t[4].points, 265500);    // 16 x 16600 = 265600 -> 265500
});

test('levelFor picks the highest threshold reached', () => {
  assert.strictEqual(C.levelFor(0, 1000).level, 1);
  assert.strictEqual(C.levelFor(1000, 1000).level, 2);
  assert.strictEqual(C.levelFor(8000, 1000).level, 4);
});

test('level ratchets so a plan change cannot demote a client', () => {
  // Client earned level 4, then the plan grew and thresholds rose.
  const r = C.levelFor(8000, 2000, 4);
  assert.strictEqual(r.level, 4);
  assert.strictEqual(r.rank, 'Broton Beam');
});

test('linkFromText finds a long link, a short link, or a bare code in a pasted message', () => {
  const code = C.encodePayload('setup', { items: [], goals: [], profile: { name: 'Vince' } });
  const long = 'Here is your plan: https://app.thebrofessor.coach/#import=' + encodeURIComponent(code) + ' see you Monday';
  assert.deepStrictEqual(C.linkFromText(long), { code });
  assert.deepStrictEqual(C.linkFromText('Open this on your phone: https://thebrofessor.coach/p/BMVince On iPhone, add it first.'), { slug: 'bmvince' });
  assert.deepStrictEqual(C.linkFromText('thebrofessor.coach/p/x7k2'), { slug: 'x7k2' });
  assert.deepStrictEqual(C.linkFromText(code), { code });
  assert.deepStrictEqual(C.linkFromText('  ' + code + '\n'), { code });
  assert.deepStrictEqual(C.linkFromText('Before I build your plan: https://app.thebrofessor.coach/#intake=bmi_' + 'a'.repeat(36)), { intake: 'bmi_' + 'a'.repeat(36) }, 'an intake link pastes too');
  assert.strictEqual(C.linkFromText('#intake=not-a-token'), null);
  assert.strictEqual(C.linkFromText('yo whats up'), null);
  assert.strictEqual(C.linkFromText(''), null);
  assert.strictEqual(C.linkFromText(null), null);
  // A long link beats a short one in the same message: no server call needed.
  assert.deepStrictEqual(C.linkFromText('https://thebrofessor.coach/p/abc or https://app.thebrofessor.coach/#import=' + code), { code });
});

test('statusPayload says where the app is running, and validateStatus keeps it a yes, a no, or nothing', () => {
  const items = [{ id: 'z2', name: 'Zone 2', kind: 'habit', freq: 'daily', core: true, addedAt: '2026-09-01' }];
  const state = { items: C.normalizeItems(items), log: {}, perfectWeek: 7, earnedLevel: 1 };
  assert.strictEqual(C.statusPayload(state, { today: '2026-09-21', standalone: true }).standalone, true);
  assert.strictEqual(C.statusPayload(state, { today: '2026-09-21', standalone: false }).standalone, false);
  assert.strictEqual(C.statusPayload(state, { today: '2026-09-21' }).standalone, null, 'an older phone says nothing');
  const ok = raw => C.validateStatus(Object.assign(C.statusPayload(state, { today: '2026-09-21' }), raw));
  assert.strictEqual(ok({ standalone: true }).status.standalone, true);
  assert.strictEqual(ok({ standalone: false }).status.standalone, false);
  assert.strictEqual(ok({ standalone: undefined }).status.standalone, null);
  // Anything else is not a yes and not a no: it is nothing.
  assert.strictEqual(ok({ standalone: 'yes' }).status.standalone, null);
  assert.strictEqual(ok({ standalone: 1 }).status.standalone, null);
});

test('the status says when it comes from the native iPhone app, and nothing else counts as that', () => {
  const items = [{ id: 'z2', name: 'Zone 2', kind: 'habit', freq: 'daily', core: true, addedAt: '2026-09-01' }];
  const state = { items: C.normalizeItems(items), log: {}, perfectWeek: 7, earnedLevel: 1 };
  assert.strictEqual(C.statusPayload(state, { today: '2026-09-21', standalone: true, native: true }).native, true);
  assert.strictEqual(C.statusPayload(state, { today: '2026-09-21', standalone: true }).native, null, 'the web app says nothing');
  const ok = raw => C.validateStatus(Object.assign(C.statusPayload(state, { today: '2026-09-21' }), raw));
  assert.strictEqual(ok({ native: true }).status.native, true);
  assert.strictEqual(ok({ native: 'yes' }).status.native, null);
  assert.strictEqual(ok({ native: false }).status.native, null);
});

test('iosSafari is Safari on an iPhone, and nothing else that calls itself one', () => {
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
  assert.strictEqual(C.iosSafari(SAFARI, true), true);
  // Chrome, Firefox, Edge, Opera and Google's own app on iOS cannot install anything.
  assert.strictEqual(C.iosSafari(SAFARI.replace('Safari/604.1', 'CriOS/140.0 Mobile/15E148 Safari/604.1'), true), false);
  assert.strictEqual(C.iosSafari(SAFARI.replace('Safari/604.1', 'FxiOS/140.0 Mobile/15E148 Safari/604.1'), true), false);
  assert.strictEqual(C.iosSafari(SAFARI.replace('Safari/604.1', 'EdgiOS/140.0 Mobile/15E148 Safari/604.1'), true), false);
  assert.strictEqual(C.iosSafari(SAFARI + ' GSA/350.0', true), false);
  // A link opened inside another app: no Add to Home Screen exists there.
  assert.strictEqual(C.iosSafari(SAFARI + ' [FBAN/FBIOS;FBAV/500.0]', true), false);
  assert.strictEqual(C.iosSafari(SAFARI + ' Instagram 350.0', true), false);
  // A web view with no standalone flag at all is not Safari either.
  assert.strictEqual(C.iosSafari(SAFARI, false), false);
  // Everything that is not an iPhone.
  assert.strictEqual(C.iosSafari('Mozilla/5.0 (Macintosh; Intel Mac OS X) Version/26.0 Safari/605.1.15', true), false);
  assert.strictEqual(C.iosSafari('Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile Safari/537.36', true), false);
  assert.strictEqual(C.iosSafari('', true), false);
  assert.strictEqual(C.iosSafari(), false);
});

test('hasAppHistory counts anything a client has done in this browser', () => {
  assert.strictEqual(C.hasAppHistory(null), false);
  assert.strictEqual(C.hasAppHistory({}), false);
  assert.strictEqual(C.hasAppHistory({ log: {}, weightLog: {}, coachLog: [], goalsAgreedAt: null }), false);
  assert.strictEqual(C.hasAppHistory({ log: { 'z2|2026-09-21': true } }), true);
  assert.strictEqual(C.hasAppHistory({ weightLog: { '2026-09-21': 212 } }), true);
  assert.strictEqual(C.hasAppHistory({ goalsAgreedAt: '2026-09-21T15:00:00Z' }), true);
  assert.strictEqual(C.hasAppHistory({ coachLog: [{ role: 'user', content: 'hi' }] }), true);
});

test('needsInstallFirst sends a fresh iPhone to the home screen before the welcome, and strands nobody', () => {
  const base = { ios: true, standalone: false, hasPlan: true, welcomeDone: false, hasHistory: false };
  assert.strictEqual(C.needsInstallFirst(base), true);
  // Already in the home-screen app, or not an iPhone at all: nothing changes.
  assert.strictEqual(C.needsInstallFirst({ ...base, standalone: true }), false);
  assert.strictEqual(C.needsInstallFirst({ ...base, ios: false }), false);
  // No plan yet: the paste box belongs there, not this screen.
  assert.strictEqual(C.needsInstallFirst({ ...base, hasPlan: false }), false);
  // The welcome is answered, or the client has ticked things in this browser:
  // sending them away would cost them the history that lives here.
  assert.strictEqual(C.needsInstallFirst({ ...base, welcomeDone: true }), false);
  assert.strictEqual(C.needsInstallFirst({ ...base, hasHistory: true }), false);
  // A client who chose to keep going in Safari is never asked again.
  assert.strictEqual(C.needsInstallFirst({ ...base, skipped: true }), false);
  assert.strictEqual(C.needsInstallFirst({}), false);
  assert.strictEqual(C.needsInstallFirst(), false);
});

test('each first task is worth one perfect day of the plan it lands on, and counts toward rank', () => {
  // Chris's block 1: a 23,800 perfect week, so 3,400 a badge.
  assert.strictEqual(C.startPoints({ reminders: '2026-09-24T10:00:00Z', intake: '2026-09-24T09:00:00Z' }, 23800), 6800);
  assert.strictEqual(C.startPoints({ intake: '2026-09-24T09:00:00Z' }, 23800), 3400);
  assert.strictEqual(C.startPoints({ intake: '2026-09-24T09:00:00Z' }, 7000), 1000, 'the same share on a small plan');
  assert.strictEqual(C.startPoints({}, 2380), 0);
  assert.strictEqual(C.startPoints(null, 2380), 0);
  assert.strictEqual(C.startPoints({ intake: true, reminders: 5 }, 2380), 0, 'only a real date counts');
  assert.strictEqual(C.startPoints({ intake: 'x' }, 0), 0, 'no plan, no points');
  // Through progress: day one starts above zero, and the ladder is unchanged.
  const items = [{ id: 'a', name: 'Walk', kind: 'habit', freq: 'daily', days: [], core: true, addedAt: '2026-09-24' }].map(C.normalizeItem);
  const pw = C.perfectWeek(items);
  const plain = C.progress(items, {}, { today: '2026-09-24', perfectWeek: pw });
  const started = C.progress(items, {}, { today: '2026-09-24', perfectWeek: pw, starts: { reminders: 'x', intake: 'y', install: 'z' } });
  assert.strictEqual(plain.points, 0);
  assert.strictEqual(started.points, 2 * Math.round(pw / 7 / 100) * 100);
  assert.strictEqual(C.progress([], {}, { today: '2026-09-24', starts: { intake: 'y' } }).points, 0, 'a waiting phone shows no points');
  assert.deepStrictEqual(C.STARTS, ['intake', 'reminders', 'coach']);
  // 2.23.0: the home-screen badge is gone; an old date for it earns nothing.
  assert.strictEqual(C.startPoints({ install: '2026-09-24T10:00:00Z' }, 2380), 0);
  assert.strictEqual(C.startPoints({ intake: 'a', reminders: 'b', coach: 'c' }, 23800), 10200);
  assert.ok(!C.STARTS_WORDING.install && !/home screen/i.test(C.STARTS_WORDING.shout));
  C.STARTS.forEach(k => assert.ok(C.STARTS_WORDING[k].title && C.STARTS_WORDING[k].text));
});

test('badges held before a plan count only for the same client, within the life of an intake link', () => {
  const held = { clientId: 'dana', reminders: '2026-09-24T09:00:00Z', intake: '2026-09-24T09:15:00Z' };
  assert.strictEqual(C.heldStartsFit(held, 'dana', '2026-09-24'), true);
  assert.strictEqual(C.heldStartsFit(held, 'vince', '2026-09-24'), false, 'someone else on the phone');
  assert.strictEqual(C.heldStartsFit(held, '', '2026-09-24'), false, 'a plan link with no client id');
  assert.strictEqual(C.heldStartsFit({ ...held, clientId: '' }, 'dana', '2026-09-24'), false, 'held with no client id');
  assert.strictEqual(C.heldStartsFit({ clientId: 'dana' }, 'dana', '2026-09-24'), false, 'nothing earned');
  assert.strictEqual(C.heldStartsFit(held, 'dana', '2026-12-23'), true, 'day 90');
  assert.strictEqual(C.heldStartsFit(held, 'dana', '2026-12-24'), false, 'day 91');
  assert.strictEqual(C.heldStartsFit(null, 'dana'), false);
});

test('the welcome on file is finished only when all four answers stand for today\'s wording', () => {
  const W = C.WELCOME.version;
  const full = {
    consent: { 1: { answer: 'yes', version: C.CONSENTS[1].version }, 2: { answer: 'no', version: C.CONSENTS[2].version } },
    sharing: { on: false, version: W }, nudges: { on: true, version: W }
  };
  assert.strictEqual(C.welcomeOnFile(full), true, 'a no to learning or sharing is still an answer');
  assert.strictEqual(C.welcomeOnFile({ ...full, sharing: null }), false, 'never answered sharing here');
  assert.strictEqual(C.welcomeOnFile({ ...full, nudges: { on: true, version: 'w2-2026-09-22' } }), false, 'an older welcome');
  assert.strictEqual(C.welcomeOnFile({ ...full, consent: { ...full.consent, 1: null } }), false);
  assert.strictEqual(C.welcomeOnFile({ ...full, consent: { ...full.consent, 2: { answer: 'yes', version: 'c2-old' } } }), false, 'old consent wording');
  assert.strictEqual(C.welcomeOnFile({ ...full, sharing: { on: 'yes', version: W } }), false, 'the answer must be a real one');
  assert.strictEqual(C.welcomeOnFile(null), false);
  assert.strictEqual(C.welcomeOnFile({}), false);
});

test('a held welcome stands only for the person who answered it', () => {
  const today = '2026-09-23';
  const held = { stamp: C.welcomeStamp(), at: '2026-09-23T17:00:00Z', intakeToken: 'bmi_a', clientId: 'dana' };
  // Their own intake link, and later their own plan.
  assert.strictEqual(C.heldWelcomeFits(held, { intakeToken: 'bmi_a', today }), true);
  assert.strictEqual(C.heldWelcomeFits(held, { clientId: 'dana', today }), true);
  // Someone else's link or plan on the same phone is asked again.
  assert.strictEqual(C.heldWelcomeFits(held, { intakeToken: 'bmi_b', today }), false);
  assert.strictEqual(C.heldWelcomeFits(held, { clientId: 'vince', today }), false);
  // A plan from an older dashboard carries no client id: ask.
  assert.strictEqual(C.heldWelcomeFits(held, { today }), false);
  assert.strictEqual(C.heldWelcomeFits({ ...held, clientId: '' }, { clientId: '', today }), false);
  // New wording in force, or held too long: ask.
  assert.strictEqual(C.heldWelcomeFits({ ...held, stamp: 'w1|c1|c2' }, { clientId: 'dana', today }), false);
  assert.strictEqual(C.heldWelcomeFits(held, { clientId: 'dana', today: '2026-12-22' }), true, 'day 90 still stands');
  assert.strictEqual(C.heldWelcomeFits(held, { clientId: 'dana', today: '2026-12-23' }), false, 'day 91 asks again');
  assert.strictEqual(C.heldWelcomeFits({ ...held, at: 'nonsense' }, { clientId: 'dana', today }), false);
  assert.strictEqual(C.heldWelcomeFits(null, { clientId: 'dana', today }), false);
  // The stamp moves with any of the three wordings.
  assert.ok(C.welcomeStamp().includes(C.WELCOME.version) && C.welcomeStamp().includes(C.CONSENTS[2].version));
});

test('needsInstallFirst sends a fresh iPhone with an intake link home first, under the same exits', () => {
  const base = { ios: true, standalone: false, intakeLink: true, welcomeDone: false, hasHistory: false };
  assert.strictEqual(C.needsInstallFirst(base), true);
  assert.strictEqual(C.needsInstallFirst({ ...base, standalone: true }), false);
  assert.strictEqual(C.needsInstallFirst({ ...base, ios: false }), false);
  // Started the form in this browser already, or chose to stay in Safari.
  assert.strictEqual(C.needsInstallFirst({ ...base, hasHistory: true }), false);
  assert.strictEqual(C.needsInstallFirst({ ...base, skipped: true }), false);
  assert.strictEqual(C.needsInstallFirst({ ...base, intakeLink: false }), false);
});

// ── the app page ───────────────────────────────────────────────────────────

test('every inline script in index.html parses', () => {
  // One stray apostrophe in a single-quoted string stops the whole app from
  // starting, and nothing else in this suite loads the page.
  const html = require('fs').readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length >= 2, 'expected the theme script and the app script');
  scripts.forEach((code, i) => {
    assert.doesNotThrow(() => new Function(code), 'inline script ' + i + ' does not parse');
  });
});

// ── adults only ────────────────────────────────────────────────────────────

test('ageOn counts whole years and handles a birthday not yet reached', () => {
  assert.strictEqual(C.ageOn('2008-09-21', '2026-09-21'), 18);   // 18 today
  assert.strictEqual(C.ageOn('2008-09-22', '2026-09-21'), 17);   // 18 tomorrow
  assert.strictEqual(C.ageOn('1976-10-05', '2026-09-21'), 49);
  assert.strictEqual(C.ageOn('not a date', '2026-09-21'), null);
  assert.strictEqual(C.ageOn('', '2026-09-21'), null);
});

test('isUnderAge turns away under-18s by stated age or birthday', () => {
  const today = '2026-09-21';
  assert.strictEqual(C.MIN_AGE, 18);
  assert.strictEqual(C.isUnderAge({ age: 17 }, today), true);
  assert.strictEqual(C.isUnderAge({ age: '17' }, today), true);
  assert.strictEqual(C.isUnderAge({ age: 18 }, today), false);
  assert.strictEqual(C.isUnderAge({ age: 30, birthday: '2010-01-01' }, today), true);   // birthday wins when younger
  assert.strictEqual(C.isUnderAge({ birthday: '2008-09-21' }, today), false);
  assert.strictEqual(C.isUnderAge({}, today), false);           // blank is not a block
  assert.strictEqual(C.isUnderAge({ age: '' }, today), false);
});

test('ageUnknown: a blank or unreadable date of birth, with no stated age, is unknown', () => {
  const today = '2026-09-24';
  assert.strictEqual(C.ageUnknown({}, today), true);
  assert.strictEqual(C.ageUnknown({ birthday: '' }, today), true);
  assert.strictEqual(C.ageUnknown({ birthday: 'June' }, today), true);
  assert.strictEqual(C.ageUnknown({ birthday: '2030-01-01' }, today), true);   // in the future
  assert.strictEqual(C.ageUnknown({ age: '' }, today), true);
  assert.strictEqual(C.ageUnknown({ birthday: '1976-10-05' }, today), false);
  assert.strictEqual(C.ageUnknown({ age: '40' }, today), false);               // version 1's stated age
  assert.strictEqual(C.ageUnknown(null, today), true);
});

test('from Chris\'s phone run (2026-09-24): Weekdays, computer, days off, alcohol named, Tools grouped', () => {
  const work = C.INTAKE_SECTIONS.find(s => s.pass === 'work');
  const days = work.fields.find(f => f.key === 'workDays');
  assert.deepStrictEqual(days.shortcuts.Weekdays, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
  assert.ok(days.shortcuts.Weekdays.every(d => days.options.includes(d)), 'a shortcut only taps real options');
  assert.ok(work.fields.find(f => f.key === 'workEvening').options.includes('computer'));
  assert.ok(C.INTAKE_SECTIONS.some(s => s.title === 'Your days off') && !C.INTAKE_SECTIONS.some(s => s.title === 'Your day off'));
  const most = C.INTAKE_SECTIONS.find(s => s.pass === 'most');
  assert.match(most.fields.find(f => f.key === 'alcoholNights').label, /alcohol/);
  assert.match(most.fields.find(f => f.key === 'alcoholMost').label, /Alcoholic/);
  const tools = C.INTAKE_SECTIONS.find(s => s.title === 'Tools').fields.find(f => f.key === 'tools');
  assert.deepStrictEqual(tools.groups.map(g => g.label), ['Tracking', 'Cardio', 'Watches and trackers', 'Bands and recovery', 'Training']);
  const flat = tools.groups.reduce((all, g) => all.concat(g.options), []);
  assert.deepStrictEqual(tools.options, flat, 'every grouped chip is an option, in order');
  assert.strictEqual(new Set(flat).size, flat.length, 'no chip in two groups');
  // The routine's change labels say days off too.
  assert.deepStrictEqual(C.routineChanges({ offBed: '10pm' }, { offBed: '11pm' }).map(c => c.label), ['Your days off: Bed']);
});

test('Goals as taps: the lean question only when gaining, How did it go only after a real diet, the test after a yes', () => {
  const goals = C.INTAKE_SECTIONS[1];
  const shown = a => C.visibleFields(goals, a).map(f => f.key);
  assert.ok(!shown({}).includes('bulkStyle'));
  assert.ok(!shown({ weight: '190', goalWeight: '180' }).includes('bulkStyle'), 'not when losing');
  assert.ok(!shown({ weight: 'x', goalWeight: '205' }).includes('bulkStyle'), 'not on an unreadable weight');
  assert.ok(shown({ weight: '190', goalWeight: '205' }).includes('bulkStyle'));
  assert.ok(!shown({}).includes('cutPace'));
  assert.ok(!shown({ goals: 'build muscle' }).includes('cutPace'));
  assert.ok(shown({ goals: 'lose weight' }).includes('cutPace') && shown({ goals: 'build muscle\nlose fat' }).includes('cutPace'), 'either loss goal asks the pace');
  assert.ok(!shown({ dietsTried: 'none' }).includes('dietsResult'), 'none is not a diet');
  assert.ok(shown({ dietsTried: 'fasting' }).includes('dietsResult'));
  assert.ok(!shown({}).includes('testKind') && !shown({ testYes: 'no' }).includes('testOn'));
  assert.ok(shown({ testYes: 'yes' }).includes('testKind') && shown({ testYes: 'yes' }).includes('testOn'));
  assert.deepStrictEqual(C.picksOf('build muscle\n look younger \n'), ['build muscle', 'look younger']);
  assert.deepStrictEqual(C.picksOf(''), []);
  // Picks read as goals, one each, and print on one line for the coach.
  assert.deepStrictEqual(C.goalsFromIntake({ goals: 'build muscle\nlook younger' }).map(g => g.text), ['build muscle', 'look younger']);
  assert.match(C.formatIntakeForCoach('V', { goals: 'build muscle\nlook younger' }), /Your goals: build muscle, look younger/);
  // An old typed answer to a question that went still prints.
  assert.match(C.formatIntakeForCoach('V', { habitKeep: 'the morning walk' }), /GOALS\nWhat do you like most about your day\?: the morning walk/);
});

test('songs: a "Song:" line is found, and searched in the client\'s own service', () => {
  assert.strictEqual(C.songOf('Song: Lil Wayne - A Milli'), 'Lil Wayne - A Milli');
  assert.strictEqual(C.songOf('  - song: Snoop Dogg - Still D.R.E.  '), 'Snoop Dogg - Still D.R.E.');
  assert.strictEqual(C.songOf('3. Song: E-40 - Dusted ’N’ Disgusted'), 'E-40 - Dusted ’N’ Disgusted');
  assert.strictEqual(C.songOf('The song for today is great'), null);
  assert.strictEqual(C.songOf('Zone 2 - 20 min'), null);
  assert.strictEqual(C.songOf('Song:   '), null);
  assert.strictEqual(C.songOf(null), null);
  assert.strictEqual(C.songSearchUrl('Spotify', 'Lil Wayne - A Milli'), 'https://open.spotify.com/search/Lil%20Wayne%20A%20Milli');
  assert.strictEqual(C.songSearchUrl('Apple Music', 'Lil Wayne - A Milli'), 'https://music.apple.com/us/search?term=Lil%20Wayne%20A%20Milli');
  assert.strictEqual(C.songSearchUrl('Amazon Music', 'X - Y'), 'https://music.amazon.com/search/X%20Y');
  for (const other of ['YouTube Music', 'something else', 'I raw dog training', '', undefined]) {
    assert.strictEqual(C.songSearchUrl(other, 'X - Y'), 'https://music.youtube.com/search?q=X%20Y', String(other));
  }
  assert.strictEqual(C.songSearchUrl('Spotify', 'AC/DC - T.N.T. & more?'), 'https://open.spotify.com/search/AC%2FDC%20T.N.T.%20%26%20more%3F', 'escaped');
  // Every service the intake offers has a search, or falls back to one.
  const music = C.INTAKE_SECTIONS.find(s => s.title === 'Music').fields.find(f => f.key === 'musicService');
  for (const s of music.options) assert.match(C.songSearchUrl(s, 'x'), /^https:\/\//);
  // Apple Music: the song's own page, from Apple's public search (Chris, 2026-09-24).
  assert.strictEqual(C.appleSongLookupUrl('Lil Wayne - A Milli'), 'https://itunes.apple.com/search?entity=song&limit=1&country=us&term=Lil%20Wayne%20A%20Milli');
  const page = 'https://music.apple.com/us/album/a-milli/1440738372?i=1440738491&uo=4';
  assert.strictEqual(C.appleSongLink({ resultCount: 1, results: [{ trackViewUrl: page }] }), page);
  assert.strictEqual(C.appleSongLink({ resultCount: 0, results: [] }), '', 'no match keeps the search');
  assert.strictEqual(C.appleSongLink({ results: [{ trackViewUrl: 'https://evil.example/x' }] }), '', 'only an Apple Music address');
  assert.strictEqual(C.appleSongLink({ results: [{ trackViewUrl: 'https://music.apple.com/x" onclick="y' }] }), '');
  assert.strictEqual(C.appleSongLink(null), '');
});

test('a re-sent form starts with the earlier answers that fit today\'s form (Chris, 2026-09-24)', () => {
  // Chris's two intakes, merged newest winning: the typed first one under the tapped second one.
  const merged = C.mergeIntakeAnswers([
    { answers: { birthday: '1976-11-03', sex: 'male', height: '74', maxHr: '202', maxHrHow: 'a hard all-out effort', bodyFat: 'don’t know',
      goals: 'lose fat\nbuild muscle', workWake: '5am', workMealCount: '5', workMeal1: '7am', rxMetOften: 'twice a day', musicFavs: 'Snoop, E-40', firstName: 'Chris', lastName: 'Linkhorn' } },
    { answers: { job: 'Desk job on cpu', steps: '15,000', workWake: '5am laundry', goals: 'Gain 15lbs by March', injuries: 'Knees are sore', waist: '35', caffeine: '600mg' } }
  ]);
  const fit = C.answersThatFit(merged);
  for (const k of ['birthday', 'sex', 'height', 'maxHr', 'maxHrHow', 'bodyFat', 'goals', 'workWake', 'workMealCount', 'workMeal1', 'rxMetOften', 'musicFavs', 'waist']) {
    assert.ok(k in fit, k + ' fits');
  }
  for (const k of ['job', 'steps', 'injuries', 'caffeine', 'firstName', 'lastName']) {
    assert.ok(!(k in fit), k + ' does not: typed, a gone question, or the name');
  }
  assert.ok(!('workWake' in C.answersThatFit({ workWake: '5am laundry' })), 'a typed time is not a wheel time');
  assert.ok(!('goals' in C.answersThatFit({ goals: 'build muscle\nget huge' })), 'one chip that is not an option keeps the whole answer out');
  assert.deepStrictEqual(C.answersThatFit({}), {});
  assert.deepStrictEqual(C.answersThatFit(null), {});
});

test('the date of birth is required on the form, and missingRequired finds it blank', () => {
  const personal = C.INTAKE_SECTIONS[0];
  const dob = personal.fields.find(f => f.key === 'birthday');
  assert.strictEqual(dob.required, true);
  assert.ok(dob.need && dob.need.length > 0, 'a required field says what is needed');
  assert.deepStrictEqual(C.missingRequired(personal.fields, {}), ['birthday']);
  assert.deepStrictEqual(C.missingRequired(personal.fields, { birthday: '   ' }), ['birthday']);
  assert.deepStrictEqual(C.missingRequired(personal.fields, { birthday: '1976-10-05' }), []);
  assert.deepStrictEqual(C.missingRequired(null, {}), []);
  // Nothing on the routine re-ask is required: it never shows Personal Info.
  C.routineSections().forEach(s => assert.deepStrictEqual(C.missingRequired(s.fields, {}), []));
});

// ── the intake and the routine baseline ────────────────────────────────────

test('the intake asks the routine for a work day and a day off, keyed by pass, with no duplicate keys', () => {
  assert.strictEqual(C.INTAKE_VERSION, 4, 'finding the time (2026-09-25), after the form as taps');
  const routine = C.routineSections();
  assert.deepStrictEqual(routine.map(s => s.pass), ['work', 'off', 'most']);
  assert.deepStrictEqual(routine.map(s => s.title), ['Your work day', 'Your days off', 'Most days']);
  assert.deepStrictEqual(C.INTAKE_SECTIONS.map(s => s.title), ['Personal Info', 'Goals', 'Your work day', 'Your days off', 'Most days', 'Training', 'Health', 'Your prescription', 'Tools', 'Music']);
  // Personal Info (Chris, 2026-09-23): date of birth, not age; pounds and inches; two buttons for sex.
  const you = C.INTAKE_SECTIONS[0];
  assert.deepStrictEqual(you.fields.map(f => f.key), ['firstName', 'lastName', 'birthday', 'sex', 'height', 'weight', 'goalWeight', 'goalBy', 'waist', 'bodyFat', 'maxHr', 'maxHrHow', 'household', 'personalMore']);
  // How they got the max heart rate, asked only once there is a number (Chris, 2026-09-24).
  const shownYou = a => C.visibleFields(you, a).map(f => f.key);
  assert.ok(!shownYou({}).includes('maxHrHow'));
  assert.ok(!shownYou({ maxHr: 'don’t know' }).includes('maxHrHow'));
  assert.ok(shownYou({ maxHr: '202' }).includes('maxHrHow'));
  // Every page ends with Anything else (Chris, 2026-09-24).
  for (const s of C.INTAKE_SECTIONS) assert.strictEqual(s.fields[s.fields.length - 1].label, 'Anything else?', s.title + ' ends with Anything else');
  assert.strictEqual(C.profileFromIntake('Vince', { firstName: ' Vince ', lastName: 'Carter' }).name, 'Vince Carter', 'the typed name wins');
  assert.strictEqual(C.profileFromIntake('Vince', { firstName: '', lastName: '' }).name, 'Vince', 'the link\'s name stands when none was typed');
  assert.strictEqual(you.fields[2].type, 'date');
  assert.strictEqual(you.fields[3].type, 'choice');
  assert.match(you.fields.find(f => f.key === 'weight').label, /\(lb\)/);
  // Height on two wheels, stored as inches (Chris, 2026-09-24).
  assert.strictEqual(you.fields.find(f => f.key === 'height').type, 'height');
  assert.strictEqual(C.inchesOf('6', '2'), '74');
  assert.strictEqual(C.inchesOf('5', ''), '60');
  assert.strictEqual(C.inchesOf('', ''), '');
  assert.deepStrictEqual(C.feetInchesOf('74'), { feet: '6', inches: '2' });
  assert.deepStrictEqual(C.feetInchesOf('71.4'), { feet: '5', inches: '11' });
  assert.deepStrictEqual(C.feetInchesOf(''), { feet: '', inches: '' });
  assert.strictEqual(C.heightWords('74'), '6 ft 2 in (74 in)');
  assert.strictEqual(C.heightWords("5'11"), "5'11", 'a typed height is shown as typed');
  assert.match(C.formatIntakeForCoach('V', { height: '74' }), /Height: 6 ft 2 in \(74 in\)/);
  // The name from the link fills the boxes.
  assert.deepStrictEqual(C.nameParts('Mary Ann Smith'), { first: 'Mary', last: 'Ann Smith' });
  assert.deepStrictEqual(C.nameParts(' Vince '), { first: 'Vince', last: '' });
  assert.deepStrictEqual(C.nameParts(''), { first: '', last: '' });
  assert.ok(['bodyFat', 'maxHr'].every(k => you.fields.find(f => f.key === k).dunno), 'an I don\'t know button');
  assert.deepStrictEqual(you.fields.find(f => f.key === 'goalBy').options, ['3 months', '6 months', '1 year', 'no date']);
  assert.ok(C.INTAKE_LEGACY.age, 'an old age answer still prints');
  assert.strictEqual(C.INTAKE_SECTIONS[1].featured, true, 'the goals page is the one that matters');
  assert.ok(C.INTAKE_SECTIONS[1].lead);
  // Chris's additions and edits, 2026-09-23.
  for (const k of ['waist', 'household', 'workCooks', 'alcoholNights', 'alcoholMost', 'caffeineCount', 'caffeineLast', 'teethBrush', 'teethFloss', 'tools', 'sports', 'trainWhere', 'allergies',
                   'ancillariesYes', 'rxMeds', 'rxTestForm', 'rxTestWeek', 'rxTestDose', 'rxTestUnit', 'rxTestOften', 'rxTestSince', 'rxTestSide', 'rxTestSideWhat', 'rxOtherName',
                   'injuryHowLong', 'injuryWhen', 'injurySeen', 'parq', 'pregnant', 'creatineDose', 'sleepHours', 'sleepHow', 'dietsTried', 'dietsResult', 'cutPace', 'testYes', 'testKind', 'testOn', 'goalsMore', 'bulkStyle', 'cleanOnly',
                   'musicType', 'musicFavs', 'currentTraining', 'stress', 'toolsOpen']) {
    assert.ok(C.intakeFields().some(f => f.key === k), k + ' is asked');
  }
  for (const gone of ['ancPrescriber', 'testEvents', 'testDate', 'testScores', 'testVenue', 'habitKeep', 'habitBreak', 'testComing', 'otherGoals', 'calories', 'awayNights', 'teeth', 'alcohol', 'caffeine', 'gym', 'hobbies',
                     'supplementsOpen', 'sleep', 'ancName', 'ancDose', 'ancSchedule', 'ancSince', 'ancSideEffectsYes', 'ancSideEffects']) {
    assert.ok(!C.intakeFields().some(f => f.key === gone), gone + ' is not asked');
    assert.ok(C.INTAKE_LEGACY[gone], gone + ' still prints');
  }
  // The tools: a yes or no, then the detail.
  // (Without the page's Anything else box, which every page ends with.)
  const ks = (sec, a) => C.visibleFields(sec, a).map(f => f.key).filter(k => !/More$/.test(k));
  const tools = C.INTAKE_SECTIONS.find(s => s.title === 'Tools');
  // One set of chips, then willing to buy (Chris, 2026-09-24).
  assert.deepStrictEqual(ks(tools, {}), ['tools', 'toolsOpen']);
  assert.ok(!tools.fields[0].none && !tools.fields[0].options.includes('none of these'), 'no none of these (Chris, 2026-09-24)');
  for (const gone of ['foodAppYes', 'foodApp', 'scale', 'treadmillYes', 'treadmill', 'hrMonitor', 'bandsYes', 'bands', 'bodyToolsYes', 'bodyTools']) {
    assert.ok(!C.intakeFields().some(f => f.key === gone) && C.INTAKE_LEGACY[gone], gone + ' still prints, not asked');
  }
  const rx = C.INTAKE_SECTIONS.find(s => s.title === 'Your prescription');
  // Any number of medications, each with its own questions (Chris, 2026-09-24).
  const test = ['rxTestForm', 'rxTestDose', 'rxTestUnit', 'rxTestOften', 'rxTestTime', 'rxTestSince', 'rxTestSide'];
  assert.deepStrictEqual(ks(rx, {}), ['rxMeds']);
  assert.deepStrictEqual(ks(rx, { rxMeds: 'testosterone' }), ['rxMeds', ...test]);
  assert.deepStrictEqual(ks(rx, { rxMeds: 'testosterone', rxTestSide: 'yes' }), ['rxMeds', ...test, 'rxTestSideWhat']);
  assert.ok(!ks(rx, { rxMeds: 'GLP-1', rxTestSide: 'yes' }).includes('rxTestSideWhat'), 'a side effect shows only under a med that is picked');
  assert.deepStrictEqual(ks(rx, { rxMeds: 'testosterone\nGLP-1' }).filter(k => /Form$/.test(k)), ['rxTestForm', 'rxGlpForm']);
  assert.strictEqual(ks(rx, { rxMeds: 'other' })[1], 'rxOtherName', 'other asks the name first');
  // An injection: the total a week; anything else: each dose (Chris, 2026-09-24).
  // Two keys, so a weekly total is never read as a single dose.
  const inj = ks(rx, { rxMeds: 'testosterone', rxTestForm: 'injection' });
  assert.ok(inj.includes('rxTestWeek') && !inj.includes('rxTestDose'));
  const pill = ks(rx, { rxMeds: 'thyroid', rxThyForm: 'pill' });
  assert.ok(pill.includes('rxThyDose') && !pill.includes('rxThyWeek'));
  assert.ok(!ks(rx, { rxMeds: 'GLP-1', rxTestForm: 'injection' }).includes('rxTestWeek'), 'only under a med that is picked');
  assert.strictEqual(rx.fields.find(f => f.key === 'rxTestWeek').label, 'Testosterone: total a week');
  assert.strictEqual(rx.fields.find(f => f.key === 'rxThyDose').label, 'Thyroid: each dose');
  assert.ok(rx.fields.find(f => f.key === 'rxTestOften').options.includes('every other day'));
  // The client picks the days, where there are days to pick, and the time of
  // day (Chris, 2026-12-01).
  const glp = a => ks(rx, Object.assign({ rxMeds: 'GLP-1', rxGlpForm: 'injection' }, a));
  assert.ok(glp({ rxGlpOften: 'twice a week' }).includes('rxGlpDays') && glp({ rxGlpOften: 'weekly' }).includes('rxGlpDays'));
  assert.ok(!glp({ rxGlpOften: 'daily' }).includes('rxGlpDays') && !glp({}).includes('rxGlpDays'), 'no days to pick for a daily one');
  assert.ok(!ks(rx, { rxMeds: 'testosterone', rxGlpOften: 'weekly' }).includes('rxGlpDays'), 'only under a med that is picked');
  assert.deepStrictEqual(rx.fields.find(f => f.key === 'rxGlpDays').options, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.ok(glp({}).includes('rxGlpTime'));
  // No preference under the time (Chris, 2026-12-12: the page recommends nothing).
  assert.strictEqual(rx.fields.find(f => f.key === 'rxGlpTime').hint, undefined);
  assert.ok(!C.intakeFields().some(f => /prescriber|prescribes|follow-up|appointment/i.test(f.label)), 'no prescriber or next appointment (Chris, 2026-09-24)');
  // Health's follow-ups.
  const health = C.INTAKE_SECTIONS.find(s => s.title === 'Health');
  assert.ok(!ks(health, { injuries: 'none' }).includes('injuryHowLong') && ks(health, { injuries: 'knee\nelbow' }).includes('injuryWhen'));
  assert.ok(!ks(health, { sex: 'male' }).includes('pregnant') && ks(health, { sex: 'female' }).includes('pregnant'));
  assert.ok(!ks(health, {}).includes('creatineDose') && ks(health, { supplements: 'protein powder\ncreatine' }).includes('creatineDose'));
  assert.ok(ks(health, {}).includes('parq'), 'the pre-exercise question is always asked');
  assert.strictEqual(health.fields.find(f => f.key === 'ancillariesYes').hint, undefined, 'no hint (Chris, 2026-09-24)');
  // Music: no music, no music questions; otherwise the clean-versions question is asked.
  const music = C.INTAKE_SECTIONS.find(s => s.title === 'Music');
  assert.deepStrictEqual(ks(music, {}), ['musicService', 'musicType', 'musicFavs', 'cleanOnly']);
  assert.deepStrictEqual(ks(music, { musicService: 'Spotify' }), ['musicService', 'musicType', 'musicFavs', 'cleanOnly']);
  assert.deepStrictEqual(ks(music, { musicService: 'I raw dog training' }), ['musicService']);
  assert.strictEqual(music.fields.find(f => f.key === 'cleanOnly').type, 'yesno');
  for (const s of C.INTAKE_SECTIONS) assert.ok(!s.example, s.title + ': the examples live in the boxes (Chris, 2026-09-23)');
  assert.ok(C.INTAKE_SECTIONS.find(s => s.title === 'Health').fields.some(f => f.key === 'teethBrush'), 'brushing and flossing is asked, on Health');
  assert.match(C.INTAKE_SECTIONS.find(s => s.title === 'Music').hint, /The Brofessor can make music suggestions/);
  assert.match(C.formatIntakeForCoach('V', { testEvents: 'push-ups', testDate: '2026-11-01' }), /GOALS\nTest events: push-ups\nTest date: 2026-11-01/, 'an old test-prep answer prints under Goals');
  // The prescription screen appears only after a yes.
  assert.ok(!C.visibleSections({}).some(s => s.title === 'Your prescription'));
  assert.ok(!C.visibleSections({ ancillariesYes: 'no' }).some(s => s.title === 'Your prescription'));
  assert.ok(C.visibleSections({ ancillariesYes: 'yes' }).some(s => s.title === 'Your prescription'));
  assert.strictEqual(C.visibleSections({ ancillariesYes: 'yes' }).length, C.INTAKE_SECTIONS.length);
  // No notes under the Tools questions (Chris, 2026-09-24); the title line stays.
  const toolsPage = C.INTAKE_SECTIONS.find(s => s.title === 'Tools');
  assert.ok(toolsPage.fields.filter(f => f.type !== 'textarea').every(f => !f.hint));
  assert.strictEqual(toolsPage.hint, 'None are required to start.');
  const keys = C.intakeFields().map(f => f.key);
  assert.strictEqual(new Set(keys).size, keys.length, 'every key is asked once');
  // The same asks for both passes, so the two days compare field for field.
  const asks = pass => routine.find(s => s.pass === pass).fields.filter(f => f.ask).map(f => f.ask);
  const meals = [1, 2, 3, 4, 5, 6].flatMap(n => ['meal' + n, 'meal' + n + 'Where']);
  assert.deepStrictEqual(asks('off'), ['wake', 'morning', 'mealCount', ...meals, 'train', 'train2', 'evening', 'screens', 'bed']);
  assert.deepStrictEqual(asks('work').filter(k => !asks('off').includes(k)), ['commuteEach', 'start', 'end', 'lunch'], 'the day off asks what the work day asks, minus the work blocks');
  assert.ok(keys.includes('workStart') && !keys.includes('offStart') && !keys.includes('workHours'), 'the fixed blocks belong to the work day alone, as wheels');
  for (const gone of ['workLeave', 'workCommute', 'workFirst']) assert.ok(!keys.includes(gone), gone + ': no plan used it (Chris, 2026-09-24)');
  for (const old of ['wakeTime', 'bedTime']) assert.ok(!keys.includes(old), old + ' is never asked again');
  assert.ok(keys.includes('obstacle') && !keys.includes('habitKeep'), 'likes most and least went to INTAKE_LEGACY (Chris, 2026-09-24)');
  // Every field can be drawn by the app: a known type, options for a select.
  for (const f of C.intakeFields()) {
    assert.ok(['number', 'text', 'select', 'textarea', 'yesno', 'choice', 'date', 'multi', 'time', 'height'].includes(f.type), f.key + ' has type ' + f.type);
    if (f.type === 'choice') assert.ok(f.options.length >= 2 && f.options.length <= 8, f.key + ': buttons for two to eight options (more than three wrap as chips), a list beyond');
    if (f.type === 'multi') assert.ok(f.options.length >= 2 && (!f.none || f.options.includes(f.none)), f.key + ': chips need options, and its none among them');
    if (f.type === 'select') assert.ok(!(f.options.length === 2 && f.options.includes('yes')), f.key + ': a yes or no is two buttons, not a drop-down');
    if (f.type === 'select') assert.ok(f.options.length > 1, f.key + ' needs options');
    assert.ok(f.label, f.key + ' needs a label');
  }
  const onScreen = C.INTAKE_SECTIONS.map(s => [s.title, s.hint || ''].concat(s.fields.map(f => f.label + ' ' + (f.hint || ''))).join(' ')).join(' ');
  assert.ok(!/nudge/i.test(onScreen), 'the word nudge is not one a client reads');
});

test('old answers are told apart from new ones, and both still print for the coach', () => {
  const v1 = { age: 40, job: 'desk', activity: 'mostly sitting', wakeTime: '05:30', workHours: '8 to 5', bedTime: '22:30', habitBreak: 'late snacks' };
  const v2 = { age: 40, job: 'desk', workWake: '5:30, coffee', workHours: '7:15, 8 to 5, 30 min', workBed: '10:30, 20 min', offWake: '8, kids' };
  assert.strictEqual(C.intakeVersionOf(v1), 1);
  assert.strictEqual(C.intakeVersionOf(v2), C.INTAKE_VERSION, 'not version 1: read as the current shape');
  assert.strictEqual(C.intakeVersionOf({}), C.INTAKE_VERSION, 'nothing answered is the current version');
  assert.strictEqual(C.intakeVersionOf({ job: 'desk', workHours: '8 to 5' }), C.INTAKE_VERSION, 'the shared keys alone do not make it old');
  const oldText = C.formatIntakeForCoach('Vince', { ...v1, ancillaries: 'semaglutide 0.5 mg Sundays' });
  assert.match(oldText, /HEALTH\nAnything prescribed: semaglutide 0.5 mg Sundays/, 'the old prescription answer prints under Health');
  assert.match(oldText, /^INTAKE: Vince/);
  assert.match(oldText, /YOUR DAY\nWhat do you do all day\?: desk\nHow active is that\?: mostly sitting\nUsual wake time: 05:30\nWork hours: 8 to 5\nUsual bed time: 22:30/);
  assert.ok(!/YOUR WORK DAY|YOUR DAYS OFF/.test(oldText), 'old answers do not print empty new sections');
  const newText = C.formatIntakeForCoach('Vince', v2);
  // Typed answers print under today's labels; the typed work hours under their own.
  assert.match(newText, /YOUR WORK DAY\nYour work is mostly: desk\nWake up: 5:30, coffee\nBed time: 10:30, 20 min\nLeave for work, work start and end, commute: 7:15, 8 to 5, 30 min/);
  assert.match(newText, /YOUR DAYS OFF\nWake up: 8, kids/);
  assert.ok(!/YOUR DAY\n/.test(newText));
  assert.match(C.formatIntakeForCoach('', { workMeals: 'a\nb\n\nc' }), /where: a; b; c/, 'newlines in an answer become one line');
});

test('routineBaseline reads either version into one shape, blank as empty strings', () => {
  const b1 = C.routineBaseline({ job: 'desk', wakeTime: ' 05:30 ', workHours: '8 to 5', bedTime: '22:30' });
  assert.strictEqual(b1.version, 1);
  assert.deepStrictEqual(b1.work, { wake: '05:30', hours: '8 to 5', meals: '', train: '', evening: '', bed: '22:30', morning: '', commute: '', lunch: '', screens: '' });
  assert.strictEqual(b1.off.wake, '');
  assert.strictEqual(b1.empty, false);
  const b2 = C.routineBaseline({ workWake: '6, coffee', wakeTime: '5', offBed: 'midnight', steps: 6000, habitKeep: 'walks' });
  assert.strictEqual(b2.version, C.INTAKE_VERSION);
  assert.strictEqual(b2.work.wake, '6, coffee', 'a new answer wins over an old one');
  assert.strictEqual(b2.off.bed, 'midnight');
  assert.strictEqual(b2.most.steps, '6000', 'numbers come back as strings');
  assert.strictEqual(b2.habitKeep, 'walks');
  assert.strictEqual(C.routineBaseline({ age: 40, habitKeep: 'walks' }).empty, true, 'goals alone are not a routine');
  assert.strictEqual(C.routineBaseline(null).empty, true);
  assert.deepStrictEqual(Object.keys(C.routineBaseline({}).work), ['wake', 'hours', 'meals', 'train', 'evening', 'bed', 'morning', 'commute', 'lunch', 'screens']);
});

test('the work day as taps: times in words, the slots built from the taps, typed answers untouched', () => {
  assert.strictEqual(C.clockWords('05:30'), '5:30am');
  assert.strictEqual(C.clockWords('17:00'), '5pm');
  assert.strictEqual(C.clockWords('12:00'), 'noon');
  assert.strictEqual(C.clockWords('00:00'), 'midnight');
  assert.strictEqual(C.clockWords('00:30'), '12:30am');
  assert.strictEqual(C.clockWords('10:30'), '10:30am');
  assert.strictEqual(C.clockWords('5:30, coffee'), '5:30, coffee', 'typed text is left alone');
  for (const v of ['05:30', '17:00', '12:00', '00:00', '00:30', '23:45']) assert.strictEqual(C.hhmm(C.clockWords(v)), v, v + ' round trips');
  assert.strictEqual(C.hhmm('10:30'), '10:30');
  assert.strictEqual(C.hhmm('after the news'), '');
  // Chris's own work day, as taps.
  const b = C.routineBaseline({
    workDays: 'Mon\nTue\nWed\nThu\nFri', job: 'at a desk', workWake: '5am', workStart: '9am', workEnd: '5pm',
    workMealCount: '5', workMeal1: '7am', workMeal1Where: 'home', workMeal2: '11am', workMeal2Where: 'work',
    workMeal3: '2pm', workMeal3Where: 'work', workMeal4: '5pm', workMeal4Where: 'home', workMeal5: '7pm', workMeal5Where: 'home',
    workMeal6: '9pm', workMeal6Where: 'home',
    workTrain: '4pm', workTrain2: '6pm', workEvening: 'dinner\nTV', workBed: '10pm', offWake: '6am', offBed: 'midnight'
  });
  assert.strictEqual(b.workDays, 'Mon, Tue, Wed, Thu, Fri');
  assert.deepStrictEqual(b.work, { wake: '5am', hours: '9am to 5pm',
    meals: '7am at home, 11am at work, 2pm at work, 5pm at home, 7pm at home', train: '4pm, or 6pm', evening: 'dinner, TV', bed: '10pm', morning: '', commute: '', lunch: '', screens: '' },
    'a sixth meal left over from a higher count is not read');
  assert.strictEqual(b.off.wake, '6am');
  const work0 = C.INTAKE_SECTIONS.find(s => s.pass === 'work');
  const mealsShown = n => C.visibleFields(work0, { workMealCount: n }).filter(f => /^workMeal\d$/.test(f.key)).length;
  assert.deepStrictEqual([mealsShown(''), mealsShown('1'), mealsShown('5'), mealsShown('6')], [0, 1, 5, 6]);
  const off0 = C.INTAKE_SECTIONS.find(s => s.pass === 'off');
  assert.deepStrictEqual(off0.fields.find(f => f.key === 'offMeal1Where').options, ['home', 'out'], 'no work on a day off');
  // The day strip and the streak-at-risk hour read these words.
  assert.strictEqual(C.timeFromText(b.work.wake), 5 * 60);
  assert.strictEqual(C.timeFromText(b.work.bed, { pm: true }), 22 * 60);
  assert.strictEqual(C.timeFromText(b.off.bed, { pm: true }), 0);
  // No set work hours: the fixed blocks are not asked, and nothing is built.
  const work = C.INTAKE_SECTIONS.find(s => s.pass === 'work');
  const keys = a => C.visibleFields(work, a).map(f => f.key);
  assert.ok(keys({}).includes('workStart'));
  assert.ok(!keys({ job: 'no set work hours' }).some(k => ['workStart', 'workEnd'].includes(k)));
  assert.ok(keys({ job: 'no set work hours' }).includes('workMealCount'));
  // Most days as taps.
  const m = C.routineBaseline({ steps: 'over 15,000', water: 'over 150 oz', alcoholNights: 'Fri\nSat', alcoholMost: '10 or more', caffeineCount: '6+', caffeineLast: 'noon' }).most;
  assert.deepStrictEqual(m, { steps: 'over 15,000', water: 'over 150 oz', alcohol: 'Fri, Sat; 10 or more on the biggest night', caffeine: '6+ a day, the last at noon', fixed: '', trade: '' });
  assert.strictEqual(C.routineBaseline({ alcoholNights: 'none', caffeineCount: '0', caffeineLast: 'evening' }).most.caffeine, '0 a day');
  assert.strictEqual(C.routineBaseline({ alcoholNights: 'none' }).most.alcohol, 'none');
  assert.strictEqual(C.routineBaseline({ alcohol: '3 beers Friday' }).most.alcohol, '3 beers Friday', 'a typed answer still reads');
  const most = C.INTAKE_SECTIONS.find(s => s.pass === 'most');
  const mk = a => C.visibleFields(most, a).map(f => f.key);
  assert.ok(!mk({}).includes('alcoholMost') && !mk({ alcoholNights: 'none' }).includes('alcoholMost') && mk({ alcoholNights: 'Sat' }).includes('alcoholMost'));
  assert.ok(!mk({ caffeineCount: '0' }).includes('caffeineLast') && mk({ caffeineCount: '2' }).includes('caffeineLast'));
  // A change in the taps is named by its slot.
  const ch = C.routineChanges({ workBed: '10pm', workDays: 'Mon' }, { workBed: '9:30pm', workDays: 'Mon\nTue' });
  assert.deepStrictEqual(ch.map(c => c.label), ['Your work day: Work days', 'Your work day: Bed']);
});

test('an existing client answering the same day on the wheels is not a change (CTO, 2026-09-24)', () => {
  const typed = { workWake: '5:30, coffee', workHours: '7:15, 8 to 5, 30 min', workMeals: '7 home, 12 desk, 6:30 home',
    workTrain: '5:30 pm, or 6 am', workBed: '10:30, 20 min', offWake: '8', offBed: '11' };
  const tapped = { workWake: '5:30am', workStart: '8am', workEnd: '5pm', workMealCount: '3', workMeal1: '7am', workMeal1Where: 'home',
    workMeal2: 'noon', workMeal2Where: 'work', workMeal3: '6:30pm', workMeal3Where: 'home', workTrain: '5:30pm', workTrain2: '6am',
    workBed: '10:30pm', offWake: '8am', offBed: '11pm' };
  assert.deepStrictEqual(C.routineChanges(typed, tapped), []);
  assert.deepStrictEqual(C.routineChanges(typed, { ...tapped, workBed: '9:30pm' }).map(c => c.key), ['workBed'], 'a real change still shows');
  assert.deepStrictEqual(C.routineChanges(typed, { ...tapped, workEnd: '6pm' }).map(c => c.key), ['workHours']);
  assert.deepStrictEqual(C.routineChanges({ workWake: 'late' }, { workWake: 'early' }).map(c => c.key), ['workWake'], 'no times: the words');
  assert.strictEqual(C.routineBaseline(tapped).work.meals, '7am at home, noon at work, 6:30pm at home');
  assert.strictEqual(C.routineBaseline({ offMealCount: '1', offMeal1: '6pm', offMeal1Where: 'out' }).off.meals, '6pm out');
});

test('old answers the new form moved still print, and hide after their No (CTO, 2026-09-24)', () => {
  // How active is that? stays in Chris's paste beside the typed job.
  assert.match(C.formatIntakeForCoach('V', { job: 'desk', activity: 'mostly sitting' }), /How active is that\?: mostly sitting/);
  // An old follow-up goes with its No, like a new one.
  const no = { foodAppYes: 'no', foodApp: 'MyFitnessPal', ancillariesYes: 'yes', ancSideEffectsYes: 'no', ancSideEffects: 'nausea' };
  const text = C.formatIntakeForCoach('V', no);
  assert.ok(!/MyFitnessPal|nausea/.test(text));
  assert.ok(!('foodApp' in C.visibleAnswers(no)) && !('ancSideEffects' in C.visibleAnswers(no)));
  assert.match(C.formatIntakeForCoach('V', { ...no, foodAppYes: 'yes' }), /Which one\?: MyFitnessPal/);
  // The routine's own boxes and Who cooks reach the baseline.
  const b = C.routineBaseline({ workCooks: 'me', workMore: 'Nights every other week', offMore: 'Church Sunday', mostMore: 'Travel monthly' });
  assert.strictEqual(b.cooks, 'me');
  assert.deepStrictEqual(b.notes, { work: 'Nights every other week', off: 'Church Sunday', most: 'Travel monthly' });
  // Height needs its feet.
  assert.strictEqual(C.inchesOf('', '2'), '');
  assert.strictEqual(C.inchesOf('6', ''), '72');
  // Goals: tapped ones take the By when, the client's own words become goals too.
  const g = C.goalsFromIntake({ goals: 'build muscle\nlook younger', goalBy: '6 months', goalsMore: '15 lb by March\nWalk daily' });
  assert.deepStrictEqual(g.map(x => x.text + ':' + x.term), ['build muscle:long', 'look younger:long', '15 lb by March:long', 'Walk daily:short']);
  assert.strictEqual(C.goalsFromIntake({ goals: 'lose fat', goalBy: '3 months' })[0].term, 'short');
  assert.strictEqual(C.profileFromIntake('V', { whyNow: 'a fresh start\na test coming up' }).why, 'a fresh start, a test coming up');
});

test('routineChanges names what moved between two baselines, routine fields only', () => {
  const before = { workWake: '5:30', offBed: '', steps: '5000', age: 40, shortGoals: 'x' };
  const after = { workWake: '6, coffee', offBed: '11', steps: '5000', age: 41, shortGoals: 'y' };
  const ch = C.routineChanges(before, after);
  assert.deepStrictEqual(ch.map(c => c.key), ['workWake', 'offBed']);
  assert.deepStrictEqual(ch[0], { key: 'workWake', label: 'Your work day: Wake', from: '5:30', to: '6, coffee' });
  assert.deepStrictEqual(C.routineChanges(after, after), []);
  assert.deepStrictEqual(C.routineChanges(null, {}), []);
  assert.strictEqual(C.routineChanges({ workWake: '6' }, { workWake: ' 6 ' }).length, 0, 'whitespace is not a change');
  // An old-shape first answer against a new-shape re-answer with the same
  // times is no change; a moved time still is.
  const v1 = { wakeTime: '5:30', workHours: '8 to 5', bedTime: '10:30', job: 'desk' };
  assert.deepStrictEqual(C.routineChanges(v1, { workWake: '5:30', workHours: '8 to 5', workBed: '10:30', job: 'desk' }), []);
  assert.deepStrictEqual(C.routineChanges(v1, { workWake: '5:30', workHours: '8 to 5', workBed: '9:45', job: 'desk' }).map(c => c.key + ':' + c.from + '>' + c.to), ['workBed:10:30>9:45']);
});

test('timeFromText reads the clock time people actually type', () => {
  const t = (text, opts) => C.timeFromText(text, opts);
  assert.strictEqual(t('5:30, coffee and my phone'), 5 * 60 + 30);
  assert.strictEqual(t('6pm'), 18 * 60);
  assert.strictEqual(t('6 PM'), 18 * 60);
  assert.strictEqual(t('17:30'), 17 * 60 + 30);
  assert.strictEqual(t('10.30pm, 20 minutes'), 22 * 60 + 30);
  assert.strictEqual(t('12 am'), 0);
  assert.strictEqual(t('12 pm'), 12 * 60);
  assert.strictEqual(t('noon at my desk'), 12 * 60);
  assert.strictEqual(t('midnight'), 0);
  assert.strictEqual(t('7:15, 8 to 5, 30 minutes each way'), 7 * 60 + 15, 'the first time on the line');
  // A bare hour: morning by default, evening when the field is an evening one.
  assert.strictEqual(t('6'), 6 * 60);
  assert.strictEqual(t('about 6', { pm: true }), 18 * 60);
  assert.strictEqual(t('10 phone in bed', { pm: true }), 22 * 60);
  assert.strictEqual(t('11:30, 20 minutes', { pm: true }), 23 * 60 + 30);
  assert.strictEqual(t('12', { pm: true }), 0, 'twelve at bed time is midnight');
  assert.strictEqual(t('12'), 12 * 60, 'twelve in the day is noon');
  assert.strictEqual(t('6 am', { pm: true }), 6 * 60, 'am said is am');
  // A bare number that cannot be a clock hour is not one.
  assert.strictEqual(t('about 20 minutes to drop off, lights out 10:30', { pm: true }), 22 * 60 + 30);
  assert.strictEqual(t('17'), null);
  assert.strictEqual(t('30 minutes each way'), null);
  assert.strictEqual(t('2 kids up, then 6'), 2 * 60, 'a small bare number is still read as an hour');
  for (const none of ['', null, 'after work', 'whenever', '25:00', '9:75', '0']) assert.strictEqual(t(none), null, JSON.stringify(none));
});

test('mergeIntakeAnswers layers every submission, newest winning, blanks never overwriting', () => {
  const rows = [
    { answers: { workWake: '6, coffee', workBed: '' } },                       // the re-answer, routine only
    { answers: { workWake: '5:30', workBed: '10:30', habitBreak: 'late snacks', age: '40' } }
  ];
  assert.deepStrictEqual(C.mergeIntakeAnswers(rows), { workWake: '6, coffee', workBed: '10:30', habitBreak: 'late snacks', age: '40' });
  assert.deepStrictEqual(C.mergeIntakeAnswers([]), {});
  assert.deepStrictEqual(C.mergeIntakeAnswers(null), {});
  assert.deepStrictEqual(C.mergeIntakeAnswers([{ answers: null }, { answers: { a: 1 } }]), { a: 1 });
});

test('one goal list: each goal takes the term its own time frame says, and the old two lists still read', () => {
  const g = C.goalsFromIntake({ goals: ['Lose 10 lb before vacation in 3 months', 'Walk every morning', 'Deadlift my body weight by spring',
    'Drop 4 lb in 4 weeks', 'Run a 5k next year', ''].join('\n') });
  assert.deepStrictEqual(g.map(x => x.text + ':' + x.term), [
    'Lose 10 lb before vacation in 3 months:long', 'Walk every morning:short', 'Deadlift my body weight by spring:long',
    'Drop 4 lb in 4 weeks:short', 'Run a 5k next year:long']);
  // The plausible traps: a bare season or month word, a hyphen, a long run of weeks.
  const term = t => C.goalsFromIntake({ goals: t })[0].term;
  assert.strictEqual(term('Fall asleep faster'), 'short');
  assert.strictEqual(term('I may finally run a 5k'), 'short');
  assert.strictEqual(term('Lose 10 lb in a 3-month push'), 'long');
  assert.strictEqual(term('Drop 8 lb in 8 weeks'), 'long');
  assert.strictEqual(term('Be under 190 by May'), 'long');
  assert.strictEqual(term('Bench 225 this summer'), 'long');
  assert.strictEqual(term('Two years from now, a marathon'), 'long');
  const old = C.goalsFromIntake({ shortGoals: 'Drop 6 lb', longGoals: '185 by spring' });
  assert.deepStrictEqual(old.map(x => x.term), ['short', 'long']);
  assert.deepStrictEqual(C.goalsFromIntake({}), []);
  assert.ok(!C.intakeFields().some(f => f.key === 'shortGoals' || f.key === 'longGoals'), 'the two lists are not asked');
  assert.match(C.formatIntakeForCoach('V', { shortGoals: 'Drop 6 lb' }), /GOALS\nNext 4 weeks: Drop 6 lb/, 'an old answer still prints');
  assert.strictEqual(C.INTAKE_SECTIONS[1].hint, 'Choose a goal. You can pick more than one. If you have something else in mind write it below.', 'Chris, 2026-09-24');
  assert.ok(C.INTAKE_SECTIONS[1].noTitle && !C.INTAKE_SECTIONS[1].heading, 'no heading on the Goals page');
  assert.strictEqual(C.INTAKE_SECTIONS[1].lead, 'A goal without a plan is just a wish.');
  assert.strictEqual(C.INTAKE_LEGACY.habitKeep.label, 'What do you like most about your day?', 'an old answer still prints');
  assert.strictEqual(C.INTAKE_LEGACY.habitBreak.label, 'What do you like least about your day?');
});

test('answers hidden by a No never print, never reach the baseline, and drop at send', () => {
  const a = { ancillariesYes: 'no', ancName: 'Semaglutide', ancDose: '0.5 mg', musicService: 'I raw dog training', musicFavs: 'Enter Sandman',
              workWake: '6', habitBreak: 'late snacks', wakeTime: '5:30' };
  const kept = C.visibleAnswers(a);
  assert.deepStrictEqual(Object.keys(kept).sort(), ['ancillariesYes', 'habitBreak', 'musicService', 'wakeTime', 'workWake']);
  const text = C.formatIntakeForCoach('V', a);
  assert.ok(!/Semaglutide|MyFitnessPal|Enter Sandman/.test(text), 'nothing the client hid prints');
  assert.match(text, /Are you on anything prescribed\?: no/);
  const yes = C.formatIntakeForCoach('V', { ...a, ancillariesYes: 'yes' });
  assert.match(yes, /YOUR PRESCRIPTION\nWhat is it\?: Semaglutide/, 'a yes shows it again');
  assert.deepStrictEqual(C.YESNO, ['yes', 'no']);
  // A version-1 bed time prints when the re-answer left the new slot blank, and not when it did not.
  assert.match(C.formatIntakeForCoach('V', { workWake: '6', bedTime: '10' }), /Usual bed time: 10/);
  assert.ok(!/Usual bed time/.test(C.formatIntakeForCoach('V', { workWake: '6', workBed: '10:30', bedTime: '10' })));
  assert.strictEqual(C.routineBaseline({ workWake: '6', bedTime: '10' }).work.bed, '10');
});

test('the word nudge is never on a client screen, anywhere in the app', () => {
  // The code keeps "nudge" as a field name; the client reads "reminder".
  const html = require('fs').readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
  // Every single-quoted string literal; the ones starting with a capital are sentences the client reads.
  const strings = [...html.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(m => m[1]);
  const shown = strings.filter(s => /\bnudges?\b/i.test(s) && /^[A-Z]/.test(s));
  assert.deepStrictEqual(shown, [], 'client-facing text with the word nudge');
});

test('checklistChanged sees an item added, removed or moved, and not a note edit', () => {
  const items = [{ id: 'a', dueBy: '07:00', notes: 'x' }, { id: 'b', dueBy: '' }];
  assert.strictEqual(C.ROUTINE_AGAIN_DAYS, 14);
  assert.strictEqual(C.checklistChanged(items, items.map(i => ({ ...i, notes: 'edited' }))), false);
  assert.strictEqual(C.checklistChanged(items, items.slice().reverse()), false, 'order is not a change');
  assert.strictEqual(C.checklistChanged(items, items.concat([{ id: 'c' }])), true);
  assert.strictEqual(C.checklistChanged(items, items.slice(0, 1)), true);
  assert.strictEqual(C.checklistChanged(items, [{ id: 'a', dueBy: '06:30' }, { id: 'b' }]), true, 'a due-by moved');
  assert.strictEqual(C.checklistChanged([], []), false);
});

// ── display labels ─────────────────────────────────────────────────────────

test('every timing has a client-facing label', () => {
  // A new timing added without a label would fall back to machine wording.
  C.TIMINGS.forEach(t => {
    assert.ok(C.TIMING_LABELS[t], 'no label for timing ' + t);
    assert.strictEqual(C.timingLabel(t), C.TIMING_LABELS[t]);
  });
});

test('itemSummary says how much and when, never the kind', () => {
  const [bench, creatine, mag, plank, walk] = C.normalizeItems([
    { name: 'Bench', kind: 'exercise', detail: { metric: 'sets_reps_weight', target: { sets: 3, reps: 12, weight: 135 } } },
    { name: 'Creatine', kind: 'supplement', detail: { dosage: '5g', timing: 'morning' } },
    { name: 'Magnesium', kind: 'supplement', detail: { timing: 'before-bed' } },
    { name: 'Plank', kind: 'exercise', detail: { metric: 'sets_duration', target: { sets: 3, seconds: 30 } } },
    { name: 'Walk', kind: 'habit' }
  ]);
  assert.strictEqual(C.itemSummary(bench), '3 × 12 at 135 lb');
  assert.strictEqual(C.itemSummary(creatine), '5g, in the morning');
  assert.strictEqual(C.itemSummary(mag), 'Before bed');
  assert.strictEqual(C.itemSummary(plank), '3 × 30 sec');
  assert.strictEqual(C.itemSummary(walk), '');
});

test('the plain target the dashboard reads is unchanged', () => {
  const d = { metric: 'sets_reps_weight', target: { sets: 3, reps: 12, weight: 135 } };
  assert.strictEqual(C.formatTarget(d), '3 x 12 @ 135');
  assert.strictEqual(C.formatTarget({ metric: 'sets_reps_weight', target: { sets: 3, reps: 12 } }), '3 x 12');
});

test('an unknown timing still reads as words', () => {
  assert.strictEqual(C.timingLabel('post-run'), 'Post run');
  assert.strictEqual(C.timingLabel(''), '');
});

// ── codec ──────────────────────────────────────────────────────────────────

test('payload round trips through the base64 fallback', () => {
  const items = C.normalizeItems([{ name: 'Zone 2', core: true }]);
  const code = C.encodePayload('plan', { items: items, goals: [] });
  assert.ok(code.startsWith('BMPLAN:'));      // no LZString in Node
  const out = C.decodePayload(code);
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.kind, 'plan');
  assert.strictEqual(out.data.v, C.PAYLOAD_VERSION);
  assert.strictEqual(out.data.items[0].name, 'Zone 2');
});

test('the wire format survives a full round trip', () => {
  const items = C.normalizeItems([
    { name: 'Zone 2', kind: 'habit', core: true, dueBy: '08:00', group: 'Morning',
      notes: 'Conversation pace.', addedAt: '2026-09-14' },
    { name: 'Bench', kind: 'exercise', freq: 'weekly', days: [0, 3],
      detail: { metric: 'sets_reps_weight', target: { sets: 3, reps: 12, weight: 135 } },
      trainerNotes: 'Two in reserve.', addedAt: '2026-09-14' },
    { name: 'Creatine', kind: 'supplement', detail: { dosage: '5g', timing: 'morning' },
      addedAt: '2026-09-14' }
  ]);
  const out = C.decodePayload(C.encodePayload('plan', { items }));
  assert.strictEqual(out.ok, true);
  assert.deepStrictEqual(out.data.items, items);
});

test('an explicitly non-core habit does not come back gating', () => {
  // `core` defaults true for habits, so the wire format must write false
  // rather than omit it.
  const items = C.normalizeItems([{ name: 'Floss', kind: 'habit', core: false, addedAt: '2026-09-14' }]);
  const out = C.decodePayload(C.encodePayload('plan', { items }));
  assert.strictEqual(out.data.items[0].core, false);
});

test('the wire format is smaller than the expanded shape', () => {
  const items = C.normalizeItems(Array.from({ length: 20 }, (_, i) => ({
    name: 'Item ' + i, kind: 'habit', group: 'Morning',
    notes: 'Conversation pace, hands off the rails.', addedAt: '2026-09-14'
  })));
  const packed = JSON.stringify(items.map(C.packItem)).length;
  const raw = JSON.stringify(items).length;
  assert.ok(packed < raw * 0.8, `expected packed (${packed}) well under raw (${raw})`);
});

test('an already-expanded item still loads, so a hand-written draft works', () => {
  const draft = { name: 'Steps', kind: 'habit', freq: 'daily', core: true, addedAt: '2026-09-14' };
  assert.strictEqual(C.unpackItem(draft), draft);
});

test('shareUrlLength measures the whole link', () => {
  const base = 'https://the-brofessor.github.io/beast-mode/';
  assert.strictEqual(C.shareUrlLength(base, 'ABC'), base.length + 8 + 3);
  assert.ok(C.SHARE_LIMITS.warnUrl < C.SHARE_LIMITS.maxUrl);
});

test('a payload from a newer app is refused with a readable message', () => {
  const code = 'BMPLAN:' + Buffer.from(JSON.stringify({ v: 99 }), 'utf8').toString('base64');
  const out = C.decodePayload(code);
  assert.strictEqual(out.ok, false);
  assert.match(out.error, /newer version/);
});

test('garbage input is refused rather than throwing', () => {
  assert.strictEqual(C.decodePayload('hello').ok, false);
  assert.strictEqual(C.decodePayload('BMPLAN:@@@not-base64@@@').ok, false);
  assert.strictEqual(C.decodePayload('').ok, false);
  assert.strictEqual(C.decodePayload(null).ok, false);
});

test('every payload kind has a prefix and decodes back to its kind', () => {
  Object.keys(C.PREFIXES).forEach(kind => {
    const out = C.decodePayload(C.encodePayload(kind, { x: 1 }));
    assert.strictEqual(out.ok, true);
    assert.strictEqual(out.kind, kind);
  });
});

// ── Brofessor drafts ───────────────────────────────────────────────────────

const GOOD_DRAFT = {
  items: [
    { name: 'Zone 2, 20 min fasted', kind: 'habit', group: 'Morning', core: true, dueBy: '08:00' },
    { name: 'Barbell Bench Press', kind: 'exercise', group: 'Push Day', freq: 'weekly', days: [0, 3],
      detail: { metric: 'sets_reps_weight', target: { sets: 3, reps: 12, weight: 135 } } },
    { name: 'Creatine 5g', kind: 'supplement', group: 'Morning', detail: { dosage: '5g', timing: 'morning' } }
  ],
  goals: [{ text: 'Lose 17 lb before the PFRA', term: 'short' }]
};

test('a clean draft validates and normalizes', () => {
  const r = C.validateDraft(GOOD_DRAFT);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.items.length, 3);
  assert.strictEqual(r.goals.length, 1);
  assert.strictEqual(r.items[0].core, true);
});

test('a draft can be pasted as a JSON string', () => {
  assert.strictEqual(C.validateDraft(JSON.stringify(GOOD_DRAFT)).ok, true);
});

test('broken JSON is refused with a readable message', () => {
  const r = C.validateDraft('{ "items": [ }');
  assert.strictEqual(r.ok, false);
  assert.match(r.errors[0], /valid JSON/);
});

test('an empty or missing items list is refused', () => {
  assert.match(C.validateDraft({ items: [] }).errors[0], /no "items" list/);
  assert.match(C.validateDraft({}).errors[0], /no "items" list/);
});

test('every bad field is named with the item it belongs to', () => {
  const r = C.validateDraft({ items: [
    { name: 'Bad kind', kind: 'stretching' },
    { name: 'Bad freq', freq: 'fortnightly' },
    { name: 'Bad time', dueBy: '25:00' },
    { name: 'Bad day', freq: 'weekly', days: [0, 9] },
    { name: 'Bad metric', kind: 'exercise', detail: { metric: 'vibes' } },
    { name: 'Bad timing', kind: 'supplement', detail: { timing: 'whenever' } },
    { kind: 'habit' }
  ] });
  assert.strictEqual(r.ok, false);
  const joined = r.errors.join(' | ');
  assert.match(joined, /"Bad kind": kind "stretching"/);
  assert.match(joined, /"Bad freq": freq "fortnightly"/);
  assert.match(joined, /"Bad time": dueBy "25:00"/);
  assert.match(joined, /"Bad day": day "9"/);
  assert.match(joined, /"Bad metric": metric "vibes"/);
  assert.match(joined, /"Bad timing": timing "whenever"/);
  assert.match(joined, /Item 7 has no name/);
});

test('re-importing the same draft is a no-op', () => {
  const first = C.mergeDraft([], C.validateDraft(GOOD_DRAFT).items, '2026-09-14');
  const again = C.mergeDraft(first.items, C.validateDraft(GOOD_DRAFT).items, '2026-09-20');
  assert.deepStrictEqual(again.added, []);
  assert.deepStrictEqual(again.removed, []);
  assert.deepStrictEqual(again.changed, []);
  assert.strictEqual(again.kept.length, 3);
  // Ids and addedAt survive, so the client's log and streak survive with them.
  assert.deepStrictEqual(again.items.map(i => i.id), first.items.map(i => i.id));
  assert.ok(again.items.every(i => i.addedAt === '2026-09-14'));
});

test('a draft reports what it adds, changes and removes', () => {
  const first = C.mergeDraft([], C.validateDraft(GOOD_DRAFT).items, '2026-09-14');
  const edited = JSON.parse(JSON.stringify(GOOD_DRAFT));
  edited.items[0].dueBy = '07:30';                 // changed
  edited.items.push({ name: 'Floss', kind: 'habit', core: false });  // added
  edited.items.splice(2, 1);                        // Creatine removed

  const r = C.mergeDraft(first.items, C.validateDraft(edited).items, '2026-09-20');
  assert.deepStrictEqual(r.changed, ['Zone 2, 20 min fasted']);
  assert.deepStrictEqual(r.added, ['Floss']);
  assert.deepStrictEqual(r.removed, ['Creatine 5g']);
  // The new item starts today; the changed one keeps its original date.
  assert.strictEqual(r.items.filter(i => i.name === 'Floss')[0].addedAt, '2026-09-20');
  assert.strictEqual(r.items[0].addedAt, '2026-09-14');
});

test('draft matching ignores case and stray spacing', () => {
  const first = C.mergeDraft([], C.validateDraft(GOOD_DRAFT).items, '2026-09-14');
  const retyped = { items: [{ name: '  zone 2, 20 MIN FASTED ', kind: 'habit', core: true, dueBy: '08:00' }] };
  const r = C.mergeDraft(first.items, C.validateDraft(retyped).items, '2026-09-20');
  assert.deepStrictEqual(r.added, []);
  assert.strictEqual(r.items[0].addedAt, '2026-09-14');
});

// ── escaping ───────────────────────────────────────────────────────────────

test('escapeHtml neutralises a script tag from a pasted draft', () => {
  assert.strictEqual(
    C.escapeHtml('<script>alert("x")</script>'),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
  );
});

// ── daily report ───────────────────────────────────────────────────────────

test('a report carries only that day and computes its own percentages', () => {
  const items = C.normalizeItems([
    { name: 'Zone 2', kind: 'habit', core: true, dueBy: '08:00', addedAt: '2026-09-14' },
    { name: 'Steps', kind: 'habit', core: true, dueBy: '21:00', addedAt: '2026-09-14' },
    { name: 'Floss', kind: 'habit', core: false, dueBy: '22:30', addedAt: '2026-09-14' }
  ]);
  const log = {};
  // Two days of history; only the second should travel.
  items.forEach(it => { log[C.logKey(it.id, '2026-09-15')] = { done: true, completedAt: at('2026-09-15', 7, 0) }; });
  log[C.logKey(items[0].id, '2026-09-16')] = { done: true, completedAt: at('2026-09-16', 7, 0) };   // on time
  log[C.logKey(items[1].id, '2026-09-16')] = { done: true, completedAt: at('2026-09-16', 22, 0) };  // late

  const r = C.buildReport(items, log, '2026-09-16', { name: 'Vince', gratitude: 'Slept 8 hours' });
  assert.strictEqual(Object.keys(r.entries).length, 2);
  assert.strictEqual(r.stats.scheduled, 3);
  assert.strictEqual(r.stats.done, 2);
  assert.strictEqual(r.stats.onTime, 1);
  assert.strictEqual(r.stats.gate, 'closed');      // both core items done same-day
  assert.strictEqual(r.gratitude, 'Slept 8 hours');

  const s = C.reportSummary(r);
  assert.strictEqual(s.completion, 67);
  assert.strictEqual(s.onTime, 50);
});

test('a missed core item shows as a broken day in the report', () => {
  const items = C.normalizeItems([
    { name: 'Zone 2', kind: 'habit', core: true, addedAt: '2026-09-14' },
    { name: 'Steps', kind: 'habit', core: true, addedAt: '2026-09-14' }
  ]);
  const log = { [C.logKey(items[0].id, '2026-09-16')]: { done: true, completedAt: at('2026-09-16', 7, 0) } };
  const r = C.buildReport(items, log, '2026-09-16', {});
  assert.strictEqual(r.stats.gate, 'broken');
  assert.strictEqual(C.reportSummary(r).completion, 50);
});

test('a day with nothing scheduled reports 100 rather than dividing by zero', () => {
  const items = C.normalizeItems([
    { name: 'Leg day', kind: 'exercise', freq: 'weekly', days: [0], addedAt: '2026-09-14' }
  ]);
  const r = C.buildReport(items, {}, '2026-09-16', {});   // a Wednesday
  assert.strictEqual(r.stats.scheduled, 0);
  const s = C.reportSummary(r);
  assert.strictEqual(s.completion, 100);
  assert.strictEqual(s.onTime, 100);
});

test('a report round trips through the payload codec', () => {
  const items = C.normalizeItems([{ name: 'Zone 2', kind: 'habit', core: true, addedAt: '2026-09-14' }]);
  const log = { [C.logKey(items[0].id, '2026-09-16')]: { done: true, completedAt: at('2026-09-16', 7, 0) } };
  const r = C.buildReport(items, log, '2026-09-16', { name: 'Vince', gratitude: 'Coffee' });
  const out = C.decodePayload(C.encodePayload('report', r));
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.kind, 'report');
  assert.strictEqual(out.data.gratitude, 'Coffee');
  assert.strictEqual(out.data.stats.done, 1);
});

test('a code is pulled out of a pasted text message', () => {
  const code = C.encodePayload('report', { date: '2026-09-20', stats: { done: 4 } });
  const sms = 'Vince - 2026-09-20\n4/6 done, 0 day streak\nGrateful for: sleep\n\n' + code;
  assert.strictEqual(C.extractCode(sms), code);
  assert.strictEqual(C.decodePayload(C.extractCode(sms)).ok, true);
  // A bare code passes through untouched, and prose with no code is returned as-is.
  assert.strictEqual(C.extractCode(code), code);
  assert.strictEqual(C.extractCode('  hello  '), 'hello');
});

// ── ancillaries ────────────────────────────────────────────────────────────

test('ancillary is a kind with its own detail and is non-core by default', () => {
  const a = C.normalizeItem({ name: 'Zepbound', kind: 'ancillary', freq: 'weekly', days: [1],
    detail: { dose: '7.5mg', prescriber: 'Dr Reyes', followUp: '2026-11-02', junk: 'x' } });
  assert.strictEqual(a.kind, 'ancillary');
  assert.strictEqual(a.core, false);
  assert.deepStrictEqual(a.detail, { dose: '7.5mg', prescriber: 'Dr Reyes', followUp: '2026-11-02' });
  assert.strictEqual(C.detailLine(a), '7.5mg');
});

test('appending ancillary did not shift the other kinds on the wire', () => {
  // The wire format stores kind as an index, so the first three must not move.
  assert.strictEqual(C.KINDS.indexOf('exercise'), 0);
  assert.strictEqual(C.KINDS.indexOf('supplement'), 1);
  assert.strictEqual(C.KINDS.indexOf('habit'), 2);
  assert.strictEqual(C.KINDS.indexOf('ancillary'), 3);
});

test('an ancillary round trips through the wire format', () => {
  const items = C.normalizeItems([{ name: 'TRT', kind: 'ancillary', freq: 'weekly', days: [4],
    detail: { dose: '100mg', prescriber: 'Dr Reyes', followUp: '2026-12-01' }, addedAt: '2026-09-14' }]);
  const out = C.decodePayload(C.encodePayload('plan', { items }));
  assert.deepStrictEqual(out.data.items, items);
});

test('a draft with a malformed ancillary follow-up is rejected by name', () => {
  const r = C.validateDraft({ items: [
    { name: 'Zepbound', kind: 'ancillary', detail: { dose: '7.5mg', followUp: 'next month' } }
  ] });
  assert.strictEqual(r.ok, false);
  assert.match(r.errors[0], /"Zepbound": followUp "next month"/);
});

test('detailLine covers every kind', () => {
  C.KINDS.forEach(k => {
    assert.strictEqual(typeof C.detailLine(C.normalizeItem({ name: 'x', kind: k })), 'string');
  });
});

// ── reminders ──────────────────────────────────────────────────────────────

const REMINDER_ITEMS = () => C.normalizeItems([
  { name: 'Zone 2', kind: 'habit', core: true, dueBy: '08:00', addedAt: '2026-09-14' },
  { name: 'Weigh in', kind: 'habit', core: true, dueBy: '08:00', addedAt: '2026-09-14' },
  { name: 'Steps', kind: 'habit', core: true, dueBy: '21:00', addedAt: '2026-09-14' },
  { name: 'Bench', kind: 'exercise', freq: 'weekly', days: [0], addedAt: '2026-09-14' }
]);

test('reminder slots are the distinct due-by times, in order', () => {
  assert.deepStrictEqual(C.reminderSlots(REMINDER_ITEMS()), ['08:00', '21:00']);
  assert.deepStrictEqual(C.reminderSlots([]), []);
});

test('a slot lists only what is still outstanding', () => {
  const items = REMINDER_ITEMS();
  const log = {};
  assert.strictEqual(C.dueAtSlot(items, log, '2026-09-16', '08:00').length, 2);
  // Finish one and it drops out; finish both and the slot is silent.
  log[C.logKey(items[0].id, '2026-09-16')] = { done: true, completedAt: at('2026-09-16', 7, 0) };
  assert.strictEqual(C.dueAtSlot(items, log, '2026-09-16', '08:00').length, 1);
  log[C.logKey(items[1].id, '2026-09-16')] = { done: true, completedAt: at('2026-09-16', 7, 5) };
  assert.strictEqual(C.dueAtSlot(items, log, '2026-09-16', '08:00').length, 0);
});

test('a slot ignores items not scheduled that day', () => {
  const items = C.normalizeItems([
    { name: 'Leg day', kind: 'exercise', freq: 'weekly', days: [0], dueBy: '17:00', addedAt: '2026-09-14' }
  ]);
  assert.strictEqual(C.dueAtSlot(items, {}, '2026-09-14', '17:00').length, 1);  // Monday
  assert.strictEqual(C.dueAtSlot(items, {}, '2026-09-16', '17:00').length, 0);  // Wednesday
});

test('a slot ignores an item added after the date', () => {
  const items = C.normalizeItems([
    { name: 'Floss', kind: 'habit', dueBy: '22:30', addedAt: '2026-09-20' }
  ]);
  assert.strictEqual(C.dueAtSlot(items, {}, '2026-09-16', '22:30').length, 0);
  assert.strictEqual(C.dueAtSlot(items, {}, '2026-09-20', '22:30').length, 1);
});

test('reminder text names one item and counts the rest', () => {
  const items = REMINDER_ITEMS();
  assert.strictEqual(C.reminderText(C.dueAtSlot(items, {}, '2026-09-16', '08:00'), '08:00'),
    'Zone 2 and 1 more, due by 8am');
  assert.strictEqual(C.reminderText(C.dueAtSlot(items, {}, '2026-09-16', '21:00'), '21:00'),
    'Steps, due by 9pm');
  assert.strictEqual(C.reminderText([], '08:00'), '');
});

test('quiet hours handle a window that wraps past midnight', () => {
  const q = { from: '22:00', to: '07:00' };
  assert.strictEqual(C.inQuietHours('23:30', q), true);
  assert.strictEqual(C.inQuietHours('02:00', q), true);
  assert.strictEqual(C.inQuietHours('08:00', q), false);
  assert.strictEqual(C.inQuietHours('21:59', q), false);
  // A same-day window still works, and no window means never quiet.
  assert.strictEqual(C.inQuietHours('13:00', { from: '12:00', to: '14:00' }), true);
  assert.strictEqual(C.inQuietHours('13:00', null), false);
});

// ── trainer backup ─────────────────────────────────────────────────────────

const ROSTER = () => ({ clients: [
  { id: 'c1', name: 'Vince', items: C.normalizeItems([{ name: 'Zone 2', kind: 'habit', addedAt: '2026-09-14' }]),
    goals: C.normalizeGoals([{ text: 'Pass the PFRA', term: 'short' }]),
    profile: { name: 'Vince', weight: 202 }, reports: { '2026-09-19': { date: '2026-09-19', stats: { done: 5 } } } },
  { id: 'c2', name: 'Dana', items: [], goals: [], profile: {}, reports: {} }
] });

test('a backup round trips the whole roster', () => {
  const file = JSON.stringify(C.buildBackup(ROSTER(), '2.7.0'));
  const r = C.readBackup(file);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.clients.length, 2);
  assert.strictEqual(r.clients[0].name, 'Vince');
  assert.strictEqual(r.clients[0].items[0].addedAt, '2026-09-14');   // dates survive
  assert.strictEqual(r.clients[0].goals[0].text, 'Pass the PFRA');
  assert.deepStrictEqual(Object.keys(r.clients[0].reports), ['2026-09-19']);
});

test('a restore refuses anything that is not a trainer backup', () => {
  assert.match(C.readBackup('not json').error, /not valid JSON/);
  assert.match(C.readBackup('{}').error, /not a trainer backup/);
  assert.match(C.readBackup(JSON.stringify({ type: C.BACKUP_TYPE, v: 99, clients: [] })).error, /newer version/);
  assert.match(C.readBackup(JSON.stringify({ type: C.BACKUP_TYPE, v: 2 })).error, /no client list/);
  // A client payload is not a trainer backup, however similar it looks.
  assert.strictEqual(C.readBackup(JSON.stringify({ v: 2, items: [] })).ok, false);
});

test('a damaged client in a backup is repaired rather than dropped', () => {
  const r = C.readBackup(JSON.stringify({
    type: C.BACKUP_TYPE, v: 2,
    clients: [{ id: 'bad|id', items: null, goals: ['Lose 10 lb'] }]
  }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.clients[0].id.indexOf('|'), -1);
  assert.strictEqual(r.clients[0].name, 'Unnamed');
  assert.deepStrictEqual(r.clients[0].items, []);
  assert.strictEqual(r.clients[0].goals[0].text, 'Lose 10 lb');
});

test('the diff says what a restore would add, overwrite and leave behind', () => {
  const current = ROSTER().clients;
  const incoming = [
    { id: 'c1', name: 'Vince' },      // already here
    { id: 'c3', name: 'Marcus' }      // new
  ];                                   // c2 Dana is only in the browser
  const d = C.backupDiff(current, incoming);
  assert.deepStrictEqual(d.overlap, ['Vince']);
  assert.deepStrictEqual(d.add, ['Marcus']);
  assert.deepStrictEqual(d.onlyHere, ['Dana']);
});

test('the filename carries the local date', () => {
  assert.strictEqual(C.backupFilename(new Date(2026, 8, 20)), 'beast-mode-backup-2026-09-20.json');
});

test('daysSince measures staleness in local days', () => {
  assert.strictEqual(C.daysSince('2026-09-14T09:00:00Z', '2026-09-20'), 6);
  assert.strictEqual(C.daysSince(null), null);
});

// ── coach consents (learning plan D9, section 4) ───────────────────────────

test('the consent wording is exactly what Chris approved', () => {
  // Chris, 2026-09-22: the welcome screen carries the disclosure and every
  // consent as a two-button question; the chat opens with a reminder.
  const c1 = C.CONSENTS[1], c2 = C.CONSENTS[2], w = C.WELCOME;
  assert.strictEqual(c1.version, 'c1-2026-09-22');
  assert.strictEqual(c1.paragraphs.join(' '), 'The Brofessor is AI, not a person. Chats with him are saved and a human coach can read them. Anything he flags gets reviewed by a real person.');
  assert.strictEqual(c1.yes, 'I’m in');
  assert.strictEqual(c2.version, 'c2-2026-09-22');
  assert.strictEqual(c2.title, 'Help The Brofessor learn?');
  assert.strictEqual(c2.yes, 'Yes, use my chats');
  assert.strictEqual(c2.no, 'No thanks');
  assert.strictEqual(w.version, 'w4-2026-12-08');   // w3: the intro cut, 2026-09-23; w4: the share line says a chat sends the day's snapshot, 2026-12-08
  assert.strictEqual(w.questions.share.text, 'Your streak, points and rank go to your coach every day. A chat also sends your name, goals, checklist, meals and food, weight and water.');
  assert.strictEqual(w.title, 'Welcome to Beast Mode');
  assert.strictEqual(w.tagline, 'Unleash the Beast, one habit at a time');
  assert.strictEqual(w.features.length, 4);
  assert.strictEqual(w.features[2].text, 'Follow your plan and earn points. Keep crushing and a streak grows. Can you earn the right to be the Chief Brologist?!');
  assert.deepStrictEqual([w.questions.share.yes, w.questions.share.no], ['Yes, share it', 'Keep it on my phone']);
  assert.strictEqual(w.questions.nudges.title, 'Do you want to hear from The Brofessor?');
  assert.deepStrictEqual([w.questions.nudges.yes, w.questions.nudges.no], ['Yes, hit me up', 'No thanks']);
  // The word "nudge" is a field name in the code and never on the screen.
  const onScreen = [w.title, w.tagline, w.intro, w.heading, w.button, w.note]
    .concat(w.features.map(f => f.title + ' ' + f.text))
    .concat(Object.keys(w.questions).map(k => [w.questions[k].title, w.questions[k].text, w.questions[k].yes, w.questions[k].no].join(' ')))
    .join(' ');
  assert.ok(!/nudge/i.test(onScreen), 'the word nudge is not one a client reads');
  assert.match(C.COACH_OPENER.learning, /^Welcome to coaching\. I’m The Brofessor, your guide to SHREDZVILLE\./);
  assert.match(C.COACH_OPENER.learning, /You’re letting me learn from them so I can coach you better\. You can change your choices in Profile, any time\./);
  assert.match(C.COACH_OPENER.notLearning, /You’ve kept them out of my training, which is fine by me\. You can change your choices in Profile, any time\./);
  for (const t of [C.COACH_OPENER.learning, C.COACH_OPENER.notLearning]) {
    assert.match(t, /call or text 988/, 'the crisis line lives in the chat');
    assert.match(t, /Now, what are we working on\?$/);
  }
  assert.ok(!/988/.test(JSON.stringify(w)), 'and not on the welcome screen');
});

test('consent versions fit what the coach server will store', () => {
  // brofessor-coach/src/index.js, CONSENT_VERSION.
  [1, 2].forEach(k => assert.match(C.CONSENTS[k].version, /^[A-Za-z0-9._-]{1,40}$/));
  assert.notStrictEqual(C.CONSENTS[1].version, C.CONSENTS[2].version);
});

test('a consent stands only for the current wording', () => {
  const v1 = C.CONSENTS[1].version, v2 = C.CONSENTS[2].version;
  assert.strictEqual(C.consentStands(1, { version: v1, answer: 'yes' }), true);
  assert.strictEqual(C.consentStands(1, null), false);
  assert.strictEqual(C.consentStands(1, undefined), false);
  assert.strictEqual(C.consentStands(1, { version: 'c1-old', answer: 'yes' }), false, 'new wording means asking again');
  assert.strictEqual(C.consentStands(1, { version: v1, answer: 'no' }), false, 'consent 1 has no "no"');
  // Consent 2 is answered either way; "no" is an answer, not a gap.
  assert.strictEqual(C.consentStands(2, { version: v2, answer: 'no' }), true);
  assert.strictEqual(C.consentStands(2, { version: v2, answer: 'yes' }), true);
  assert.strictEqual(C.consentStands(2, { version: v2, answer: 'maybe' }), false);
  assert.strictEqual(C.consentStands(3, { version: v2, answer: 'yes' }), false);
});


// ── the daily status (routine change loop brief, 3a) ──────────────────────

function statusState(over) {
  const items = [item({ id: 'c1', name: 'Zone 2', core: true }), item({ id: 'h1', name: 'Water', kind: 'habit', core: false })];
  const log = {};
  // Two closed days, then yesterday closed, today half done.
  for (const d of ['2026-09-18', '2026-09-19', '2026-09-20']) {
    log[C.logKey('c1', d)] = { done: true, completedAt: at(d, 8, 0) };
    log[C.logKey('h1', d)] = { done: true, completedAt: at(d, 9, 0) };
  }
  log[C.logKey('h1', '2026-09-21')] = { done: true, completedAt: at('2026-09-21', 9, 0) };
  return Object.assign({ items, log, perfectWeek: C.perfectWeek(items), earnedLevel: 1 }, over);
}

test('statusPayload carries the numbers on the client screen and nothing else', () => {
  const st = statusState();
  const p = C.statusPayload(st, { today: '2026-09-21', tz: 'America/Los_Angeles', pushId: 'rem1' });
  // Version 1 without the steps block, so a server from before it reads it
  // as ever; version 2 only when steps travel (goals brief 4l.4).
  assert.strictEqual(p.v, 1);
  assert.strictEqual(p.steps, undefined);
  assert.strictEqual(p.date, '2026-09-21');
  assert.strictEqual(p.tz, 'America/Los_Angeles');
  assert.strictEqual(p.streak, 3, 'closed days before today');
  assert.strictEqual(p.bestStreak, 3);
  assert.strictEqual(p.scheduled, 2);
  assert.strictEqual(p.done, 1);
  assert.strictEqual(p.scheduledCore, 1);
  assert.strictEqual(p.doneCore, 0);
  assert.strictEqual(p.gate, C.GATES.broken, 'today is provisional: core not yet done reads broken');
  assert.strictEqual(p.dayPoints, C.dayResult(st.items, st.log, '2026-09-21').points, 'today\'s own points, beside the running total');
  assert.deepStrictEqual(p.yesterday, { date: '2026-09-20', gate: 'closed', done: 2, scheduled: 2, points: C.dayResult(st.items, st.log, '2026-09-20').points });
  assert.strictEqual(p.startDate, '2026-09-01');
  assert.strictEqual(p.day, 21);
  assert.strictEqual(p.pushId, 'rem1');
  assert.strictEqual(p.sharing, true);
  assert.strictEqual(p.nudges, null, 'unanswered until the welcome screen');
  assert.strictEqual(C.statusPayload(st, { today: '2026-09-21', nudges: false }).nudges, false);
  assert.strictEqual(C.validateStatus({ ...p, nudges: true }).status.nudges, true);
  assert.strictEqual(C.validateStatus({ ...p, nudges: 'yes' }).status.nudges, null, 'anything but a boolean is unanswered');
  assert.strictEqual(typeof p.rank, 'string');
  assert.ok(p.points > 0);
  for (const k of Object.keys(p)) assert.ok(!/items|log|notes|name|goals/.test(k), 'no ' + k);
  assert.strictEqual(C.statusPayload(st, { today: '2026-09-21', sharing: false }).sharing, false);
});

// Chris, 2026-12-18: "I want to multiply all the points by 10. So what earned
// you 10 earns you 100 etc."
test('rule: every point is worth ten of what it was, and a saved plan is converted once', () => {
  assert.deepStrictEqual(C.POINTS, { base: 100, onTime: 100, perfectDay: 100 });
  const st = { perfectWeek: 2380, ladder: { week: 2500, fixed: { 1: 0, 2: 2400 } }, earnedLevel: 2,
    stepLog: { a: { result: 'hit', points: 340 }, b: { result: 'missed', points: 0 } } };
  const want = { perfectWeek: 23800, ladder: { week: 25000, fixed: { 1: 0, 2: 24000 } }, earnedLevel: 2,
    stepLog: { a: { result: 'hit', points: 3400 }, b: { result: 'missed', points: 0 } }, pointsScale: 10 };
  assert.deepStrictEqual(C.scaleSavedPoints(st), want);
  assert.deepStrictEqual(C.scaleSavedPoints(JSON.parse(JSON.stringify(st))), want, 'loaded again, nothing moves');
  assert.strictEqual(C.scaleSavedPoints(null), null);
  assert.deepStrictEqual(C.scaleSavedPoints({}), { pointsScale: 10 }, 'a plan with none of them');
  // Each rank stands at ten times what it stood at.
  assert.deepStrictEqual(C.levelThresholds(23800).map(t => t.points), [0, 24000, 71500, 190500, 381000]);
});

test('points from an app not yet updated are multiplied where they are read, and new ones are not', () => {
  const p = C.statusPayload(statusState(), { today: '2026-09-21', tz: 'Europe/London' });
  assert.strictEqual(p.scale, 10);
  const now = C.validateStatus(p).status;
  assert.deepStrictEqual([now.points, now.dayPoints, now.yesterday.points], [p.points, p.dayPoints, p.yesterday.points]);
  const old = Object.assign({}, p, { points: p.points / 10, dayPoints: p.dayPoints / 10, yesterday: Object.assign({}, p.yesterday, { points: p.yesterday.points / 10 }) });
  delete old.scale;
  const read = C.validateStatus(old).status;
  assert.deepStrictEqual([read.points, read.dayPoints, read.yesterday.points], [p.points, p.dayPoints, p.yesterday.points]);
  const stats = { done: 1, scheduled: 1, onTime: 1 };
  assert.strictEqual(C.reportSummary({ stats: Object.assign({ points: 120, dayPoints: 45 }, stats) }).dayPoints, 450);
  assert.strictEqual(C.reportSummary({ stats: Object.assign({ points: 1200, dayPoints: 450, scale: 10 }, stats) }).dayPoints, 450);
  assert.strictEqual(C.buildReport([], {}, '2026-09-21').stats.scale, 10);
});

test('a status round-trips through validateStatus, and anything off-vocabulary is refused', () => {
  const p = C.statusPayload(statusState(), { today: '2026-09-21', tz: 'Europe/London' });
  const ok = C.validateStatus(JSON.parse(JSON.stringify(p)));
  assert.strictEqual(ok.ok, true, ok.error);
  assert.strictEqual(ok.status.gate, p.gate);
  assert.strictEqual(ok.status.tz, 'Europe/London');
  assert.deepStrictEqual(ok.status.yesterday, p.yesterday);
  for (const [bad, why] of [
    [{ ...p, gate: 'open' }, 'gate not in the vocabulary'],
    [{ ...p, date: '9/21' }, 'bad date'],
    [{ ...p, tz: 'not a zone!' }, 'bad zone'],
    [{ ...p, streak: -1 }, 'negative'],
    [{ ...p, streak: 2.5 }, 'fraction'],
    [{ ...p, points: 'lots' }, 'text'],
    [{ ...p, yesterday: { date: 'x', gate: 'closed' } }, 'bad yesterday'],
    [{ ...p, v: C.STATUS_VERSION + 1 }, 'newer version'],
    [null, 'nothing']
  ]) assert.ok(C.validateStatus(bad).error, why);
  assert.ok(C.validateStatus({ ...p, rank: 'Grand Poobah' }).error, 'a rank is one of the level names');
  assert.ok(C.validateStatus({ ...p, level: 9 }).error, 'a level is one of the levels');
  assert.ok(C.validateStatus({ ...p, streak: 3661 }).error, 'ten years is the ceiling');
  assert.ok(C.validateStatus({ ...p, streak: 30 }).error, 'a streak cannot outrun the program');
  assert.ok(C.validateStatus({ ...p, done: 3, scheduled: 2 }).error, 'done within scheduled');
  assert.ok(C.validateStatus({ ...p, yesterday: { date: '2026-09-19', gate: 'closed', done: 1, scheduled: 1, points: 1 } }).error, 'yesterday is the day before');
  assert.ok(C.validateStatus({ ...p, yesterday: { date: '2026-09-20', gate: 'closed', done: 1.5, scheduled: 1, points: 1 } }).error, 'yesterday counts are whole');
  assert.ok(C.validateStatus({ ...p, yesterday: { date: '2026-09-20', gate: 'closed', done: 1, scheduled: 1, points: 1e300 } }).error, 'yesterday points bounded');
  // With a clock, the date must be today or a day either side in the claimed zone.
  const now = new Date('2026-09-22T02:00:00Z');   // 7 p.m. on the 21st in Los Angeles
  assert.strictEqual(C.validateStatus(p, { now }).ok, true);
  assert.strictEqual(C.validateStatus({ ...p, date: '2026-09-22', yesterday: null }, { now }).ok, true, 'a day ahead is fine (UTC phones)');
  assert.ok(C.validateStatus({ ...p, date: '2026-09-19', yesterday: null }, { now }).error, 'two days back is not');
  assert.ok(C.validateStatus({ ...p, date: '2099-12-31', yesterday: null }, { now }).error, 'the future is not');
  assert.ok(C.validateStatus({ ...p, tz: 'Mars/Olympus' }).error, 'an unknown zone is refused');
  assert.strictEqual(C.todayIn('America/Los_Angeles', now), '2026-09-21');
  assert.strictEqual(C.todayIn('Asia/Tokyo', now), '2026-09-22');
  assert.strictEqual(C.validateStatus({ ...p, pushId: 'a|b', extra: 'dropped' }).status.pushId, null, 'a bad push id is dropped, not fatal');
  assert.strictEqual(C.validateStatus({ ...p, sharing: false }).status.sharing, false);
});

test('GATES is the vocabulary dayResult speaks', () => {
  assert.deepStrictEqual(Object.keys(C.GATES).sort(), ['broken', 'closed', 'neutral']);
  const st = statusState();
  assert.strictEqual(C.dayResult(st.items, st.log, '2026-09-20').gate, C.GATES.closed);
  assert.strictEqual(C.dayResult([item({ core: false })], {}, '2026-09-20').gate, C.GATES.neutral);
});

// ── Core 2.22.0: videos, words by week, songs in notes, phone reminders ────

test('a video is kept as a YouTube id, whatever link shape the draft used', () => {
  const id = 'VmB1G1K7v94';
  for (const v of [id, 'https://www.youtube.com/watch?v=' + id, 'https://youtu.be/' + id + '?t=5',
    'https://www.youtube.com/shorts/' + id, 'https://m.youtube.com/watch?feature=share&v=' + id]) {
    assert.strictEqual(C.videoIdOf(v), id, v);
  }
  for (const v of ['', null, 'http://www.youtube.com/watch?v=' + id, 'https://evil.example/watch?v=' + id,
    'https://www.youtube.com.evil.example/watch?v=' + id, 'javascript:alert(1)', 'short', id + 'x']) {
    assert.strictEqual(C.videoIdOf(v), '', String(v));
  }
  assert.strictEqual(C.videoUrl(id), 'https://www.youtube.com/watch?v=' + id);
  assert.strictEqual(C.videoUrl('"><script>'), '', 'never an address from anything but an id');
  assert.strictEqual(C.normalizeItem({ name: 'Leg press', kind: 'exercise', video: 'https://youtu.be/' + id }).video, id);
  assert.strictEqual(C.normalizeItem({ name: 'Leg press', kind: 'exercise', video: 'nonsense' }).video, '');
});

test('the video library is read from the methods table', () => {
  const lib = C.videoLibraryFrom([
    '| Exercise | Video | Shows |', '|---|---|---|',
    '| Leg press | https://www.youtube.com/watch?v=K5n2vg3oZa4 | |',
    '| Leg curl | https://www.youtube.com/watch?v=t9sTSr-JYSs | Seated machine |',
    '| T-bar row | T-bar or landmine | Chest-supported row |', 'Plain words, no table.'
  ].join('\n'));
  assert.deepStrictEqual(lib, { 'leg press': 'K5n2vg3oZa4', 'leg curl': 't9sTSr-JYSs' });
});

test('a draft video must be a YouTube link, and one from the library when the caller has it', () => {
  const draft = v => ({ items: [{ name: 'Leg press', kind: 'exercise', video: v }] });
  const lib = { 'leg press': 'K5n2vg3oZa4' };
  assert.ok(C.validateDraft(draft('https://www.youtube.com/watch?v=K5n2vg3oZa4'), { videos: lib }).ok);
  assert.ok(C.validateDraft(draft('https://www.youtube.com/watch?v=AAAAAAAAAAA')).ok, 'no library given: any YouTube link');
  assert.match(C.validateDraft(draft('https://www.youtube.com/watch?v=AAAAAAAAAAA'), { videos: lib }).errors[0], /not in the video library/);
  assert.match(C.validateDraft(draft('https://vimeo.com/1')).errors[0], /not a YouTube link/);
});

test('words by week: the text in force follows the weeks of the block, not the pace', () => {
  const it = C.normalizeItem({ name: 'Zone 2, fasted', addedAt: '2026-11-02',
    byWeek: [{ week: 3, text: '30 minutes' }, { week: 1, text: '20 minutes' }, { week: 2, text: '25 minutes' }, { week: 2, text: 'twice' }, { week: 0, text: 'bad' }, { week: 4 }] });
  assert.deepStrictEqual(it.byWeek, [{ week: 1, text: '20 minutes' }, { week: 2, text: '25 minutes' }, { week: 3, text: '30 minutes' }]);
  const on = d => C.weekTextOn(it, d, '2026-11-02');
  assert.strictEqual(on('2026-11-02'), '20 minutes');
  assert.strictEqual(on('2026-11-08'), '20 minutes', 'the last day of week 1');
  assert.strictEqual(on('2026-11-09'), '25 minutes');
  assert.strictEqual(on('2026-11-16'), '30 minutes');
  assert.strictEqual(on('2027-01-10'), '30 minutes', 'the last entry holds');
  assert.strictEqual(on('2026-10-01'), '20 minutes', 'before the plan starts: the first entry');
  assert.strictEqual(C.weekTextOn(C.normalizeItem({ name: 'Water' }), '2026-11-02', '2026-11-02'), '');
  // Block 2 counts from its own start, four weeks on.
  const b2 = C.normalizeItem({ name: 'Zone 2, fasted', block: 2, byWeek: [{ week: 1, text: '30 minutes' }, { week: 2, text: '35 minutes' }] });
  assert.strictEqual(C.weekTextOn(b2, '2026-11-30', '2026-11-02'), '30 minutes');
  assert.strictEqual(C.weekTextOn(b2, '2026-12-07', '2026-11-02'), '35 minutes');
});

test('video and words by week survive the wire, and an older item has neither', () => {
  const it = C.normalizeItem({ name: 'Zone 2, fasted', video: 'VmB1G1K7v94', byWeek: [{ week: 1, text: '20 minutes' }, { week: 2, text: '25 minutes' }] });
  const back = C.normalizeItem(C.unpackItem(C.packItem(it)));
  assert.strictEqual(back.video, 'VmB1G1K7v94');
  assert.deepStrictEqual(back.byWeek, it.byWeek);
  const plain = C.packItem(C.normalizeItem({ name: 'Water' }));
  assert.ok(!('V' in plain) && !('y' in plain), 'nothing added to an item without them');
  const old = C.normalizeItem(C.unpackItem(plain));
  assert.strictEqual(old.video, '');
  assert.deepStrictEqual(old.byWeek, []);
});

test('a draft byWeek is checked', () => {
  const draft = bw => ({ items: [{ name: 'Zone 2, fasted', byWeek: bw }] });
  assert.ok(C.validateDraft(draft([{ week: 1, text: '20 minutes' }, { week: 3, text: '30 minutes' }])).ok);
  assert.match(C.validateDraft(draft([{ week: 2, text: '25 minutes' }])).errors.join(' '), /start at week 1/);
  assert.match(C.validateDraft(draft([{ week: 1, text: 'a' }, { week: 1, text: 'b' }])).errors.join(' '), /week 1 twice/);
  assert.match(C.validateDraft(draft([{ week: 1, text: '' }])).errors.join(' '), /needs text/);
  assert.match(C.validateDraft(draft('20 minutes')).errors.join(' '), /must be a list/);
});

test('a song inside the notes of an item is found, and the notes read without it', () => {
  assert.deepStrictEqual(C.songInNotes('Conversation pace, hands off the rails. Song: Dr. Dre ft. Snoop Dogg, The Next Episode'),
    { song: 'Dr. Dre ft. Snoop Dogg, The Next Episode', notes: 'Conversation pace, hands off the rails.' });
  assert.deepStrictEqual(C.songInNotes('Song: Metallica - Fuel'), { song: 'Metallica - Fuel', notes: '' });
  assert.deepStrictEqual(C.songInNotes('20 minutes this week.\nsong: A - B\nHands off the rails.'),
    { song: 'A - B', notes: '20 minutes this week.\nHands off the rails.' });
  assert.strictEqual(C.songInNotes('Hands off the rails.'), null);
  assert.strictEqual(C.songInNotes('A birdsong: lovely'), null, '"song:" inside a word is not a song');
  assert.strictEqual(C.songInNotes(''), null);
  assert.strictEqual(C.songInNotes(null), null);
});

test('several songs on one item: one a day, a disliked song never plays', () => {
  const got = C.songsInNotes('Hands off the rails. Song: Daft Punk - Around the World | Justice - D.A.N.C.E. | Dr. Dre - Still D.R.E.');
  assert.deepStrictEqual(got, { songs: ['Daft Punk - Around the World', 'Justice - D.A.N.C.E.', 'Dr. Dre - Still D.R.E.'], notes: 'Hands off the rails.' });
  assert.deepStrictEqual(C.songsInNotes('Song: Metallica - Fuel'), { songs: ['Metallica - Fuel'], notes: '' });
  assert.strictEqual(C.songsInNotes('Hands off the rails.'), null);
  // Three days running give three different songs, and a day repeats itself.
  const days = ['2026-12-01', '2026-12-02', '2026-12-03'].map(d => C.songForDay(got.songs, d, {}));
  assert.strictEqual(new Set(days).size, 3);
  assert.strictEqual(C.songForDay(got.songs, '2026-12-01', {}), days[0]);
  const votes = { [days[0]]: 'down', [days[1]]: 'up' };
  for (let i = 1; i < 15; i++) assert.notStrictEqual(C.songForDay(got.songs, '2026-12-' + String(i).padStart(2, '0'), votes), days[0]);
  assert.strictEqual(C.songForDay(['A - B'], '2026-12-01', { 'A - B': 'down' }), null);
  assert.strictEqual(C.songForDay(['A - B'], '2026-12-01', { 'A - B': 'up' }), 'A - B');
  assert.deepStrictEqual(C.songVoteLists(votes), { liked: [days[1]], disliked: [days[0]] });
  assert.deepStrictEqual(C.songVoteLists(undefined), { liked: [], disliked: [] });
});

test('phone reminders: one per due time with something outstanding, from now on', () => {
  const items = C.normalizeItems([
    { id: 'z', name: 'Zone 2, fasted', dueBy: '06:30' },
    { id: 'w', name: 'Weigh-in', dueBy: '06:30' },
    { id: 'f', name: 'Floss', dueBy: '21:00' },
    { id: 'n', name: 'Water' }
  ], { addedAt: '2026-11-01' });
  const at = (h, m) => new Date(2026, 10, 27, h, m);
  const first = C.localReminders(items, {}, { now: at(5, 0), days: 2 });
  assert.deepStrictEqual(first, [
    { date: '2026-11-27', slot: '06:30', text: 'Zone 2, fasted and 1 more, due by 6:30am' },
    { date: '2026-11-27', slot: '21:00', text: 'Floss, due by 9pm' },
    { date: '2026-11-28', slot: '06:30', text: 'Zone 2, fasted and 1 more, due by 6:30am' },
    { date: '2026-11-28', slot: '21:00', text: 'Floss, due by 9pm' }
  ]);
  // A time already past today is left out; so is one whose items are ticked.
  const log = {};
  C.markDone(log, items[2], '2026-11-27', true);
  const later = C.localReminders(items, log, { now: at(6, 30), days: 2 });
  assert.deepStrictEqual(later.map(r => r.date + ' ' + r.slot), ['2026-11-28 06:30', '2026-11-28 21:00']);
  // Ticking one of two leaves the other named.
  const one = {};
  C.markDone(one, items[0], '2026-11-27', true);
  assert.strictEqual(C.localReminders(items, one, { now: at(5, 0), days: 1 })[0].text, 'Weigh-in, due by 6:30am');
  // Quiet hours and the cap.
  assert.deepStrictEqual(C.localReminders(items, {}, { now: at(5, 0), days: 1, quiet: { from: '22:00', to: '07:00' } }).map(r => r.slot), ['21:00']);
  assert.strictEqual(C.localReminders(items, {}, { now: at(5, 0), days: 30, max: 5 }).length, 5);
  assert.deepStrictEqual(C.localReminders([], {}, { now: at(5, 0) }), []);
});

test('phone reminders use the due time in force on each day', () => {
  const item = C.normalizeItem({ id: 'l', name: 'Lights out', dueBy: '22:30', addedAt: '2026-11-01', steps: [{ swap: 2, dueBy: '22:00' }] });
  item.steps[0].at = '2026-11-28';
  const got = C.localReminders([item], {}, { now: new Date(2026, 10, 27, 5, 0), days: 2 });
  assert.deepStrictEqual(got.map(r => r.date + ' ' + r.slot), ['2026-11-27 22:30', '2026-11-28 22:00']);
});

test('the intake asks when to floss and about a caffeine limit, and lists the two training tools', () => {
  const field = k => C.intakeFields().find(f => f.key === k);
  assert.deepStrictEqual(field('flossWhen').options, ['morning', 'after lunch', 'after dinner', 'before bed']);
  assert.deepStrictEqual(field('caffeineLimit').options, ['no limit', 'keep it low', 'none at all']);
  // The client agrees when the extra protein is finished; that is its due time.
  assert.deepStrictEqual(field('proteinWhen').options, ['at breakfast', 'by lunch', 'after work', 'before bed']);
  assert.match(C.formatIntakeForCoach('Pat Test', { proteinWhen: 'after work' }), /after work/);
  assert.ok(field('tools').options.includes('slant board') && field('tools').options.includes('half Bosu ball'));
  const said = C.formatIntakeForCoach('Pat Test', { flossWhen: 'before bed', caffeineLimit: 'none at all', tools: 'slant board, half Bosu ball' });
  assert.match(said, /before bed/);
  assert.match(said, /none at all/);
  assert.match(said, /slant board/);
});

test('fillVideos gives an item the library video for its exact name, and keeps one it already has', () => {
  const lib = { 'leg press': 'K5n2vg3oZa4', 'leg curl': 't9sTSr-JYSs', 'bad': 'nope' };
  const out = C.fillVideos([
    { name: 'Leg Press ' }, { name: 'Leg press, light' }, { name: 'Leg curl', video: 'AAAAAAAAAAA' }, { name: 'Bad' }, { name: 'Water' }
  ], lib);
  assert.deepStrictEqual(out.map(i => i.video || ''), ['K5n2vg3oZa4', '', 'AAAAAAAAAAA', '', '']);
  assert.deepStrictEqual(C.fillVideos([{ name: 'Leg press' }], null), [{ name: 'Leg press' }]);
});

test('a new draft marks an item changed when its video or words by week change, not when an old item simply lacks them', () => {
  const old = C.normalizeItem({ name: 'Leg press', kind: 'exercise' });
  delete old.video; delete old.byWeek;            // saved before 2.22.0
  assert.deepStrictEqual(C.mergeDraft([old], [C.normalizeItem({ name: 'Leg press', kind: 'exercise' })]).kept, ['Leg press']);
  assert.deepStrictEqual(C.mergeDraft([old], [C.normalizeItem({ name: 'Leg press', kind: 'exercise', video: 'K5n2vg3oZa4' })]).changed, ['Leg press']);
  assert.deepStrictEqual(C.mergeDraft([old], [C.normalizeItem({ name: 'Leg press', kind: 'exercise', byWeek: [{ week: 1, text: '3 sets' }] })]).changed, ['Leg press']);
});

// ── From the CTO review of 2.22.0 ──────────────────────────────────────────

test('a status from an app that still says Bro Bro is accepted and stored as Big Bro', () => {
  const p = JSON.parse(JSON.stringify(C.statusPayload(statusState(), { today: '2026-09-21', tz: 'Europe/London' })));
  const old = C.validateStatus(Object.assign({}, p, { rank: 'Bro Bro' }));
  assert.ok(!old.error, old.error);
  assert.strictEqual(old.status.rank, 'Big Bro');
  assert.strictEqual(C.validateStatus(Object.assign({}, p, { rank: 'Big Bro' })).status.rank, 'Big Bro');
  assert.strictEqual(C.validateStatus(Object.assign({}, p, { rank: 'toString' })).error, 'Bad rank.');
  assert.strictEqual(C.validateStatus(Object.assign({}, p, { rank: 'Mega Bro' })).error, 'Bad rank.');
});

test('the video library takes links only: an 11-letter word in another table is not a video', () => {
  const lib = C.videoLibraryFrom([
    '| Phase | Maintenance | 2 weeks |', '| Rule | ----------- | x |',
    '| Leg press | https://www.youtube.com/watch?v=K5n2vg3oZa4 | |', '| Leg curl | t9sTSr-JYSs | bare id |'
  ].join('\n'));
  assert.deepStrictEqual(lib, { 'leg press': 'K5n2vg3oZa4' });
});

test('a draft may leave video and byWeek empty', () => {
  assert.ok(C.validateDraft({ items: [{ name: 'Leg press', kind: 'exercise', video: null, byWeek: [] }] }).ok);
  assert.ok(C.validateDraft({ items: [{ name: 'Leg press', kind: 'exercise', video: '', byWeek: null }] }).ok);
});

test('a song in notes opens a line or follows a sentence, and Windows line ends are handled', () => {
  assert.strictEqual(C.songInNotes('Pick a song: anything upbeat'), null);
  assert.strictEqual(C.songInNotes('Warm up, song: optional'), null);
  assert.deepStrictEqual(C.songInNotes('Hands off the rails.\r\nSong: A - B\r\n'), { song: 'A - B', notes: 'Hands off the rails.' });
  assert.deepStrictEqual(C.songInNotes('Go hard!  Song: A - B'), { song: 'A - B', notes: 'Go hard!' });
  assert.strictEqual(C.songInNotes('Song: x\n' + 'a'.repeat(3000)), null, 'notes far past any real length are left alone');
});

// ── the weigh-in's number (2.25.0) ─────────────────────────────────────────
test('weigh-in: the number is checked, and the coach gets the latest and two week averages', () => {
  assert.ok(C.isWeighIn({ name: 'Weigh-in' }));
  assert.ok(C.isWeighIn({ name: 'Weigh in, days off' }));
  assert.ok(!C.isWeighIn({ name: 'Protein shake' }));
  assert.strictEqual(C.validWeight('196.44'), 196.4);
  assert.strictEqual(C.validWeight(210), 210);
  for (const bad of ['', '  ', null, undefined, 'abc', 0, 20, 900, -5]) assert.strictEqual(C.validWeight(bad), null);
  assert.strictEqual(C.weightSummary({}, '2026-12-02'), null);
  assert.strictEqual(C.weightSummary(undefined, '2026-12-02'), null);
  const log = { '2026-12-02': 196, '2026-12-01': 197, '2026-11-30': 198, '2026-11-24': 200, '2026-11-23': 202,
    '2026-12-05': 150, '2026-11-29': 9999, 'junk': 190 };
  const s = C.weightSummary(log, '2026-12-02');
  assert.strictEqual(s.unit, 'lb');
  assert.deepStrictEqual(s.latest, { date: '2026-12-02', lb: 196 }, 'a day to come is left out');
  assert.strictEqual(s.week, 197, 'Nov 26 to Dec 2');
  assert.strictEqual(s.weekBefore, 201, 'Nov 19 to Nov 25');
  assert.deepStrictEqual(s.days.map(d => d.date), ['2026-12-02', '2026-12-01', '2026-11-30', '2026-11-24', '2026-11-23']);
  assert.strictEqual(C.weightSummary({ '2026-12-02': 196 }, '2026-12-02').weekBefore, null);
  const many = {};
  for (let i = 0; i < 30; i++) many[C.addDays('2026-12-02', -i)] = 200;
  assert.strictEqual(C.weightSummary(many, '2026-12-02').days.length, 14);
});

// ── the draft box finds the plan block (2.25.0) ────────────────────────────
test('a draft pasted with words round it: the plan block is found', () => {
  const plan = { block: 1, items: [{ name: 'Walk {easy} "pace"', kind: 'habit', notes: 'Braces } in { a note.' }] };
  const block = JSON.stringify(plan, null, 2);
  assert.strictEqual(C.extractDraft(block), block, 'the block alone is left as it is');
  const reply = 'Yo Chris. Here is the draft.\n\nNotes: {not json}\n\n```json\n' + block + '\n```\n\nHeads up: check the {swaps}.';
  assert.deepStrictEqual(JSON.parse(C.extractDraft(reply)), plan);
  const other = 'Settings: {"theme": "dark"} then the plan ' + block;
  assert.deepStrictEqual(JSON.parse(C.extractDraft(other)), plan, 'JSON that is not a plan is passed over');
  assert.strictEqual(C.extractDraft('no plan here {at all'), 'no plan here {at all');
  assert.strictEqual(C.extractDraft(''), '');
  const res = C.validateDraft(reply);
  assert.ok(res.ok, res.errors.join(' '));
  assert.strictEqual(res.items[0].name, 'Walk {easy} "pace"');
  assert.match(C.validateDraft('Just words, no plan.').errors[0], /has no plan block/);
});

// ── a flexible item ticked on a full day (2.25.1) ──────────────────────────
test('status: a flexible item ticked on a full day does not get the status refused', () => {
  const st = statusState();
  st.items = st.items.concat([item({ id: 'f1', name: 'GLP-1', kind: 'ancillary', freq: 'flexible', core: false })]);
  st.log[C.logKey('f1', '2026-09-20')] = { done: true, completedAt: at('2026-09-20', 10, 0) };
  const p = C.statusPayload(st, { today: '2026-09-21', tz: 'America/Los_Angeles' });
  assert.strictEqual(p.yesterday.scheduled, 2);
  assert.strictEqual(p.yesterday.done, 2, 'done is out of what was scheduled');
  assert.strictEqual(C.validateStatus(p).ok, true);
  // What an app from before 2.25.1 sends: one above scheduled. Read as full.
  const old = C.validateStatus({ ...p, yesterday: { ...p.yesterday, done: 3 } });
  assert.strictEqual(old.ok, true);
  assert.strictEqual(old.status.yesterday.done, 2);
  assert.strictEqual(old.status.streak, p.streak, 'today\'s numbers arrive');
});

// ── core work between the exercises (2.25.1) ───────────────────────────────
test('dayLayout: core work sits between the lifts, one in each of the last gaps', () => {
  const lift = (id, name, group) => item({ id, name, kind: 'exercise', group, freq: 'daily', core: false, detail: { metric: 'sets_reps', target: { sets: 2, reps: 8 } } });
  const core = (id, name) => item({ id, name, kind: 'habit', group: 'Legs Day', freq: 'daily', core: false });
  const items = [
    lift('w', 'Band warm-up', 'Training'), lift('a', 'Leg press', 'Legs Day'), lift('b', 'Leg curl', 'Legs Day'), lift('c', 'Calf raise', 'Legs Day'),
    core('k1', 'Core: crunches, set 1'), core('k2', 'Core: side plank, set 1'),
    item({ id: 'h', name: 'Protein shake', kind: 'habit', group: 'Training', freq: 'daily', core: false })
  ];
  assert.ok(C.isCoreWork(items[4]));
  assert.ok(!C.isCoreWork(items[1]), 'a lift is never core work');
  assert.ok(!C.isCoreWork(item({ name: 'Core strength check' })), 'the name needs "Core:"');
  const ids = list => C.dayLayout(list, '2026-09-21').filter(s => s.kind === 'workout')[0].items.map(i => i.id);
  assert.deepStrictEqual(ids(items), ['w', 'a', 'k1', 'b', 'k2', 'c', 'h'], 'the gap after the warm-up is left');
  assert.deepStrictEqual(ids(items.concat([core('k3', 'Core: crunches, set 2'), core('k4', 'Core: hollow hold')])),
    ['w', 'k1', 'a', 'k2', 'b', 'k3', 'c', 'k4', 'h'], 'more core than gaps: the rest follow the last lift');
  assert.deepStrictEqual(ids(items.filter(i => !/^k/.test(i.id))), ['w', 'a', 'b', 'c', 'h'], 'no core work: as before');
});

// ── the post-workout shake outside the workout (Chris, 2026-12-03) ─────────
test('dayLayout: "After the workout" is its own section, straight after the workout and before dinner', () => {
  const items = [
    item({ id: 'd', name: 'Dinner', kind: 'habit', group: 'Dinner', freq: 'daily', core: false }),
    item({ id: 's', name: 'Protein shake, post-workout', kind: 'habit', group: 'After the workout', freq: 'daily', core: true }),
    item({ id: 'a', name: 'Leg press', kind: 'exercise', group: 'Legs Day', freq: 'daily', core: false, detail: { metric: 'sets_reps', target: { sets: 2, reps: 8 } } }),
    item({ id: 'l', name: 'Lunch', kind: 'habit', group: 'Lunch', freq: 'daily', core: false })
  ];
  const day = C.dayLayout(items, '2026-09-21');
  assert.deepStrictEqual(day.map(s => s.name), ['Lunch', 'Legs Day', 'After the workout', 'Dinner']);
  assert.deepStrictEqual(day[1].items.map(i => i.id), ['a'], 'the shake is not in the workout');
});

// ── meals (2.26.0) ─────────────────────────────────────────────────────────
test('a meal carries its food, calories, protein and two swaps, through a link and back', () => {
  const m = C.normalizeItem({ id: 'm', name: 'Chicken and rice', kind: 'meal', group: 'Lunch', dueBy: '11:00',
    detail: { food: ' 5 oz cooked chicken breast, 2 cups cooked white rice ', calories: '700', protein: 56.4, swap1: 'Shrimp and rice', swap2: '', junk: 1 } });
  assert.strictEqual(m.kind, 'meal');
  assert.strictEqual(m.core, false, 'a meal is not a key item unless the plan says so');
  assert.deepStrictEqual(m.detail, { food: '5 oz cooked chicken breast, 2 cups cooked white rice', calories: 700, protein: 56, carbs: 0, fat: 0, swap1: 'Shrimp and rice', swap2: '', ingredients: '' });
  assert.strictEqual(C.mealLine(m), '700 calories, 56 g protein');
  assert.strictEqual(C.detailLine(m), '700 calories, 56 g protein');
  assert.strictEqual(C.itemSummary(m), '700 calories, 56 g protein');
  assert.deepStrictEqual(C.mealSwaps(m), ['Shrimp and rice']);
  assert.strictEqual(C.normalizeItem({ name: 'x', kind: 'meal', detail: { calories: -5, protein: 'lots' } }).detail.calories, 0);
  const back = C.decodePayload(C.encodePayload('plan', { items: [m], goals: [] }));
  assert.ok(back.ok);
  assert.deepStrictEqual(back.data.items[0].detail, m.detail);
  assert.strictEqual(back.data.items[0].kind, 'meal');
  assert.strictEqual(C.KINDS.indexOf('meal'), 4, 'appended: the wire format stores the index');
  assert.ok(C.detailFields('meal').some(f => f.key === 'swap2'), 'the dashboard builds its form from these');
});

test('a draft meal needs its food, calories and protein', () => {
  const ok = C.validateDraft({ items: [{ name: 'Chicken and rice', kind: 'meal', group: 'Lunch', detail: { food: '5 oz chicken', calories: 700, protein: 56 } }] });
  assert.ok(ok.ok, ok.errors.join(' '));
  const bad = C.validateDraft({ items: [{ name: 'Chicken and rice', kind: 'meal', detail: { calories: 'some' } }] });
  assert.ok(!bad.ok);
  assert.strictEqual(bad.errors.length, 3);
  assert.match(bad.errors.join(' '), /detail\.food/);
  assert.match(bad.errors.join(' '), /detail\.calories/);
  assert.match(bad.errors.join(' '), /detail\.protein/);
});

test('meals sit in their sections through the day, add up, and are told to the coach in plain lines', () => {
  const meal = (id, name, group, dueBy, cal, p, extra) => item(Object.assign({ id, name, kind: 'meal', group, dueBy, freq: 'daily', core: false,
    detail: { food: name + ' food', calories: cal, protein: p } }, extra || {}));
  const items = [
    meal('d', 'Steak and potato', 'Dinner', '19:00', 600, 55),
    meal('s', 'Shake and an apple', 'After the workout', '17:15', 300, 34),
    meal('p', 'Yogurt and a bagel', 'Pre-workout meal', '14:00', 580, 35),
    meal('l', 'Chicken and rice', 'Lunch', '11:00', 700, 56, { freq: 'weekly', days: [0, 1], detail: { food: '5 oz chicken', calories: 700, protein: 56, swap1: 'Shrimp', swap2: 'Burrito bowl' } }),
    meal('b', 'Eggs and oats', 'Breakfast', '07:00', 760, 46),
    item({ id: 'a', name: 'Leg press', kind: 'exercise', group: 'Legs Day', freq: 'daily', core: false, detail: { metric: 'sets_reps', target: { sets: 2, reps: 8 } } })
  ];
  assert.deepStrictEqual(C.dayLayout(items, '2026-09-21').map(s => s.name),
    ['Breakfast', 'Lunch', 'Pre-workout meal', 'Legs Day', 'After the workout', 'Dinner']);
  let log = {};
  assert.deepStrictEqual(C.mealTotals(items, log, '2026-09-21'), { meals: 5, eaten: 0, calories: 2940, protein: 226, carbs: 0, fat: 0, caloriesEaten: 0, proteinEaten: 0, carbsEaten: 0, fatEaten: 0, logged: 0, extra: 0 });
  log = C.markDone(log, items[4], '2026-09-21', true);
  const t = C.mealTotals(items, log, '2026-09-21');
  assert.deepStrictEqual([t.eaten, t.caloriesEaten, t.proteinEaten], [1, 760, 46]);
  assert.strictEqual(C.mealTotals(items, log, '2026-09-23').meals, 4, 'lunch is Monday and Tuesday only');
  const lines = C.mealLines(items);
  assert.strictEqual(lines.length, 5);
  assert.strictEqual(lines[3], 'Lunch, Mon Tue, by 11am: Chicken and rice. 5 oz chicken (700 calories, 56 g protein). Swaps: 1) Shrimp 2) Burrito bowl');
  assert.strictEqual(lines[4], 'Breakfast, every day, by 7am: Eggs and oats. Eggs and oats food (760 calories, 46 g protein)');
});

// ── optional items and the complete day (2.27.0; Chris, 2026-12-03) ────────
test('an optional item is on the day, earns points, and is never owed', () => {
  const pre = C.normalizeItem({ id: 'p', name: 'Second pre-workout', kind: 'habit', group: 'Pre-workout meal', freq: 'weekly', days: [0, 1, 2, 3, 4], optional: true, core: true, addedAt: '2026-09-01' });
  const lunch = C.normalizeItem({ id: 'l', name: 'Lunch', kind: 'habit', group: 'Lunch', freq: 'daily', core: true, addedAt: '2026-09-01' });
  assert.strictEqual(pre.optional, true);
  assert.strictEqual(pre.core, false, 'optional is never core');
  assert.strictEqual(lunch.optional, false);
  const mon = '2026-09-21', sat = '2026-09-26';
  assert.strictEqual(C.isScheduled(pre, mon), false);
  assert.strictEqual(C.isAvailable(pre, mon), true);
  assert.strictEqual(C.isAvailable(pre, sat), false, 'only on its days');
  assert.deepStrictEqual(C.dayLayout([lunch, pre], mon).map(s => s.name), ['Lunch', 'Pre-workout meal']);
  assert.strictEqual(C.perfectWeek([lunch, pre]), C.perfectWeek([lunch]), 'not in the perfect week');

  const log = {};
  assert.strictEqual(C.dayComplete([lunch, pre], log, mon), false);
  C.markDone(log, lunch, mon, true);
  assert.strictEqual(C.dayComplete([lunch, pre], log, mon), true, 'complete with the optional item left');
  assert.strictEqual(C.dayResult([lunch, pre], log, mon).scheduled, 1);
  const before = C.dayResult([lunch, pre], log, mon).points;
  C.markDone(log, pre, mon, true);
  assert.ok(C.dayResult([lunch, pre], log, mon).points > before, 'ticking it still earns points');
  assert.strictEqual(C.dayComplete([pre], log, mon), false, 'a day that owes nothing is not a complete day');

  // It survives the trip to the phone, and a draft may say it.
  const round = C.decodePayload(C.encodePayload('plan', { items: [lunch, pre], goals: [] }));
  assert.strictEqual(round.ok, true);
  assert.deepStrictEqual(round.data.items.map(i => !!C.normalizeItem(i).optional), [false, true]);
  const good = C.validateDraft({ items: [{ name: 'Second pre-workout', kind: 'habit', freq: 'daily', optional: true, core: false }] });
  assert.strictEqual(good.ok, true);
  assert.strictEqual(good.items[0].optional, true);
  const bad = C.validateDraft({ items: [{ name: 'X', kind: 'habit', freq: 'daily', optional: true, core: true }, { name: 'Y', kind: 'habit', freq: 'daily', optional: 'yes' }] });
  assert.ok(bad.errors.some(e => /optional item cannot be core/.test(e)));
  assert.ok(bad.errors.some(e => /optional must be true or false/.test(e)));
  // Turning it on for an item the client has counts as a change.
  const m = C.mergeDraft([lunch], [{ name: 'Lunch', kind: 'habit', group: 'Lunch', freq: 'daily', core: false, optional: true }], mon);
  assert.deepStrictEqual(m.changed, ['Lunch']);
});

// ── 2.28.0 ──────────────────────────────────────────────────────────────────
test('songs keep a fixed order, and a dislike moves only that song\'s days', () => {
  const songs = ['A - 1', 'B - 2', 'C - 3', 'D - 4', 'E - 5'];
  const days = [];
  for (let i = 1; i <= 10; i++) days.push('2026-12-' + String(i).padStart(2, '0'));
  const before = days.map(d => C.songForDay(songs, d, {}));
  assert.strictEqual(new Set(before.slice(0, 5)).size, 5);
  const gone = before[0];
  const after = days.map(d => C.songForDay(songs, d, { [gone]: 'down' }));
  after.forEach((x, i) => {
    assert.notStrictEqual(x, gone);
    if (before[i] !== gone) assert.strictEqual(x, before[i]);
  });
  assert.strictEqual(C.songForDay([], '2026-12-01', {}), null);
});

test('a draft with a repeated name gives each item its own id', () => {
  const mk = (days) => ({ name: 'Core: Crunches, set 1', kind: 'habit', freq: 'weekly', days });
  const first = C.mergeDraft([], [mk([0]), mk([3]), { name: 'Walk', kind: 'habit' }], '2026-12-01');
  assert.strictEqual(new Set(first.items.map(i => i.id)).size, 3);
  // The same draft again changes nothing, in either order.
  const again = C.mergeDraft(first.items, [mk([3]), mk([0]), { name: 'Walk', kind: 'habit' }], '2026-12-04');
  assert.deepStrictEqual([again.added, again.changed, again.removed], [[], [], []]);
  assert.strictEqual(new Set(again.items.map(i => i.id)).size, 3);
  const thu = first.items.find(i => i.days[0] === 3);
  assert.strictEqual(again.items[0].id, thu.id);
  // One fewer copy removes one; one more adds one.
  assert.deepStrictEqual(C.mergeDraft(first.items, [mk([0]), { name: 'Walk', kind: 'habit' }]).removed, ['Core: Crunches, set 1']);
  assert.deepStrictEqual(C.mergeDraft(first.items, [mk([0]), mk([3]), mk([4]), { name: 'Walk', kind: 'habit' }]).added, ['Core: Crunches, set 1']);
});

test('a swap picked for a day shows that food and keeps the numbers', () => {
  const meal = C.normalizeItem({ id: 'm1', name: 'Chicken and rice', kind: 'meal', group: 'Lunch', addedAt: '2026-11-01',
    detail: { food: '5 oz chicken, 2 cups rice', calories: 700, protein: 56, swap1: '6 oz shrimp, 2 cups rice' } });
  const off = C.normalizeItem({ id: 'm2', name: 'Chicken and rice, days off', kind: 'meal', group: 'Lunch', addedAt: '2026-11-01', freq: 'weekly', days: [5, 6],
    detail: { food: '5 oz chicken, 2 cups rice', calories: 700, protein: 56 } });
  const picks = { 'm1|2026-12-02': 1, 'm1|2026-12-03': 2 };
  assert.strictEqual(C.mealPick(meal, picks, '2026-12-02'), 1);
  assert.strictEqual(C.mealFood(meal, picks, '2026-12-02'), '6 oz shrimp, 2 cups rice');
  assert.strictEqual(C.mealPick(meal, picks, '2026-12-03'), 0);   // no second swap
  assert.strictEqual(C.mealFood(meal, picks, '2026-12-04'), '5 oz chicken, 2 cups rice');
  const log = {};
  C.markDone(log, meal, '2026-12-02', true);
  assert.deepStrictEqual(C.mealDayLines([meal], log, picks, '2026-12-02'),
    ['Lunch: Chicken and rice, swap 1 picked (6 oz shrimp, 2 cups rice), eaten']);
  // The week: the daily meal and its day-off copy are one line.
  const week = C.getWeekDates('2026-12-02');
  const wm = C.weekMeals([meal, off], week);
  assert.strictEqual(wm.length, 1);
  assert.strictEqual(wm[0].times, 9);
});

test('the report carries the weigh-in and the meals when the day has them', () => {
  const meal = C.normalizeItem({ id: 'm1', name: 'Lunch bowl', kind: 'meal', addedAt: '2026-11-01', detail: { food: 'x', calories: 700, protein: 56 } });
  const log = {};
  C.markDone(log, meal, '2026-12-02', true);
  const r = C.buildReport([meal], log, '2026-12-02', { weight: '196.44' });
  assert.strictEqual(r.weight, 196.4);
  assert.strictEqual(r.meals.caloriesEaten, 700);
  const s = C.reportSummary(r);
  assert.strictEqual(s.weight, 196.4);
  assert.strictEqual(s.meals.proteinEaten, 56);
  const plain = C.buildReport([C.normalizeItem({ id: 'h1', name: 'Walk', kind: 'habit' })], {}, '2026-12-02', { weight: 9 });
  assert.strictEqual('weight' in plain, false);
  assert.strictEqual('meals' in plain, false);
  assert.strictEqual(C.reportSummary(plain).weight, null);
});

// ── 2.29.0: the grocery list ────────────────────────────────────────────────
test('an ingredient is read as amount, unit and name', () => {
  assert.deepStrictEqual(C.parseIngredient('5 oz cooked chicken breast'), { qty: 5, unit: 'oz', name: 'cooked chicken breast' });
  assert.deepStrictEqual(C.parseIngredient('1 1/2 cups cooked white rice.'), { qty: 1.5, unit: 'cup', name: 'cooked white rice' });
  assert.deepStrictEqual(C.parseIngredient('1/2 cup liquid egg whites'), { qty: 0.5, unit: 'cup', name: 'liquid egg whites' });
  assert.deepStrictEqual(C.parseIngredient('3 whole eggs'), { qty: 3, unit: '', name: 'whole eggs' });
  assert.deepStrictEqual(C.parseIngredient('Salsa'), { qty: null, unit: '', name: 'Salsa' });
  assert.deepStrictEqual(C.parseIngredient('1/0 cup nothing'), { qty: null, unit: '', name: '1/0 cup nothing' });
  assert.strictEqual(C.parseIngredient('  '), null);
});

test('the grocery list adds the week up, by name and unit', () => {
  const mk = (id, ingredients, over) => C.normalizeItem(Object.assign({ id, name: 'Meal ' + id, kind: 'meal', addedAt: '2026-11-01',
    detail: { food: 'x', calories: 500, protein: 40, ingredients } }, over));
  const week = C.getWeekDates('2026-12-02');
  const list = C.groceryList([
    mk('a', '3 whole eggs; 1/2 cup liquid egg whites; 1 cup dry rolled oats; salsa'),
    mk('b', '5 oz cooked chicken breast; 2 cups cooked white rice', { freq: 'weekly', days: [0, 1, 2, 3, 4] }),
    mk('c', '6 oz Cooked chicken breast; 1 banana', { freq: 'weekly', days: [5, 6] }),
    mk('d', ''),
    C.normalizeItem({ id: 'h', name: 'Walk', kind: 'habit', addedAt: '2026-11-01' })
  ], week);
  const by = {};
  list.forEach(r => { by[r.name] = r; });
  assert.strictEqual(by['Whole eggs'].amount, '21');
  assert.strictEqual(by['Liquid egg whites'].amount, '3 1/2 cups');
  assert.strictEqual(by['Dry rolled oats'].amount, '7 cups');
  assert.strictEqual(by['Cooked chicken breast'].amount, '37 oz', '25 oz on work days and 12 oz on days off');
  assert.strictEqual(by['Cooked white rice'].amount, '10 cups');
  assert.strictEqual(by['Banana'].amount, '2');
  assert.deepStrictEqual([by['Salsa'].amount, by['Salsa'].times], ['', 7]);
  assert.deepStrictEqual(list.map(r => r.name), list.map(r => r.name).slice().sort((a, b) => a.toLowerCase() < b.toLowerCase() ? -1 : 1));
  assert.deepStrictEqual(C.groceryList([], week), []);
  // The field survives the trip to the phone and the draft check.
  const sent = C.decodePayload(C.encodePayload('plan', { items: [mk('a', '3 whole eggs')], goals: [] }));
  assert.strictEqual(sent.data.items[0].detail.ingredients, '3 whole eggs');
  const bad = C.validateDraft(JSON.stringify({ items: [{ name: 'M', kind: 'meal', detail: { food: 'x', calories: 5, protein: 5, ingredients: 7 } }], goals: [] }), {});
  assert.ok(!bad.ok);
});

test('a week\'s progress counts only the days that have come due', () => {
  const a = C.normalizeItem({ id: 'a', name: 'Walk', kind: 'habit', core: true, addedAt: '2026-11-01' });
  const b = C.normalizeItem({ id: 'b', name: 'Floss', kind: 'habit', addedAt: '2026-11-01' });
  const o = C.normalizeItem({ id: 'o', name: 'Extra', kind: 'habit', optional: true, addedAt: '2026-11-01' });
  const week = C.getWeekDates('2026-12-02');   // Mon Nov 30 to Sun Dec 6
  const log = {};
  [a, b].forEach(it => C.markDone(log, it, week[0], true));   // Monday complete
  C.markDone(log, a, week[1], true);                           // Tuesday: one of two
  const mid = C.weekProgress([a, b, o], log, week, week[2]);   // seen on Wednesday
  assert.deepStrictEqual([mid.scheduled, mid.done, mid.pct, mid.completeDays, mid.days], [6, 3, 50, 1, 3]);
  assert.ok(mid.points > 0);
  const whole = C.weekProgress([a, b, o], log, week, '2026-12-20');
  assert.deepStrictEqual([whole.scheduled, whole.done, whole.pct, whole.completeDays, whole.days], [14, 3, 21, 1, 7]);
  assert.strictEqual(whole.points, mid.points);
  assert.deepStrictEqual(C.weekProgress([], {}, week, week[6]), { scheduled: 0, done: 0, pct: 0, completeDays: 0, days: 0, points: 0 });
  assert.strictEqual(C.weekProgress([a], log, week, '2026-11-01').scheduled, 0, 'a week still to come has nothing due');
});

test('a coach reply is read into paragraphs, steps and bold, with no marks left showing', () => {
  const reply = 'Talk to me, Champ.\n\nSore legs want blood, not rest.\nHere\'s the order:\n\n' +
    '1. **Walk it out.** Your Zone 2 counts.\n2. **The Stick**, 30 to 60 seconds per spot.\n   Roll it, don\'t grind it.\n\n' +
    '- Water\n* Protein\n\n## Tomorrow\nSong: Daft Punk - Around the World';
  const b = C.replyBlocks(reply);
  assert.deepStrictEqual(b.map(x => x.type), ['p', 'p', 'ol', 'ul', 'h', 'p']);
  assert.deepStrictEqual(b[1].lines, ['Sore legs want blood, not rest.', 'Here\'s the order:']);
  assert.deepStrictEqual(b[2].items, [{ n: 1, text: '**Walk it out.** Your Zone 2 counts.' },
    { n: 2, text: '**The Stick**, 30 to 60 seconds per spot. Roll it, don\'t grind it.' }]);
  assert.deepStrictEqual(b[3].items, [{ text: 'Water' }, { text: 'Protein' }]);
  assert.strictEqual(b[4].text, 'Tomorrow');
  assert.deepStrictEqual(b[5].lines, ['Song: Daft Punk - Around the World'], 'a song line is left whole for its Play button');
  assert.deepStrictEqual(C.replyInline('**Walk it out.** Your *Zone 2* counts, `really`.'),
    [{ b: true, t: 'Walk it out.' }, { b: false, t: ' Your Zone 2 counts, really.' }]);
  assert.deepStrictEqual(C.replyInline('5 * 3 = 15 and a ** stray'), [{ b: false, t: '5 * 3 = 15 and a  stray' }]);
  assert.deepStrictEqual(C.replyInline('<b>x</b>'), [{ b: false, t: '<b>x</b>' }], 'text only: the app escapes it');
  assert.deepStrictEqual(C.replyBlocks(''), []);
  assert.deepStrictEqual(C.replyBlocks('2026. A year.'), [{ type: 'p', lines: ['2026. A year.'] }], 'a year is not a step number');
});

// ── 2.30.0: the food log ──────────────────────────────────────────────────
test('a found food is worked out by grams, ounces and servings, each number with its unit', () => {
  const chicken = C.cleanFood({ key: 'usda:171077', name: 'Chicken breast, grilled', src: 'usda',
    per100: { calories: 165, protein: 31, carbs: 0, fat: 3.6 }, serving: { grams: 140, label: '1 breast' } });
  assert.deepStrictEqual(C.foodUnits(chicken), ['serving', 'g', 'oz']);
  assert.deepStrictEqual(C.foodMacros(chicken, 200, 'g'), { grams: 200, calories: 330, protein: 62, carbs: 0, fat: 7.2 });
  assert.strictEqual(C.foodMacros(chicken, 5, 'oz').calories, 234);
  assert.strictEqual(C.foodMacros(chicken, 2, 'serving').grams, 280);
  assert.strictEqual(C.foodAmountText(chicken, 200, 'g'), '200 g');
  assert.strictEqual(C.foodAmountText(chicken, 1, 'serving'), '1 serving (1 breast)');
  assert.strictEqual(C.foodAmountText(chicken, 2, 'serving'), '2 servings (1 breast each)');
  assert.strictEqual(C.foodMacros(chicken, 0, 'g'), null);
  assert.strictEqual(C.foodMacros(chicken, 99999, 'g'), null);
  assert.strictEqual(C.foodMacros(chicken, 3, 'cup'), null);

  // A food typed from a label is per serving and nothing else.
  const bar = C.cleanFood({ name: 'Protein bar', own: { calories: 210, protein: 20, carbs: 23, fat: 7 } });
  assert.strictEqual(bar.src, 'own');
  assert.deepStrictEqual(C.foodUnits(bar), ['serving']);
  assert.deepStrictEqual(C.foodMacros(bar, 1.5, 'serving'), { grams: null, calories: 315, protein: 30, carbs: 34.5, fat: 10.5 });
  assert.strictEqual(C.foodMacros(bar, 100, 'g'), null);

  // Not a food.
  assert.strictEqual(C.cleanFood({ name: 'x' }), null);
  assert.strictEqual(C.cleanFood({ name: '', per100: { calories: 1, protein: 1, carbs: 1, fat: 1 } }), null);
  assert.strictEqual(C.cleanFood({ name: 'x', per100: { calories: 5000, protein: 1, carbs: 1, fat: 1 } }), null);
  assert.strictEqual(C.cleanFood({ name: 'x', per100: { calories: 100, protein: 'a', carbs: 1, fat: 1 } }), null);
});

test('the day counts what was really eaten: the plan when ticked, the logged food in its place, extras on top', () => {
  const meal = (name, cal, p, c, f) => C.normalizeItem({ kind: 'meal', name, freq: 'daily', addedAt: '2026-11-01',
    detail: { food: name, calories: cal, protein: p, carbs: c, fat: f } });
  const a = meal('Eggs and oats', 600, 40, 60, 20), b = meal('Chicken and rice', 700, 56, 80, 14), c = meal('Steak and potatoes', 800, 60, 70, 30);
  const items = [a, b, c], day = '2026-12-04', foodLog = {};
  let log = {};
  log = C.markDone(log, a, day, true);
  const pizza = { key: 'usda:1', name: 'Pizza, cheese', src: 'usda', per100: { calories: 266, protein: 11, carbs: 33, fat: 10 } };
  const bar = { name: 'Protein bar', own: { calories: 210, protein: 20, carbs: 23, fat: 7 } };
  C.addFood(foodLog, day, C.foodEntry(pizza, 300, 'g', { meal: b.id, id: 'f1' }));
  C.addFood(foodLog, day, C.foodEntry(bar, 1, 'serving', { id: 'f2' }));

  const t = C.mealTotals(items, log, day, foodLog);
  assert.deepStrictEqual([t.meals, t.eaten, t.logged, t.extra], [3, 2, 2, 1]);
  assert.deepStrictEqual([t.calories, t.protein, t.carbs, t.fat], [2100, 156, 210, 64]);
  // 600 planned and ticked + 798 pizza in place of lunch + 210 bar.
  assert.deepStrictEqual([t.caloriesEaten, t.proteinEaten, t.carbsEaten, t.fatEaten], [1608, 93, 182, 57]);

  // With no food log it is as it was.
  const old = C.mealTotals(items, log, day);
  assert.deepStrictEqual([old.eaten, old.caloriesEaten, old.proteinEaten, old.logged], [1, 600, 40, 0]);

  // The coach reads what was eaten.
  const lines = C.mealDayLines(items, log, {}, day, foodLog);
  assert.match(lines[1], /Chicken and rice, ate something else\. Pizza, cheese, 300 g: 798 calories, 33 g protein, 99 g carbs, 30 g fat/);
  assert.match(lines[3], /^Also logged: Protein bar, 1 serving: 210 calories/);
  assert.match(lines[4], /^Eaten so far today: 1608 calories, 93 g protein, 182 g carbs, 57 g fat\. Planned for the day: 2100 calories, 156 g protein, 210 g carbs, 64 g fat\.$/);
  assert.strictEqual(C.mealDayLines(items, log, {}, day).length, 3, 'no food log, no extra lines');

  // The report carries it, and a day with only logged food still has meals.
  const r = C.buildReport(items, log, day, { foodLog });
  assert.strictEqual(r.meals.caloriesEaten, 1608);
  assert.strictEqual(C.reportSummary(r).meals.fatEaten, 57);
  const bare = C.buildReport([], {}, day, { foodLog });
  assert.deepStrictEqual([bare.meals.meals, bare.meals.logged, bare.meals.caloriesEaten], [0, 2, 1008]);
  assert.ok(C.reportSummary(bare).meals);

  // Taking a food back, and old days dropping off.
  C.removeFood(foodLog, day, 'f1');
  assert.strictEqual(C.mealTotals(items, log, day, foodLog).eaten, 1);
  C.removeFood(foodLog, day, 'f2');
  assert.deepStrictEqual(foodLog, {});
  foodLog['2026-10-01'] = [C.foodEntry(bar, 1, 'serving')];
  C.addFood(foodLog, day, C.foodEntry(bar, 1, 'serving'));
  assert.deepStrictEqual(Object.keys(foodLog), [day]);
  assert.strictEqual(C.foodEntry(bar, 0, 'serving'), null);
});

test('recent foods: newest first, one of each, with the last amount', () => {
  const f = n => ({ key: 'usda:' + n, name: 'Food ' + n, src: 'usda', per100: { calories: 100, protein: 10, carbs: 10, fat: 2 } });
  let r = C.rememberFood([], f(1), 100, 'g', '2026-12-01');
  r = C.rememberFood(r, f(2), 2, 'oz', '2026-12-02');
  r = C.rememberFood(r, f(1), 150, 'g', '2026-12-03');
  assert.deepStrictEqual(r.map(x => [x.food.key, x.qty, x.unit]), [['usda:1', 150, 'g'], ['usda:2', 2, 'oz']]);
  for (let i = 3; i < 60; i++) r = C.rememberFood(r, f(i), 100, 'g', '2026-12-04');
  assert.strictEqual(r.length, 40);
  assert.strictEqual(C.rememberFood(r, null, 1, 'g', 'x').length, 40);
});

test('a meal carries carbs and fat when the plan gives them, and an older plan without them still passes', () => {
  const it = C.normalizeItem({ kind: 'meal', name: 'Chicken and rice', freq: 'daily', detail: { food: 'x', calories: 700, protein: 56, carbs: 80, fat: 14 } });
  assert.strictEqual(C.mealLine(it), '700 calories, 56 g protein, 80 g carbs, 14 g fat');
  const old = C.normalizeItem({ kind: 'meal', name: 'Old', freq: 'daily', detail: { food: 'x', calories: 700, protein: 56 } });
  assert.deepStrictEqual([old.detail.carbs, old.detail.fat], [0, 0]);
  assert.strictEqual(C.mealLine(old), '700 calories, 56 g protein');
  assert.deepStrictEqual(C.detailFields('meal').map(f => f.key).slice(1, 5), ['calories', 'protein', 'carbs', 'fat']);
});

// ── 2.31.0: more nutrients, and a second food source ──────────────────────

test('a food can carry extra nutrients, scaled with the amount and totalled for the day', () => {
  const oats = C.cleanFood({ key: 'off:1', name: 'Oats', src: 'off', per100: { calories: 375, protein: 12.5, carbs: 67.5, fat: 7.5 },
    serving: { grams: 40, label: '1/2 cup' }, more: { fiber: 10, sodium: 5, sugar: '', junk: 9, iron: -1, calcium: 'x' } });
  assert.strictEqual(oats.src, 'off');
  assert.deepStrictEqual(oats.more, { fiber: 10, sodium: 5 });
  assert.deepStrictEqual(C.foodMacros(oats, 2, 'serving').more, { fiber: 8, sodium: 4 });
  // Entered by hand: the extras are per serving.
  const bar = C.cleanFood({ name: 'Protein bar', own: { calories: 200, protein: 20, carbs: 22, fat: 7 }, more: { fiber: 3, sugar: 4 } });
  assert.deepStrictEqual(C.foodMacros(bar, 1.5, 'serving').more, { fiber: 4.5, sugar: 6 });
  // A food with none has no `more` at all, on the food or its entry.
  const egg = C.cleanFood({ name: 'Egg', own: { calories: 70, protein: 6, carbs: 0, fat: 5 } });
  assert.strictEqual('more' in egg, false);
  assert.strictEqual('more' in C.foodEntry(egg, 1, 'serving'), false);
  assert.strictEqual(C.cleanFood({ name: 'x', src: 'elsewhere', per100: { calories: 1, protein: 0, carbs: 0, fat: 0 } }).src, 'own');

  const log = {};
  C.addFood(log, '2026-12-06', C.foodEntry(oats, 2, 'serving'));
  C.addFood(log, '2026-12-06', C.foodEntry(bar, 1, 'serving'));
  C.addFood(log, '2026-12-06', C.foodEntry(egg, 2, 'serving'));
  assert.deepStrictEqual(C.dayMore(log, '2026-12-06'), { totals: { fiber: 11, sodium: 4, sugar: 4 }, withMore: 2, foods: 3 });
  assert.deepStrictEqual(C.dayMore(log, '2026-12-05'), { totals: {}, withMore: 0, foods: 0 });
  assert.deepStrictEqual(C.MORE_NUTRIENTS.map(n => n.key), ['fiber', 'sugar', 'satFat', 'sodium', 'potassium', 'calcium', 'iron', 'cholesterol', 'vitaminC', 'vitaminD']);
  C.MORE_NUTRIENTS.forEach(n => assert.ok(n.label && n.unit, 'every number carries its unit'));
});

// ── 2.32.0: which build a phone runs, app errors, the chat cap ─────────────

test('compareVersions compares by number, and versionOlder never guesses', () => {
  assert.strictEqual(C.compareVersions('2.31.0', '2.32.0'), -1);
  assert.strictEqual(C.compareVersions('2.32.0', '2.31.9'), 1);
  assert.strictEqual(C.compareVersions('2.9.0', '2.10.0'), -1, 'by number, not by letter');
  assert.strictEqual(C.compareVersions('10.0.0', '9.99.99'), 1);
  assert.strictEqual(C.compareVersions('2.32', '2.32.0'), 0, 'a missing part is zero');
  assert.strictEqual(C.compareVersions('3', '2.99.99'), 1);
  assert.strictEqual(C.compareVersions(' 2.32.0 ', '2.32.0'), 0);
  for (const bad of ['', null, undefined, 'v2.32.0', '2.32.0-a1', '2..0', '2.32.0.1', 2.32, {}, 'latest']) {
    assert.strictEqual(C.compareVersions(bad, '2.32.0'), null, JSON.stringify(bad));
    assert.strictEqual(C.compareVersions('2.32.0', bad), null, JSON.stringify(bad));
    assert.strictEqual(C.versionOlder(bad, '2.32.0'), false, 'an app that says nothing is not told to update');
    assert.strictEqual(C.versionOlder('2.31.0', bad), false, 'no minimum set');
  }
  assert.strictEqual(C.versionOlder('2.31.0', '2.32.0'), true);
  assert.strictEqual(C.versionOlder('2.32.0', '2.32.0'), false);
  assert.strictEqual(C.versionOlder('2.33.0', '2.32.0'), false);
  assert.strictEqual(C.versionOlder(C.VERSION, C.VERSION), false);
});

test('the status says which build the phone runs, and the server reads it without ever refusing the day for it', () => {
  const st = statusState();
  const p = C.statusPayload(st, { today: '2026-09-21' });
  assert.strictEqual(p.core, C.VERSION);
  assert.strictEqual(p.build, null, 'the web app has no build number');
  assert.strictEqual(p.errors, null, 'a day with no errors');
  assert.strictEqual(p.v, 1, 'still version 1: an older server reads it as ever');
  assert.strictEqual(C.statusPayload(st, { today: '2026-09-21', build: '57' }).build, '57');
  assert.strictEqual(C.statusPayload(st, { today: '2026-09-21', build: 57 }).build, '57');
  assert.strictEqual(C.statusPayload(st, { today: '2026-09-21', build: '' }).build, null);

  const read = over => C.validateStatus(Object.assign(JSON.parse(JSON.stringify(p)), over));
  assert.strictEqual(read({}).status.core, C.VERSION);
  assert.strictEqual(read({ build: '1.0.2-57' }).status.build, '1.0.2-57');
  // An app from before 2.32.0 sends none of it.
  const old = JSON.parse(JSON.stringify(p));
  delete old.core; delete old.build; delete old.errors;
  const o = C.validateStatus(old);
  assert.strictEqual(o.ok, true);
  assert.deepStrictEqual([o.status.core, o.status.build, o.status.errors], [null, null, null]);
  // Anything off the shape reads as not said; the day's numbers still land.
  for (const bad of ['<script>', 'v2', 232, null, '2.32.0; DROP TABLE status', 'x'.repeat(40)]) {
    const r = read({ core: bad });
    assert.strictEqual(r.ok, true, JSON.stringify(bad));
    assert.strictEqual(r.status.core, null, JSON.stringify(bad));
    assert.strictEqual(r.status.streak, p.streak);
  }
  for (const bad of ['a b', '<b>', 'x'.repeat(25), {}, true]) assert.strictEqual(read({ build: bad }).status.build, null, JSON.stringify(bad));
});

test('app errors: a count for the day and the last message, cut short, reset when the day changes', () => {
  assert.strictEqual(C.errorLine('x is not defined', 'https://app.thebrofessor.coach/index.html?v=3#import=SECRET', 4521), 'x is not defined (index.html:4521)');
  assert.strictEqual(C.errorLine('Script error.', '', 0), 'Script error.');
  assert.strictEqual(C.errorLine('', 'beast-core.js', 0), 'Error (beast-core.js)');
  assert.strictEqual(C.errorLine(null), 'Error');
  assert.strictEqual(C.errorLine('two\n  lines\there', 'a/b/c.js', 7), 'two lines here (c.js:7)');
  const long = C.errorLine('many words '.repeat(60), 'index.html', 12);
  assert.ok(long.length > 150 && long.length <= C.ERROR_MAX);
  assert.match(long, / \(index\.html:12\)$/, 'the place is kept whole when the message is cut');
  assert.strictEqual(C.ERROR_MAX, 160);

  let e = C.noteError(undefined, '2026-12-06', 'first (index.html:1)');
  assert.deepStrictEqual(e, { date: '2026-12-06', count: 1, last: 'first (index.html:1)' });
  e = C.noteError(e, '2026-12-06', 'second');
  assert.deepStrictEqual(e, { date: '2026-12-06', count: 2, last: 'second' });
  assert.deepStrictEqual(C.errorsOn(e, '2026-12-06'), { count: 2, last: 'second' });
  assert.strictEqual(C.errorsOn(e, '2026-12-07'), null, 'yesterday\'s errors are not today\'s');
  assert.deepStrictEqual(C.noteError(e, '2026-12-07', 'third'), { date: '2026-12-07', count: 1, last: 'third' }, 'a new day starts again');
  assert.strictEqual(C.errorsOn(null, '2026-12-06'), null);
  assert.strictEqual(C.errorsOn({ date: '2026-12-06', count: 0, last: '' }, '2026-12-06'), null);
  assert.strictEqual(C.noteError({ date: '2026-12-06', count: 9999 }, '2026-12-06', 'x').count, 9999, 'the count stops somewhere');
  assert.strictEqual(C.noteError(null, '2026-12-06', 'y'.repeat(400)).last.length, 160);

  // What an error quotes may be the client's own words: none of it is kept.
  assert.strictEqual(C.errorLine('Unexpected token \'h\', "hello my secret words" is not valid JSON', 'index.html', 3),
    'Unexpected token "...", "..." is not valid JSON (index.html:3)');
  assert.strictEqual(C.errorLine('bad `my private note` here'), 'bad "..." here');
  assert.strictEqual(C.errorLine('bad “my private note” and ‘this too’ here'), 'bad "..." and "..." here');
  assert.strictEqual(C.errorLine("Cannot read properties of undefined (reading 'weight')", 'beast-core.js', 8),
    'Cannot read properties of undefined (reading "...") (beast-core.js:8)');
  assert.strictEqual(C.errorLine("can't find variable: x"), "can't find variable: x", 'an apostrophe is not a quote');
  // A quote that never closes (the browser cut the message) goes to the end.
  assert.strictEqual(C.errorLine('JSON Parse error: Unexpected identifier "hello my secret'), 'JSON Parse error: Unexpected identifier "..."');
  assert.strictEqual(C.errorLine("Unexpected token 'my secret"), 'Unexpected token "..."');
  // Anything token-like: 20 or more characters with no space.
  assert.strictEqual(C.errorLine('Bad code BMPLANZ:N4IgdghgtgpiBcIDKBXATgSwC4E8AOc8IA rest'), 'Bad code ... rest');
  assert.strictEqual(C.errorLine('m'.repeat(500), 'index.html', 12), '... (index.html:12)');
  assert.strictEqual(C.errorLine('a'.repeat(19) + ' ok'), 'a'.repeat(19) + ' ok', '19 is left alone');
  assert.strictEqual(C.errorLine('x', 'https://x.test/' + 'a'.repeat(60) + '.js', 5), 'x', 'a file name that long is not a file name');
  assert.doesNotMatch(C.errorLine('"…"'), /…/, 'three plain dots, never the ellipsis character');
  // Scrubbing what is already scrubbed changes nothing.
  for (const m of ['Unexpected token \'h\', "hello my secret words" is not valid JSON', 'x "unclosed and long ' + 'z'.repeat(300), 'many words '.repeat(60)]) {
    const once = C.errorLine(m, 'lz-string.min.js', 1);
    assert.strictEqual(C.scrubErrorLine(once), once, m.slice(0, 30));
    assert.match(once, / \(lz-string\.min\.js:1\)$/);
  }

  // In the status, and read back by the server.
  const st = statusState({ errors: e });
  assert.deepStrictEqual(C.statusPayload(st, { today: '2026-12-06' }).errors, { count: 2, last: 'second' });
  assert.strictEqual(C.statusPayload(st, { today: '2026-12-07' }).errors, null);
  const p = C.statusPayload(statusState(), { today: '2026-09-21' });
  const read = errors => C.validateStatus(Object.assign(JSON.parse(JSON.stringify(p)), { errors })).status.errors;
  assert.deepStrictEqual(read({ count: 3, last: 'boom (index.html:9)' }), { count: 3, last: 'boom (index.html:9)' });
  assert.deepStrictEqual(read({ count: 2.9, last: 'a\u0000b\nc' }), { count: 2, last: 'a b c' });
  assert.deepStrictEqual(read({ count: 1e9, last: 'z'.repeat(999) }), { count: 9999, last: '...' });
  assert.strictEqual(read({ count: 1, last: 'zz '.repeat(999) }).last.length, 160);
  // The server's side scrubs again: an old app, or anyone holding the
  // token, cannot put free text or a quoted secret in the coach's email.
  assert.deepStrictEqual(read({ count: 1, last: 'Unexpected token "hello my secret words" (index.html:9)' }), { count: 1, last: 'Unexpected token "..." (index.html:9)' });
  assert.deepStrictEqual(read({ count: 1, last: 'see https://evil.example/a/very/long/path?x=1 now' }), { count: 1, last: 'see ... now' });
  assert.deepStrictEqual(read({ count: 1, last: 'said \'call me on 555 0100\' (not a place)' }), { count: 1, last: 'said "..." (not a place)' });
  assert.strictEqual(C.scrubErrorLine(null), '');
  assert.deepStrictEqual(read({ count: 1, last: { toString() { return 'x'; } } }), { count: 1, last: '' });
  for (const none of [null, undefined, 'three', 3, { count: 0 }, { count: -1 }, { count: '4' }, { last: 'no count' }]) assert.strictEqual(read(none), null, JSON.stringify(none));
  assert.strictEqual(C.validateStatus(Object.assign(JSON.parse(JSON.stringify(p)), { errors: 'junk' })).ok, true, 'bad errors never refuse the day');
});

test('the day number: the start date is day 1, never below 1, and the status carries the same number', () => {
  assert.strictEqual(C.dayNumber('2026-09-01', '2026-09-01'), 1);
  assert.strictEqual(C.dayNumber('2026-09-01', '2026-09-21'), 21);
  assert.strictEqual(C.dayNumber('2026-09-01', '2026-08-31'), 1, 'the day before the start');
  assert.strictEqual(C.dayNumber('2026-09-01', '2026-08-01'), 1);
  assert.strictEqual(C.dayNumber('2026-03-01', '2026-03-09'), 9, 'across the clocks changing');
  const st = statusState();
  assert.strictEqual(C.statusPayload(st, { today: '2026-09-21' }).day, C.dayNumber('2026-09-01', '2026-09-21'));
  // A phone whose date is before the plan's start: day 1, not 0 or below.
  const early = C.statusPayload(st, { today: '2026-08-30' });
  assert.strictEqual(early.startDate, '2026-09-01');
  assert.strictEqual(early.day, 1);
  assert.strictEqual(C.validateStatus(early).ok, true, 'and the server takes it');
});

test('validateStatus: a start date up to 7 days after the status date is day 1; an old app\'s day 0 or -2 is taken too; further out is refused', () => {
  const base = C.statusPayload(statusState({ log: {} }), { today: '2026-08-30' });
  const read = over => C.validateStatus(Object.assign(JSON.parse(JSON.stringify(base)), over));
  assert.strictEqual(C.STATUS_START_AHEAD_DAYS, 7);
  // What an app before 2.32.0 sent: daysBetween + 1, unfloored.
  for (const [date, oldDay] of [['2026-08-31', 0], ['2026-08-30', -1], ['2026-08-29', -2], ['2026-08-25', -6]]) {
    const r = read({ date, day: oldDay, yesterday: null });
    assert.strictEqual(r.ok, true, date + ' ' + JSON.stringify(r));
    assert.strictEqual(r.status.day, 1);
    assert.strictEqual(r.status.startDate, '2026-09-01');
  }
  assert.strictEqual(read({ date: '2026-08-25', day: 1, yesterday: null }).status.day, 1, '7 days: the edge');
  assert.deepStrictEqual(read({ date: '2026-08-24', day: 1, yesterday: null }), { error: 'Bad startDate.' }, '8 days is refused');
  assert.deepStrictEqual(read({ date: '2026-08-24', day: -7, yesterday: null }), { error: 'Bad startDate.' });
  assert.deepStrictEqual(read({ date: '2026-01-01', day: 1, yesterday: null }), { error: 'Bad startDate.' });
  // On or after the start nothing has changed: a bad day is still a bad day.
  assert.deepStrictEqual(read({ date: '2026-09-02', day: -2, yesterday: null }), { error: 'Bad day.' });
  assert.strictEqual(read({ date: '2026-09-02', day: 2, yesterday: null }).status.day, 2);
  assert.deepStrictEqual(read({ date: '2026-09-02', day: 2, streak: 3, yesterday: null }), { error: 'Bad streak.' });
  // Before the start a streak is bounded by the days the date can be out by.
  assert.strictEqual(read({ date: '2026-08-30', day: 0, streak: 2, bestStreak: 7, yesterday: null }).ok, true);
  assert.deepStrictEqual(read({ date: '2026-08-30', day: 0, streak: 8, yesterday: null }), { error: 'Bad streak.' });
  assert.deepStrictEqual(read({ date: '2026-08-30', day: 0, bestStreak: 400, yesterday: null }), { error: 'Bad bestStreak.' });
  // No start date said: the day is read as before.
  assert.deepStrictEqual(read({ startDate: null, day: -2, yesterday: null }), { error: 'Bad day.' });
});

test('fieldChanged: a field holding anything but what was drawn into it', () => {
  const f = o => C.fieldChanged(o);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'text', value: 'a', defaultValue: 'a' }), false);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'text', value: 'ab', defaultValue: 'a' }), true);
  assert.strictEqual(f({ tagName: 'INPUT', value: '', defaultValue: '' }), false);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'number', value: '185.5' }), true, 'drawn empty, typed into');
  assert.strictEqual(f({ tagName: 'TEXTAREA', type: 'textarea', value: 'note', defaultValue: 'note' }), false);
  assert.strictEqual(f({ tagName: 'TEXTAREA', type: 'textarea', value: 'note more', defaultValue: 'note' }), true);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'checkbox', checked: true, defaultChecked: true, value: 'on' }), false);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'checkbox', checked: true, defaultChecked: false, value: 'on' }), true);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'radio', checked: false, defaultChecked: true }), true);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'file', files: [] }), false);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'file', files: [{}] }), true);
  assert.strictEqual(f({ tagName: 'INPUT', type: 'hidden', value: 'x', defaultValue: '' }), false);
  const opts = (...sel) => sel.map(([selected, defaultSelected]) => ({ selected, defaultSelected }));
  assert.strictEqual(f({ tagName: 'SELECT', type: 'select-one', selectedIndex: 0, options: opts([true, false], [false, false]) }), false, 'no option marked: the first shows');
  assert.strictEqual(f({ tagName: 'SELECT', type: 'select-one', selectedIndex: 1, options: opts([false, false], [true, false]) }), true);
  assert.strictEqual(f({ tagName: 'SELECT', type: 'select-one', selectedIndex: 1, options: opts([false, false], [true, true]) }), false);
  assert.strictEqual(f({ tagName: 'SELECT', multiple: true, options: opts([true, false], [true, true]) }), true);
  assert.strictEqual(f({ tagName: 'SELECT', options: [] }), false);
  assert.strictEqual(f(null), false);
});

test('the chat kept on the phone is the newest COACH_LOG_KEEP messages', () => {
  assert.strictEqual(C.COACH_LOG_KEEP, 400);
  const log = Array.from({ length: 450 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'm' + i, id: 'm' + i }));
  const kept = C.trimCoachLog(log);
  assert.strictEqual(kept.length, 400);
  assert.strictEqual(kept[0].id, 'm50');
  assert.strictEqual(kept[399].id, 'm449');
  assert.strictEqual(log.length, 450, 'the list handed in is not changed');
  const short = log.slice(0, 400);
  assert.strictEqual(C.trimCoachLog(short), short, 'at the cap nothing is cut');
  assert.deepStrictEqual(C.trimCoachLog(null), []);
  assert.deepStrictEqual(C.trimCoachLog('x'), []);
});

// ── 2.33.0: calories and macros worked out by code (methods 2 and 3) ───────
const INTAKE_190 = { sex: 'female', birthday: '1984-06-01', height: 66, weight: 190, goalWeight: 150, job: 'at a desk', daysPerWeek: '3' };
const targetsOf = over => C.nutritionTargets(Object.assign({}, INTAKE_190, over), '2026-12-07');

test('targets: the methods file\'s worked example comes out as it is written there', () => {
  const t = targetsOf();
  assert.strictEqual(t.ok, true);
  assert.deepStrictEqual([t.bmr, t.maintenance, t.percent, t.calories, t.protein, t.fat, t.carbs], [1540, 2118, -20, 1700, 150, 65, 130]);
  assert.strictEqual(t.carbs, Math.round((1700 - 150 * 4 - t.fat * 9) / 4 / 5) * 5, 'carbs are the calories left');
  assert.ok(t.working.every(w => /calories|percent| g\b/.test(w)), 'every line of the working carries its unit');
});

test('targets: the deficit row follows the pounds to lose, the pace moves it one row, a test caps it', () => {
  assert.strictEqual(targetsOf({ goalWeight: 130 }).percent, -25, 'more than 50 lbs');
  assert.strictEqual(targetsOf({ goalWeight: 150 }).percent, -20, '20 to 50 lbs');
  assert.strictEqual(targetsOf({ goalWeight: 180 }).percent, -15, 'under 20 lbs');
  assert.strictEqual(targetsOf({ goalWeight: 150, cutPace: 'aggressive' }).percent, -25);
  assert.strictEqual(targetsOf({ goalWeight: 130, cutPace: 'aggressive' }).percent, -25, 'the top row stays');
  assert.strictEqual(targetsOf({ goalWeight: 150, cutPace: 'slow' }).percent, -15);
  assert.strictEqual(targetsOf({ goalWeight: 180, cutPace: 'slow' }).percent, -10, 'slow in the bottom row');
  assert.strictEqual(targetsOf({ goalWeight: 130, testYes: 'yes' }).percent, -15, 'test prep never more than 15');
});

test('targets: a gain, maintenance, the activity rows and the floor', () => {
  assert.strictEqual(targetsOf({ goalWeight: 200 }).percent, 10);
  assert.strictEqual(targetsOf({ goalWeight: 200, bulkStyle: 'stay lean' }).percent, 5);
  assert.strictEqual(targetsOf({ goalWeight: 200, experience: '2+ years on a program' }).percent, 5);
  const hold = targetsOf({ goalWeight: '' });
  assert.strictEqual(hold.percent, 0);
  assert.strictEqual(hold.protein, 190, 'no goal weight: protein from the current weight');
  assert.ok(hold.notes.length);
  assert.strictEqual(targetsOf({ daysPerWeek: '2' }).multiplier, 1.2);
  assert.strictEqual(targetsOf({ daysPerWeek: '4' }).multiplier, 1.375);
  assert.strictEqual(targetsOf({ daysPerWeek: '5' }).multiplier, 1.55);
  assert.strictEqual(targetsOf({ job: 'on my feet', daysPerWeek: '2' }).multiplier, 1.55);
  assert.strictEqual(targetsOf({ job: 'physical: lifting, carrying' }).multiplier, 1.725);
  assert.strictEqual(targetsOf({ job: 'driving', daysPerWeek: '3' }).multiplier, 1.375, 'driving is a desk job');
  // A small woman on an aggressive cut lands under the floor.
  const low = targetsOf({ weight: 150, goalWeight: 95, height: 60, daysPerWeek: '2' });
  assert.strictEqual(low.calories, 1200);
  assert.ok(low.notes.some(n => /floor/.test(n)));
  const man = C.nutritionTargets({ sex: 'male', birthday: '1960-01-01', height: 64, weight: 190, goalWeight: 130, daysPerWeek: '2' }, '2026-12-07');
  assert.strictEqual(man.calories, 1500, 'the floor for men');
});

test('targets: what is missing is named, and nothing is guessed', () => {
  const t = C.nutritionTargets({ weight: 190 }, '2026-12-07');
  assert.strictEqual(t.ok, false);
  assert.deepStrictEqual(t.missing, ['height', 'date of birth', 'sex']);
  assert.strictEqual(C.nutritionTargets(null).ok, false);
  assert.strictEqual(targetsOf({ birthday: '1984-12-08' }).bmr, targetsOf({ birthday: '1985-06-01' }).bmr, 'a birthday tomorrow is still last year\'s age');
});

test('targets: the kept numbers are tidied, and the coach\'s block says to use them as they are', () => {
  assert.strictEqual(C.normalizeTargets(null), null);
  assert.strictEqual(C.normalizeTargets({ calories: 1700 }), null, 'calories alone are not targets');
  assert.strictEqual(C.normalizeTargets({ calories: -5, protein: 150 }), null);
  assert.deepStrictEqual(C.normalizeTargets({ calories: '1700', protein: 150.4, fat: 'x', by: 'coach', extra: 1 }),
    { calories: 1700, protein: 150, fat: 0, carbs: 0, by: 'coach' });
  const lines = C.targetsLines({ calories: 2950, protein: 210, fat: 65, carbs: 380 });
  assert.match(lines[0], /^TARGETS .*do not work them out again/);
  assert.deepStrictEqual(lines.slice(1), ['Calories: 2,950 a day', 'Protein: 210 g a day', 'Fat: about 65 g a day (a guide)', 'Carbs: about 380 g a day (a guide)']);
  assert.deepStrictEqual(C.targetsLines(null), []);
});

test('targets: a plan\'s meals are added up a day at a time and held against them', () => {
  // addedAt is fixed, so the week of 7 Dec 2026 still counts after that day
  // has passed. Without it, a meal is treated as added today and drops off
  // any earlier date.
  const meal = (name, calories, protein, over) => Object.assign({
    name, kind: 'meal', group: 'Lunch', detail: { food: 'x', calories, protein }, addedAt: '2026-01-01'
  }, over);
  const items = C.normalizeItems([
    meal('Oats', 600, 40), meal('Chicken and rice', 700, 60), meal('Steak', 400, 50),
    meal('Protein shake, post-workout', 300, 50, { freq: 'weekly', days: [0, 2, 4] }),
    { name: 'Squat', kind: 'exercise' }
  ]);
  const rows = C.mealDayCheck(items, { calories: 1700, protein: 150 }, '2026-12-07');
  assert.deepStrictEqual(rows.map(r => r.day), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.deepStrictEqual([rows[1].meals, rows[1].calories, rows[1].protein, rows[1].ok], [3, 1700, 150, true]);
  assert.deepStrictEqual([rows[0].meals, rows[0].calories, rows[0].protein, rows[0].ok], [4, 2000, 200, false], 'a training day runs over');
  assert.strictEqual(C.mealDayCheck(items, { calories: 1740, protein: 158 }, '2026-12-07')[1].ok, true, 'within 50 calories and 10 g');
  assert.strictEqual(C.mealDayCheck(items, { calories: 1760, protein: 150 }, '2026-12-07')[1].ok, false);
  assert.strictEqual(C.mealDayCheck(items, null, '2026-12-07')[1].ok, null, 'no targets: totals only');
  assert.deepStrictEqual(C.mealDayCheck([{ name: 'Squat', kind: 'exercise' }], { calories: 1700, protein: 150 }), [], 'no meals, nothing to say');
});

test('a food with a serving starts at one serving; one without stays at 100 g', () => {
  const withServing = C.cleanFood({
    name: 'Rolled oats', src: 'usda',
    per100: { calories: 379, protein: 13.2, carbs: 67.7, fat: 6.5 },
    serving: { grams: 40, label: '1/2 cup' }
  });
  assert.deepStrictEqual(C.foodDefaultAmount(withServing), { unit: 'serving', qty: 1 });
  const noServing = C.cleanFood({
    name: 'Chicken breast, cooked', src: 'usda',
    per100: { calories: 165, protein: 31, carbs: 0, fat: 3.6 }
  });
  assert.deepStrictEqual(C.foodDefaultAmount(noServing), { unit: 'g', qty: 100 });
  const typed = C.cleanFood({ name: 'Protein bar', own: { calories: 200, protein: 20, carbs: 22, fat: 7 } });
  assert.deepStrictEqual(C.foodDefaultAmount(typed), { unit: 'serving', qty: 1 });
  assert.deepStrictEqual(C.foodDefaultAmount(null), { unit: 'g', qty: 100 });
});

// ── 2.34.0: lifting programs (Chris, 2026-12-07: "a library of programs. That I can pick from") ──
const UPPER_LOWER = {
  id: 'p1', name: 'Upper / Lower', forWho: 'Four days a week in a full gym',
  sessions: [
    { name: 'Upper A', exercises: ['Dumbbell bench press', 'Cable row', 'Seated overhead press', 'Cable lateral raise'], core: ['Crunches', 'Reverse crunches'] },
    { name: 'Lower A', lower: true, exercises: ['Leg press', 'Romanian deadlift', 'Leg curl', 'Standing calf raise'], core: ['Half Bosu ball crunches', 'Half Bosu ball side planks'] },
    { name: 'Upper B', exercises: ['Incline dumbbell press', 'Chest-supported row', 'Assisted pull-up', 'Lateral raise'], core: ['Side plank', 'Hollow hold'] },
    { name: 'Lower B', lower: true, exercises: ['Trap-bar deadlift', 'Leg extension', 'Seated calf raise'], core: ['Sit-ups', 'Reverse crunches'] }
  ]
};

test('programs: a program is rebuilt field by field, and the week defaults to each session once', () => {
  const p = C.normalizeProgram(Object.assign({ junk: 1 }, UPPER_LOWER));
  assert.deepStrictEqual(Object.keys(p).sort(), ['equipment', 'forWho', 'goal', 'id', 'kind', 'level', 'name', 'part', 'retired', 'series', 'sessions', 'week']);
  assert.deepStrictEqual(p.week, [0, 1, 2, 3]);
  assert.strictEqual(C.programDays(p), 4);
  assert.strictEqual(p.sessions[1].lower, true);
  assert.strictEqual(p.sessions[0].lower, false);
  assert.deepStrictEqual(C.programProblems(p), []);
  const twice = C.normalizeProgram({ name: 'PPL twice', sessions: [{ name: 'Push', exercises: ['Bench press'] }, { name: 'Pull', exercises: ['Lat pulldown'] }], week: [0, 1, 0, 1, 9, -1, 'x'] });
  assert.deepStrictEqual(twice.week, [0, 1, 0, 1], 'an entry that names no session is dropped');
  assert.deepStrictEqual(C.normalizeProgram(null).sessions, []);
});

test('programs: what stops a save is said in plain words', () => {
  const said = raw => C.programProblems(raw).join(' | ');
  assert.match(said({}), /Give the program a name/);
  assert.match(said({ name: 'X' }), /at least one session/);
  assert.match(said({ name: 'X', sessions: [{ name: '', exercises: ['Squat'] }] }), /Session 1 needs a name/);
  assert.match(said({ name: 'X', sessions: [{ name: 'Legs', exercises: [] }] }), /Legs needs at least one exercise/);
  assert.match(said({ name: 'X', sessions: [{ name: 'Legs', exercises: ['Squat'], core: ['Crunches'] }] }), /Give two, or none/);
  assert.match(said({ name: 'X', sessions: [{ name: 'Legs', exercises: ['Squat'] }, { name: 'legs', exercises: ['Squat'] }] }), /Two sessions are named/);
  assert.match(said({ name: 'X', sessions: [{ name: 'Push', exercises: ['Bench press'] }, { name: 'Pull', exercises: ['Curls'] }], week: [0, 0] }), /Pull is not in the training week/);
});

test('programs: the items follow the session rules of methods section 4', () => {
  const r = C.programItems(UPPER_LOWER, [3, 0, 1, 4]);
  assert.strictEqual(r.ok, true);
  const of = g => r.items.filter(i => i.group === g);
  const upper = of('Upper A'), lower = of('Lower A'), lowerB = of('Lower B');
  assert.deepStrictEqual(upper.map(i => i.name), ['Band warm-up', 'Dumbbell bench press', 'Cable row', 'Seated overhead press', 'Cable lateral raise',
    'Core: Crunches / Reverse crunches, set 1', 'Core: Crunches / Reverse crunches, set 2', 'Core: Crunches / Reverse crunches, set 3']);
  assert.ok(upper.every(i => i.freq === 'weekly' && JSON.stringify(i.days) === '[0]'), 'the first session lands on the first day picked');
  assert.deepStrictEqual(of('Upper B')[0].days, [3]);
  assert.deepStrictEqual(lower.map(i => i.name).slice(0, 3), ['Band warm-up', 'Slant board squats', 'Leg press'], 'slant board squats come before the main lift');
  assert.strictEqual(lower.filter(i => /^Core: /.test(i.name)).length, 4, 'slant board squats count as an exercise for core sets');
  assert.strictEqual(lowerB.filter(i => /^Core: /.test(i.name)).length, 3, 'Lower B is three exercises plus slant board squats');
  // Core: the warm-up, slant board squats, the main lift and calves. Nothing else.
  assert.deepStrictEqual(lower.filter(i => i.core).map(i => i.name), ['Band warm-up', 'Slant board squats', 'Leg press', 'Standing calf raise']);
  assert.deepStrictEqual(upper.filter(i => i.core).map(i => i.name), ['Band warm-up', 'Dumbbell bench press']);
  // Two work sets; the main lift starts at 8 reps, the rest at 12.
  const main = upper[1], next = upper[2];
  assert.deepStrictEqual(main.detail, { metric: 'sets_reps_weight', target: { sets: 2, reps: 8 } });
  assert.deepStrictEqual(next.detail.target, { sets: 2, reps: 12 });
  assert.match(main.notes, /3 to 4 sets of 5 to 8 reps.*2 work sets of 8 to 15 reps/);
  assert.match(next.notes, /1 to 2 sets of 5 to 8 reps.*2 work sets of 12 to 20 reps/);
  assert.deepStrictEqual(upper[0].detail, { metric: 'duration', target: { minutes: 8 } });
  assert.match(of('Upper B').filter(i => /^Core: /.test(i.name))[0].notes, /20 to 30 seconds/, 'two holds are timed');
  assert.match(lower.filter(i => /^Core: /.test(i.name))[0].notes, /10 to 15 reps, or 20 to 30 seconds/);
  assert.ok(r.items.every(i => i.id === undefined), 'a program writes no ids');
  // Every item is one the core accepts as it is.
  r.items.forEach(i => { const n = C.normalizeItem(i); assert.strictEqual(n.kind, i.kind); assert.strictEqual(n.core, i.core); assert.deepStrictEqual(n.days, i.days); });
});

test('programs: a session used twice a week is one set of items on both days', () => {
  const ppl = { name: 'PPL twice', sessions: [{ name: 'Push', exercises: ['Bench press', 'Overhead press'] }, { name: 'Pull', exercises: ['T-bar row', 'Curls'] },
    { name: 'Legs', lower: true, exercises: ['Squat', 'Standing calf raise'] }], week: [0, 1, 2, 0, 1, 2] };
  const r = C.programItems(ppl, [0, 1, 2, 3, 4, 5]);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.items.filter(i => i.name === 'Bench press').map(i => i.days), [[0, 3]]);
  assert.deepStrictEqual(r.items.filter(i => i.name === 'Squat')[0].days, [2, 5]);
  assert.strictEqual(r.items.filter(i => /^Core: /.test(i.name)).length, 0, 'no core movements given, no core sets');
  assert.strictEqual(C.programWeekText(ppl, [0, 1, 2, 3, 4, 5]), 'Mon Push, Tue Pull, Wed Legs, Thu Push, Fri Pull, Sat Legs');
  assert.strictEqual(C.programWeekText(ppl), 'Push, Pull, Legs, Push, Pull, Legs');
});

test('programs: the wrong number of days is refused, in words', () => {
  const r = C.programItems(UPPER_LOWER, [0, 1, 3]);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.items, []);
  assert.match(r.errors[0], /Upper \/ Lower is 4 training days a week\. Pick 4 days\./);
  assert.strictEqual(C.programItems(UPPER_LOWER, [0, 0, 1, 3]).ok, false, 'a repeated day is one day');
  assert.strictEqual(C.programItems({ name: '' }, [0]).ok, false);
});

test('programs: the block for the coach names each day, its main lift and its core', () => {
  const lines = C.programLines(UPPER_LOWER, [0, 1, 3, 4]);
  assert.strictEqual(lines[0], 'PROGRAM MY BOSS PICKED: Upper / Lower, 4 training days a week');
  assert.strictEqual(lines[2], 'Tue: Lower A (lower day). Leg press (main lift), Romanian deadlift, Leg curl, Standing calf raise. Core between exercises: Half Bosu ball crunches, Half Bosu ball side planks.');
  assert.match(C.programLines(UPPER_LOWER)[1], /^Day 1: Upper A\./);
  assert.deepStrictEqual(C.programLines({ name: 'Empty' }), []);
});

test('programs: putting one in a plan replaces the lifting and nothing else', () => {
  const have = C.normalizeItems([
    { id: 'wake', name: 'Wake up', kind: 'habit', group: 'Morning', freq: 'daily' },
    { id: 'z2', name: 'Zone 2, fasted', kind: 'habit', group: 'Morning', freq: 'daily' },
    { id: 'bw', name: 'Band warm-up', kind: 'exercise', group: 'Push Day', freq: 'weekly', days: [0], detail: { metric: 'duration', target: { minutes: 8 } } },
    { id: 'bp', name: 'Bench press', kind: 'exercise', group: 'Push Day', freq: 'weekly', days: [0], detail: { metric: 'sets_reps_weight', target: { sets: 2, reps: 8, weight: 135 } } },
    { id: 'c1', name: 'Core: Crunches / Reverse crunches, set 1', kind: 'habit', group: 'Push Day', core: false, freq: 'weekly', days: [0] },
    { id: 'run', name: '1.5 mile run', kind: 'exercise', group: 'Conditioning', freq: 'weekly', days: [2], detail: { metric: 'distance_time', target: {} } },
    { id: 'lunch', name: 'Lunch', kind: 'meal', group: 'Lunch', freq: 'daily', detail: { food: 'Chicken and rice', calories: 600, protein: 50 } },
    { id: 'floss', name: 'Floss', kind: 'habit', group: 'Evening', freq: 'daily' }
  ]);
  assert.strictEqual(C.isLiftItem(have[3]), true);
  assert.strictEqual(C.isLiftItem(have[5]), false, 'a run is not lifting');
  assert.strictEqual(C.isLiftItem(have[1]), false);
  const prog = C.programItems({ name: 'One day', sessions: [{ name: 'Push', exercises: ['Bench press', 'Overhead press'], core: ['Crunches', 'Reverse crunches'] }] }, [0]).items;
  const incoming = C.withProgram(have, prog);
  assert.deepStrictEqual(incoming.map(i => i.name), ['Wake up', 'Zone 2, fasted', 'Band warm-up', 'Bench press', 'Overhead press',
    'Core: Crunches / Reverse crunches, set 1', '1.5 mile run', 'Lunch', 'Floss'], 'the program sits where the old lifting was');
  const m = C.mergeDraft(have, incoming, '2026-12-07');
  assert.deepStrictEqual(m.added, ['Overhead press']);
  assert.deepStrictEqual(m.removed, []);
  assert.deepStrictEqual(m.kept.sort(), ['1.5 mile run', 'Floss', 'Lunch', 'Wake up', 'Zone 2, fasted']);
  const bench = m.items.filter(i => i.name === 'Bench press')[0];
  assert.strictEqual(bench.id, 'bp', 'an exercise the client already had keeps its id and its history');
  assert.strictEqual(bench.group, 'Push');
  assert.strictEqual(m.items.filter(i => i.name === 'Lunch')[0].detail.calories, 600, 'a meal passes through untouched');
  // A plan with no lifting yet: the program goes at the end.
  const none = C.withProgram(have.filter(i => i.group !== 'Push Day'), prog);
  assert.strictEqual(none[none.length - 1].name, 'Core: Crunches / Reverse crunches, set 1');
});

// ── 2.35.0: an exercise's own sets, reps and note (Chris, 2026-12-07) ──
test('an exercise line is read: its own sets and reps, a range, a note, and a plain name', () => {
  const ex = l => C.programExercise(l);
  const none = { sets: 0, style: '', reps: 0, repsTo: 0, seconds: 0, secondsTo: 0, eachSide: false, note: '', bad: false };
  const is = (line, want) => assert.deepStrictEqual(ex(line), Object.assign({}, none, want), line);
  is('Leg press: 3 x 10 | Feet high', { name: 'Leg press', sets: 3, style: 'reps', reps: 10, note: 'Feet high' });
  is(' Lateral raise :3x12-15 ', { name: 'Lateral raise', sets: 3, style: 'reps', reps: 12, repsTo: 15 });
  is('Cable row: 4 sets of 8 to 10 reps', { name: 'Cable row', sets: 4, style: 'reps', reps: 8, repsTo: 10 });
  is('Leg curl | Slow on the way down', { name: 'Leg curl', note: 'Slow on the way down' });
  is('Squat', { name: 'Squat' });
  // A hyphen in a name is only a hyphen: the colon and the bar do the work.
  is('T-bar row: 3 x 10 | Close-grip handle', { name: 'T-bar row', sets: 3, style: 'reps', reps: 10, note: 'Close-grip handle' });
  is('Single-arm row', { name: 'Single-arm row' });
  // The other ways Chris writes a set (2026-12-07), and how the client reads each.
  const reads = (line, tidy, words) => {
    assert.strictEqual(C.programExerciseLine(ex(line)), tidy, line);
    assert.strictEqual(C.programExerciseWords(ex(line)), words, line);
  };
  reads('Push-up: 3 x 10', 'Push-up: 3 x 10', 'Then 3 work sets of 10 reps.');
  reads('Push-up: 3 x 8-12', 'Push-up: 3 x 8-12', 'Then 3 work sets of 8 to 12 reps.');
  reads('Push-up: 3 x AMRAP', 'Push-up: 3 x AMRAP', 'Then 3 work sets of as many reps as possible.');
  reads('Push-up: 3 x amrap', 'Push-up: 3 x AMRAP', 'Then 3 work sets of as many reps as possible.');
  reads('Plank: 3 x 30 sec', 'Plank: 3 x 30 sec', 'Then 3 work sets of 30 seconds.');
  reads('Plank: 3 x 30-45 seconds', 'Plank: 3 x 30-45 sec', 'Then 3 work sets of 30 to 45 seconds.');
  reads('Curls: 4 x to failure', 'Curls: 4 x to failure', 'Then 4 work sets to failure.');
  reads('Curls: 1 x failure', 'Curls: 1 x to failure', 'Then 1 work set to failure.');
  reads('Single-arm row: 3 x 8-10 each side', 'Single-arm row: 3 x 8-10 each side', 'Then 3 work sets of 8 to 10 reps on each side.');
  reads('Side plank: 2 x 20 sec per side', 'Side plank: 2 x 20 sec each side', 'Then 2 work sets of 20 seconds on each side.');
  assert.strictEqual(C.programExerciseWords(ex('Squat')), '');
  for (const bad of ['Bench press: heavy', 'Bench press: 0 x 10', 'Bench press: 11 x 10', 'Bench press: 3 x 0', 'Bench press: 3 x 12-10', 'Bench press: 3 x 500',
    'Bench press: 3 x lots', 'Plank: 3 x 0 sec', 'Plank: 3 x 700 sec', 'Plank: 3 x 45-30 sec']) {
    assert.strictEqual(ex(bad).bad, true, bad);
  }
  // Written back tidy, and reading that gives the same again.
  for (const l of ['Leg press: 3 x 10 | Feet high', 'Lateral raise: 3 x 12-15', 'Leg curl | Slow', 'Squat']) {
    assert.strictEqual(C.programExerciseLine(ex(l)), l);
  }
  assert.strictEqual(ex('x'.repeat(200) + ' | ' + 'n'.repeat(300)).note.length, 140);
});

test('a program keeps an exercise\'s own numbers, and says so when they are not readable', () => {
  const p = { name: 'Mine', sessions: [{ name: 'Legs', lower: true, exercises: ['Leg press: 3 x 10 | Feet high', 'Leg curl:  1x1', 'Seated calf raise: 3 x 12-15', 'Leg extension'] }] };
  assert.deepStrictEqual(C.normalizeProgram(p).sessions[0].exercises, ['Leg press: 3 x 10 | Feet high', 'Leg curl: 1 x 1', 'Seated calf raise: 3 x 12-15', 'Leg extension']);
  assert.deepStrictEqual(C.programProblems(p), []);
  const items = C.programItems(p, [0]).items;
  const by = n => items.find(i => i.name === n);
  assert.deepStrictEqual(by('Leg press').detail, { metric: 'sets_reps_weight', target: { sets: 3, reps: 10 } });
  assert.strictEqual(by('Leg press').notes, 'Warm-up: 3 to 4 sets of 5 to 8 reps, starting very light and climbing. Then 3 work sets of 10 reps. Feet high.');
  assert.strictEqual(by('Leg press').core, true, 'the main lift is still core');
  assert.strictEqual(by('Leg curl').notes, 'Warm-up: 1 to 2 sets of 5 to 8 reps. Then 1 work set of 1 rep.');
  assert.deepStrictEqual(by('Seated calf raise').detail.target, { sets: 3, reps: 12 });
  assert.match(by('Seated calf raise').notes, /Then 3 work sets of 12 to 15 reps\.$/);
  assert.strictEqual(by('Seated calf raise').core, true, 'calves are core by name, not by line');
  // One without numbers keeps the session rule.
  assert.deepStrictEqual(by('Leg extension').detail.target, { sets: 2, reps: 12 });
  assert.strictEqual(by('Leg extension').notes, C.PROGRAM_WORDING ? C.PROGRAM_WORDING.rest : by('Leg extension').notes);
  // Every item still passes the plan's own check.
  for (const it of items) assert.ok(C.normalizeItem(Object.assign({ id: C.newId ? C.newId() : 'x1' }, it)), it.name);
  // The coach is told the numbers.
  assert.match(C.programLines(p, [0])[1], /Leg press \(main lift\) 3 x 10 \[Feet high\], Leg curl 1 x 1, Seated calf raise 3 x 12-15, Leg extension\./);
  assert.strictEqual(C.programProblems({ name: 'M', sessions: [{ name: 'Lower A', exercises: ['Bench press: heavy'] }] })[0],
    'Lower A, "Bench press: heavy": write the sets and reps after the colon, like 3 x 10, 3 x 8-12, 3 x AMRAP or 3 x 30 sec.');
});

test('a program writes each kind of set the way the app tracks it, with one warm-up wording', () => {
  const p = { name: 'Styles', sessions: [{ name: 'A', exercises: ['Bench press: 3 x 8-10', 'Push-up: 3 x AMRAP', 'Curls: 2 x to failure', 'Plank: 3 x 90 sec | Squeeze', 'Single-arm row: 3 x 10 each side', 'Lat pulldown'] }] };
  const made = C.programItems(p, [2]);
  assert.strictEqual(made.ok, true);
  const by = n => made.items.find(i => i.name === n);
  const main = 'Warm-up: 3 to 4 sets of 5 to 8 reps, starting very light and climbing.', rest = 'Warm-up: 1 to 2 sets of 5 to 8 reps.';
  assert.strictEqual(by('Bench press').notes, main + ' Then 3 work sets of 8 to 10 reps.');
  assert.strictEqual(by('Push-up').notes, rest + ' Then 3 work sets of as many reps as possible.');
  assert.deepStrictEqual(by('Push-up').detail, { metric: 'sets_reps_weight', target: { sets: 3 } });
  assert.strictEqual(by('Curls').notes, rest + ' Then 2 work sets to failure.');
  assert.strictEqual(by('Single-arm row').notes, rest + ' Then 3 work sets of 10 reps on each side.');
  // The same warm-up words on an exercise that keeps the session rule.
  assert.strictEqual(by('Lat pulldown').notes, rest + ' Then 2 work sets of 12 to 20 reps.');
  assert.strictEqual(C.programItems({ name: 'S', sessions: [{ name: 'A', exercises: ['Squat'] }] }, [0]).items[1].notes, main + ' Then 2 work sets of 8 to 15 reps.');
  // A timed set is tracked as a time, with no warm-up reps and no reps in reserve.
  assert.deepStrictEqual(by('Plank').detail, { metric: 'sets_duration', target: { sets: 3, minutes: 1, seconds: 30 } });
  assert.strictEqual(by('Plank').notes, '3 work sets of 90 seconds. Squeeze.');
  // "Reps in reserve" is not said beside a set taken to its end.
  assert.strictEqual(by('Bench press').trainerNotes, 'Two or three reps in reserve.');
  assert.strictEqual(by('Lat pulldown').trainerNotes, 'Two or three reps in reserve.');
  for (const n of ['Push-up', 'Curls', 'Plank']) assert.ok(!by(n).trainerNotes, n);
  // Every item passes the plan's own check and survives it whole.
  const kept = C.normalizeItems(made.items.map((it, i) => Object.assign({ id: 'x' + i }, it)));
  assert.strictEqual(kept.length, made.items.length);
  assert.deepStrictEqual(kept.find(i => i.name === 'Plank').detail.target, { sets: 3, minutes: 1, seconds: 30 });
  assert.match(C.programLines(p, [2])[1], /Bench press \(main lift\) 3 x 8-10, Push-up 3 x AMRAP, Curls 2 x to failure, Plank 3 x 90 sec \[Squeeze\], Single-arm row 3 x 10 each side, Lat pulldown\./);
});

test('a session holds twenty exercises, and still two core movements', () => {
  const p = C.normalizeProgram({ name: 'Long', sessions: [{ name: 'A', exercises: Array.from({ length: 23 }, (x, i) => 'Lift ' + (i + 1)), core: ['a', 'b', 'c'] }] });
  assert.strictEqual(p.sessions[0].exercises.length, 20);
  assert.strictEqual(p.sessions[0].core.length, 2);
  const items = C.programItems(p, [0]).items;
  assert.strictEqual(items.filter(i => i.kind === 'exercise').length, 21, 'the band warm-up and twenty lifts');
  assert.strictEqual(items.filter(i => /^Core:/.test(i.name)).length, 19, 'a core set for each gap');
});

// ── Brofessor briefing, food card, meter, unsent (2.38.0) ─────────────────

test('the briefing is built from the day, the protein gap, the next meal and the weigh-in', () => {
  const open = C.coachBriefing({
    day: 12, streak: 5, proteinEaten: 98, proteinTarget: 180,
    meal: 'Lunch', weighIn: 'tomorrow', hour: 18
  });
  assert.deepStrictEqual(open.protein, { eaten: 98, target: 180 });
  assert.strictEqual(open.mealLine, 'Lunch not ticked yet');
  assert.strictEqual(open.weighLine, 'Weigh-in tomorrow');
  assert.strictEqual(open.prompt, 'Want me to fix the protein gap?');
  assert.deepStrictEqual(open.chips, ['Fix my protein', 'I skipped lunch', "What's for dinner?"]);

  const met = C.coachBriefing({ proteinEaten: 180, proteinTarget: 180, meal: '', weighIn: '', hour: 12 });
  assert.strictEqual(met.protein.eaten, 180);
  assert.strictEqual(met.prompt, '');
  assert.strictEqual(met.mealLine, '');
  assert.strictEqual(met.weighLine, '');
  assert.ok(!met.chips.includes('Fix my protein'));
  assert.ok(met.chips.includes("What's for lunch?"));
  assert.strictEqual(met.chips.length, 3);

  const morning = C.coachBriefing({ proteinEaten: 0, proteinTarget: 0, hour: 8 });
  assert.strictEqual(morning.protein, null, 'no protein target on the plan, so no bar');
  assert.ok(morning.chips.includes("What's for breakfast?"));

  const waiting = C.coachBriefing({ waiting: true, proteinEaten: 0, proteinTarget: 40, meal: 'Lunch', hour: 18 });
  assert.deepStrictEqual(waiting.chips, [
    'What happens next?',
    'What can I start on while I wait?',
    'Look at my goals. Are they good ones?'
  ]);
  assert.strictEqual(waiting.prompt, '');
  assert.strictEqual(waiting.mealLine, '');
});

test('the next unticked meal is the earliest one still open, and a weigh-in line only exists when one is scheduled', () => {
  const today = '2026-12-09'; // Wednesday
  const breakfast = item({ id: 'b', name: 'Eggs', kind: 'meal', group: 'Breakfast', dueBy: '08:00', detail: { food: 'eggs', calories: 400, protein: 30 } });
  const lunch = item({ id: 'l', name: 'Chicken', kind: 'meal', group: 'Lunch', dueBy: '12:30', detail: { food: 'chicken', calories: 600, protein: 50 } });
  const dinner = item({ id: 'd', name: 'Salmon', kind: 'meal', group: 'Dinner', dueBy: '18:30', detail: { food: 'salmon', calories: 700, protein: 45 } });
  const log = {};
  C.markDone(log, breakfast, today, true);
  assert.strictEqual(C.nextMealLabel([dinner, breakfast, lunch], log, today), 'Lunch');
  C.markDone(log, lunch, today, true);
  assert.strictEqual(C.nextMealLabel([breakfast, lunch, dinner], log, today), 'Dinner');
  C.markDone(log, dinner, today, true);
  assert.strictEqual(C.nextMealLabel([breakfast, lunch, dinner], log, today), '');

  const daily = item({ id: 'w', name: 'Weigh-in', kind: 'habit' });
  assert.strictEqual(C.weighInWhen([daily], {}, today), 'today');
  const done = {};
  C.markDone(done, daily, today, true);
  assert.strictEqual(C.weighInWhen([daily], done, today), 'tomorrow');
  const friday = item({ id: 'w2', name: 'Weigh in', kind: 'habit', freq: 'weekly', days: [4] });
  assert.strictEqual(C.weighInWhen([friday], {}, today), 'Friday');
  assert.strictEqual(C.weighInWhen([breakfast], {}, today), '', 'a plan with no weigh-in has no line');
});

test('a food card scales calories and macros from the original amount, in whole steps or halves', () => {
  const eggs = C.scaleCoachFood({ name: 'Eggs', amount: '2 eggs', calories: 140, protein: 12, carbs: 1, fat: 10 }, 2);
  assert.strictEqual(eggs.qty, 2);
  assert.strictEqual(eggs.step, 1);
  assert.strictEqual(eggs.calories, 140);
  const three = C.scaleCoachFood(eggs, 3);
  assert.strictEqual(three.amount, '3 eggs');
  assert.strictEqual(three.calories, 210);
  assert.strictEqual(three.protein, 18);
  const back = C.scaleCoachFood(three, 2);
  assert.strictEqual(back.calories, 140, 'scaling returns to the original estimate');
  assert.strictEqual(back.protein, 12);
  const floored = C.scaleCoachFood(eggs, 0);
  assert.strictEqual(floored.qty, 1, 'a count does not go below one');

  const avo = C.scaleCoachFood({ name: 'Avocado', amount: '1/2', calories: 120, protein: 1.5, carbs: 6, fat: 11 }, 0.5);
  assert.strictEqual(avo.step, 0.5);
  assert.strictEqual(avo.qty, 0.5);
  assert.strictEqual(C.formatCoachQty(0.5), '½');
  assert.strictEqual(C.formatCoachQty(1.5), '1½');
  const whole = C.scaleCoachFood(avo, 1);
  assert.strictEqual(whole.calories, 240);
  assert.strictEqual(whole.protein, 3);
  assert.strictEqual(whole.fat, 22);
  const halfAgain = C.scaleCoachFood(whole, 0.5);
  assert.strictEqual(halfAgain.calories, 120);
  assert.strictEqual(C.scaleCoachFood(avo, 0).qty, 0.5, 'a half does not go below a half');

  const unicode = C.parseCoachAmount('½ avocado');
  assert.strictEqual(unicode.qty, 0.5);
  assert.strictEqual(unicode.step, 0.5);
  assert.strictEqual(unicode.rest, 'avocado');
  const grams = C.parseCoachAmount('100 g');
  assert.deepStrictEqual([grams.qty, grams.step], [100, 1]);
});

test('the message meter hides until the server has sent numbers, and turns red at cap minus 2', () => {
  assert.strictEqual(C.coachMeter(null), null);
  assert.strictEqual(C.coachMeter({}), null);
  assert.strictEqual(C.coachMeter({ messagesToday: 4 }), null);
  assert.strictEqual(C.coachMeter({ messagesToday: '12', dailyCap: 20 }), null);
  const ok = C.coachMeter({ messagesToday: 12, dailyCap: 20 });
  assert.deepStrictEqual(ok, { text: '12 / 20 today', warn: false });
  assert.strictEqual(C.coachMeter({ messagesToday: 17, dailyCap: 20 }).warn, false);
  assert.strictEqual(C.coachMeter({ messagesToday: 18, dailyCap: 20 }).warn, true);
  assert.strictEqual(C.coachMeter({ messagesToday: 20, dailyCap: 20 }).warn, true);
  assert.deepStrictEqual(C.coachMeter({ messagesToday: 8, dailyCap: 10 }), { text: '8 / 10 today', warn: true });
  assert.strictEqual(C.coachMeter({ messagesToday: 0, dailyCap: 20 }).warn, false);
});

test('unsent questions stay out of later history, and the one being retried is included', () => {
  const log = [
    { role: 'user', content: 'first', id: 'm1' },
    { role: 'assistant', content: 'answer', id: 'r1' },
    { role: 'user', content: 'failed', id: 'm2', unsent: true },
    { role: 'assistant', content: 'flag', id: 'n1', notice: true }
  ];
  assert.deepStrictEqual(C.coachHistory(log).map(m => m.content), ['first', 'answer']);
  assert.deepStrictEqual(C.coachHistory(log, 'm2').map(m => m.id), ['m1', 'r1', 'm2']);
  assert.ok(!('unsent' in C.coachHistory(log, 'm2')[2]), 'the wire copy does not carry the phone flag');
  const foods = C.coachHistory([{ role: 'assistant', content: 'ate', id: 'a', foods: [
    { name: 'Eggs', amount: '3 eggs', calories: 210, protein: 18, carbs: 1, fat: 15, qty: 3, step: 1, base: { qty: 2 } }
  ] }]);
  assert.deepStrictEqual(foods[0].foods, [{ name: 'Eggs', amount: '3 eggs', calories: 210, protein: 18, carbs: 1, fat: 15 }]);
  assert.deepStrictEqual(C.coachHistory([{ role: 'assistant', content: 'partial', id: 'live', live: true }]), [], 'a reply still arriving is not sent back');
});

// ── Live replies, action cards, past chats (2.39.0) ────────────────────────

function feedSse(chunks) {
  const push = C.coachSseParser();
  const state = C.coachStreamBlank();
  const events = [];
  chunks.forEach(chunk => push(chunk).forEach(ev => { events.push(ev); C.applyCoachStream(state, ev); }));
  return { events, state };
}

test('the SSE parser joins a event split across reads and several events in one chunk', () => {
  const split = feedSse(['event: del', 'ta\ndata: {"text":"Hel', 'lo"}\n\n']);
  assert.deepStrictEqual(split.events, [{ event: 'delta', data: { text: 'Hello' } }]);
  assert.strictEqual(split.state.text, 'Hello');

  const many = feedSse([
    'event: delta\ndata: {"text":"You\'re " }\n\n' +
    'event: delta\ndata: {"text":"82 g short."}\n\n' +
    'event: foods\ndata: {"foods":[{"name":"Salmon","amount":"6 oz","calories":360,"protein":40,"carbs":0,"fat":18}]}\n\n' +
    'event: action\ndata: {"action":{"type":"log_water","ounces":16}}\n\n'
  ]);
  assert.deepStrictEqual(many.events.map(e => e.event), ['delta', 'delta', 'foods', 'action']);
  assert.strictEqual(many.state.text, "You're 82 g short.");
  assert.strictEqual(many.state.foods[0].name, 'Salmon');
  assert.strictEqual(many.state.actions[0].ounces, 16);
  assert.strictEqual(many.state.done, null);
});

test('a crisis done drops the streamed chunks and keeps only the notice', () => {
  const got = feedSse([
    'event: delta\ndata: {"text":"Have a shake and keep going."}\n\n',
    'event: done\ndata: {"notice":"If you are in crisis, call or text 988.","flag":"crisis","usage":{"messagesToday":4,"dailyCap":20}}\n\n'
  ]);
  assert.strictEqual(got.state.text, '');
  assert.strictEqual(got.state.foods, null);
  assert.deepStrictEqual(got.state.actions, []);
  assert.strictEqual(got.state.dropped, true);
  assert.strictEqual(got.state.notice, 'If you are in crisis, call or text 988.');
  assert.strictEqual(got.state.flag, 'crisis');
  assert.strictEqual(got.state.done.usage.messagesToday, 4);
});

test('replace, or a reply on done, sets the bubble to done.reply', () => {
  const replaced = feedSse([
    'event: delta\ndata: {"text":"Let me look that up."}\n\n',
    'event: done\ndata: {"replace":true,"reply":"Swap dinner to salmon.","actions":[{"type":"log_water","ounces":8}]}\n\n'
  ]);
  assert.strictEqual(replaced.state.text, 'Swap dinner to salmon.');
  assert.strictEqual(replaced.state.dropped, false);
  assert.strictEqual(replaced.state.actions[0].ounces, 8);

  const plain = feedSse([
    'event: delta\ndata: {"text":"Eggs and oats."}\n\n',
    'event: done\ndata: {"reply":"Eggs and oats."}\n\n'
  ]);
  assert.strictEqual(plain.state.text, 'Eggs and oats.');
});

test('an error event drops the chunks', () => {
  const got = feedSse([
    'event: delta\ndata: {"text":"Half a sentence"}\n\n',
    'event: error\ndata: {"error":"No answer came back. Try again.","usage":{"messagesToday":3,"dailyCap":20},"messageId":"m","replyId":"r"}\n\n'
  ]);
  assert.strictEqual(got.state.text, '');
  assert.strictEqual(got.state.foods, null);
  assert.deepStrictEqual(got.state.actions, []);
  assert.strictEqual(got.state.dropped, true);
  assert.strictEqual(got.state.error.error, 'No answer came back. Try again.');
  assert.strictEqual(got.state.error.usage.messagesToday, 3);
  assert.strictEqual(got.state.done, null);
});

function dinnerPlan() {
  return C.normalizeItems([{
    id: 'dinner', name: 'Dinner', kind: 'meal', group: 'Dinner', freq: 'daily', addedAt: '2026-12-01',
    detail: { food: 'Chicken, rice and broccoli', calories: 640, protein: 42, carbs: 70, fat: 12 }
  }]);
}

test('applying a meal swap changes that day only, and undo puts the plan back', () => {
  const items = dinnerPlan();
  const before = items[0].detail.calories;
  const water = { '2026-10-01': 8, '2026-12-09': 12 };
  const applied = C.applyCoachAction({
    items, mealOverrides: {}, water, picks: {}
  }, {
    type: 'swap_meal', meal: 'Dinner', dish: 'Salmon, rice and asparagus',
    calories: 700, protein: 70, carbs: 55, fat: 16, reason: 'More protein for the two meals left.'
  }, '2026-12-09');
  assert.strictEqual(applied.ok, true);
  assert.strictEqual(items[0].detail.calories, before, 'the plan item itself is not rewritten');
  assert.strictEqual(water['2026-10-01'], 8, 'water passed in is not changed');
  assert.strictEqual(C.mealOnDay(items[0], {}, applied.mealOverrides, '2026-12-09').food, 'Salmon, rice and asparagus');
  assert.strictEqual(C.mealOnDay(items[0], {}, applied.mealOverrides, '2026-12-09').calories, 700);
  assert.strictEqual(C.mealOnDay(items[0], {}, applied.mealOverrides, '2026-12-08').food, 'Chicken, rice and broccoli');
  assert.strictEqual(C.mealTotals(items, {}, '2026-12-09', {}, applied.mealOverrides).calories, 700);
  assert.strictEqual(C.mealTotals(items, {}, '2026-12-08', {}, applied.mealOverrides).calories, 640);
  const view = C.coachActionView(
    Object.assign({ applied: true, prior: applied.prior }, applied.card),
    items, {}, applied.mealOverrides, '2026-12-09');
  assert.strictEqual(view.from, 'Chicken, rice and broccoli');
  assert.strictEqual(view.to, 'Salmon, rice and asparagus');
  assert.match(view.delta, /\+28 g protein/);
  assert.match(view.delta, /\+60 cal/);

  const back = C.undoCoachAction({ mealOverrides: applied.mealOverrides, water }, applied.prior);
  assert.deepStrictEqual(back.mealOverrides, {});
  assert.strictEqual(C.mealOnDay(items[0], {}, back.mealOverrides, '2026-12-09').food, 'Chicken, rice and broccoli');
  assert.strictEqual(C.mealTotals(items, {}, '2026-12-09', {}, back.mealOverrides).calories, 640);
});

test('applying water uses the same add as the Food tab, and undo takes back what the card added', () => {
  const stale = '2026-10-01';
  const water = {};
  water[stale] = 8;
  water['2026-12-09'] = 12;
  const applied = C.applyCoachAction({ items: [], water }, { type: 'log_water', ounces: 16 }, '2026-12-09');
  assert.strictEqual(applied.ok, true);
  assert.strictEqual(applied.water['2026-12-09'], 28);
  assert.strictEqual(applied.water[stale], undefined, 'a day older than five weeks is dropped, as Add water does');
  assert.strictEqual(water[stale], 8, 'the log passed in is left as it was');
  assert.deepStrictEqual(applied.prior, { kind: 'water', day: '2026-12-09', ounces: 16 });
  const back = C.undoCoachAction({ water: applied.water }, applied.prior);
  assert.deepStrictEqual(back.water, { '2026-12-09': 12 });
  // Water logged after the card stays (2.43.0): 12, the card's 16, then 20 more.
  const later = Object.assign({}, applied.water, { '2026-12-09': 48 });
  assert.deepStrictEqual(C.undoCoachAction({ water: later }, applied.prior).water, { '2026-12-09': 32 });
  // The card's ounces were the day's only water: the day goes, not a zero.
  const only = C.applyCoachAction({ items: [], water: {} }, { type: 'log_water', ounces: 8 }, '2026-12-09');
  assert.deepStrictEqual(C.undoCoachAction({ water: only.water }, only.prior).water, {});
  // A card applied before 2.43.0 kept the whole record: still undone its old way.
  assert.deepStrictEqual(C.undoCoachAction({ water: { '2026-12-09': 28 } }, { kind: 'water', water: { '2026-12-09': 12 } }).water, { '2026-12-09': 12 });
});

test('an unknown meal or an unknown card is a reason, not a throw', () => {
  const items = dinnerPlan();
  assert.strictEqual(C.coachActionIssue({ type: 'swap_meal', meal: 'Lunch', dish: 'Soup', calories: 200, protein: 10, carbs: 20, fat: 5, reason: 'Lighter.' }, items, '2026-12-09'), 'That meal is not on today\u2019s plan.');
  assert.strictEqual(C.applyCoachAction({ items, mealOverrides: { keep: 1 } }, { type: 'swap_meal', meal: 'Lunch', dish: 'Soup', calories: 200, protein: 10, carbs: 20, fat: 5, reason: 'Lighter.' }, '2026-12-09').ok, false);
  assert.strictEqual(C.coachActionIssue({ type: 'order_pizza' }, items, '2026-12-09'), 'This card cannot be applied.');
  assert.strictEqual(C.coachActionIssue({ type: 'log_water', ounces: 0 }, items, '2026-12-09'), 'That amount of water cannot be logged.');
  assert.strictEqual(C.coachActionIssue(null, items, '2026-12-09'), 'This card cannot be applied.');
  assert.doesNotThrow(() => C.coachActionView({ type: 'nope' }, items, {}, {}, '2026-12-09'));
  assert.strictEqual(C.normalizeCoachAction({ type: 'swap_meal', meal: 'Dinner' }), null);
  const two = items.concat(Object.assign({}, items[0], { id: 'dinner-2', name: 'Dinner late' }));
  assert.strictEqual(C.findCoachMeal(two, 'Dinner', '2026-12-09'), null, 'two meals with that name is not a guess');
});

test('a past chat is labelled today, yesterday, or the month and day', () => {
  assert.strictEqual(C.coachChatWhen('2026-12-09T12:00:00.000Z', '2026-12-09'), 'Today');
  assert.strictEqual(C.coachChatWhen('2026-12-08T12:00:00.000Z', '2026-12-09'), 'Yesterday');
  assert.strictEqual(C.coachChatWhen('2026-12-05T12:00:00.000Z', '2026-12-09'), 'Dec 5');
  assert.strictEqual(C.coachChatWhen('', '2026-12-09'), '');
});

// ── 2.40.0: Food tab rows, the plan, and USDA portions ─────────────────────
// Dates below are fixed. Nothing here reads the clock.

test('a meal row names only what was eaten, in full words, rounded', () => {
  assert.strictEqual(
    C.mealEatenLine('7:30am', { calories: 700.4, protein: 55.6, carbs: 95.6, fat: 8.5 }),
    '7:30am · 700 cal · 56 g protein · 96 g carbs · 9 g fat');
  assert.strictEqual(
    C.mealEatenLine('5:30pm', null),
    '5:30pm · 0 cal · 0 g protein · 0 g carbs · 0 g fat');
  assert.strictEqual(
    C.mealEatenLine('8am', {}),
    '8am · 0 cal · 0 g protein · 0 g carbs · 0 g fat');
  const line = C.mealEatenLine('8am', { calories: 100, protein: 10, carbs: 5, fat: 2 });
  assert.doesNotMatch(line, /\//);
  assert.doesNotMatch(line, /target|of \d/);
  assert.match(line, /cal · \d+ g protein · \d+ g carbs · \d+ g fat$/);
});

test('logged foods hide an unchecked plan and leave its numbers out of the day', () => {
  const meal = C.normalizeItem({
    id: 'breakfast', kind: 'meal', name: 'Eggs, oats and blueberries', group: 'Breakfast',
    freq: 'daily', addedAt: '2026-12-01', dueBy: '07:30',
    detail: { food: 'Eggs, oats and blueberries', calories: 760, protein: 46, carbs: 90, fat: 22 }
  });
  const day = '2026-12-09';
  const egg = C.cleanFood({
    key: 'usda|egg', name: 'Egg', src: 'usda',
    per100: { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }
  });
  const entry = C.foodEntry(egg, 200, 'g', { meal: meal.id, id: 'e1' });
  const foods = [entry];
  const hidden = C.mealPlanState(foods, meal.id, false);
  assert.strictEqual(hidden.show, false, 'the plan description is hidden');
  assert.strictEqual(hidden.count, false, 'the plan is not eaten');
  const eaten = C.mealEatenTotals(foods, meal.id, false, meal.detail);
  assert.strictEqual(eaten.calories, entry.calories);
  assert.notStrictEqual(eaten.calories, 760);
  assert.doesNotMatch(C.mealEatenLine(C.formatDueBy(meal.dueBy), eaten), /760/);

  const foodLog = {};
  foodLog[day] = foods;
  const dayTotals = C.mealTotals([meal], {}, day, foodLog);
  assert.strictEqual(dayTotals.caloriesEaten, entry.calories);
  assert.strictEqual(dayTotals.proteinEaten, Math.round(entry.protein));
  assert.strictEqual(dayTotals.calories, 760, 'the stored plan is still the plan');
  assert.strictEqual(meal.detail.food, 'Eggs, oats and blueberries', 'the plan text is not deleted');

  // A check left on from before, with other foods logged, still does not add the plan.
  const stale = C.mealTotals([meal], C.markDone({}, meal, day, true), day, foodLog);
  assert.strictEqual(stale.caloriesEaten, entry.calories);
  assert.strictEqual(C.mealPlanState(foods, meal.id, true).show, false);

  // A plan line sitting next to real food is not added on top.
  const planFood = C.foodEntry(C.cleanFood({
    key: 'plan|' + meal.id, name: meal.name,
    own: { calories: 760, protein: 46, carbs: 90, fat: 22 }
  }), 1, 'serving', { meal: meal.id, id: 'p1' });
  foodLog[day] = [planFood, entry];
  assert.strictEqual(C.mealTotals([meal], {}, day, foodLog).caloriesEaten, entry.calories, 'not ticked: a plan line left behind adds nothing');
  // The tick decides (Chris, 2026-12-11): ticked as planned, with more food
  // logged, the plan and the extra food both count.
  const both = C.mealPlanState([planFood, entry], meal.id, true);
  assert.deepStrictEqual([both.show, both.count], [true, true]);
  assert.strictEqual(C.mealEatenTotals([planFood, entry], meal.id, true, meal.detail).calories, Math.round(760 + entry.calories));
  const ticked = C.mealTotals([meal], C.markDone({}, meal, day, true), day, foodLog);
  assert.strictEqual(ticked.caloriesEaten, Math.round(760 + entry.calories));
  assert.strictEqual(ticked.eaten, 1);

  // Nothing logged: the plan stays visible, and the row is zeros.
  assert.strictEqual(C.mealPlanState([], meal.id, false).show, true);
  assert.strictEqual(C.mealPlanState([], meal.id, false).count, false);
  assert.strictEqual(
    C.mealEatenLine('5:30pm', C.mealEatenTotals([], meal.id, false, meal.detail)),
    '5:30pm · 0 cal · 0 g protein · 0 g carbs · 0 g fat');

  // Ticked as written, and nothing else logged: the plan is what was eaten.
  assert.strictEqual(C.mealPlanState([planFood], meal.id, true).show, true);
  assert.strictEqual(C.mealPlanState([planFood], meal.id, true).count, true);
  assert.strictEqual(C.mealEatenTotals([planFood], meal.id, true, meal.detail).calories, 760);
  // An older tick with no plan line still counts the plan's own numbers.
  assert.strictEqual(C.mealEatenTotals([], meal.id, true, meal.detail).protein, 46);
});

test('planned meals count only while the switch is on, and a check adds exactly the plan', () => {
  const day = '2026-12-09';
  const meal = C.normalizeItem({
    id: 'lunch', kind: 'meal', name: 'Chicken, rice and broccoli', group: 'Lunch',
    freq: 'daily', addedAt: '2026-12-01', dueBy: '12:00',
    detail: { food: 'Chicken, rice and broccoli', calories: 700, protein: 56, carbs: 80, fat: 14 }
  });
  assert.strictEqual(C.plansOn(undefined), true, 'no setting yet means on');
  assert.strictEqual(C.plansOn({}), true);
  assert.strictEqual(C.plansOn({ plannedMeals: true }), true);
  assert.strictEqual(C.plansOn({ plannedMeals: false }), false);

  const planFood = C.foodEntry(C.cleanFood({
    key: 'plan|' + meal.id, name: meal.name,
    own: { calories: 700, protein: 56, carbs: 80, fat: 14 }
  }), 1, 'serving', { meal: meal.id, id: 'plan1' });
  const foodLog = {};
  foodLog[day] = [planFood];
  const checked = C.markDone({}, meal, day, true);

  const on = C.mealTotals([meal], checked, day, foodLog, null, true);
  assert.deepStrictEqual(
    [on.caloriesEaten, on.proteinEaten, on.carbsEaten, on.fatEaten],
    [700, 56, 80, 14],
    'checking adds the plan\'s four numbers');
  const row = C.mealEatenTotals([planFood], meal.id, true, meal.detail, true);
  assert.deepStrictEqual([row.calories, row.protein, row.carbs, row.fat], [700, 56, 80, 14]);

  const cleared = C.mealTotals([meal], {}, day, {}, null, true);
  assert.deepStrictEqual(
    [on.caloriesEaten - cleared.caloriesEaten, on.proteinEaten - cleared.proteinEaten, on.carbsEaten - cleared.carbsEaten, on.fatEaten - cleared.fatEaten],
    [700, 56, 80, 14],
    'unchecking removes exactly those');

  const off = C.mealTotals([meal], checked, day, foodLog, null, false);
  assert.deepStrictEqual([off.caloriesEaten, off.proteinEaten, off.carbsEaten, off.fatEaten], [0, 0, 0, 0]);
  assert.strictEqual(C.mealPlanState([planFood], meal.id, true, false).show, false);
  assert.strictEqual(C.mealPlanState([planFood], meal.id, true, false).count, false);
  assert.strictEqual(meal.detail.calories, 700, 'the stored plan is not deleted');
  assert.strictEqual(C.mealTotals([meal], checked, day, foodLog).caloriesEaten, 700, 'leaving the switch out is the same as on');

  const egg = C.foodEntry(C.cleanFood({
    key: 'usda|egg', name: 'Egg', src: 'usda',
    per100: { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }
  }), 100, 'g', { meal: meal.id, id: 'egg1' });
  foodLog[day] = [planFood, egg];
  const withFood = C.mealTotals([meal], {}, day, foodLog, null, true);
  assert.strictEqual(withFood.caloriesEaten, egg.calories, 'own food still hides the plan');
  assert.strictEqual(C.mealPlanState([planFood, egg], meal.id, false, true).show, false);
  const offWithFood = C.mealTotals([meal], checked, day, foodLog, null, false);
  assert.strictEqual(offWithFood.caloriesEaten, egg.calories, 'off still counts food the user logged');
});

test('with planned meals off, the goal, the coach lines, the day report and reminders ignore the plan', () => {
  const day = '2026-12-09';
  const meal = C.normalizeItem({
    id: 'lunch', kind: 'meal', name: 'Chicken, rice and broccoli', group: 'Lunch',
    freq: 'daily', addedAt: '2026-12-01', dueBy: '12:00',
    detail: { food: 'Chicken, rice and broccoli', calories: 700, protein: 56, carbs: 80, fat: 14 }
  });
  const planFood = C.foodEntry(C.cleanFood({
    key: 'plan|' + meal.id, name: meal.name,
    own: { calories: 700, protein: 56, carbs: 80, fat: 14 }
  }), 1, 'serving', { meal: meal.id, id: 'plan1' });
  planFood.more = { fiber: 4 };
  const foodLog = {};
  foodLog[day] = [planFood];
  const checked = C.markDone({}, meal, day, true);
  const totals = C.mealTotals([meal], checked, day, foodLog, null, true);

  assert.deepStrictEqual(C.dayGoal(totals, true), { calories: 700, protein: 56, carbs: 80, fat: 14 });
  assert.strictEqual(C.dayGoal(totals, false), null, 'the only goal is the planned meals, so off hides it');
  assert.strictEqual(C.mealTotals([meal], checked, day, foodLog, null, false).logged, 0, 'a checked plan is not logged food');

  const offLines = C.mealDayLines([meal], checked, {}, day, foodLog, null, false);
  assert.match(offLines[0], /^Planned meals are switched off on this phone/, 'the coach is told the switch is off');
  assert.deepStrictEqual(offLines.slice(1), ['Lunch: Chicken, rice and broccoli, nothing logged']);
  const onLines = C.mealDayLines([meal], checked, {}, day, foodLog, null, true);
  assert.match(onLines.join('\n'), /Planned for the day: 700 calories, 56 g protein/);
  assert.match(onLines.join('\n'), /Eaten so far today: 700 calories/);

  const offReport = C.buildReport([meal], checked, day, { foodLog, countPlans: false });
  assert.strictEqual(offReport.meals.caloriesEaten, 0);
  assert.strictEqual(offReport.meals.proteinEaten, 0);
  assert.strictEqual(offReport.meals.calories, 0, 'the report does not send the plan sum as the goal');
  assert.strictEqual(offReport.meals.protein, 0);
  const onReport = C.buildReport([meal], checked, day, { foodLog, countPlans: true });
  assert.strictEqual(onReport.meals.caloriesEaten, 700);
  assert.strictEqual(onReport.meals.calories, 700);

  assert.strictEqual(C.dueAtSlot([meal], checked, day, '12:00', foodLog, true).length, 0, 'on: a check clears the reminder');
  assert.strictEqual(C.dueAtSlot([meal], checked, day, '12:00', foodLog, false).length, 1, 'off: a check does not clear it');
  const now = new Date(2026, 11, 9, 8, 0, 0);
  const reminded = C.localReminders([meal], checked, { now, days: 1, foodLog, countPlans: false });
  assert.ok(reminded.some(r => r.slot === '12:00' && /Chicken, rice and broccoli/.test(r.text)));
  const quiet = C.localReminders([meal], checked, { now, days: 1, foodLog, countPlans: true });
  assert.ok(!quiet.some(r => r.slot === '12:00'));

  assert.strictEqual(C.dayMore(foodLog, day, true).totals.fiber, 4);
  assert.strictEqual(C.dayMore(foodLog, day, false).foods, 0, 'off leaves the plan out of the nutrient totals');

  const card = C.coachBriefing({ proteinEaten: 13, proteinTarget: 56, meal: 'Lunch', plansOff: true, weighIn: 'tomorrow', hour: 12 });
  assert.deepStrictEqual(card.protein, { eaten: 13, target: 0, loggedOnly: true });
  assert.strictEqual(card.mealLine, '');
  assert.strictEqual(card.prompt, '');
  assert.ok(!card.chips.includes('Fix my protein'));
  assert.ok(!card.chips.includes('I skipped lunch'));
  assert.strictEqual(card.weighLine, 'Weigh-in tomorrow');
  const unchanged = C.coachBriefing({ proteinEaten: 13, proteinTarget: 56, meal: 'Lunch', hour: 12 });
  assert.deepStrictEqual(unchanged.protein, { eaten: 13, target: 56 });
  assert.strictEqual(unchanged.mealLine, 'Lunch not ticked yet');
  assert.strictEqual(unchanged.prompt, 'Want me to fix the protein gap?');

  const egg = C.foodEntry(C.cleanFood({
    key: 'usda|egg', name: 'Egg', src: 'usda',
    per100: { calories: 143, protein: 12.6, carbs: 0.7, fat: 9.5 }
  }), 100, 'g', { meal: meal.id, id: 'egg1' });
  foodLog[day] = [planFood, egg];
  const withEgg = C.mealDayLines([meal], checked, {}, day, foodLog, null, false).join('\n');
  assert.match(withEgg, /, logged: Egg/);
  assert.doesNotMatch(withEgg, /plan\|/);
  assert.doesNotMatch(withEgg, /Planned for the day/);
  assert.match(withEgg, /Eaten so far today: 143 calories, 13 g protein/);
  assert.strictEqual(C.dueAtSlot([meal], checked, day, '12:00', foodLog, false).length, 0, 'logged food finishes the reminder');
});

test('portion chips use USDA portions, then grams and ounces, and fall back when portions are missing', () => {
  const banana = C.cleanFood({
    key: 'usda|banana', name: 'Banana', src: 'usda',
    per100: { calories: 89, protein: 0.85, carbs: 22.88, fat: 0 },
    portions: [
      { label: 'medium', grams: 118 },
      { label: 'small', grams: 101 },
      { label: '', grams: 50 },
      { label: 'huge', grams: 0 },
      { grams: 90 }
    ]
  });
  assert.deepStrictEqual(banana.portions, [
    { label: 'medium', grams: 118 },
    { label: 'small', grams: 101 }
  ]);
  assert.deepStrictEqual(C.foodPortionChoices(banana).map(c => c.key + ':' + c.label),
    ['p0:medium', 'p1:small', 'g:g', 'oz:oz']);
  assert.strictEqual(C.foodPortionChoices(banana)[0].step, 1);
  assert.strictEqual(C.foodPortionChoices(banana)[0].min, 0.5);
  assert.strictEqual(C.foodPortionChoices(banana)[2].step, 10);
  assert.strictEqual(C.foodPortionChoices(banana)[3].step, 1);

  const one = C.foodPortionPreview(banana, 'p0', 1);
  assert.strictEqual(one.sizeLine, '1 medium = 118 g');
  assert.strictEqual(one.macroLine, '105 calories · 1 g protein · 27 g carbs · 0 g fat');
  assert.strictEqual(one.amount, '1 medium');
  assert.strictEqual(one.unit, 'g');
  assert.strictEqual(one.saveQty, 118);
  assert.strictEqual(one.calories, 105);
  const entry = C.foodEntry(banana, one.saveQty, one.unit, { amount: one.amount, id: 'b1' });
  assert.strictEqual(entry.amount, '1 medium');
  assert.strictEqual(entry.qty, 118);
  assert.strictEqual(entry.unit, 'g');
  assert.strictEqual(entry.calories, 105);

  const half = C.foodPortionPreview(banana, 'p0', 0.5);
  assert.strictEqual(half.amount, '½ medium');
  assert.strictEqual(half.grams, 59);
  assert.strictEqual(half.sizeLine, '½ medium = 59 g');
  assert.strictEqual(C.portionQtyText(0.5), '½');

  const grams = C.foodPortionPreview(banana, 'g', 100);
  assert.strictEqual(grams.amount, '100 g');
  assert.strictEqual(grams.unit, 'g');
  assert.strictEqual(grams.saveQty, 100);
  const oz = C.foodPortionPreview(banana, 'oz', 1);
  assert.strictEqual(oz.unit, 'oz');
  assert.strictEqual(oz.amount, '1 oz');
  assert.strictEqual(oz.saveQty, 1);
  assert.ok(oz.grams > 28 && oz.grams < 29);

  // Old server, or a barcode food: no portions. A label serving is reused, then g and oz.
  const oats = C.cleanFood({
    key: 'usda|oats', name: 'Rolled oats', src: 'usda',
    per100: { calories: 379, protein: 13.2, carbs: 67.7, fat: 6.5 },
    serving: { grams: 40, label: '1/2 cup' }
  });
  assert.strictEqual(oats.portions, undefined);
  assert.deepStrictEqual(C.foodPortionChoices(oats).map(c => c.label), ['1/2 cup', 'g', 'oz']);
  const cup = C.foodPortionPreview(oats, 'serving', 1);
  assert.strictEqual(cup.grams, 40);
  assert.strictEqual(cup.amount, '1/2 cup');
  assert.strictEqual(cup.sizeLine, '1/2 cup = 40 g');
  assert.strictEqual(cup.calories, Math.round(379 * 0.4));

  // Nothing but per 100 g: grams and ounces only, as before.
  const chicken = C.cleanFood({
    key: 'usda|chicken', name: 'Chicken breast', src: 'usda',
    per100: { calories: 165, protein: 31, carbs: 0, fat: 3.6 }
  });
  assert.deepStrictEqual(C.foodPortionChoices(chicken).map(c => c.key), ['g', 'oz']);
  assert.strictEqual(C.foodPortionPreview(chicken, 'g', 100).calories, 165);
  assert.strictEqual(C.foodPortionPreview(banana, 'nope', 1), null);

  // A food typed from a label has no gram portions. The serving count stays.
  const bar = C.cleanFood({
    name: 'Protein bar',
    own: { calories: 200, protein: 20, carbs: 22, fat: 7 },
    portions: [{ label: 'bar', grams: 60 }]
  });
  assert.strictEqual(bar.portions, undefined);
  assert.deepStrictEqual(C.foodPortionChoices(bar).map(c => c.key), ['serving']);
  const serving = C.foodPortionPreview(bar, 'serving', 2);
  assert.strictEqual(serving.unit, 'serving');
  assert.strictEqual(serving.calories, 400);
  assert.strictEqual(serving.amount, '2 servings');

  // History can keep the chip that was used.
  const remembered = C.rememberFood([], banana, one.saveQty, one.unit, '2026-12-09', { key: 'p0', qty: 1 });
  assert.deepStrictEqual(remembered[0].pick, { key: 'p0', qty: 1 });
  assert.strictEqual(remembered[0].unit, 'g');
  assert.strictEqual(remembered[0].qty, 118);
});

test('a typed amount: what counts, what does not, and the stepper keeps its own steps (2.43.0)', () => {
  const oats = C.cleanFood({ key: 'usda|oats', name: 'Rolled oats', src: 'usda', per100: { calories: 379, protein: 13.2, carbs: 67.7, fat: 6.5 }, serving: { grams: 40, label: '1/2 cup' } });
  const by = k => C.foodPortionChoices(oats).find(c => c.key === k);
  const g = by('g'), oz = by('oz'), sv = by('serving');
  assert.deepStrictEqual([g.min, g.step, oz.min, sv.min], [10, 10, 1, 0.5], "the stepper's own floor and step are as they were");
  assert.strictEqual(C.parsePortionQty('5', g), 5);
  assert.strictEqual(C.parsePortionQty(' 137 ', g), 137);
  assert.strictEqual(C.parsePortionQty('0.5', oz), 0.5);
  assert.strictEqual(C.parsePortionQty('0,5', oz), 0.5);
  assert.strictEqual(C.parsePortionQty('.25', sv), 0.25);
  assert.strictEqual(C.parsePortionQty('1.', sv), 1, 'part way through typing 1.5');
  for (const bad of ['', ' ', '0', '0.0', 'abc', '1e3', '-5', '1.234', '5001', '12 g', '1/2']) {
    assert.strictEqual(C.parsePortionQty(bad, g), null, JSON.stringify(bad));
  }
  assert.strictEqual(C.parsePortionQty('0.5', g), null, 'half a gram is not an amount');
  assert.strictEqual(C.parsePortionQty('5', null), null);
  assert.strictEqual(Math.round(C.foodPortionPreview(oats, 'g', 5).calories), 19);
  assert.strictEqual(C.foodPortionPreview(oats, 'g', 5001), null);
  assert.strictEqual(C.foodPortionPreview(oats, 'g', 0.5), null);
  assert.deepStrictEqual([C.stepPortionQty(g, 137, 1), C.stepPortionQty(g, 137, -1), C.stepPortionQty(g, 100, -1), C.stepPortionQty(g, 10, -1), C.stepPortionQty(g, 5, -1), C.stepPortionQty(g, 5, 1)],
    [140, 130, 90, 10, 5, 10]);
  assert.deepStrictEqual([C.stepPortionQty(sv, 1, -1), C.stepPortionQty(sv, 0.5, 1), C.stepPortionQty(sv, 0.5, -1), C.stepPortionQty(sv, 1.5, 1)], [0.5, 1, 0.5, 2]);
});

test('the serving and count a logged entry was saved at (2.43.0)', () => {
  const banana = C.cleanFood({ key: 'usda|banana', name: 'Banana', src: 'usda', per100: { calories: 89, protein: 1.1, carbs: 22.8, fat: 0.3 },
    portions: [{ label: 'medium', grams: 118 }, { label: 'cup, sliced', grams: 150 }] });
  const logged = (key, qty) => { const p = C.foodPortionPreview(banana, key, qty); return { qty: p.saveQty, unit: p.unit, amount: p.amount }; };
  assert.deepStrictEqual(C.entryPortionPick(banana, logged('p0', 1)), { key: 'p0', qty: 1 });
  assert.deepStrictEqual(C.entryPortionPick(banana, logged('p0', 2)), { key: 'p0', qty: 2 });
  assert.deepStrictEqual(C.entryPortionPick(banana, logged('p1', 0.5)), { key: 'p1', qty: 0.5 });
  assert.deepStrictEqual(C.entryPortionPick(banana, logged('g', 137)), { key: 'g', qty: 137 });
  assert.deepStrictEqual(C.entryPortionPick(banana, logged('oz', 3)), { key: 'oz', qty: 3 });
  const own = C.cleanFood({ name: 'My shake', own: { calories: 200, protein: 30, carbs: 5, fat: 3 } });
  assert.deepStrictEqual(C.entryPortionPick(own, { qty: 2, unit: 'serving', amount: '2 servings' }), { key: 'serving', qty: 2 });
  assert.strictEqual(C.entryPortionPick(banana, { qty: 0, unit: 'g', amount: '' }), null);
  assert.strictEqual(C.entryPortionPick(null, { qty: 1, unit: 'g' }), null);
});

test('a draft whose plan block cannot be read says why: missing, cut off, or where the mistake is (2.44.0)', () => {
  const good = '{"items":[{"id":"a","name":"Walk","kind":"habit"}]}';
  const prose = '**GOAL:** Lean gain.\n\n- one {curly} aside\n\n```json\n';
  // Words only.
  let r = C.validateDraft('**GOAL:** Lean gain to 210 lbs.');
  assert.deepStrictEqual([r.fault, r.cut], ['none', false]);
  assert.match(r.errors[0], /has no plan block/);
  // The reply ran out of room part way through the block.
  r = C.validateDraft(prose + good.slice(0, 30));
  assert.deepStrictEqual([r.fault, r.cut], ['cut', true]);
  assert.match(r.errors[0], /cut off: it starts but never ends/);
  // A whole block with one mistake in it: the words around the mistake are shown.
  r = C.validateDraft(prose + '{"items":[{"id":"a","name":"Walk" "kind":"habit"}]}\n```');
  assert.deepStrictEqual([r.fault, r.cut], ['bad', false]);
  assert.match(r.errors[0], /^That is not valid JSON\. Check for a missing comma or bracket\. The mistake is near: .*"Walk"/);
  // A good block inside the same prose still passes, and carries no fault.
  r = C.validateDraft(prose + good + '\n```');
  assert.strictEqual(r.fault, undefined);
  assert.strictEqual(r.items.length, 1);
  // A bare paste that is not JSON keeps the old line.
  assert.match(C.validateDraft('{"items": [').errors[0], /cut off/);
  assert.match(C.validateDraft('').errors[0], /not valid JSON/);
});

// ── A day that is over is judged by the plan it had (2.45.0) ────────────────
// Chris, 2026-12-09: a new plan moved his training week by a day. Monday
// (Legs, done) and Tuesday (Push, done) turned to missed and a streak ended.

function phPlan() {
  const mk = (id, name, days, core) => C.normalizeItem({ id, name, kind: 'exercise', freq: 'weekly', days, core, addedAt: '2026-11-28' });
  return [
    C.normalizeItem({ id: 'weigh1', name: 'Weigh-in', kind: 'habit', freq: 'daily', core: true, addedAt: '2026-11-28' }),
    mk('legs01', 'Leg press', [0], true),
    mk('push01', 'Dumbbell bench press', [1], true),
    mk('pull01', 'Dumbbell row', [2], true)
  ];
}
function phTick(log, id, ymd) { log[id + '|' + ymd] = { done: true, completedAt: at(ymd, 9, 0), values: {} }; }
function phLog() {
  const log = {};
  ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].forEach(d => phTick(log, 'weigh1', d));
  phTick(log, 'legs01', '2026-12-07');   // Monday, Legs
  phTick(log, 'push01', '2026-12-08');   // Tuesday, Push
  return log;
}
// What the phone does when a plan update lands on Wednesday 2026-12-09.
function phUpdate(before, change, today) {
  return before.map(prev => C.keepSchedule(prev, C.normalizeItem(Object.assign({}, prev, change[prev.id] || {})), today));
}
const PH_MOVED = { legs01: { days: [2] }, push01: { days: [0] }, pull01: { days: [1] } };

test('2.45.0: moving the training week does not turn finished days into missed ones', () => {
  const before = phPlan(), log = phLog();
  assert.strictEqual(C.currentStreak(before, log, '2026-12-09'), 4);
  // Without the record, the bug: Monday now owes Push, which was done on Tuesday.
  const bare = before.map(p => C.normalizeItem(Object.assign({}, p, PH_MOVED[p.id] || {}, { was: undefined })));
  assert.strictEqual(C.dayResult(bare, log, '2026-12-07').gate, 'broken');
  const after = phUpdate(before, PH_MOVED, '2026-12-09');
  assert.strictEqual(C.dayResult(after, log, '2026-12-07').gate, 'closed');
  assert.strictEqual(C.dayResult(after, log, '2026-12-08').gate, 'closed');
  assert.strictEqual(C.currentStreak(after, log, '2026-12-09'), 4);
  assert.strictEqual(C.dayComplete(after, log, '2026-12-07'), true);
  assert.strictEqual(C.totalPoints(after, log, '2026-12-08'), C.totalPoints(before, log, '2026-12-08'));
  // Today and later follow the new plan: Wednesday is Legs now.
  assert.deepStrictEqual(C.scheduledOn(after, '2026-12-09').map(i => i.id).sort(), ['legs01', 'weigh1']);
  assert.deepStrictEqual(C.scheduledOn(after, '2026-12-14').map(i => i.id).sort(), ['push01', 'weigh1']);
});

test('2.45.0: an item that becomes a streak item, or stops being optional, owes nothing for days already over', () => {
  const before = phPlan().concat([
    C.normalizeItem({ id: 'fly001', name: 'Cable fly', kind: 'exercise', freq: 'weekly', days: [0], core: false, addedAt: '2026-11-28' }),
    C.normalizeItem({ id: 'pre001', name: 'Pre-workout', kind: 'supplement', freq: 'daily', optional: true, addedAt: '2026-11-28' })
  ]);
  const log = phLog();
  const after = phUpdate(before, { fly001: { core: true }, pre001: { optional: false, core: true } }, '2026-12-09');
  assert.strictEqual(C.dayResult(after, log, '2026-12-07').gate, 'closed');
  assert.strictEqual(C.scheduledCoreOn(after, '2026-12-07').some(i => i.id === 'fly001'), false);
  assert.strictEqual(C.isScheduled(after.find(i => i.id === 'pre001'), '2026-12-08'), false);
  assert.strictEqual(C.currentStreak(after, log, '2026-12-09'), 4);
  // From today both are owed.
  assert.strictEqual(C.isScheduled(after.find(i => i.id === 'pre001'), '2026-12-09'), true);
  assert.strictEqual(C.scheduledCoreOn(after, '2026-12-14').some(i => i.id === 'fly001'), true);
});

test('2.45.0: two updates on one day keep the schedule the earlier days really had', () => {
  const before = phPlan(), log = phLog();
  const once = phUpdate(before, PH_MOVED, '2026-12-09');
  const twice = phUpdate(once, { legs01: { days: [4] } }, '2026-12-09');
  const legs = twice.find(i => i.id === 'legs01');
  assert.deepStrictEqual(legs.was, [{ until: '2026-12-09', freq: 'weekly', days: [0], core: true, optional: false }]);
  assert.strictEqual(C.currentStreak(twice, log, '2026-12-09'), 4);
  // A later update adds a second record, and each day reads its own.
  const later = phUpdate(twice, { legs01: { days: [3] } }, '2026-12-16');
  const l2 = later.find(i => i.id === 'legs01');
  assert.strictEqual(l2.was.length, 2);
  assert.deepStrictEqual(C.scheduleOn(l2, '2026-12-07').days, [0]);
  assert.deepStrictEqual(C.scheduleOn(l2, '2026-12-11').days, [4]);
  assert.deepStrictEqual(C.scheduleOn(l2, '2026-12-17').days, [3]);
});

test('2.45.0: an unchanged item keeps its shape, and the record survives normalizing', () => {
  const before = phPlan();
  const same = phUpdate(before, {}, '2026-12-09');
  assert.deepStrictEqual(same, before);
  assert.ok(same.every(i => !('was' in i)));
  const after = phUpdate(before, PH_MOVED, '2026-12-09');
  assert.deepStrictEqual(C.normalizeItems(JSON.parse(JSON.stringify(after))), after);
  // A new item, changed again the day it arrived, has no earlier days to protect.
  const fresh = C.normalizeItem({ id: 'new001', name: 'Curls', kind: 'exercise', freq: 'weekly', days: [1], addedAt: '2026-12-09' });
  assert.ok(!('was' in C.keepSchedule(fresh, C.normalizeItem(Object.assign({}, fresh, { days: [3] })), '2026-12-09')));
  // Rubbish in the record is dropped, never trusted.
  assert.ok(!('was' in C.normalizeItem({ id: 'bad001', name: 'x', was: [{ until: 'soon', freq: 'weekly' }, null, { until: '2026-12-09', freq: 'hourly' }] })));
});

test('2.45.0: a plan link never carries the record', () => {
  const after = phUpdate(phPlan(), PH_MOVED, '2026-12-09');
  const back = C.decodePayload(C.encodePayload('plan', { items: after, goals: [], profile: {} }));
  assert.ok(back.ok);
  assert.ok(back.data.items.every(i => !('was' in i)));
});

test('2.45.0: an item removed from the plan keeps earning for the days it was on it', () => {
  const before = phPlan(), log = phLog();
  const next = before.filter(i => i.id !== 'legs01');
  const past = C.retire(before, next, [], '2026-12-09');
  assert.deepStrictEqual(past.map(i => [i.id, i.endedAt]), [['legs01', '2026-12-09']]);
  const all = next.concat(past);
  // The bug: without the ended item, Monday's Legs points are gone.
  assert.ok(C.totalPoints(next, log, '2026-12-08') < C.totalPoints(before, log, '2026-12-08'));
  assert.strictEqual(C.totalPoints(all, log, '2026-12-08'), C.totalPoints(before, log, '2026-12-08'));
  assert.strictEqual(C.dayResult(all, log, '2026-12-07').points, C.dayResult(before, log, '2026-12-07').points);
  assert.strictEqual(C.currentStreak(all, log, '2026-12-09'), 4);
  // Gone from today and every day after: never owed, never tickable, not in the perfect week.
  const legs = past[0];
  assert.strictEqual(C.isAvailable(legs, '2026-12-07'), true);
  assert.strictEqual(C.isAvailable(legs, '2026-12-09'), false);
  assert.strictEqual(C.isScheduled(legs, '2026-12-14'), false);
  assert.strictEqual(C.perfectWeek(all), C.perfectWeek(next));
  assert.deepStrictEqual(C.dayLayout(all, '2026-12-14').map(s => s.items.map(i => i.id)).flat().indexOf('legs01'), -1);
});

test('2.45.0: removing the oldest item does not move the start of the plan', () => {
  const old = C.normalizeItem({ id: 'old001', name: 'Floss', kind: 'habit', freq: 'daily', core: true, addedAt: '2026-11-01' });
  const before = phPlan().concat([old]);
  const next = before.filter(i => i.id !== 'old001');
  const all = next.concat(C.retire(before, next, [], '2026-12-09'));
  assert.strictEqual(C.programStart(next), '2026-11-28');
  assert.strictEqual(C.programStart(all), '2026-11-01');
});

test('2.45.0: ended items stack up across updates, survive a reload, and a same-day add is not kept', () => {
  const before = phPlan();
  const one = before.filter(i => i.id !== 'legs01');
  const past1 = C.retire(before, one, [], '2026-12-09');
  const two = one.filter(i => i.id !== 'pull01');
  const past2 = C.retire(one, two, past1, '2026-12-16');
  assert.deepStrictEqual(past2.map(i => [i.id, i.endedAt]), [['legs01', '2026-12-09'], ['pull01', '2026-12-16']]);
  assert.deepStrictEqual(C.normalizePast(JSON.parse(JSON.stringify(past2))), past2);
  const fresh = C.normalizeItem({ id: 'new002', name: 'Curls', kind: 'exercise', freq: 'weekly', days: [1], addedAt: '2026-12-16' });
  assert.strictEqual(C.retire(two.concat([fresh]), two, past2, '2026-12-16').length, 2);
  // A moved item that is later removed keeps the schedule it had.
  const moved = phUpdate(before, PH_MOVED, '2026-12-09');
  const gone = C.retire(moved, moved.filter(i => i.id !== 'push01'), [], '2026-12-16');
  assert.deepStrictEqual(C.scheduleOn(gone[0], '2026-12-08').days, [1]);
  // Rubbish is dropped, and a live item never reads as ended.
  assert.deepStrictEqual(C.normalizePast([null, { id: 'x00001', name: 'x' }, { id: 'y00001', name: 'y', addedAt: '2026-12-09', endedAt: '2026-12-01' }]), []);
  assert.ok(before.every(i => !('endedAt' in i)));
});

test('2.45.0: a plan link never carries an ended item\'s end', () => {
  const past = C.retire(phPlan(), [], [], '2026-12-09');
  const back = C.decodePayload(C.encodePayload('plan', { items: past, goals: [], profile: {} }));
  assert.ok(back.data.items.every(i => !('endedAt' in i)));
});

test('the shake and the meal in its group are partners', () => {
  const C = require('./beast-core.js');
  const items = C.normalizeItems([
    { id: 'b', name: 'Breakfast', kind: 'meal', group: 'Breakfast', freq: 'daily', detail: { food: 'Eggs', calories: 400, protein: 30 } },
    { id: 's', name: 'Protein shake', kind: 'habit', group: 'Breakfast', core: true, freq: 'daily' },
    { id: 'l', name: 'Lunch', kind: 'meal', group: 'Lunch', freq: 'daily', detail: { food: 'Chicken', calories: 600, protein: 50 } },
    { id: 'f', name: 'Floss', kind: 'habit', group: 'Breakfast', freq: 'daily' },
    { id: 'w', name: 'Whey protein shake', kind: 'supplement', group: 'Breakfast', freq: 'daily' }
  ]);
  const by = (id) => items.filter((x) => x.id === id)[0];
  const day = C.todayLocal();
  assert.strictEqual(C.mealPartner(items, by('s'), day).id, 'b');
  assert.strictEqual(C.mealPartner(items, by('b'), day).id, 's');
  assert.strictEqual(C.mealPartner(items, by('l'), day), null, 'a meal with no shake stands alone');
  assert.strictEqual(C.mealPartner(items, by('f'), day), null, 'another habit in the group is not a partner');
  assert.strictEqual(C.isShake(by('w')), false, 'a supplement is not the shake item');
  assert.strictEqual(C.isShakeName('Milkshaker'), false);

  // The point is the protein: shakes and powders add up, other food does not.
  const f = (name, protein, key) => ({ id: name, key: key || name, name: name, protein: protein, calories: 100 });
  const log = {};
  log[day] = [f('Whey protein', 24), f('Egg, whole', 30), f('Chocolate protein shake', 20), f('Morning blend', 12, 'mine'), f('Protein shake', 99, 'plan|b')];
  assert.strictEqual(C.shakeProtein(log, day), 44, 'whey and the shake, not the egg, not a plan line');
  assert.strictEqual(C.shakeProtein(log, day, { mine: true }), 56, 'the client\'s own recipe counts by its key');
  assert.strictEqual(C.shakeProtein(log, '2026-01-01'), 0);
  assert.ok(C.SHAKE_MIN_PROTEIN > 0);
});

test('the prescription page recommends nothing: no timing note and no example dose', () => {
  const rx = C.INTAKE_SECTIONS.find(s => /prescription/i.test(s.title));
  assert.ok(rx, 'the page is there');
  rx.fields.forEach(f => {
    if (/(Week|Dose|Time)$/.test(f.key)) assert.strictEqual(f.hint, undefined, f.key + ' carries no hint');
  });
  assert.doesNotMatch(JSON.stringify(rx), /likes the morning/);
});

test('a dose that seems way off is flagged for the coach, and a usual one is not', () => {
  const f = a => C.rxDoseFlags(a).map(x => x.text);
  const t = (over) => Object.assign({ rxMeds: 'testosterone', rxTestForm: 'injection', rxTestUnit: 'mg' }, over);
  assert.deepStrictEqual(f(t({ rxTestWeek: '200' })), []);
  assert.deepStrictEqual(f(t({ rxTestWeek: '2000' })), ['Testosterone: 2000 mg a week'], 'a zero too many');
  assert.deepStrictEqual(f(t({ rxTestWeek: '2' })), ['Testosterone: 2 mg a week'], 'far too little');
  assert.deepStrictEqual(f(t({ rxTestWeek: '200', rxTestUnit: 'mcg' })), ['Testosterone: 200 mcg a week'], 'a unit it does not come in');
  assert.deepStrictEqual(f(t({ rxTestWeek: '1', rxTestUnit: 'mL' })), []);
  assert.deepStrictEqual(f(t({ rxTestWeek: '0' })), ['Testosterone: 0 mg a week']);
  assert.deepStrictEqual(f(t({ rxTestWeek: '' })), [], 'nothing entered, nothing to flag');
  assert.deepStrictEqual(f(t({ rxTestWeek: '200', rxTestUnit: '' })), [], 'no unit, no judgement');
  assert.deepStrictEqual(f({ rxMeds: 'testosterone', rxTestForm: 'pellet', rxTestDose: '1200', rxTestUnit: 'mg' }), [], 'pellets are not judged');
  // GLP-1: a weekly injection and a daily pill.
  assert.deepStrictEqual(f({ rxMeds: 'GLP-1', rxGlpForm: 'injection', rxGlpWeek: '2.5', rxGlpUnit: 'mg' }), []);
  assert.deepStrictEqual(f({ rxMeds: 'GLP-1', rxGlpForm: 'injection', rxGlpWeek: '250', rxGlpUnit: 'mg' }), ['GLP-1: 250 mg a week']);
  assert.deepStrictEqual(f({ rxMeds: 'GLP-1', rxGlpForm: 'pill', rxGlpDose: '14', rxGlpUnit: 'mg' }), []);
  // Thyroid and metformin read each dose.
  assert.deepStrictEqual(f({ rxMeds: 'thyroid', rxThyForm: 'pill', rxThyDose: '100', rxThyUnit: 'mcg' }), []);
  assert.deepStrictEqual(f({ rxMeds: 'thyroid', rxThyForm: 'pill', rxThyDose: '1000', rxThyUnit: 'mcg' }), ['Thyroid: 1000 mcg each dose']);
  assert.deepStrictEqual(f({ rxMeds: 'metformin', rxMetForm: 'pill', rxMetDose: '500', rxMetUnit: 'mg' }), []);
  assert.deepStrictEqual(f({ rxMeds: 'metformin', rxMetForm: 'pill', rxMetDose: '5000', rxMetUnit: 'mg' }), ['Metformin: 5000 mg each dose']);
  // A class of many drugs is judged only on zero; an unpicked medicine never.
  assert.deepStrictEqual(f({ rxMeds: 'blood pressure', rxBpForm: 'pill', rxBpDose: '9999', rxBpUnit: 'mg' }), []);
  assert.deepStrictEqual(f({ rxMeds: 'other', rxOtherName: 'Anastrozole', rxOtherForm: 'pill', rxOtherDose: '0', rxOtherUnit: 'mg' }), ['Anastrozole: 0 mg each dose']);
  assert.deepStrictEqual(f({ rxMeds: 'GLP-1', rxTestForm: 'injection', rxTestWeek: '2000', rxTestUnit: 'mg' }), []);
  assert.deepStrictEqual(f({ rxMeds: 'testosterone\nmetformin', rxTestForm: 'injection', rxTestWeek: '2000', rxTestUnit: 'mg', rxMetForm: 'pill', rxMetDose: '5000', rxMetUnit: 'mg' }).length, 2);
  assert.deepStrictEqual(f(null), []);
});

test('mergeDraftAnswers keeps every answer from both copies; where both hold one, the fuller copy wins', () => {
  assert.deepStrictEqual(C.mergeDraftAnswers({ a: '1', b: '2' }, { b: '9', c: '3', d: '4' }), { a: '1', b: '9', c: '3', d: '4' });
  assert.deepStrictEqual(C.mergeDraftAnswers({ a: '1', b: '2', c: '3' }, { b: '9' }), { a: '1', b: '2', c: '3' });
  assert.deepStrictEqual(C.mergeDraftAnswers({ a: '', b: '2' }, { a: '5' }), { a: '5', b: '2' }, 'a blank never wins');
  assert.deepStrictEqual(C.mergeDraftAnswers(null, { a: '1' }), { a: '1' });
  assert.deepStrictEqual(C.mergeDraftAnswers({}, undefined), {});
});

// ── Say it instead (Chris, 2026-12-12) ─────────────────────────────────────

const SEC = title => C.INTAKE_SECTIONS.find(s => s.title === title);

test('Say it instead: the tap-only questions and the prescription page are never filled from words', () => {
  const health = C.sayQuestions(SEC('Health')).map(q => q.key);
  for (const k of ['parq', 'pregnant', 'ancillariesYes']) assert.ok(!health.includes(k), k + ' is tap-only');
  assert.ok(health.includes('injuries'));
  assert.deepStrictEqual(C.sayQuestions(SEC('Your prescription')), []);
  // A step's own "Anything else?" box is never filled: the words are kept whole.
  assert.ok(!C.sayQuestions(SEC('Your work day')).some(q => q.key === 'workMore'));
  // Every step that has questions to fill has a prompt and a key for the words.
  for (const s of C.INTAKE_SECTIONS) {
    if (!C.sayQuestions(s).length) continue;
    assert.ok(C.SAY_PROMPTS[s.title], 'a prompt for ' + s.title);
    assert.ok(C.SAID_KEYS[s.title], 'a words key for ' + s.title);
  }
});

test('Say it instead: only answers the form could hold come back', () => {
  const work = SEC('Your work day');
  const got = C.sayClean(work, [
    { key: 'workWake', picks: ['5:30'], guessed: false },
    { key: 'workBed', picks: ['22:30'], guessed: false },
    { key: 'workDays', picks: ['Mon', 'tue', 'Wed', 'Thu', 'Fri', 'no set days'], guessed: true },
    { key: 'job', picks: ['construction'], guessed: false },          // not a choice: dropped
    { key: 'workStart', picks: ['25:00'], guessed: false },           // not a time: dropped
    { key: 'parq', picks: ['no'], guessed: false },                   // not on this step: dropped
    { key: 'workMealCount', picks: ['3'], guessed: false }
  ]);
  assert.deepStrictEqual(got.values, { workWake: '5:30am', workBed: '10:30pm', workDays: 'Mon\nTue\nWed\nThu\nFri', workMealCount: '3' });
  assert.deepStrictEqual(got.guessed, ['workDays']);
  const health = C.sayClean(SEC('Health'), [{ key: 'parq', picks: ['yes'] }, { key: 'pregnant', picks: ['no'] }, { key: 'ancillariesYes', picks: ['yes'] }]);
  assert.deepStrictEqual(health.values, {}, 'the tap-only questions never fill');
  const me = C.sayClean(SEC('Personal Info'), [
    { key: 'weight', picks: ['196 lbs'] }, { key: 'goalWeight', picks: ['5'] }, { key: 'height', picks: ['70'] },
    { key: 'birthday', picks: ['1985-06-15'] }, { key: 'bodyFat', picks: ['don\'t know'] }, { key: 'sex', picks: ['Male'] }
  ]);
  assert.deepStrictEqual(me.values, { weight: '196', height: '70', birthday: '1985-06-15', bodyFat: 'don’t know', sex: 'male' });
  assert.deepStrictEqual(C.sayClean(SEC('Personal Info'), [{ key: 'birthday', picks: ['2999-01-01'] }]).values, {}, 'a birthday in the future');
  assert.deepStrictEqual(C.sayClean(work, 'nonsense').values, {});
});

test('Say it instead: fills blanks only, never a tap, and nothing the answers would hide', () => {
  const work = SEC('Your work day');
  const values = { workWake: '5:30am', job: 'driving', workMealCount: '2', workMeal1: '7am', workMeal3: '6pm' };
  const r = C.sayMerge(work, { job: 'at a desk' }, values);
  assert.strictEqual(r.answers.job, 'at a desk', 'the client’s tap stands');
  assert.strictEqual(r.answers.workWake, '5:30am');
  assert.strictEqual(r.answers.workMeal3, undefined, 'meal 3 is hidden when they eat twice');
  assert.deepStrictEqual(r.filled.sort(), ['workMeal1', 'workMealCount', 'workWake']);
  assert.ok(r.left.includes('workBed') && r.left.includes('workMeal2') && !r.left.includes('workMeal3'));
  assert.ok(!r.left.includes('job'));
});

test('Say it instead: the client’s words reach the coach under their step, and only while the step is shown', () => {
  const a = { firstName: 'Sam', workWake: '5:30am', workSaid: 'I get up at 5:30.', ancillariesYes: 'no', goalsSaid: '' };
  assert.strictEqual(C.visibleAnswers(a).workSaid, 'I get up at 5:30.');
  const text = C.formatIntakeForCoach('Sam', a);
  assert.match(text, /YOUR WORK DAY\nWake up: 5:30am\nIn their own words: I get up at 5:30\./);
  // Words alone still print their step.
  assert.match(C.formatIntakeForCoach('Sam', { musicSaid: 'Spotify, hip hop' }), /MUSIC\nIn their own words: Spotify, hip hop/);
});

// ── The Workout tab (2.51.0) ────────────────────────────────────────────────
test('isTraining: every exercise, the core work and named cardio; not steps, water or supplements', () => {
  const it = (kind, name) => C.normalizeItem({ id: 'x' + name.replace(/\W/g, ''), kind, name, freq: 'daily' });
  assert.strictEqual(C.isTraining(it('exercise', 'Back squat')), true);
  assert.strictEqual(C.isTraining(it('habit', 'Zone 2, fasted')), true, 'Zone 2 is a habit, and training');
  assert.strictEqual(C.isTraining(it('habit', 'Incline walk')), true);
  assert.strictEqual(C.isTraining(it('habit', 'Core: dead bug')), true);
  assert.strictEqual(C.isTraining(it('habit', '10,000 steps')), false);
  assert.strictEqual(C.isTraining(it('habit', 'Walk 8,000 steps')), false, 'steps win over walk');
  assert.strictEqual(C.isTraining(it('habit', 'Water')), false);
  assert.strictEqual(C.isTraining(it('supplement', 'Creatine')), false);
  assert.strictEqual(C.isTraining(it('habit', 'Screens off')), false);
  assert.strictEqual(C.isTraining(null), false);
});

test('liftHistory and liftBest: newest first, numbers only, heaviest wins and more reps break a tie', () => {
  const squat = C.normalizeItem({ id: 'squat', kind: 'exercise', name: 'Back squat', freq: 'daily', detail: { metric: 'sets_reps_weight', target: { sets: 3, reps: 5, weight: 185 } } });
  const log = {
    'squat|2026-12-01': { done: true, values: { sets: 3, reps: 5, weight: 185 }, asPlanned: true },
    'squat|2026-12-03': { done: true, values: { sets: 3, reps: 6, weight: 195 } },
    'squat|2026-12-05': { done: true, values: { sets: 3, reps: 8, weight: 195 } },
    'squat|2026-12-07': { done: false, values: { sets: 3, reps: 5, weight: 400 } },
    'squat|2026-12-08': { done: true },
    'squat|2026-12-09': { done: true, values: { sets: '', reps: 'abc', weight: '' } },
    'bench|2026-12-05': { done: true, values: { sets: 3, reps: 5, weight: 500 } }
  };
  const h = C.liftHistory(log, squat);
  assert.deepStrictEqual(h.map(x => x.date), ['2026-12-05', '2026-12-03', '2026-12-01'], 'not undone, not empty, not another lift');
  assert.strictEqual(h[2].asPlanned, true);
  assert.deepStrictEqual(C.liftBest(h).values, { sets: 3, reps: 8, weight: 195 });
  assert.deepStrictEqual(C.liftBest([{ date: 'a', values: { sets: 3, reps: 12 } }, { date: 'b', values: { sets: 3, reps: 15 } }]).date, 'b', 'no weight: most reps');
  assert.strictEqual(C.liftBest([]), null);
  assert.deepStrictEqual(C.liftHistory(log, null), []);
});

test('trainingAhead: the next training days, with the day\'s workout name, skipping rest days', () => {
  // Mon = 0. Squat on Monday and Thursday, Zone 2 on Wednesday, steps daily.
  const items = [
    { id: 'squat', kind: 'exercise', name: 'Back squat', group: 'Lower A', freq: 'weekly', days: [0, 3], detail: { metric: 'sets_reps', target: { sets: 3, reps: 5 } } },
    { id: 'z2', kind: 'habit', name: 'Zone 2', freq: 'weekly', days: [2] },
    { id: 'steps', kind: 'habit', name: '10,000 steps', freq: 'daily' }
    // Added before the week under test, or the items start on the day the test runs.
  ].map(x => C.normalizeItem(Object.assign({ addedAt: '2026-12-01' }, x)));
  const from = '2026-12-14';   // a Monday
  const a = C.trainingAhead(items, from, 3, 28);
  assert.deepStrictEqual(a.map(x => x.date), ['2026-12-16', '2026-12-17', '2026-12-21']);
  assert.deepStrictEqual(a[0].items.map(x => x.id), ['z2']);
  assert.deepStrictEqual(a[1].items.map(x => x.id), ['squat']);
  assert.ok(a.every(x => x.items.every(i => i.id !== 'steps')), 'steps are not training');
  assert.deepStrictEqual(C.trainingAhead(items.slice(2), from, 3, 28), [], 'nothing to train');
});

// ── sets (2.55.0; Chris, 2026-12-18) ──────────────────────────────────────

test('sets: the plan is read from the item, its target and its notes', () => {
  const ex = (metric, target, notes) => ({ id: 'a', kind: 'exercise', name: 'Press', detail: { metric, target }, notes });
  const made = C.programItems({ id: 'p', name: 'P', sessions: [{ name: 'A', exercises: ['Press: 3 x 8-12 each side | Elbows in', 'Plank: 2 x 30-45 sec', 'Dips: 2 x AMRAP'], core: [] }], week: [0] }, [0]).items;
  const plans = made.map(C.setPlan);
  assert.strictEqual(plans[0], null, 'the band warm-up is not done in sets');
  assert.deepStrictEqual([plans[1].sets, plans[1].low, plans[1].high, plans[1].words, plans[1].note], [3, 8, 12, '3 work sets of 8 to 12 reps on each side', 'Elbows in.']);
  assert.deepStrictEqual([plans[2].style, plans[2].low, plans[2].high], ['seconds', 30, 45]);
  assert.deepStrictEqual([plans[3].low, plans[3].words], [0, '2 work sets of as many reps as possible']);
  // The target was changed on the dashboard and the notes were not: the target is right.
  const p = C.setPlan(ex('sets_reps_weight', { sets: 3, reps: 10 }, 'Then 2 work sets of 8 to 15 reps.'));
  assert.deepStrictEqual([p.sets, p.low, p.high, p.words], [3, 10, 10, '3 work sets of 10 reps']);
  assert.strictEqual(C.setPlan(ex('distance_time', {})), null);
  assert.strictEqual(C.setPlan({ kind: 'habit', name: 'Zone 2' }), null);
  assert.strictEqual(C.REST_SECONDS, 180, 'Chris: 3 minutes between the work sets');
});

test('sets: kept beside the log, read back checked, and an older day reads as the sets it stands for', () => {
  const k = (d) => C.logKey('a', d);
  const log = { [k('2026-12-01')]: { done: true, values: { sets: 2, reps: 10, weight: 60 } }, [k('2026-12-03')]: { done: true, values: {} } };
  assert.deepStrictEqual(C.lastSets({}, log, 'a', '2026-12-05'), { date: '2026-12-01', sets: [{ reps: 10, weight: 60 }, { reps: 10, weight: 60 }] }, 'a tick with no numbers is passed over');
  const setLog = { [k('2026-12-04')]: [{ reps: 8, weight: 65 }, { reps: 'x' }, null, { reps: 12, weight: 62.5 }] };
  assert.deepStrictEqual(C.setsOn(setLog, log, 'a', '2026-12-04'), [{ reps: 8, weight: 65 }, { reps: 12, weight: 62.5 }]);
  assert.strictEqual(C.lastSets(setLog, log, 'a', '2026-12-05').date, '2026-12-04');
  assert.strictEqual(C.lastSets(setLog, log, 'a', '2026-12-01'), null);
  assert.deepStrictEqual(C.setsOn({ [k('2026-12-01')]: [] }, log, 'a', '2026-12-01'), [], 'every set removed stays removed');
  assert.deepStrictEqual(C.setsValues([{ reps: 12, weight: 60 }, { reps: 8, weight: 65 }]), { sets: 2, reps: 8, weight: 65 });
  assert.deepStrictEqual(C.setsValues([{ seconds: 45 }, { seconds: 75 }]), { sets: 2, minutes: 1, seconds: 15 });
  assert.deepStrictEqual(C.setsValues([]), {});
});

test('sets: every number carries its unit, and lighter is never called a gain', () => {
  assert.strictEqual(C.setLine({ reps: 12, weight: 65 }), '65 lbs × 12 reps');
  assert.strictEqual(C.setLine({ reps: 1 }), '1 rep');
  assert.strictEqual(C.setLine({ seconds: 30 }), '30 seconds');
  assert.strictEqual(C.setGain({ reps: 11, weight: 65 }, { reps: 10, weight: 60 }), '+5 lbs, +1 rep');
  assert.strictEqual(C.setGain({ reps: 20, weight: 55 }, { reps: 10, weight: 60 }), '');
  assert.strictEqual(C.setGain({ reps: 10, weight: 60 }, { reps: 10, weight: 60 }), '');
  assert.strictEqual(C.setGain({ reps: 10, weight: 60 }, undefined), '');
  assert.strictEqual(C.isPairOfDumbbells('Incline dumbbell press'), true);
  assert.strictEqual(C.isPairOfDumbbells('Goblet squat, dumbbell'), false);
  assert.strictEqual(C.isPairOfDumbbells('Bench press'), false);
});

/* ── what to lift today (2.56.0) ────────────────────────────────────────────
   Methods section 4, "Progression inside the range": add reps until both work
   sets hit the top of the range, then add weight and drop to the bottom; 5
   pounds upper body, 10 pounds lower body. */
const liftItem = (name, range, metric, more) => C.normalizeItem(Object.assign({ id: 'x', kind: 'exercise', name, addedAt: '2026-01-01',
  notes: 'Then 2 work sets of ' + range + '.', detail: { metric: metric || 'sets_reps_weight', target: metric === 'sets_duration' ? { sets: 2, minutes: 0, seconds: 20 } : { sets: 2, reps: Number(/^\d+/.exec(range)[0]) } } }, more));
const did = (w, ...reps) => ({ date: '2026-03-02', sets: reps.map(r => w ? { reps: r, weight: w } : { reps: r }) });
test('target: one more rep a set until every set is at the top, then more weight from the bottom', () => {
  const press = liftItem('Dumbbell bench press', '8 to 15 reps'), on = '2026-03-09';
  assert.deepStrictEqual(C.liftTarget(press, did(60, 12, 10), on), { kind: 'reps', weight: 60, reps: [13, 11] });
  assert.deepStrictEqual(C.liftTarget(press, did(60, 15, 12), on), { kind: 'reps', weight: 60, reps: [15, 13] }, 'one set at the top is not both');
  assert.deepStrictEqual(C.liftTarget(press, did(60, 15, 15), on), { kind: 'up', weight: 65, reps: [8, 8] });
  assert.deepStrictEqual(C.liftTarget(press, did(60, 16), on), { kind: 'reps', weight: 60, reps: [15, 8] }, 'one set of two does not earn weight');
  assert.deepStrictEqual(C.liftTarget(press, { date: '2026-03-02', sets: [{ reps: 15, weight: 65 }, { reps: 15, weight: 60 }] }, on), { kind: 'reps', weight: 65, reps: [15, 8] }, 'both sets have to be at the weight');
});
test('target: 10 lbs for the lower body, 5 for the upper and for each of a pair of dumbbells, 5 less help on an assisted machine', () => {
  for (const n of ['Leg press', 'Romanian deadlift', 'Leg curl', 'Standing calf raise', 'Trap-bar deadlift', 'Leg extension', 'Squat', 'Goblet squat']) assert.strictEqual(C.weightStep(n), 10, n);
  for (const n of ['Cable row', 'Seated overhead press', 'Cable lateral raise', 'Bench press', 'Lat pulldown', 'Curls', 'Face pull', 'Dumbbell deadlift', 'Assisted pull-up']) assert.strictEqual(C.weightStep(n), 5, n);
  const pull = liftItem('Assisted pull-up', '12 to 20 reps');
  assert.deepStrictEqual(C.liftTarget(pull, did(50, 20, 20), '2026-03-09'), { kind: 'up', weight: 45, reps: [12, 12] });
  assert.strictEqual(C.liftTarget(pull, did(0, 20, 20), '2026-03-09').kind, 'hold', 'no help left to take off');
  assert.deepStrictEqual(C.bestSet([{ reps: 12, weight: 50 }, { reps: 12, weight: 40 }], true), { reps: 12, weight: 40 });
  assert.strictEqual(C.setGain({ reps: 12, weight: 45 }, { reps: 12, weight: 50 }, true), '5 lbs less help');
  assert.strictEqual(C.setGain({ reps: 14, weight: 55 }, { reps: 12, weight: 50 }, true), '', 'more help is not a gain');
  const h = w => ({ date: 'd' + w, values: { sets: 2, reps: 12, weight: w } });
  assert.strictEqual(C.liftBest([h(50), h(40), h(60)], true).values.weight, 40);
});
test('target: no weight to add, a hold, a long break, and the lifts it stays out of', () => {
  const on = '2026-03-09';
  assert.deepStrictEqual(C.liftTarget(liftItem('Push-ups', '8 to 15 reps', 'sets_reps'), did(0, 15, 15), on), { kind: 'hold', weight: 0, reps: [15, 15] });
  const plank = liftItem('Side plank', '20 to 30 seconds', 'sets_duration');
  assert.deepStrictEqual(C.liftTarget(plank, { date: '2026-03-02', sets: [{ seconds: 28 }, { seconds: 20 }] }, on), { kind: 'reps', weight: 0, reps: [30, 25] });
  const press = liftItem('Bench press', '8 to 15 reps');
  assert.strictEqual(C.liftTarget(press, did(100, 15, 15), '2026-03-16').kind, 'up', 'two weeks is not a break');
  assert.deepStrictEqual(C.liftTarget(press, did(100, 15, 15), '2026-03-17'), { kind: 'again', weight: 100, reps: [15, 15] });
  assert.strictEqual(C.liftTarget(press, null, on), null);
  assert.strictEqual(C.liftTarget(liftItem('Slant board squats', '8 to 15 reps'), did(20, 15, 15), on), null, 'fitted to the client');
  assert.strictEqual(C.liftTarget(liftItem('Bench press', '8 to 15 reps', null, { byWeek: [{ week: 1, text: 'Deload: 80 lbs' }] }), did(100, 15, 15), on), null, 'the trainer\u2019s own words lead');
});

/* ── one exercise's progress (2.57.0) ─────────────────────────────────── */
test('progress: oldest first, a PR is a day that beat every day before it, and a blank weight is left off the line', () => {
  const it = liftItem('Cable row', '12 to 20 reps'), day = (date, w, r) => ({ date, values: w === null ? { sets: 2, reps: r } : { sets: 2, reps: r, weight: w } });
  const p = C.liftProgress(it, [day('2026-03-29', 80, 12), day('2026-03-22', 85, 12), day('2026-03-15', null, 20), day('2026-03-08', 80, 14), day('2026-03-01', 80, 12)]);
  assert.strictEqual(p.unit, 'lbs');
  assert.deepStrictEqual(p.rows.map(r => r.value), [80, 80, null, 85, 80]);
  assert.deepStrictEqual(p.rows.map(r => r.pr), [false, true, false, true, false]);
  assert.strictEqual(p.best.date, '2026-03-22');
  assert.strictEqual(p.first.date, '2026-03-01');
  const pull = C.liftProgress(liftItem('Assisted pull-up', '12 to 20 reps'), [day('2026-03-15', null, 12), day('2026-03-08', 40, 12), day('2026-03-01', 50, 12)]);
  assert.deepStrictEqual(pull.rows.map(r => [r.value, r.pr]), [[50, false], [40, true], [0, true]], 'less help is better, and none is best');
  assert.strictEqual(C.liftProgress(liftItem('Push-ups', '8 to 15 reps', 'sets_reps'), [day('2026-03-01', null, 12)]).unit, 'reps');
  const plank = C.liftProgress(liftItem('Side plank', '20 to 30 seconds', 'sets_duration'), [{ date: '2026-03-01', values: { sets: 2, minutes: 1, seconds: 5 } }]);
  assert.deepStrictEqual([plank.unit, plank.rows[0].value], ['seconds', 65]);
  assert.strictEqual(C.liftProgress(it, []), null);
});
test('progress: the chart scale is round numbers that hold every value', () => {
  assert.deepStrictEqual(C.chartTicks([60, 60]), [55, 60, 65]);
  for (const v of [[50, 85], [12, 13], [100, 315], [2.5, 7.5], [0, 50], [1, 1], [30, 31, 65]]) {
    const t = C.chartTicks(v);
    assert.ok(t.length >= 2 && t.length <= 5, v + ' -> ' + t);
    assert.ok(t[0] <= Math.min(...v) && t[t.length - 1] >= Math.max(...v), v + ' -> ' + t);
    assert.ok(t[0] >= 0);
  }
});

/* ── the program library, sorted (Chris, 2026-12-22: "organize them in a
   manner that makes sense so we can easily choose the best options for
   clients") ───────────────────────────────────────────────────────────── */
test('program labels: kept when known, dropped when not, and a workout is told from a program', () => {
  const p = C.normalizeProgram({ name: 'X', sessions: [{ name: 'A', exercises: ['Push-up'] }],
    equipment: 'Dumbbells', level: 'expert', goal: 'fat loss', kind: 'workout', series: ' Blueprint ', part: '3' });
  assert.deepStrictEqual([p.equipment, p.level, p.goal, p.kind, p.series, p.part], ['dumbbells', '', 'fat loss', 'workout', 'Blueprint', 3]);
  const q = C.normalizeProgram({ name: 'Y', sessions: [], part: 500, kind: 'other' });
  assert.deepStrictEqual([q.equipment, q.kind, q.series, q.part], ['', 'program', '', 0]);
});
test('program labels: going to failure is read from the sets and the notes', () => {
  const one = line => C.programToFailure({ name: 'X', sessions: [{ name: 'A', exercises: [line] }] });
  assert.strictEqual(one('Squat: 3 x 10'), false);
  assert.strictEqual(one('Squat'), false);
  assert.strictEqual(one('Curls: 4 x to failure'), true);
  assert.strictEqual(one('Push-up: 3 x AMRAP'), true);
  assert.strictEqual(one('Press: 3 x 8 | Then 2 forced reps'), true);
  assert.strictEqual(one('Press: 3 x 8 | Drop set on the last'), true);
  assert.strictEqual(one('Press: 3 x 8 | Rest-pause'), true);
  // The technique named only in the title or the series still counts.
  const named = (o) => C.programToFailure(Object.assign({ name: 'P', sessions: [{ name: 'A', exercises: ['Press: 3 x 1-3'] }] }, o));
  assert.strictEqual(named({ name: 'Alternating Rest-Pause Training Program' }), true);
  assert.strictEqual(named({ name: 'Week 2', series: 'Oxford Drop Sets' }), true);
  assert.strictEqual(named({ name: 'Fail Not Fail Program' }), false);
  assert.strictEqual(named({ name: 'Upper / Lower' }), false);
});
test('program fit: equipment, days, level and Rule One, from the questionnaire', () => {
  const home = { equipment: 'dumbbells\nbands', trainWhere: 'home gym', daysPerWeek: '2', experience: 'never', birthday: '1990-01-01', weight: '200', goalWeight: '200' };
  const prog = (o, lines) => Object.assign({ name: 'P', sessions: [{ name: 'A', exercises: lines || ['Squat'] }, { name: 'B', exercises: ['Row'] }] }, o);
  const fit = (o, a, lines) => C.programFit(prog(o, lines), a || home, '2026-12-22');
  const easy = fit({ equipment: 'dumbbells', level: 'beginner' });
  assert.strictEqual(easy.fits, true);
  assert.deepStrictEqual(easy.good, ['Has the equipment', '2 days a week, as asked', 'Beginner, as their experience', 'Never to failure']);
  assert.deepStrictEqual(fit({ equipment: 'gym' }).bad, ['Needs gym']);
  assert.deepStrictEqual(fit({ level: 'advanced' }).bad, ['Advanced is past their experience']);
  assert.deepStrictEqual(fit({}, null, ['Curls: 3 x to failure']).bad, ['Goes to failure, and they are a beginner']);
  // Over 45 or in a deficit, failure is the client's choice (Chris, 2026-12-22):
  // it fits, says so, and ranks below a program that never goes to failure.
  const seasoned = Object.assign({}, home, { experience: '2+ years on a program' });
  const plain = fit({}, seasoned, ['Curls: 3 x to failure']);
  assert.strictEqual(plain.fits, true);
  assert.deepStrictEqual(plain.ask, []);
  const older = Object.assign({}, seasoned, { birthday: '1970-01-01' });
  const old = fit({}, older, ['Curls: 3 x to failure']);
  assert.strictEqual(old.fits, true);
  assert.deepStrictEqual(old.bad, []);
  assert.deepStrictEqual(old.ask, ['Goes to failure, and they are over 45: only if they want it']);
  assert.ok(fit({}, older, ['Curls: 3 x 12']).score > old.score);
  const cut = fit({}, Object.assign({}, seasoned, { goalWeight: '180' }), ['Curls: 3 x to failure']);
  assert.strictEqual(cut.fits, true);
  assert.deepStrictEqual(cut.ask, ['Goes to failure, and they are in a deficit: only if they want it']);
  // A beginner over 45 is still a beginner: it does not fit.
  assert.deepStrictEqual(fit({}, Object.assign({}, home, { birthday: '1970-01-01' }), ['Curls: 3 x to failure']).bad, ['Goes to failure, and they are a beginner']);
  // A gym member can do a dumbbell program; nobody lacks bodyweight.
  assert.strictEqual(fit({ equipment: 'dumbbells' }, { trainWhere: 'a gym' }).fits, true);
  assert.strictEqual(fit({ equipment: 'bodyweight' }, {}).fits, true);
  // A full program outranks a single workout that is otherwise the same.
  assert.ok(fit({ equipment: 'dumbbells' }).score > fit({ equipment: 'dumbbells', kind: 'workout' }).score);
});
