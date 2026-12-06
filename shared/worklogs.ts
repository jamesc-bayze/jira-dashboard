import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { operationReceipt, operationScope } from './operations';

const issue = z.string().regex(/^[A-Z][A-Z0-9_]*-[1-9]\d*$/);
export const worklogEntry = z.object({
  minutes: z.number().int().positive().max(35791394),
  started: z.string().datetime({ offset: true }),
  comment: z.string().trim().max(4000),
  estimate: z.enum(['leave', 'auto']),
});
export type WorklogEntry = z.infer<typeof worklogEntry>;
export const worklogRow = z.object({
  id: z.string(),
  author: z.string(),
  accountId: z.string().optional(),
  started: z.string(),
  seconds: z.number(),
  comment: z.string(),
  restricted: z.boolean(),
});
export const listWorklogs = defineRpc({
  name: 'worklogs.list',
  input: z.object({ key: issue, revision: z.string(), cursor: z.string().max(2048).optional() }),
  output: z.object({
    scope: operationScope,
    rows: z.array(worklogRow),
    next: z.string().nullable(),
    canWrite: z.boolean(),
  }),
});
export const logTime = defineRpc({
  name: 'worklogs.add',
  input: z.object({
    key: issue,
    scope: operationScope,
    id: z.string().uuid(),
    entry: worklogEntry,
  }),
  output: operationReceipt,
});
