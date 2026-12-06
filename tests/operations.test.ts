import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createOperations, type OperationJournal, type ReceiptStorage } from '../server/operations';
import {
  OperationFailure,
  OperationDeliveryFailure,
  rejectedResponse,
} from '../server/operation-errors';
import { type OperationScope, unresolvedOperation, operationMessage } from '../shared/operations';
const scope: OperationScope = {
  site: 'https://example.atlassian.net',
  accountId: 'alice',
  revision: '1',
};
const request = (issueKey = 'TEST-1') => ({
  id: randomUUID(),
  issueKey,
  kind: 'move' as const,
  sourceStatusId: '1',
  targetStatusId: '2',
});
function memory(saved?: OperationJournal) {
  let value = saved;
  return {
    read: async () => structuredClone(value),
    write: async (next: OperationJournal) => {
      value = structuredClone(next);
    },
    snapshot: () => structuredClone(value!),
  };
}
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
async function until(check: () => boolean) {
  for (let n = 0; n < 100; n++) {
    if (check()) return;
    await tick();
  }
  assert.fail('Expected state did not arrive');
}

test('uncertain writes without a read-back never claim that a target state was observed', () => {
  for (const kind of ['move', 'comment', 'attachment'] as const) {
    const receipt = {
      id: randomUUID(),
      issueKey: 'TEST-1',
      kind,
      state: 'unknown' as const,
      createdAt: 1,
      updatedAt: 1,
    };
    assert.match(operationMessage(receipt), /^Delivery could not be confirmed/);
  }
  assert.match(
    operationMessage({
      ...request(),
      state: 'unknown',
      createdAt: 1,
      updatedAt: 1,
      observation: { statusId: '2', at: 2 },
    }),
    /^Target state observed/,
  );
});

test('startup expires old completed history but retains unresolved delivery indefinitely', async () => {
  const done = request(),
    unknown = request('TEST-2');
  const store = memory({
    version: 1,
    pauses: {},
    receipts: [
      { ...done, scope, fingerprint: 'done', state: 'confirmed', createdAt: 1, updatedAt: 1 },
      { ...unknown, scope, fingerprint: 'unknown', state: 'unknown', createdAt: 1, updatedAt: 1 },
    ],
  });
  const queue = createOperations(store, () => 31 * 86400000);
  assert.deepEqual(
    (await queue.list(scope)).receipts.map((r) => r.id),
    [unknown.id],
  );
  assert.deepEqual(
    store.snapshot().receipts.map((r) => r.id),
    [unknown.id],
  );
  await queue.close();
});

