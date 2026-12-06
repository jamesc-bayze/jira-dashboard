import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const operationState = z.enum([
  'queued',
  'submitted',
  'confirmed',
  'failed',
  'unknown',
  'cancelled',
]);
export const operationKind = z.enum(['move', 'comment', 'attachment', 'fields', 'worklog']);
export const operationScope = z.object({
  site: z.string().url(),
  accountId: z.string().min(1),
  revision: z.string().min(1),
});
export const operationReceipt = z.object({
  id: z.string().uuid(),
  batchId: z.string().uuid().optional(),
  connectionRevision: z.string().optional(),
  issueKey: z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/),
  kind: operationKind,
  state: operationState,
  createdAt: z.number(),
  updatedAt: z.number(),
  sourceStatusId: z.string().optional(),
  targetStatusId: z.string().optional(),
  code: z
    .enum([
      'rejected',
      'preflight',
      'connection-changed',
      'auth',
      'rate-limit',
      'delivery',
      'restarted',
      'storage',
      'work-not-started',
    ])
    .optional(),
  resultId: z.string().optional(),
  fieldMatch: z.boolean().optional(),
  reviewedAt: z.number().optional(),
  observation: z.object({ statusId: z.string(), at: z.number() }).optional(),
  boardObservedAt: z.number().optional(),
});
export const operationPause = z.object({
  reason: z.enum(['auth', 'rate-limit']),
  until: z.number().optional(),
});
export const operationFeed = z.object({
  receipts: z.array(operationReceipt),
  pause: operationPause.nullable(),
  scopeKey: z.string().optional(),
});
const context = z.object({ revision: z.string().min(1) });
export const readOperations = defineRpc({
  name: 'operations.list',
  input: context,
  output: operationFeed,
});
export const cancelOperation = defineRpc({
  name: 'operations.cancel',
  input: context.extend({ id: z.string().uuid() }),
  output: operationReceipt,
});
export const reconcileOperation = defineRpc({
  name: 'operations.reconcile',
  input: context.extend({ id: z.string().uuid() }),
  output: operationReceipt,
});
export const reviewOperation = defineRpc({
  name: 'operations.review',
  input: context.extend({ id: z.string().uuid() }),
  output: operationReceipt,
});
export const recoverOperation = defineRpc({
  name: 'operations.recover',
  input: context.extend({
    receipt: operationReceipt.pick({
      id: true,
      issueKey: true,
      kind: true,
      sourceStatusId: true,
      targetStatusId: true,
    }),
  }),
  output: operationReceipt,
});
export const resumeOperations = defineRpc({
  name: 'operations.resume',
  input: context,
  output: operationFeed,
});
export type OperationReceipt = z.infer<typeof operationReceipt>;
export type OperationScope = z.infer<typeof operationScope>;
export type OperationFeed = z.infer<typeof operationFeed>;
export type OperationPause = z.infer<typeof operationPause>;
export const pendingOperation = (r: OperationReceipt) =>
  r.state === 'queued' || r.state === 'submitted';
export const unresolvedOperation = (r: OperationReceipt) =>
  pendingOperation(r) || (r.state === 'unknown' && !r.reviewedAt);
export function operationLabel(r: OperationReceipt) {
  return {
    queued: 'Saving · queued',
    submitted: 'Saving',
    confirmed: 'Confirmed',
    failed: 'Failed',
    unknown: r.reviewedAt ? 'Reviewed · outcome unknown' : 'Outcome unknown',
    cancelled: 'Cancelled',
  }[r.state];
}
export function operationMessage(r: OperationReceipt) {
  if (r.code === 'work-not-started')
    return 'Jira status changed, but work could not start. Check the workspace before using Start work.';
  if (r.state === 'unknown' && r.fieldMatch !== undefined)
    return r.fieldMatch
      ? 'Reviewed value observed in Jira. The request outcome is still unknown.'
      : 'Current Jira value differs from the reviewed change. Check the issue before retrying.';
  if (r.state === 'failed' && r.code === 'preflight' && r.batchId)
    return 'Could not verify the reviewed edit. Preview this issue again.';
  if (r.state === 'unknown')
    return r.observation && r.observation.statusId === r.targetStatusId
      ? 'Target state observed in Jira. This does not prove that this request succeeded.'
      : r.observation
        ? 'Current Jira status read. Check the issue before allowing another attempt.'
        : 'Delivery could not be confirmed. Check Jira before allowing another attempt.';
  if (r.code === 'auth') return 'Check the connection and permissions. Unsent changes are paused.';
  if (r.code === 'rate-limit')
    return 'Jira rate limited this connection. Unsent changes are paused.';
  if (r.code === 'connection-changed')
    return 'The connection or account changed. This change was not sent.';
  if (r.code === 'storage')
    return 'The host could not save the operation receipt. Check host storage before continuing.';
  if (r.state === 'failed')
    return 'The change was not applied. Review the current issue and try again.';
  if (r.state === 'cancelled') return 'Cancelled before sending. No change was sent to Jira.';
  return r.state === 'queued'
    ? 'Waiting for this connection’s earlier changes.'
    : r.state === 'submitted'
      ? 'Waiting for Jira. Other issues remain available.'
      : 'Jira confirmed this change.';
}
