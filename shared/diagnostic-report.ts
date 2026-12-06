import type { z } from 'zod';
import type { connectionCheckResult } from './connection-check';

// Only fixed labels, validated versions and enumerated outcomes belong in a shareable report.
export function diagnosticReport(
  result: z.infer<typeof connectionCheckResult>,
  transport: 'rest' | 'twg' | 'mcp',
  consent: boolean,
) {
  const stages = [
    'Authentication',
    'Board access',
    'Sprint access',
    'Sprint issues',
    'Workspace issue search',
    'MCP compatibility',
    'CLI compatibility',
    'Secret file',
    'Board URL',
    'Jira site',
  ];
  const connection =
    transport === 'rest'
      ? 'REST · Jira API v3'
      : transport === 'twg'
        ? 'TWG · ' + (result.version ?? 'Version unverified')
        : 'Atlassian MCP';
  const checks = result.steps
    .filter((step) => stages.includes(step.label))
    .map(({ label, state }) => ({ label, state }));
  const actions = (['move', 'comment', 'upload'] as const).map((operation) => {
    const supported = result.contracts?.[operation];
    const label = { move: 'Move issue', comment: 'Post comment', upload: 'Upload attachment' }[
      operation
    ];
    let capability = 'Contract unverified';
    if (supported === false) capability = 'Tool unavailable or incompatible';
    else if (supported === true) capability = 'Contract verified';
    else if (transport === 'rest') capability = 'REST endpoint supported';
    const grant = transport === 'rest' ? result.issuePermissions?.[operation] : undefined;
    let permission = 'Issue permission not checked';
    if (!consent) permission = 'Write consent disabled';
    else if (grant === true) permission = 'Permission granted';
    else if (grant === false) permission = 'Permission denied';
    return { label, capability, permission };
  });
  return { connection, checks, actions };
}
