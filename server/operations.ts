import { createHash } from 'node:crypto';
import { z } from 'zod';
import {
  operationReceipt,
  operationScope,
  operationPause,
  unresolvedOperation,
  type OperationReceipt,
  type OperationScope,
  type OperationFeed,
} from '../shared/operations';
import { OperationFailure, OperationDeliveryFailure, transportPause } from './operation-errors';

const storedReceipt = operationReceipt.extend({
  scope: operationScope,
  fingerprint: z.string(),
  fieldTarget: z.object({ id: z.string(), review: z.string() }).optional(),
});
export const operationJournal = z.object({
  version: z.literal(1),
  receipts: z.array(storedReceipt).max(1000),
  pauses: z.record(z.string(), operationPause),
});
export type OperationJournal = z.infer<typeof operationJournal>;
export type ReceiptStorage = {
  read(): Promise<OperationJournal | undefined>;
  write(value: OperationJournal): Promise<void>;
  close?(): Promise<void>;
};
type Stored = z.infer<typeof storedReceipt>;
type Request = Pick<
  OperationReceipt,
  'id' | 'batchId' | 'issueKey' | 'kind' | 'sourceStatusId' | 'targetStatusId'
> & { fieldTarget?: Stored['fieldTarget'] };
type Result = { resultId?: string; warning?: boolean };
type Task = {
  scope: OperationScope;
  request: Request;
  prepare: () => Promise<() => Promise<Result>>;
};
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const connectionKey = (scope: OperationScope) => hash([scope.site, scope.accountId]);
const sameScope = (a: OperationScope, b: OperationScope) =>
  a.site === b.site && a.accountId === b.accountId && a.revision === b.revision;
const publicReceipt = ({
  scope,
  fingerprint: _fingerprint,
  fieldTarget: _target,
  ...receipt
}: Stored): OperationReceipt => ({ ...receipt, connectionRevision: scope.revision });
const retained = (r: Stored, now: number) =>
  unresolvedOperation(r) || now - r.updatedAt < 30 * 86400000;

/** Host-owned, content-free receipts. A persisted intent always precedes a write.
 * Jobs live only in memory: restart cancels queued jobs and never replays submitted ones.
 */
