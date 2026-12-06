import { z } from 'zod';
import type { ActivityState } from './workspace-activity';

export const completionContext = z.object({
  workspaceId: z.string().min(1),
  agentId: z.string().min(1),
  projectId: z.string().min(1),
  finishedAt: z.string().min(1),
  turnId: z.string().min(1).optional(),
  mappingRevision: z.string().min(1),
});
export type CompletionContext = z.infer<typeof completionContext>;
export type Observation = { id: string; state: ActivityState; turnId?: string; stamp?: string };
type Entry = { state: ActivityState; turnId?: string; finishedAt?: string };
// Each instance observes one continuous foreground session. A finished snapshot alone
// cannot establish when a turn began, including after a reconnect or a missed poll.
export function observeCompletions(previous: Map<string, Entry>, samples: Observation[]) {
  const next = new Map<string, Entry>();
  for (const sample of samples) {
    const before = previous.get(sample.id);
    if (sample.state === 'working')
      next.set(sample.id, { state: 'working', turnId: sample.turnId });
    if (sample.state !== 'finished' || !sample.stamp || !before) continue;
    if (before.turnId && sample.turnId && before.turnId !== sample.turnId) continue;
    if (before.state === 'working' || before.finishedAt === sample.stamp)
      next.set(sample.id, {
        state: 'finished',
        finishedAt: sample.stamp,
        turnId: before.turnId ?? sample.turnId,
      });
  }
  return next;
}
