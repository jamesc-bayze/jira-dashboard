import test from 'node:test';
import assert from 'node:assert/strict';
import { observeCompletions, type Observation } from '../shared/completion-review';
const working: Observation = { id: 'agent-a', state: 'working', turnId: 'one' };
const finished: Observation = { id: 'agent-a', state: 'finished', stamp: 'finished-1' };
const baseline = () => new Map();
test('completion requires a continuous active-to-finished observation of the same agent', () => {
  for (const state of ['finished', 'idle', 'needs-input', 'failed', 'unavailable'] as const) {
    const before = observeCompletions(baseline(), [{ ...working, state }]);
    assert.equal(observeCompletions(before, [finished]).size, 0);
  }
  const before = observeCompletions(baseline(), [working]);
  assert.equal(observeCompletions(before, [{ ...finished, id: 'agent-b' }]).size, 0);
  assert.equal(observeCompletions(before, [{ ...finished, turnId: 'other' }]).size, 0);
  const done = observeCompletions(before, [finished]);
  assert.equal(done.get('agent-a')?.turnId, 'one');
  assert.deepEqual(observeCompletions(done, [finished]), done);
  assert.equal(
    observeCompletions(done, [{ ...working, turnId: 'two' }]).get('agent-a')?.finishedAt,
    undefined,
  );
  assert.equal(observeCompletions(baseline(), [finished]).size, 0);
});
test('a session without a turn identity can review one observed finish but cannot infer a missed run', () => {
  const active = observeCompletions(baseline(), [{ ...working, turnId: undefined }]);
  const done = observeCompletions(active, [finished]);
  assert.equal(done.get('agent-a')?.finishedAt, finished.stamp);
  assert.equal(observeCompletions(done, [{ ...finished, stamp: 'later' }]).size, 0);
  assert.equal(observeCompletions(observeCompletions(active, []), [finished]).size, 0);
});