for (const adapter of ['rest', 'mcp', 'twg']) {
  test(`${adapter}: intent is durable before dispatch; duplicate clients share one result`, async () => {
    const store = memory(),
      queue = createOperations(store),
      input = request(),
      finish = gate();
    let calls = 0;
    const prepare = async () => async () => {
      calls++;
      assert.equal(store.snapshot().receipts[0].state, 'submitted');
      await finish.promise;
      return {};
    };
    await Promise.all([
      queue.enqueue(scope, input, { adapter }, prepare),
      queue.enqueue(scope, input, { adapter }, prepare),
    ]);
    await until(() => calls === 1);
    await assert.rejects(queue.enqueue(scope, request(), {}, prepare), /unfinished/);
    finish.release();
    assert.equal((await queue.wait(scope, input.id)).state, 'confirmed');
    assert.equal(calls, 1);
    await queue.enqueue(scope, input, { adapter }, async () =>
      assert.fail('replayed confirmed write'),
    );
    await queue.close();
  });
  test(`${adapter}: acceptance followed by timeout stays unknown until explicit review`, async () => {
    const store = memory(),
      queue = createOperations(store),
      input = request();
    let applied = false;
    await queue.enqueue(scope, input, {}, async () => async () => {
      applied = true;
      throw Error('timeout after acceptance');
    });
    const result = await queue.wait(scope, input.id);
    assert.equal(result.state, 'unknown');
    assert.equal(applied, true);
    const observed = await queue.reconcile(scope, input.id, async () => '2');
    assert.equal(observed.state, 'unknown');
    assert.equal(observed.observation?.statusId, '2');
    assert.equal(unresolvedOperation(observed), true);
    await assert.rejects(
      queue.enqueue(scope, request(), {}, async () => async () => ({})),
      /unfinished/,
    );
    await queue.review(scope, input.id);
    assert.equal(unresolvedOperation((await queue.list(scope)).receipts[0]), false);
    await queue.close();
  });
  test(`${adapter}: definitive rejection is Failed; later unrelated rows can succeed`, async () => {
    const queue = createOperations(memory()),
      first = request(),
      second = request('TEST-2');
    await queue.enqueue(scope, first, {}, async () => async () => {
      throw new OperationFailure('rejected', 'validator rejected');
    });
    await queue.enqueue(scope, second, {}, async () => async () => ({}));
    assert.equal((await queue.wait(scope, first.id)).state, 'failed');
    assert.equal((await queue.wait(scope, second.id)).state, 'confirmed');
    await queue.close();
  });
}
test('one mutation at a time; cancelling queued/preflighting rows never sends them', async () => {
  const queue = createOperations(memory()),
    one = request(),
    two = request('TEST-2'),
    three = request('TEST-3'),
    finish = gate();
  let started = 0;
  await queue.enqueue(scope, one, {}, async () => async () => {
    started++;
    await finish.promise;
    return {};
  });
  await until(() => started === 1);
  await queue.enqueue(scope, two, {}, async () => async () => {
    assert.fail('cancelled dispatch');
  });
  await queue.cancel(scope, two.id);
  await assert.rejects(queue.cancel(scope, one.id), /already been sent/);
  const reading = gate();
  let preparing = false;
  await queue.enqueue(scope, three, {}, async () => {
    preparing = true;
    await reading.promise;
    return async () => assert.fail('cancelled preflight dispatch');
  });
  finish.release();
  await until(() => preparing);
  await queue.cancel(scope, three.id);
  reading.release();
  assert.equal((await queue.wait(scope, one.id)).state, 'confirmed');
  assert.equal((await queue.wait(scope, two.id)).state, 'cancelled');
  assert.equal((await queue.wait(scope, three.id)).state, 'cancelled');
  await queue.close();
});
test('restart cancels unsent rows, preserves uncertainty, and never invokes a supplied replay', async () => {
  const store = memory(),
    queue = createOperations(store),
    input = request(),
    finish = gate();
  let sent = false;
  await queue.enqueue(scope, input, {}, async () => async () => {
    sent = true;
    await finish.promise;
    return {};
  });
  await until(() => sent);
  const unsent = request('TEST-2');
  await queue.enqueue(scope, unsent, {}, async () => async () => ({}));
  const restarted = createOperations(memory(store.snapshot()));
  assert.equal(
    (await restarted.list(scope)).receipts.find((r) => r.id === input.id)?.state,
    'unknown',
  );
  assert.equal(
    (await restarted.list(scope)).receipts.find((r) => r.id === unsent.id)?.state,
    'cancelled',
  );
  await restarted.enqueue(scope, input, {}, async () => assert.fail('must not replay'));
  await restarted.close();
  finish.release();
  await queue.close();
});
for (const code of ['auth', 'rate-limit'] as const)
  test(`${code} pauses unsent dispatch until explicit resume`, async () => {
    let clock = 100;
    const queue = createOperations(memory(), () => clock),
      one = request(),
      two = request('TEST-2');
    let calls = 0;
    await queue.enqueue(scope, one, {}, async () => async () => {
      throw new OperationFailure(code, 'paused', code === 'rate-limit' ? 200 : undefined);
    });
    await queue.enqueue(scope, two, {}, async () => async () => {
      calls++;
      return {};
    });
    await queue.wait(scope, one.id);
    assert.equal((await queue.list(scope)).pause?.reason, code);
    assert.equal(calls, 0);
    if (code === 'rate-limit') await assert.rejects(queue.resume(scope), /wait/);
    clock = 201;
    await queue.resume(scope);
    assert.equal((await queue.wait(scope, two.id)).state, 'confirmed');
    assert.equal(calls, 1);
    await queue.close();
  });
