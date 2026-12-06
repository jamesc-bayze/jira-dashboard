import type { Issue } from './contracts';
import { activityKey, type WorkspaceActivity } from './workspace-activity';

export const attentionGroups = [
  'Needs input',
  'Failed',
  'Awaiting inspection',
  'Activity unclear',
] as const;
type Group = (typeof attentionGroups)[number];
type InboxRow = {
  workspaceId: string;
  issues: Issue[];
  group: Group;
  reason?: string;
  signature?: string;
};

export function attentionRows(issues: Issue[], activity: Record<string, WorkspaceActivity>) {
  const workspaces = new Map<string, Issue[]>();
  for (const issue of issues) {
    if (!issue.linkedWorkspace) continue;
    const id = issue.linkedWorkspace.workspaceId;
    const linked = workspaces.get(id) ?? [];
    linked.push(issue);
    workspaces.set(id, linked);
  }
  const rows: InboxRow[] = [];
  for (const [workspaceId, linked] of workspaces) {
    const agents = new Set(
      linked.flatMap((issue) =>
        issue.linkedWorkspace?.agentId ? [issue.linkedWorkspace.agentId] : [],
      ),
    );
    const agentId = [...agents][0];
    const value = activity[activityKey({ workspaceId, agentId })];
    let group: Group;
    let reason: string | undefined;
    if (agents.size > 1) {
      group = 'Activity unclear';
      reason = 'Multiple linked agents';
    } else if (!value || value.state === 'unavailable') {
      group = 'Activity unclear';
      reason = 'Activity unavailable';
    } else if (value.state === 'needs-input') group = 'Needs input';
    else if (value.state === 'failed') group = 'Failed';
    else if (value.state === 'finished' && value.requiresAttention !== false)
      group = 'Awaiting inspection';
    else if (value.state === 'attention' || value.requiresAttention) {
      group = 'Activity unclear';
      reason = 'Attention requested · reason unavailable';
    } else continue;
    const signature =
      group === 'Activity unclear'
        ? undefined
        : JSON.stringify([agentId, group, value.activityAt ?? value.updatedAt]);
    rows.push({ workspaceId, issues: linked, group, reason, signature });
  }
  return rows;
}
