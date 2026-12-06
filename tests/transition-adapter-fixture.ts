import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Board } from '../shared/contracts';
import { createOperations } from '../server/operations';
import {
  applyReviewedTransition,
  discoverTransitions,
  transitionReview,
  type Workflow,
} from '../server/transitions';

const scope = { site: 'https://example.atlassian.net', accountId: 'user', revision: '1' };
const issue = { key: 'TEST-1', statusId: '1' };
const board = { issues: [issue], columns: [{ name: 'Review', statusIds: ['2', '3'] }] } as Board;
export async function exerciseAdapter(
  config: Parameters<typeof discoverTransitions>[0],
  session: () => Promise<Workflow>,
  transitionId: string,
  fields: Record<string, string>,
  key = 'TEST-1',
) {
  const read = () =>
    discoverTransitions(
      config,
      key,
      1,
      async () => ({ ...board, issues: [{ ...board.issues[0], key }] }),
      session,
    );
  const preview = await read(),
    option = preview.options.find((o) => o.id === transitionId)!;
  const input = {
    operationId: randomUUID(),
    sourceStatusId: '1',
    key,
    sprintId: 1,
    transitionId,
    statusId: option.statusId,
    fields,
    review: transitionReview(scope, 1, preview.issue, option),
  };
  const queue = createOperations({ read: async () => undefined, write: async () => {} });
  try {
    const result = await applyReviewedTransition(queue, scope, input, read, async () => {});
    assert.equal(result.operation.state, 'confirmed', result.errorMessage);
    const replay = await applyReviewedTransition(
      queue,
      scope,
      input,
      async () => assert.fail('duplicate reached discovery'),
      async () => {},
    );
    assert.deepEqual(replay, result);
  } finally {
    await queue.close();
  }
}