test('failed durable submission marker prevents every network write', async () => {
  const store = memory();
  const storage: ReceiptStorage = {
    ...store,
    write: async (next) => {
      if (next.receipts.some((r) => r.state === 'submitted')) throw Error('disk full');
      await store.write(next);
    },
  };
  const queue = createOperations(storage),
    input = request();
  await queue.enqueue(
    scope,
    input,
    {},
    async () => async () => assert.fail('write without intent'),
  );
  assert.equal((await queue.wait(scope, input.id)).state, 'failed');
  await queue.close();
});
test('failure saving confirmation retains durable submitted intent and reports Unknown', async () => {
  const store = memory();
  const queue = createOperations({
      ...store,
      write: async (next) => {
        if (next.receipts.some((r) => r.state === 'confirmed')) throw Error('disk full');
        await store.write(next);
      },
    }),
    input = request();
  await queue.enqueue(scope, input, {}, async () => async () => ({}));
  assert.equal((await queue.wait(scope, input.id)).state, 'unknown');
  await queue.close();
});
test('scope isolation, payload collision protection and no issue content in receipts', async () => {
  const store = memory(),
    queue = createOperations(store),
    input = request();
  await queue.enqueue(
    scope,
    input,
    { markdown: 'private comment', token: 'not persisted' },
    async () => async () => ({}),
  );
  await queue.wait(scope, input.id);
  for (const other of [
    { ...scope, accountId: 'bob' },
    { ...scope, site: 'https://other.atlassian.net' },
  ]) {
    assert.equal((await queue.list(other)).receipts.length, 0);
    await assert.rejects(queue.review(other, input.id), /not found/);
  }
  await assert.rejects(
    queue.enqueue(scope, input, { different: true }, async () => async () => ({})),
    /different change/,
  );
  assert.doesNotMatch(
    JSON.stringify(store.snapshot()),
    /private comment|not persisted|markdown|token/,
  );
  await queue.close();
});
test('at most two independent preflight reads per connection', async () => {
  const queue = createOperations(memory()),
    finish = gate();
  let current = 0,
    maximum = 0,
    total = 0;
  const jobs = Array.from({ length: 5 }, () =>
    queue.read(scope, async () => {
      current++;
      total++;
      maximum = Math.max(maximum, current);
      await finish.promise;
      current--;
    }),
  );
  await until(() => total === 2);
  assert.equal(maximum, 2);
  finish.release();
  await Promise.all(jobs);
  assert.equal(maximum, 2);
  await queue.close();
});
test('confirmed overlay survives stale search but releases after a later status is observed', async () => {
  const queue = createOperations(memory()),
    input = request();
  await queue.enqueue(scope, input, {}, async () => async () => ({}));
  await queue.wait(scope, input.id);
  assert.equal(
    (await queue.observeBoard(scope, [{ key: 'TEST-1', statusId: '1' }]))[0].boardObservedAt,
    undefined,
  );
  assert.ok(
    (await queue.observeBoard(scope, [{ key: 'TEST-1', statusId: '2' }]))[0].boardObservedAt,
  );
  assert.ok(
    (await queue.observeBoard(scope, [{ key: 'TEST-1', statusId: '1' }]))[0].boardObservedAt,
  );
  await queue.close();
});
test('unresolved receipts remain reviewable after a settings revision, but never cross account/site', async () => {
  const queue = createOperations(memory()),
    input = request();
  await queue.enqueue(scope, input, {}, async () => async () => {
    throw Error('timeout');
  });
  await queue.wait(scope, input.id);
  const changed = { ...scope, revision: '2' };
  assert.equal((await queue.list(changed)).receipts[0].connectionRevision, '1');
  await assert.rejects(
    queue.enqueue(changed, request(), {}, async () => async () => ({})),
    /unfinished/,
  );
  await queue.reconcile(changed, input.id, async () => '1');
  await queue.review(changed, input.id);
  const next = request();
  await queue.enqueue(changed, next, {}, async () => async () => ({}));
  assert.equal((await queue.wait(changed, next.id)).state, 'confirmed');
  await queue.close();
});
test('lost acknowledgement recovery creates an unknown receipt and prevents a late request from sending', async () => {
  const queue = createOperations(memory()),
    input = request();
  assert.equal((await queue.recover(scope, input)).state, 'unknown');
  await assert.rejects(
    queue.enqueue(scope, input, { late: true }, async () => async () => assert.fail('late replay')),
    /different change/,
  );
  await queue.review(scope, input.id);
  await queue.close();
});
test('MCP transport auth failure pauses dispatch without claiming the submitted write was rejected', async () => {
  const queue = createOperations(memory()),
    input = request();
  await queue.enqueue(scope, input, {}, async () => async () => {
    throw new OperationDeliveryFailure('unknown', 'auth');
  });
  assert.equal((await queue.wait(scope, input.id)).state, 'unknown');
  assert.equal((await queue.list(scope)).pause?.reason, 'auth');
  await queue.close();
});
test('REST rate-limit delay is preserved; server failures and request timeout remain unknown', () => {
  const limited = rejectedResponse(429, 'limited', '120');
  assert.ok(limited instanceof OperationFailure);
  assert.equal(limited.code, 'rate-limit');
  assert.ok(limited.retryAt! > Date.now() + 119000);
  for (const status of [408, 500, 502, 503])
    assert.equal(rejectedResponse(status, 'uncertain') instanceof OperationFailure, false);
});
test('bounded journal preserves every unresolved marker and rejects new work when all slots are unresolved', async () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({
    ...request(`TEST-${i + 1}`),
    scope,
    fingerprint: 'fixture',
    state: 'unknown' as const,
    createdAt: 1,
    updatedAt: 1,
  }));
  const queue = createOperations(memory({ version: 1, receipts: rows, pauses: {} }));
  await assert.rejects(
    queue.enqueue(scope, request('TEST-1001'), {}, async () => async () => ({})),
    /Resolve pending/,
  );
  assert.equal((await queue.list(scope)).receipts.length, 1000);
  await queue.close();
});

