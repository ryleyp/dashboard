const { test } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../planner/logic.js');

test('weeks start on Monday, including when today is Sunday', () => {
  assert.equal(L.dayKey(L.mondayOf(new Date(2026, 11, 13))), '2026-12-07');
  assert.equal(L.dayKey(L.mondayOf(new Date(2026, 11, 7, 23, 59))), '2026-12-07');
  assert.equal(L.dayKey(L.addDays(L.parseDay('2026-12-31'), 1)), '2027-01-01');
});

test('durations come from Todoist first, then this device, then default to an hour', () => {
  assert.equal(L.taskDur({ id: 'a', duration: { amount: 45, unit: 'minute' } }, { a: 30 }), 45);
  assert.equal(L.taskDur({ id: 'a', duration: { amount: 1, unit: 'day' } }), 1440);
  assert.equal(L.taskDur({ id: 'a', duration: null }, { a: 30 }), 30);
  assert.equal(L.taskDur({ id: 'b' }, {}), 60);
  assert.equal(L.fmtDur(90), '1h 30m');
  assert.equal(L.fmtDur(120), '2h');
  assert.equal(L.fmtDur(15), '15m');
});

test('due dates become timed blocks, all-day tasks, or nothing', () => {
  const timed = L.dueWhen({ id: 'a', due: { date: '2026-12-09T14:00:00' }, duration: { amount: 30, unit: 'minute' } });
  assert.equal(timed.timed, true);
  assert.equal(timed.start.getHours(), 14);
  assert.equal(timed.mins, 30);
  assert.deepEqual(L.dueWhen({ id: 'b', due: { date: '2026-12-09' } }), { timed: false, day: '2026-12-09' });
  assert.equal(L.dueWhen({ id: 'c' }), null);
});

test('overlapping blocks share lanes and separate clusters reset', () => {
  const items = L.layoutLanes([{ s: 540, e: 600 }, { s: 570, e: 630 }, { s: 580, e: 590 }, { s: 700, e: 760 }]);
  const at = (s) => items.find((i) => i.s === s);
  assert.deepEqual([at(540).lane, at(570).lane, at(580).lane], [0, 1, 2]);
  assert.equal(at(540).lanes, 3);
  assert.deepEqual([at(700).lane, at(700).lanes], [0, 1]);
  // A block that starts exactly when another ends doesn't overlap it.
  const touch = L.layoutLanes([{ s: 540, e: 600 }, { s: 600, e: 660 }]);
  assert.deepEqual(touch.map((i) => i.lanes), [1, 1]);
});

test('finished tasks in the same five minutes share one mark, in completion order', () => {
  const from = new Date('2026-12-07T00:00:00Z'), to = new Date('2026-12-14T00:00:00Z');
  const done = [
    { id: '2', content: 'Second', completed_at: '2026-12-09T15:03:00.000000Z' },
    { id: '1', content: 'First', completed_at: '2026-12-09T15:01:00.000000Z' },
    { id: '3', content: 'Later', completed_at: '2026-12-09T15:05:00.000000Z' },
    { id: '4', content: 'Was blocked', completed_at: '2026-12-09T15:02:00Z', due: { date: '2026-12-09T15:00:00' } },
    { id: '5', content: 'Before logging began', completed_at: '2026-12-01T09:00:00Z' },
    { id: '6', content: 'Next week', completed_at: '2026-12-15T09:00:00Z' },
  ];
  const groups = L.groupDoneMarks(done, { since: '2026-12-02T00:00:00Z', from, to });
  assert.deepEqual([...groups.keys()], ['2026-12-09T15:00:00.000Z', '2026-12-09T15:05:00.000Z']);
  const [key, list] = [...groups][0];
  assert.deepEqual(list.map((c) => c.id), ['1', '2']);
  const body = L.doneMarkBody(key, list);
  assert.equal(body.summary, '✓ 2 tasks: First, Second');
  assert.equal(body.extendedProperties.private.tbIds, '1,2');
  assert.equal(body.transparency, 'transparent', 'marks must not show you as busy');
  assert.equal(new Date(body.end.dateTime) - new Date(body.start.dateTime), L.DONE_MINS * 60000);
  assert.equal(L.doneMarkBody('k', [done[2]]).summary, '✓ Later');
});

test('resizing snaps to 15 minutes, never below 15 or past the end of the day', () => {
  assert.equal(L.resizeMins(60, 13, 52, 600), 75);
  assert.equal(L.resizeMins(60, 5, 52, 600), 60);
  assert.equal(L.resizeMins(30, -500, 52, 600), 15);
  assert.equal(L.resizeMins(60, 5000, 52, 120), 120);
});

test('slots round to quarter hours for drops and half hours for taps, inside the visible day', () => {
  const hours = { start: 7, end: 21 };
  assert.equal(L.slotMinutes(52 * 2 + 13, 52, hours, false), 9 * 60 + 15);
  assert.equal(L.slotMinutes(52 * 2 + 13, 52, hours, true), 9 * 60);
  assert.equal(L.slotMinutes(-40, 52, hours, false), 7 * 60);
  assert.equal(L.slotMinutes(52 * 30, 52, hours, true), 21 * 60 - 15);
});

test('only https links are clickable', () => {
  assert.equal(L.safeUrl('https://meet.google.com/abc'), 'https://meet.google.com/abc');
  assert.equal(L.safeUrl('javascript:alert(1)'), null);
  assert.equal(L.safeUrl('http://example.com'), null);
  assert.equal(L.safeUrl(undefined), null);
});
