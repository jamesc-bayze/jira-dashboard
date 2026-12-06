import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { operationReceipt } from './operations';

export const fieldIds = ['summary', 'priority', 'labels', 'duedate', 'assignee'] as const;
export type FieldId = (typeof fieldIds)[number];
export const names: Record<FieldId, string> = {
  summary: 'Summary',
  priority: 'Priority',
  labels: 'Labels',
  duedate: 'Due date',
  assignee: 'Assignee',
};
const choice = z.object({ value: z.string(), label: z.string() });
export type FieldChoice = z.infer<typeof choice>;
const field = z.object({
  id: z.enum(fieldIds),
  value: z.string(),
  display: z.string(),
  required: z.boolean(),
  choices: z.array(choice),
  review: z.string(),
});
export type EditField = z.infer<typeof field>;
const context = z.object({
  key: z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/),
  revision: z.string().min(1),
});
export const readEditFields = defineRpc({
  name: 'fields.read',
  input: context,
  output: z.object({ fields: z.array(field), note: z.string().optional() }),
});
export const findAssignees = defineRpc({
  name: 'fields.users',
  input: context.extend({ query: z.string().max(255) }),
  output: z.array(choice),
});
const change = z.object({
  id: z.enum(fieldIds),
  review: z.string().length(64),
  value: z.string().max(32767),
  label: z.string().max(255).optional(),
});
export type FieldChange = z.infer<typeof change>;
export const saveEditFields = defineRpc({
  name: 'fields.save',
  input: context.extend({ operationId: z.string().uuid(), changes: z.array(change).min(1).max(5) }),
  output: z.object({ operation: operationReceipt, errorMessage: z.string().optional() }),
});
export const batchFieldRow = context
  .pick({ key: true })
  .extend({ operationId: z.string().uuid(), change });
export const queueBatchFields = defineRpc({
  name: 'fields.queue-batch',
  input: z
    .object({
      revision: context.shape.revision,
      batchId: z.string().uuid(),
      sprintId: z.number().int().positive(),
      boardId: z.number().int().positive(),
      rows: z.array(batchFieldRow).min(1).max(20),
    })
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
export function normalizeValue(id: FieldId, value: string) {
  if (id === 'labels') return [...new Set(value.split(/\s+/).filter(Boolean))].sort().join(' ');
  return value.trim();
}
