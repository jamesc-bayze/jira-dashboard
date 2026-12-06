import { completionContext } from './completion-review';
import { transitionField } from './transition-fields';
import { z } from 'zod';
import { defineRpc } from '@getpaseo/plugin';
import { workInput } from './contracts';
import { operationReceipt } from './operations';
const transitionOption = z.object({
  id: z.string(),
  name: z.string(),
  statusId: z.string(),
  statusName: z.string(),
  column: z.string(),
  required: z.array(z.string()),
  fields: z.array(transitionField),
});
export const moveOption = transitionOption.partial({ statusName: true, fields: true }).extend({
  development: z.boolean(),
  existingWorkspace: z.boolean().optional(),
  destinations: z.array(z.object({ projectId: z.string(), name: z.string() })).optional(),
});
export const readMoves = defineRpc({
  name: 'issue.moves',
  input: workInput,
  output: z.array(moveOption),
});
export const moveIssue = defineRpc({
  name: 'issue.move',
  input: workInput.extend({
    operationId: z.string().uuid().optional(),
    connectionRevision: z.string().optional(),
    sourceStatusId: z.string().optional(),
    transitionId: z.string(),
    statusId: z.string(),
    jiraOnly: z.boolean().optional(),
    fields: z.record(z.string(), z.string()).optional(),
  }),
  output: z.object({
    operation: operationReceipt.optional(),
    errorMessage: z.string().optional(),
    warning: z.string().optional(),
    workspaceId: z.string().optional(),
  }),
});
const transitionContext = workInput
  .pick({ key: true, sprintId: true })
  .extend({ connectionRevision: z.string().min(1) });
const reviewedOption = transitionOption.extend({ review: z.string() });
export type ReviewedOption = z.infer<typeof reviewedOption>;
export const previewTransitions = defineRpc({
  name: 'issue.transitions.preview',
  input: transitionContext.extend({ completion: completionContext.optional() }),
  output: z.object({
    completionOperationId: z.string().uuid().optional(),
    sourceStatusId: z.string(),
    options: z.array(reviewedOption),
  }),
});
const reviewedMove = transitionContext.extend({
  operationId: z.string().uuid(),
  sourceStatusId: z.string(),
  transitionId: z.string(),
  statusId: z.string(),
  review: z.string().regex(/^[a-f0-9]{64}$/),
  fields: z.record(z.string(), z.string()).optional(),
});
export const applyTransition = defineRpc({
  name: 'issue.transitions.apply',
  input: reviewedMove.extend({ completion: completionContext.optional() }),
  output: z.object({ operation: operationReceipt, errorMessage: z.string().optional() }),
});
const batchRow = reviewedMove.omit({ connectionRevision: true, sprintId: true });
export const queueBatchMoves = defineRpc({
  name: 'issue.transitions.queue-batch',
  input: transitionContext
    .omit({ key: true })
    .extend({ batchId: z.string().uuid(), rows: z.array(batchRow).min(1).max(20) })
    .refine(
      ({ rows }) =>
        new Set(rows.map((row) => row.key)).size === rows.length &&
        new Set(rows.map((row) => row.operationId)).size === rows.length,
      'Each issue and operation must be unique.',
    ),
  output: z.array(
    z.object({
      key: z.string(),
      operation: operationReceipt.optional(),
      error: z.string().optional(),
    }),
  ),
});
export const projectStatuses = defineRpc({
  name: 'project.statuses',
  input: z.object({
    projectKey: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    refresh: z.boolean().optional(),
  }),
  output: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      issueTypes: z.array(z.string()),
      statusIds: z.array(z.string()).optional(),
    }),
  ),
});
export function startsWorkOnMove(
  statusId: string,
  configured?: string,
  column?: { name: string; statusIds: string[] },
  configuredColumn?: string,
) {
  if (configuredColumn !== undefined)
    return !!configuredColumn && column?.name === configuredColumn;
  return !!configured && (column ? column.statusIds.includes(configured) : statusId === configured);
}
