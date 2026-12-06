import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTimerStore,
  dayMs,
  sameTimerAccount,
  timerParts,
  timestamp,
} from '../shared/work-timer';
const scope = { site: 'https://example.atlassian.net', accountId: 'alice', revision: '1' };
function fixture() {
  let value: string | null = null,
    wall = Date.UTC(2026, 0, 1),
    mono = 0,
    offset = 60;
  const storage = {
    getItem: () => value,
    setItem: (_key: string, v: string) => {
      value = v;
    },
    removeItem: () => {
      value = null;
    },
  };
  const make = (owner: string) => createTimerStore(storage, owner, () => ({ wall, mono, offset }));
  const timer = make('a');
  const advance = (ms: number, monotonic = ms) => {
    wall += ms;
    mono += monotonic;
  };
  const current = () => timer.snapshot().records[0];
  timer.begin('host', 'TEST-1', scope, 'first');
  return {
    timer,
    make,
    advance,
    current,
    zone: (v: number) => {
      offset = v;
    },
  };
}
test('only explicit running intervals count; another issue or account cannot replace the timer', () => {
  const { timer, advance, current } = fixture();
  timer.begin('host', 'TEST-2', { ...scope, accountId: 'bob' }, 'second');
  assert.equal(timer.snapshot().records.length, 1);
  advance(12000);
  timer.control('first', 'pause');
  advance(dayMs);
  timer.control('first', 'resume');
  advance(10000);
  timer.control('first', 'stop');
  const t = current();
  assert.deepEqual(
    t.intervals.map((i) => i.end - i.start),
    [12000, 10000],
  );
  assert.equal(t.phase, 'stopped');
  assert.equal(t.parts.length, 1);
  assert.equal(t.parts[0].submitted, undefined);
  assert.ok(!sameTimerAccount(t, 'other', scope));
  assert.ok(!sameTimerAccount(t, 'host', { ...scope, site: 'https://other.example' }));
  assert.ok(!sameTimerAccount(t, 'host', { ...scope, accountId: 'bob' }));
});
for (const event of [
  'sleep',
  'backward clock',
  'wall clock jump',
  'offset change',
  'restart',
] as const) {
  test(event + ' requires review and excludes the unobserved gap', () => {
    const { timer, make, advance, zone } = fixture();
    advance(5000);
    timer.tick();
    const before = timer.snapshot().records[0].intervals[0].end;
    if (event === 'offset change') zone(120);
    advance(
      event === 'sleep' || event === 'restart' ? 60000 : event === 'backward clock' ? -5000 : 6000,
      event === 'wall clock jump' ? 0 : 6000,
    );
    const subject = event === 'restart' ? make('b') : timer;
    subject.tick();
    const t = subject.snapshot().records[0];
    assert.equal(t.phase, 'paused');
    assert.ok(t.warning);
    assert.equal(t.intervals[0].end, before);
    assert.equal(t.parts.length, 0);
  });
}
test('explicit date split uses the recorded offset, including daylight saving offsets', () => {
  const start = Date.UTC(2026, 2, 28, 22, 55),
    mid = start + 5 * 60000,
    end = mid + 10 * 60000;
  const intervals = [
    { start, end, offset: 60 },
    { start: end + dayMs, end: end + dayMs + 60000, offset: 120 },
  ];
  const parts = timerParts(intervals, true);
  assert.deepEqual(
    parts.map((p) => [p.fields.date, p.fields.minutes, p.fields.zone]),
    [
      ['2026-03-28', '5', '+01:00'],
      ['2026-03-29', '10', '+01:00'],
      ['2026-03-30', '1', '+02:00'],
    ],
  );
  assert.equal(timerParts(intervals, false)[0].fields.minutes, '16');
  assert.equal(timestamp(start, -210).zone, '-03:30');
});
test('draft corrections and an uncertain submission survive a restart and 30 days', () => {
  const { timer, advance, make } = fixture();
  timer.control('first', 'stop');
  const request = '00000000-0000-4000-8000-000000000001';
  timer.change('first', (t) => ({
    ...t,
    parts: [
      { fields: { ...t.parts[0].fields, minutes: '24', comment: 'Adjusted' }, submitted: request },
    ],
  }));
  advance(31 * dayMs);
  const restored = make('b').snapshot().records[0];
  assert.equal(restored.parts[0].submitted, request);
  assert.equal(restored.parts[0].fields.comment, 'Adjusted');
  assert.equal(restored.phase, 'stopped');
});
test('unavailable storage exposes session-only mode and preserves local intervals', () => {
  const timer = createTimerStore(
    {
      getItem: () => null,
      setItem: () => {
        throw Error('quota');
      },
      removeItem: () => {},
    },
    'owner',
  );
  timer.begin('host', 'TEST-1', scope, 'first');
  assert.equal(timer.snapshot().durable, false);
  timer.control('first', 'stop');
  assert.equal(timer.snapshot().records[0].phase, 'stopped');
  timer.change('first', () => null);
  assert.equal(timer.snapshot().records.length, 0);
});
