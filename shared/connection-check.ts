import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
export const connectionCheckResult = z.object({
  ok: z.boolean(),
  permissionCheckReason: z
    .enum(['missing-scope', 'no-issue', 'no-sprint', 'unavailable'])
    .optional(),
  issuePermissions: z
    .object({
      issueKey: z.string(),
      move: z.boolean().nullable(),
      comment: z.boolean().nullable(),
      upload: z.boolean().nullable(),
    })
    .optional(),
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+$/)
    .optional(),
  contracts: z
    .object({
      move: z.boolean().nullable(),
      comment: z.boolean().nullable(),
      upload: z.boolean().nullable(),
    })
    .optional(),
  steps: z.array(
    z.object({
      label: z.string(),
      state: z.enum(['passed', 'failed', 'skipped']),
      message: z.string(),
    }),
  ),
});
export const testConnection = defineRpc({
  name: 'connection.test',
  input: z.object({ boardUrl: z.string().trim().min(1), envPath: z.string().trim().min(1) }),
  output: connectionCheckResult,
});
