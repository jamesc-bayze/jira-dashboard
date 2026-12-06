import { createHash } from 'node:crypto';
import type { createOperations } from './operations';
import type { Connection } from '../shared/contracts';
import type { OperationScope } from '../shared/operations';
import { fieldMetadata, transitionValues, type TransitionField } from '../shared/transition-fields';
import { fetchBoard, issueSession } from './jira';

export type Workflow = Pick<
  Awaited<ReturnType<typeof issueSession>>,
  'availableTransitions' | 'transition'
>;
export type TransitionSession = (config: Connection, key: string) => Promise<Workflow>;

export async function discoverTransitions(
  config: Connection,
  key: string,
  sprintId: number,
  readBoard = fetchBoard,
  session: TransitionSession = issueSession,
) {
  const board = await readBoard(config, sprintId);
  const issue = board.issues.find((item) => item.key === key);
  if ((board.selectedSprintId !== undefined && board.selectedSprintId !== sprintId) || !issue)
    throw Error('This issue is no longer assigned to you in this sprint. Refresh the board.');
  const jira = await session(config, key);
  const options = (await jira.availableTransitions()).flatMap((transition) => {
    const column = board.columns.find((c) => c.statusIds.includes(transition.to.id));
    if (!column || transition.to.id === issue.statusId) return [];
    const fields = Object.entries(transition.fields ?? {}).map(([id, field]) =>
      fieldMetadata(id, field),
    );
    return [
      {
        id: transition.id,
        name: transition.name,
        statusId: transition.to.id,
        statusName: transition.to.name,
        column: column.name,
        fields,
        required: fields.filter((field) => field.required).map((field) => field.name),
      },
    ];
  });
  return { jira, issue, columns: board.columns, options };
}

type TransitionTarget = { id: string; statusId: string; fields?: TransitionField[] };
type Selection = { transitionId: string; statusId: string; fields?: Record<string, string> };
export function prepareTransition<T extends TransitionTarget>(input: Selection, options: T[]) {
  const matches = options.filter((option) => option.id === input.transitionId);
  const target = matches[0];
  if (matches.length !== 1 || target.statusId !== input.statusId)
    throw Error('This transition is no longer available. Refresh and choose again.');
  const fields = transitionValues(target.fields ?? [], input.fields ?? {});
  return { target, fields };
}
export function submitTransition(
  prepared: ReturnType<typeof prepareTransition>,
  transition: Workflow['transition'],
) {
  return transition(prepared.target.id, prepared.fields);
}

type Discovery = Awaited<ReturnType<typeof discoverTransitions>>;
export function transitionReview(
  scope: OperationScope,
  sprintId: number,
  issue: Discovery['issue'],
  option: Discovery['options'][number],
) {
  const snapshot = [
    scope.site,
    scope.accountId,
    scope.revision,
    sprintId,
    issue.key,
    issue.statusId,
    option,
  ];
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}
export function prepareReviewedTransition(
  scope: OperationScope,
  input: Selection & { sprintId: number; review: string },
  fresh: Discovery,
) {
  const prepared = prepareTransition(input, fresh.options);
  if (input.review !== transitionReview(scope, input.sprintId, fresh.issue, prepared.target))
    throw Error(
      'The issue, connection or transition changed. Review the current transition before moving.',
    );
  for (const field of prepared.target.fields) {
    if (field.required && !Object.hasOwn(prepared.fields, field.id))
      throw Error(
        field.kind === 'unsupported'
          ? 'Complete ' + field.name + ' in Jira.'
          : 'Enter a value for ' + field.name + ' and review the move.',
      );
  }
  return () => submitTransition(prepared, fresh.jira.transition);
}

type ReviewedMove = Selection & {
  key: string;
  sprintId: number;
  operationId: string;
  sourceStatusId: string;
  review: string;
};
export function enqueueReviewedTransition(
  operations: ReturnType<typeof createOperations>,
  scope: OperationScope,
  input: ReviewedMove,
  discover: () => Promise<Discovery>,
  verify: () => Promise<unknown>,
  batchId?: string,
) {
  return operations.enqueue(
    scope,
    {
      id: input.operationId,
      batchId,
      kind: 'move',
      issueKey: input.key,
      sourceStatusId: input.sourceStatusId,
      targetStatusId: input.statusId,
    },
    input,
    async () => {
      await verify();
      const fresh = await discover();
      if (fresh.issue.key !== input.key || fresh.issue.statusId !== input.sourceStatusId)
        throw Error('The issue status changed. Review the transition again.');
      const submit = prepareReviewedTransition(scope, input, fresh);
      await verify();
      return async () => {
        await submit();
        return {};
      };
    },
  );
}
export async function applyReviewedTransition(
  operations: ReturnType<typeof createOperations>,
  scope: OperationScope,
  input: ReviewedMove,
  discover: () => Promise<Discovery>,
  verify: () => Promise<unknown>,
) {
  const receipt = await enqueueReviewedTransition(operations, scope, input, discover, verify);
  const operation = await operations.wait(scope, receipt.id);
  return { operation, errorMessage: operations.failure(scope, operation.id) };
}