export function createOperations(storage: ReceiptStorage, now = Date.now) {
  let journal: OperationJournal = { version: 1, receipts: [], pauses: {} },
    closed = false;
  let serial: Promise<unknown> = Promise.resolve();
  const tasks = new Map<string, Task>(),
    pumps = new Map<string, Promise<void>>(),
    waiters = new Map<string, Set<() => void>>();
  const failures = new Map<string, string>();
  const reads = new Map<string, { active: number; waiting: Array<() => void> }>();
  const ready = storage.read().then(async (saved) => {
    if (!saved) return;
    journal = operationJournal.parse(saved);
    let changed = false;
    for (const receipt of journal.receipts) {
      if (receipt.state === 'submitted' || receipt.state === 'queued') {
        receipt.state = receipt.state === 'submitted' ? 'unknown' : 'cancelled';
        receipt.code = 'restarted';
        receipt.updatedAt = now();
        changed = true;
      }
    }
    const kept = journal.receipts.filter((r) => retained(r, now()));
    if (kept.length !== journal.receipts.length) {
      journal.receipts = kept;
      changed = true;
    }
    if (changed) await storage.write(journal);
  });
  // Attach rejection handling immediately; every entry point still fails closed on ready.
  void ready.catch(() => {});
  function transaction<T>(change: (next: OperationJournal) => T | Promise<T>): Promise<T> {
    const run = serial.then(async () => {
      await ready;
      const next = structuredClone(journal);
      const result = await change(next);
      await storage.write(next);
      journal = next;
      for (const id of failures.keys())
        if (!next.receipts.some((r) => r.id === id)) failures.delete(id);
      return result;
    });
    serial = run.catch(() => {});
    return run;
  }
  const find = (j: OperationJournal, scope: OperationScope, id: string) => {
    const r = j.receipts.find((r) => r.id === id && sameScope(r.scope, scope));
    if (!r) throw Error('Operation not found for this connection and account.');
    return r;
  };
  const findVisible = (j: OperationJournal, scope: OperationScope, id: string) => {
    const r = j.receipts.find(
      (r) => r.id === id && connectionKey(r.scope) === connectionKey(scope),
    );
    if (!r) throw Error('Operation not found for this connection and account.');
    return r;
  };
  const notify = (id: string) => {
    waiters.get(id)?.forEach((done) => done());
  };
  async function list(scope: OperationScope): Promise<OperationFeed> {
    await ready;
    await serial;
    return {
      scopeKey: hash(scope),
      receipts: journal.receipts
        .filter(
          (r) =>
            sameScope(r.scope, scope) ||
            (connectionKey(r.scope) === connectionKey(scope) && unresolvedOperation(r)),
        )
        .map(publicReceipt),
      pause: journal.pauses[connectionKey(scope)] ?? null,
    };
  }
  async function read<T>(scope: OperationScope, fn: () => Promise<T>): Promise<T> {
    const key = connectionKey(scope);
    let gate = reads.get(key);
    if (!gate) {
      gate = { active: 0, waiting: [] };
      reads.set(key, gate);
    }
    if (gate.active >= 2) await new Promise<void>((resolve) => gate!.waiting.push(resolve));
    else gate.active++;
    try {
      if (closed) throw Error('Operations are stopping.');
      return await fn();
    } finally {
      const next = gate.waiting.shift();
      if (next) next();
      else if (--gate.active === 0) reads.delete(key);
    }
  }
  function makeRoom(next: OperationJournal) {
    next.receipts = next.receipts.filter((r) => retained(r, now()));
    if (next.receipts.length >= 1000) {
      const oldest = next.receipts
        .filter((r) => !unresolvedOperation(r))
        .sort((a, b) => a.updatedAt - b.updatedAt)[0];
      if (!oldest) throw Error('Resolve pending operations before adding more.');
      next.receipts = next.receipts.filter((r) => r !== oldest);
    }
  }
  function pump(key: string) {
    if (closed || pumps.has(key)) return;
    const run = (async () => {
      await ready;
      for (;;) {
        await serial;
        if (closed || journal.pauses[key]) return;
        const receipt = journal.receipts.find(
          (r) => connectionKey(r.scope) === key && r.state === 'queued' && tasks.has(r.id),
        );
        if (!receipt) return;
        const task = tasks.get(receipt.id)!;
        let submitted = false;
        try {
          const submit = await read(task.scope, task.prepare);
          const allowed = await transaction((next) => {
            const r = find(next, task.scope, receipt.id);
            if (closed || r.state !== 'queued') return false;
            r.state = 'submitted';
            r.updatedAt = now();
            return true;
          });
          if (!allowed) continue;
          submitted = true;
          notify(receipt.id);
          const result = await submit();
          await transaction((next) => {
            const r = find(next, task.scope, receipt.id);
            r.state = 'confirmed';
            r.updatedAt = now();
            r.resultId = result.resultId;
            if (result.warning) r.code = 'work-not-started';
          });
        } catch (error) {
          const failure = error instanceof OperationFailure ? error : undefined;
          if (!submitted || failure)
            failures.set(
              receipt.id,
              error instanceof Error ? error.message.slice(0, 3000) : 'The change failed.',
            );
          try {
            await transaction((next) => {
              const r = find(next, task.scope, receipt.id);
              if (r.state === 'cancelled') return;
              r.state = submitted && !failure ? 'unknown' : 'failed';
              r.updatedAt = now();
              r.code = failure?.code ?? (submitted ? 'delivery' : 'preflight');
              const readKind =
                !submitted && error && typeof error === 'object' && 'kind' in error
                  ? error.kind
                  : undefined;
              const pause =
                failure?.code === 'auth' || failure?.code === 'rate-limit'
                  ? failure.code
                  : error instanceof OperationDeliveryFailure
                    ? error.pause
                    : !submitted
                      ? (transportPause(error) ??
                        (readKind === 'auth' || readKind === 'forbidden'
                          ? 'auth'
                          : readKind === 'rate-limit'
                            ? 'rate-limit'
                            : undefined))
                      : undefined;
              if (pause)
                next.pauses[key] = {
                  reason: pause,
                  ...(failure?.retryAt ? { until: failure.retryAt } : {}),
                };
            });
          } catch {
            // The submitted receipt is already durable. In-memory feedback must not
            // claim rejection/success when the final receipt could not be saved.
            const r = journal.receipts.find((r) => r.id === receipt.id);
            if (r) {
              r.state = submitted ? 'unknown' : 'failed';
              r.code = 'storage';
              r.updatedAt = now();
            }
          }
        } finally {
          tasks.delete(receipt.id);
          notify(receipt.id);
        }
      }
    })();
    pumps.set(key, run);
    void run
      .catch(() => {})
      .finally(() => {
        pumps.delete(key);
        if (
          !closed &&
          !journal.pauses[key] &&
          journal.receipts.some(
            (r) => connectionKey(r.scope) === key && r.state === 'queued' && tasks.has(r.id),
          )
        )
          pump(key);
      });
  }
  async function enqueue(
    scope: OperationScope,
    request: Request,
    payload: unknown,
    prepare: Task['prepare'],
  ) {
    if (closed) throw Error('Operations are stopping.');
    const fingerprint = hash(payload);
    const result = await transaction((next) => {
      const previous = next.receipts.find((r) => r.id === request.id && sameScope(r.scope, scope));
      if (previous) {
        if (previous.fingerprint !== fingerprint)
          throw Error('This operation ID was already used for a different change.');
        return publicReceipt(previous);
      }
      if (next.receipts.some((r) => r.id === request.id))
        throw Error(
          'This operation ID belongs to another connection. Start a new reviewed change.',
        );
      const active = next.receipts.find(
        (r) =>
          connectionKey(r.scope) === connectionKey(scope) &&
          r.issueKey === request.issueKey &&
          r.kind === request.kind &&
          unresolvedOperation(r),
      );
      if (active)
        throw Error(
          'This issue already has an unfinished operation. Check its outcome before trying again.',
        );
      makeRoom(next);
      const receipt: Stored = {
        ...request,
        scope,
        fingerprint,
        state: 'queued',
        createdAt: now(),
        updatedAt: now(),
      };
      next.receipts.push(receipt);
      return publicReceipt(receipt);
    });
    if (result.state === 'queued' && !tasks.has(result.id)) {
      tasks.set(result.id, { scope, request, prepare });
      pump(connectionKey(scope));
    }
    return result;
  }
  async function wait(scope: OperationScope, id: string): Promise<OperationReceipt> {
    for (;;) {
      await ready;
      await serial;
      const r = find(journal, scope, id);
      if (r.state !== 'queued' && r.state !== 'submitted') return publicReceipt(r);
      await new Promise<void>((resolve) => {
        let set = waiters.get(id);
        if (!set) {
          set = new Set();
          waiters.set(id, set);
        }
        const done = () => {
          set!.delete(done);
          if (!set!.size) waiters.delete(id);
          resolve();
        };
        set.add(done);
      });
    }
  }
  async function cancel(scope: OperationScope, id: string) {
    const result = await transaction((next) => {
      const r = findVisible(next, scope, id);
      if (r.state === 'submitted')
        throw Error('This change has already been sent. Cancellation cannot undo it.');
      if (r.state === 'queued') {
        r.state = 'cancelled';
        r.updatedAt = now();
      }
      return publicReceipt(r);
    });
    tasks.delete(id);
    notify(id);
    return result;
  }
  async function reconcile(
    scope: OperationScope,
    id: string,
    observe: (issueKey: string) => Promise<string>,
    observeField?: (key: string, id: string, scope: OperationScope) => Promise<string | undefined>,
    observeWorklog?: (key: string, id: string) => Promise<string>,
  ) {
    await ready;
    const current = findVisible(journal, scope, id);
    if (current.kind === 'worklog' && current.state === 'unknown' && observeWorklog) {
      const resultId = await read(scope, () => observeWorklog(current.issueKey, id));
      return transaction((next) => {
        const r = findVisible(next, scope, id);
        r.resultId = resultId;
        r.state = 'confirmed';
        r.updatedAt = now();
        return publicReceipt(r);
      });
    }
    if (current.state === 'unknown' && current.fieldTarget && observeField) {
      const target = current.fieldTarget;
      const observed = await read(scope, () =>
        observeField(current.issueKey, target.id, current.scope),
      );
      if (!observed) throw Error('This field is unavailable. Check the issue in Jira.');
      return transaction((next) => {
        const r = findVisible(next, scope, id);
        r.fieldMatch = observed === target.review;
        r.updatedAt = now();
        return publicReceipt(r);
      });
    }
    if (current.kind !== 'move' || current.state !== 'unknown')
      throw Error('Only an uncertain move can be checked here.');
    const statusId = await read(scope, () => observe(current.issueKey));
    return transaction((next) => {
      const r = findVisible(next, scope, id);
      r.observation = { statusId, at: now() };
      r.updatedAt = now();
      return publicReceipt(r);
    });
  }
  async function review(scope: OperationScope, id: string) {
    return transaction((next) => {
      const r = findVisible(next, scope, id);
      if (r.state !== 'unknown') throw Error('This operation does not need delivery review.');
      r.reviewedAt = now();
      r.updatedAt = now();
      return publicReceipt(r);
    });
  }
  async function recover(scope: OperationScope, request: Request) {
    return transaction((next) => {
      const found = next.receipts.find((r) => r.id === request.id);
      if (found) {
        if (connectionKey(found.scope) !== connectionKey(scope))
          throw Error('Operation not found for this connection and account.');
        return publicReceipt(found);
      }
      makeRoom(next);
      const r: Stored = {
        ...request,
        scope,
        fingerprint: 'recovered-without-acknowledgement',
        state: 'unknown',
        code: 'delivery',
        createdAt: now(),
        updatedAt: now(),
      };
      next.receipts.push(r);
      return publicReceipt(r);
    });
  }
  async function resume(scope: OperationScope) {
    await transaction((next) => {
      const key = connectionKey(scope),
        pause = next.pauses[key];
      if (pause?.until && pause.until > now())
        throw Error('Jira asked this connection to wait. Try again after the rate-limit delay.');
      delete next.pauses[key];
    });
    pump(connectionKey(scope));
    return list(scope);
  }
  async function observeBoard(
    scope: OperationScope,
    issues: Array<{ key: string; statusId: string }>,
  ) {
    await ready;
    const receipts = journal.receipts.filter(
      (r) =>
        sameScope(r.scope, scope) &&
        r.kind === 'move' &&
        r.state === 'confirmed' &&
        !r.boardObservedAt,
    );
    const caught = receipts.filter((r) =>
      issues.some((i) => i.key === r.issueKey && i.statusId !== r.sourceStatusId),
    );
    if (caught.length)
      await transaction((next) => {
        for (const r of next.receipts)
          if (caught.some((c) => c.id === r.id)) r.boardObservedAt = now();
      });
    return (await list(scope)).receipts;
  }
  async function close() {
    closed = true;
    await ready.catch(() => {});
    await Promise.allSettled([...pumps.values()]);
    await serial;
    await storage.close?.();
  }
  function failure(scope: OperationScope, id: string) {
    const r = find(journal, scope, id);
    return r.state === 'failed' ? failures.get(id) : undefined;
  }
  return {
    list,
    enqueue,
    wait,
    cancel,
    reconcile,
    review,
    recover,
    resume,
    read,
    observeBoard,
    failure,
    close,
  };
}
