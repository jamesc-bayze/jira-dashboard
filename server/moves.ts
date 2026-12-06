import type { Connection, Mapping } from '../shared/contracts';
import { startsWorkOnMove } from '../shared/moves';
import { fetchBoard, issueSession } from './jira';
import {
  discoverTransitions,
  prepareTransition,
  submitTransition,
  type TransitionSession,
} from './transitions';

export async function availableMoves(
  config: Connection,
  key: string,
  sprintId: number,
  mappings: Mapping[] = [],
  readBoard = fetchBoard,
  session: TransitionSession = issueSession,
  hasWorkspace: () => Promise<boolean> = async () => false,
) {
  const [{ jira, issue, columns, options }, existingWorkspace] = await Promise.all([
    discoverTransitions(config, key, sprintId, readBoard, session),
    hasWorkspace(),
  ]);
  const candidates = mappings.filter((mapping) => mapping.jiraProjectKey === issue.projectKey);
  const moves = options.flatMap((option) => {
    const column = columns.find((c) => c.statusIds.includes(option.statusId))!;
    if (column.statusIds.includes(issue.statusId)) return [];
    const destinations = existingWorkspace
      ? []
      : candidates.filter((mapping) =>
          startsWorkOnMove(
            option.statusId,
            mapping.startWorkStatusId,
            column,
            mapping.startWorkColumn,
          ),
        );
    return [
      {
        ...option,
        development: destinations.length > 0,
        existingWorkspace,
        ...(destinations.length
          ? {
              destinations: destinations.map((mapping) => ({
                projectId: mapping.paseoProjectId,
                name: mapping.name,
              })),
            }
          : {}),
      },
    ];
  });
  return { jira, issue, options: moves };
}
type MoveInput = {
  transitionId: string;
  statusId: string;
  projectId?: string;
  jiraOnly?: boolean;
  fields?: Record<string, string>;
};
export function validateMove(
  input: MoveInput,
  options: Awaited<ReturnType<typeof availableMoves>>['options'],
) {
  const { target, fields } = prepareTransition(input, options);
  if (input.jiraOnly && target.development)
    throw Error('The linked workspace has changed. Refresh and choose the move again.');
  if (target.destinations?.length) {
    if (input.projectId && !target.destinations.some((d) => d.projectId === input.projectId))
      throw Error(
        'This destination is no longer available for this move. Refresh and choose again.',
      );
    if (target.destinations.length > 1 && !input.projectId)
      throw Error('Choose a Paseo project before moving this issue.');
  }
  return { target, fields };
}
export async function performMove(
  input: MoveInput,
  options: Awaited<ReturnType<typeof availableMoves>>['options'],
  transition: (id: string, fields?: Record<string, unknown>) => Promise<unknown>,
  start: () => Promise<{ workspaceId: string; warning?: string }>,
) {
  const { target, fields } = validateMove(input, options);
  await submitTransition({ target, fields }, transition);
  if (target.development) {
    try {
      return await start();
    } catch (e) {
      return {
        warning:
          'Jira status changed, but work could not start: ' +
          (e instanceof Error ? e.message : 'Check Paseo and retry Start work.'),
      };
    }
  }
  return {};
}