test('batch field read-back after restart distinguishes matching and different values without resolving delivery', async () => {
  const store = memory(),
    queue = createOperations(store),
    batchId = randomUUID();
  const input = {
    id: randomUUID(),
    batchId,
    issueKey: 'TEST-1',
    kind: 'fields' as const,
    fieldTarget: { id: 'labels', review: 'target-fingerprint' },
  };
  await queue.enqueue(scope, input, {}, async () => async () => {
    throw Error('timeout after acceptance');
  });
  assert.equal((await queue.wait(scope, input.id)).state, 'unknown');
  await queue.close();
  const recovered = createOperations(store);
  for (const match of [true, false]) {
    const receipt = await recovered.reconcile(
      scope,
      input.id,
      async () => assert.fail('unexpected status read'),
      async (key, id, original) => {
        assert.equal(key, input.issueKey);
        assert.equal(id, 'labels');
        assert.deepEqual(original, scope);
        return match ? 'target-fingerprint' : 'different-fingerprint';
      },
    );
    assert.equal(receipt.batchId, batchId);
    assert.equal(receipt.fieldMatch, match);
    assert.equal(receipt.state, 'unknown');
    assert.equal(unresolvedOperation(receipt), true);
    assert.ok(!('fieldTarget' in receipt));
  }
  await recovered.close();
});

test('worklog ambiguity survives restart until a correlated Jira entry is found', async () => {
  const store = memory(),
    first = createOperations(store),
    intent = { id: randomUUID(), issueKey: 'TEST-1', kind: 'worklog' as const };
  let writes = 0;
  const send = async () => async () => {
    writes++;
    throw Error('timeout after acceptance');
  };
  await first.enqueue(scope, intent, { minutes: 30 }, send);
  assert.equal((await first.wait(scope, intent.id)).state, 'unknown');
  await first.close();
  const next = createOperations(store);
  assert.equal((await next.enqueue(scope, intent, { minutes: 30 }, send)).state, 'unknown');
  const identical = { ...intent, id: randomUUID() };
  await assert.rejects(next.enqueue(scope, identical, { minutes: 30 }, send), /unfinished/);
  await assert.rejects(
    next.reconcile(
      scope,
      intent.id,
      async () => '',
      undefined,
      async () => {
        throw Error('No matching submission identifier');
      },
    ),
  );
  const resolved = await next.reconcile(
    scope,
    intent.id,
    async () => '',
    undefined,
    async (key, id) => {
      assert.equal(key, intent.issueKey);
      assert.equal(id, intent.id);
      return '123';
    },
  );
  assert.equal(resolved.state, 'confirmed');
  assert.equal(resolved.resultId, '123');
  assert.equal(writes, 1);
  await next.enqueue(scope, identical, { minutes: 30 }, async () => async () => ({
    resultId: '124',
  }));
  assert.equal((await next.wait(scope, identical.id)).resultId, '124');
  await next.close();
});
