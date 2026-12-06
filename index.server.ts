import {
  readEditFields,
  findAssignees,
  saveEditFields,
  queueBatchFields,
  normalizeValue,
  type FieldChange,
} from './shared/field-edits';
import { inspectFields, prepareFieldEdit, fieldReview } from './server/field-edits';
import { restFieldEditor } from './server/rest-field-edits';
import { draftIdentity } from './server/draft-identity';
import { randomUUID, createHash } from 'node:crypto';
import type { CompletionContext } from './shared/completion-review';
import { activityKey, readWorkspaceActivity } from './shared/workspace-activity';
import { createOperations } from './server/operations';
import { fileReceiptStorage, receiptDirectory } from './server/operation-storage';
import { OperationFailure } from './server/operation-errors';
import {
  readOperations,
  cancelOperation,
  reconcileOperation,
  reviewOperation,
  recoverOperation,
  resumeOperations,
  type OperationScope,
} from './shared/operations';
import { readDraftIdentity } from './shared/comment-drafts';
import { publicAttachmentSettings } from './server/attachment-settings';
import { checkMcpConnection } from './server/mcp-connection-check';
import { mcpWrites, assertMcpWrites } from './server/mcp-writes';
import { mcpContent } from './server/mcp-content';
import { readMcpIssue } from './server/mcp-issue';
import { createMcpDashboard } from './server/mcp-dashboard';
import { parseBoardUrl } from './server/jira';
import { mcpSettings } from './server/mcp-settings';
import { mcpTestConnection, mcpStart, mcpStatus, mcpCancel, mcpDisconnect } from './shared/mcp';
import { twgWrites, assertTwgWrites } from './server/twg-writes';
import { twgContent } from './server/twg-content';
import { createTwgDashboard } from './server/twg-dashboard';
import { twgStart, twgPoll, twgCancel } from './shared/twg';
import { twgSettings } from './server/twg-settings';
import { testConnection } from './shared/connection-check';
import { checkConnection } from './server/connection-check';
import {
  projectStatuses,
  readMoves,
  moveIssue,
  previewTransitions,
  applyTransition,
  queueBatchMoves,
} from './shared/moves';
import {
  discoverTransitions,
  enqueueReviewedTransition,
  applyReviewedTransition,
  transitionReview,
  type TransitionSession,
} from './server/transitions';
import { availableMoves, performMove, validateMove } from './server/moves';
import { browserPreviews } from './server/browser-preview';
import { prepareBrowserPreview, loadBrowserPreview } from './shared/attachments';
import {
  listAttachments,
  attachmentSettings,
  readAttachment,
  beginUpload,
  uploadChunk,
  finishUpload,
  cancelUpload,
} from './shared/attachments';
import {
  attachmentsSession,
  attachmentList,
  attachmentBytes,
  settings as readAttachmentSettings,
  attachmentUploads,
} from './server/attachments';
import { worklogAdapter } from './server/worklogs';
import { listWorklogs, logTime } from './shared/worklogs';
import { listComments, postComment } from './shared/comments';
import { commentsSession, readCommentPage, createComment } from './server/comments';
import {
  assertWorkDestination,
  prepareIssueBranches,
  boardWorkspaceLinks,
  validateWork,
  startIssue,
  hasExistingWork,
  savedWorkspaceIssues,
} from './server/work';
import {
  boardColumnOptions,
  fetchProjectStatuses,
  issueSession,
  fetchWorkspaceIssue,
} from './server/jira';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import {
  prepareBranches,
  workspaceIssueLink,
  readWorkspaceIssue,
  dashboardPreferences,
  connection,
  readBoard,
  readIssueDetails,
  mappings,
  startWork,
} from './shared/contracts';
import { fetchBoard } from './server/jira';
export default function contribute(server: PluginServerContext) {
  const mcp = mcpSettings();
  const mcpFiles = mcpContent();
  const mcpDashboard = createMcpDashboard();
  async function mcpBoard(config: import('./shared/contracts').Connection, sprintId?: number) {
    const reader = await mcp.ensureConnection({
      hostId: config.mcpHostId,
      site: parseBoardUrl(config.boardUrl).site,
    });
    return mcpDashboard.fetchBoard(reader, config.boardUrl, sprintId);
  }
  server.handle(mcpTestConnection, (input) =>
    checkMcpConnection(input, (target) => mcp.checkConnection(target)),
  );
  server.handle(mcpStart, (input) => mcp.start(input));
  server.handle(mcpStatus, (input) => mcp.status(input));
  server.handle(mcpCancel, (input) => mcp.cancel(input));
  server.handle(mcpDisconnect, (input) => mcp.disconnect(input));
  const twg = twgSettings();
  const content = twgContent();
  const writes = twgWrites();
  const twgDashboard = createTwgDashboard();
  server.handle(twgStart, (input) => twg.start(input));
  server.handle(twgPoll, ({ id }) => twg.poll(id));
  server.handle(twgCancel, ({ id }) => twg.cancel(id));
  server.handle(testConnection, (input) => checkConnection(input));
  const uploads = attachmentUploads();
  const uploadScopes = new Map<string, { key: string; scope: OperationScope; expires: number }>();
  const pruneUploads = () => {
    for (const [id, upload] of uploadScopes)
      if (upload.expires < Date.now()) uploadScopes.delete(id);
  };
  const previews = browserPreviews();
  server.registerSettings(dashboardPreferences);
  const settings = server.registerSettings(connection);
  const projectMappings = server.registerSettings(mappings);
  let operations: ReturnType<typeof createOperations> | undefined;
  const queue = (paseo: import('@getpaseo/client').PaseoApi) =>
    (operations ??= createOperations(fileReceiptStorage(() => receiptDirectory(paseo))));
  let identityCache: { revision: string; scope: OperationScope; expires: number } | undefined;
  async function operationContext(revision?: string, force = false) {
    const current = await settings.read();
    if (current.status !== 'ready' || (revision !== undefined && revision !== current.revision))
      throw new OperationFailure(
        'connection-changed',
        'Connection settings changed. Refresh before sending this change.',
      );
    if (
      force ||
      !identityCache ||
      identityCache.revision !== current.revision ||
      identityCache.expires < Date.now()
    ) {
      const identity = await draftIdentity(current.values, async () => {
        const reader = await mcp.ensureConnection({
          hostId: current.values.mcpHostId,
          site: parseBoardUrl(current.values.boardUrl).site,
        });
        return reader.verifiedBinding();
      });
      identityCache = {
        revision: current.revision,
        scope: { ...identity, revision: current.revision },
        expires: Date.now() + 15000,
      };
    }
    return { config: current.values, scope: identityCache.scope };
  }
  async function verifyOperation(scope: OperationScope) {
    const current = await operationContext(scope.revision, true);
    if (current.scope.site !== scope.site || current.scope.accountId !== scope.accountId)
      throw new OperationFailure(
        'connection-changed',
        'The Jira account changed. This change was not sent.',
      );
    return current.config;
  }
  async function editor(config: import('./shared/contracts').Connection, key: string) {
    if (config.transport === 'mcp') {
      assertMcpWrites(config);
      const site = parseBoardUrl(config.boardUrl).site;
      return mcpWrites(await mcp.ensureConnection({ hostId: config.mcpHostId, site }), site).editor(
        key,
      );
    }
    if (config.transport === 'twg') {
      assertTwgWrites(config);
      return writes.editor(config, key);
    }
    return restFieldEditor(config, key);
  }
  server.handle(readEditFields, async ({ key, revision }, { paseo }) => {
    const { scope, config } = await operationContext(revision, true);
    return queue(paseo).read(scope, async () =>
      inspectFields(await editor(config, key), scope, key),
    );
  });
  server.handle(findAssignees, async ({ key, revision, query }, { paseo }) => {
    const { scope, config } = await operationContext(revision, true);
    return queue(paseo).read(scope, async () => {
      const adapter = await editor(config, key);
      return adapter.users ? adapter.users(query) : [];
    });
  });
  function enqueueFields(
    ops: ReturnType<typeof createOperations>,
    scope: OperationScope,
    key: string,
    id: string,
    changes: FieldChange[],
    batch?: { batchId: string; sprintId: number; boardId: number },
  ) {
    const batchId = batch?.batchId,
      change = changes[0];
    const fieldTarget = batchId
      ? {
          id: change.id,
          review: fieldReview(scope, key, change.id, normalizeValue(change.id, change.value)),
        }
      : undefined;
    return ops.enqueue(
      scope,
      { id, kind: 'fields', issueKey: key, batchId, fieldTarget },
      batch
        ? { key, changes, ...batch }
        : { key, revision: scope.revision, operationId: id, changes },
      async () => {
        const config = await verifyOperation(scope);
        if (batch) {
          const readBoard =
            config.transport === 'mcp'
              ? mcpBoard
              : config.transport === 'twg'
                ? twgDashboard.fetchBoard
                : fetchBoard;
          const board = await readBoard(config, batch.sprintId);
          if (
            board.boardId !== batch.boardId ||
            board.selectedSprintId !== batch.sprintId ||
            !board.issues.some((issue) => issue.key === key)
          )
            throw Error('Issue left the selected board or sprint. Preview again.');
        }
        const adapter = await editor(config, key);
        const submit = await prepareFieldEdit(adapter, scope, key, changes);
        await verifyOperation(scope);
        return async () => {
          await submit();
          return {};
        };
      },
    );
  }
  server.handle(saveEditFields, async (input, { paseo }) => {
    const { scope } = await operationContext(input.revision, true),
      ops = queue(paseo);
    const receipt = await enqueueFields(ops, scope, input.key, input.operationId, input.changes);
    const operation = await ops.wait(scope, receipt.id);
    return { operation, errorMessage: ops.failure(scope, operation.id) };
  });
  server.handle(queueBatchFields, async ({ revision, rows, ...batch }, { paseo }) => {
    const { scope } = await operationContext(revision, true),
      ops = queue(paseo);
    const results = [];
    for (const { key, operationId, change } of rows) {
      try {
        results.push({
          key,
          operation: await enqueueFields(ops, scope, key, operationId, [change], batch),
        });
      } catch (error) {
        results.push({
          key,
          error: error instanceof Error ? error.message : 'Could not queue this issue.',
        });
      }
    }
    return results;
  });
  server.handle(readOperations, async ({ revision }, { paseo }) =>
    queue(paseo).list((await operationContext(revision)).scope),
  );
  server.handle(cancelOperation, async ({ revision, id }, { paseo }) => {
    const receipt = await queue(paseo).cancel((await operationContext(revision, true)).scope, id);
    if (receipt.kind === 'attachment' && receipt.state === 'cancelled') {
      uploads.cancel(id);
      uploadScopes.delete(id);
    }
    return receipt;
  });
  server.handle(reviewOperation, async ({ revision, id }, { paseo }) =>
    queue(paseo).review((await operationContext(revision, true)).scope, id),
  );
  server.handle(recoverOperation, async ({ revision, receipt }, { paseo }) =>
    queue(paseo).recover((await operationContext(revision, true)).scope, receipt),
  );
  server.handle(resumeOperations, async ({ revision }, { paseo }) =>
    queue(paseo).resume((await operationContext(revision, true)).scope),
  );
  server.handle(reconcileOperation, async ({ revision, id }, { paseo }) => {
    const { scope, config } = await operationContext(revision, true);
    return queue(paseo).reconcile(
      scope,
      id,
      async (key) => {
        if (config.transport === 'mcp') {
          const value = await readMcpIssue(
            await mcp.ensureConnection({ hostId: config.mcpHostId, site: scope.site }),
            scope.site,
            key,
          );
          if (!value) throw Error('Issue is not visible. Check it in Jira.');
          return value.issue.statusId;
        }
        if (config.transport === 'twg') {
          const value = await twgDashboard.issue(config, key);
          if (!value) throw Error('Issue is not visible. Check it in Jira.');
          return value.issue.statusId;
        }
        return (await issueSession(config, key)).status();
      },
      async (key, id, originalScope) => {
        const snapshot = await inspectFields(await editor(config, key), originalScope, key);
        return snapshot.fields.find((field) => field.id === id)?.review;
      },
      async (key, requestId) => {
        if (config.transport === 'mcp')
          throw Error(
            'Check the worklog in Jira and confirm your review. This tool cannot verify a submission identifier.',
          );
        const adapter = await worklogs(config, key);
        const seen = new Set<string>();
        let cursor: string | undefined;
        do {
          const page = await adapter.page(cursor);
          const match = page.rows.find(
            (row) => row.requestId === requestId && row.accountId === scope.accountId,
          );
          if (match) return match.id;
          cursor = page.next ?? undefined;
          if (cursor && seen.has(cursor)) throw Error('Incomplete worklog history.');
          if (cursor) seen.add(cursor);
        } while (cursor);
        throw Error(
          'No matching submission identifier found. Check the worklog in Jira before resolving.',
        );
      },
    );
  });
  async function context(key: string, sprintId: number, projectId?: string) {
    const current = await settings.read();
    const saved = await projectMappings.read();
    if (current.status !== 'ready' || saved.status !== 'ready')
      throw new Error('Configure the connection and project mappings first.');
    const { mapping, issue } = await validateWork(
      current.values,
      saved.values.items,
      key,
      sprintId,
      current.values.transport === 'mcp'
        ? mcpBoard
        : current.values.transport === 'twg'
          ? twgDashboard.fetchBoard
          : fetchBoard,
      projectId,
    );
    return { config: current.values, mapping, issue };
  }
  server.handle(projectStatuses, async ({ projectKey, refresh }) => {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Configure Jira first.');
    if (current.values.transport === 'mcp') {
      const reader = await mcp.ensureConnection({
        hostId: current.values.mcpHostId,
        site: parseBoardUrl(current.values.boardUrl).site,
      });
      if (refresh) mcpDashboard.clear(reader);
      const board = await mcpBoard(current.values);
      return boardColumnOptions(
        board.columns.map((c) => ({ name: c.name, statuses: c.statusIds.map((id) => ({ id })) })),
      );
    }
    if (current.values.transport === 'twg') {
      const columns = await twgDashboard.columns(current.values, refresh);
      return boardColumnOptions(
        columns.map((c) => ({ name: c.name, statuses: c.statusIds.map((id) => ({ id })) })),
      );
    }
    return fetchProjectStatuses(current.values, projectKey, refresh);
  });
  async function transitionAdapter(
    config: import('./shared/contracts').Connection,
  ): Promise<{ readBoard: typeof fetchBoard; session: TransitionSession }> {
    if (config.transport === 'mcp') {
      assertMcpWrites(config);
      const site = parseBoardUrl(config.boardUrl).site;
      const writer = mcpWrites(
        await mcp.ensureConnection({ hostId: config.mcpHostId, site }),
        site,
      );
      return { readBoard: mcpBoard, session: async (_, key) => writer.workflow(key) };
    }
    if (config.transport === 'twg') {
      assertTwgWrites(config);
      const columns = await twgDashboard.columns(config);
      return {
        readBoard: twgDashboard.fetchBoard,
        session: (current, key) =>
          writes.workflow(
            current,
            key,
            columns.flatMap((column) => column.statusIds),
          ),
      };
    }
    return { readBoard: fetchBoard, session: issueSession };
  }
  async function transitions(
    config: import('./shared/contracts').Connection,
    key: string,
    sprintId: number,
  ) {
    const adapter = await transitionAdapter(config);
    return discoverTransitions(config, key, sprintId, adapter.readBoard, adapter.session);
  }
  async function verifyCompletion(
    paseo: Parameters<typeof boardWorkspaceLinks>[0],
    config: Parameters<typeof transitions>[0],
    key: string,
    event: CompletionContext,
  ) {
    const saved = await projectMappings.read();
    const linked = (await boardWorkspaceLinks(paseo, config, [key])).links[key];
    if (
      saved.status !== 'ready' ||
      saved.revision !== event.mappingRevision ||
      !saved.values.items.some(
        (m) =>
          m.reviewOnCompletion &&
          m.jiraProjectKey === key.split('-')[0] &&
          m.paseoProjectId === event.projectId,
      ) ||
      !linked ||
      !('projectId' in linked) ||
      linked.workspaceId !== event.workspaceId ||
      linked.agentId !== event.agentId ||
      linked.projectId !== event.projectId
    )
      throw Error('The workspace or mapping changed. Refresh the board.');
    const activity = (await readWorkspaceActivity(paseo, [event]))[activityKey(event)];
    if (
      activity.state !== 'finished' ||
      (activity.activityAt ?? activity.updatedAt) !== event.finishedAt ||
      (event.turnId && activity.turnId && event.turnId !== activity.turnId)
    )
      throw Error('Agent activity changed. This completion is no longer available for review.');
  }
  function completionId(scope: OperationScope, key: string, event: CompletionContext) {
    const hex = createHash('sha256')
      .update(
        JSON.stringify([
          scope.site,
          scope.accountId,
          key,
          event.workspaceId,
          event.agentId,
          event.turnId ?? event.finishedAt,
        ]),
      )
      .digest('hex');
    return (
      hex.slice(0, 8) +
      '-' +
      hex.slice(8, 12) +
      '-4' +
      hex.slice(13, 16) +
      '-a' +
      hex.slice(17, 20) +
      '-' +
      hex.slice(20, 32)
    );
  }
  server.handle(
    previewTransitions,
    async ({ connectionRevision, key, sprintId, completion }, { paseo }) => {
      const { scope, config } = await operationContext(connectionRevision, true);
      return queue(paseo).read(scope, async () => {
        if (completion) await verifyCompletion(paseo, config, key, completion);
        const { issue, options } = await transitions(config, key, sprintId);
        return {
          ...(completion ? { completionOperationId: completionId(scope, key, completion) } : {}),
          sourceStatusId: issue.statusId,
          options: options.map((option) => ({
            ...option,
            review: transitionReview(scope, sprintId, issue, option),
          })),
        };
      });
    },
  );
  server.handle(applyTransition, async (input, { paseo }) => {
    const { scope, config } = await operationContext(input.connectionRevision, true);
    if (input.completion && input.operationId !== completionId(scope, input.key, input.completion))
      throw Error('Review this completion again.');
    return applyReviewedTransition(
      queue(paseo),
      scope,
      input,
      () => transitions(config, input.key, input.sprintId),
      async () => {
        await verifyOperation(scope);
        if (input.completion) await verifyCompletion(paseo, config, input.key, input.completion);
      },
    );
  });
  server.handle(
    queueBatchMoves,
    async ({ connectionRevision, sprintId, batchId, rows }, { paseo }) => {
      const { scope, config } = await operationContext(connectionRevision, true),
        ops = queue(paseo);
      const results = [];
      for (const row of rows) {
        try {
          const operation = await enqueueReviewedTransition(
            ops,
            scope,
            { ...row, sprintId },
            () => transitions(config, row.key, sprintId),
            () => verifyOperation(scope),
            batchId,
          );
          results.push({ key: row.key, operation });
        } catch (error) {
          results.push({
            key: row.key,
            error: error instanceof Error ? error.message : 'Could not queue this move.',
          });
        }
      }
      return results;
    },
  );
  async function moves(
    config: Parameters<typeof availableMoves>[0],
    key: string,
    sprintId: number,
    items: Parameters<typeof availableMoves>[3],
    paseo: Parameters<typeof boardWorkspaceLinks>[0],
  ) {
    const hasWorkspace = async () => {
      const result = await boardWorkspaceLinks(paseo, config, [key]);
      if (result.workspaceWarning)
        throw Error('Workspace links could not be checked. Refresh and try the move again.');
      return !!result.links[key];
    };
    const adapter = await transitionAdapter(config);
    return availableMoves(
      config,
      key,
      sprintId,
      items,
      adapter.readBoard,
      adapter.session,
      hasWorkspace,
    );
  }
  server.handle(readMoves, async ({ key, sprintId }, { paseo }) => {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Configure Jira first.');
    const saved = await projectMappings.read();
    if (saved.status !== 'ready') throw new Error('Mappings unavailable.');
    const { scope } = await operationContext(current.revision);
    return queue(paseo).read(
      scope,
      async () => (await moves(current.values, key, sprintId, saved.values.items, paseo)).options,
    );
  });
  server.handle(moveIssue, async (input, { paseo }) => {
    const { scope } = await operationContext(input.connectionRevision, true),
      operations = queue(paseo);
    const receipt = await operations.enqueue(
      scope,
      {
        id: input.operationId ?? randomUUID(),
        issueKey: input.key,
        kind: 'move',
        sourceStatusId: input.sourceStatusId,
        targetStatusId: input.statusId,
      },
      input,
      async () => {
        const config = await verifyOperation(scope);
        const saved = await projectMappings.read();
        if (saved.status !== 'ready') throw new Error('Mappings unavailable.');
        const available = await moves(config, input.key, input.sprintId, saved.values.items, paseo);
        if (input.sourceStatusId && available.issue.statusId !== input.sourceStatusId)
          throw Error('The issue status changed. Refresh and review the move again.');
        validateMove(input, available.options);
        const target = available.options.find(
          (o) => o.id === input.transitionId && o.statusId === input.statusId,
        );
        const mapping = target?.development
          ? (
              await context(
                input.key,
                input.sprintId,
                input.projectId ??
                  (target.destinations?.length === 1
                    ? target.destinations[0].projectId
                    : undefined),
              )
            ).mapping
          : undefined;
        if (mapping) await assertWorkDestination(paseo, config, input.key, mapping);
        await verifyOperation(scope);
        return async () => {
          const result = await performMove(
            input,
            available.options,
            available.jira.transition,
            () =>
              startIssue(
                paseo,
                config,
                { ...mapping!, autoUpdateJira: false },
                input.key,
                undefined,
                undefined,
                available.issue.type,
              ),
          );
          return {
            resultId: 'workspaceId' in result ? result.workspaceId : undefined,
            warning: !!result.warning,
          };
        };
      },
    );
    const operation = await operations.wait(scope, receipt.id);
    return {
      operation,
      errorMessage: operations.failure(scope, operation.id),
      workspaceId: operation.resultId,
      ...(operation.code === 'work-not-started'
        ? {
            warning:
              'Jira status changed, but work could not start. Check the workspace before using Start work.',
          }
        : {}),
    };
  });
  server.handle(prepareBranches, async ({ key, sprintId, projectId }, { paseo }) => {
    const { config, mapping } = await context(key, sprintId, projectId);
    await assertWorkDestination(paseo, config, key, mapping);
    if (await hasExistingWork(paseo, config, key)) return [];
    return prepareIssueBranches(paseo, mapping, key);
  });
  server.handle(startWork, async ({ key, sprintId, selection, projectId }, { paseo }) => {
    const { config, mapping, issue } = await context(key, sprintId, projectId);
    return startIssue(paseo, config, mapping, key, selection, undefined, issue.type);
  });
  server.handle(readIssueDetails, async ({ key, sprintId }) => {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Connection settings are unavailable.');
    if (current.values.transport === 'mcp') {
      const config = current.values;
      const board = await mcpBoard(config, sprintId);
      if (!board.issues.some((i) => i.key === key))
        throw new Error('This issue is no longer assigned to you in the selected sprint.');
      const site = parseBoardUrl(config.boardUrl).site;
      const result = await readMcpIssue(
        await mcp.ensureConnection({ hostId: config.mcpHostId, site }),
        site,
        key,
      );
      if (!result) throw new Error('Issue details are unavailable.');
      return result.details;
    }
    const board = await (current.values.transport === 'twg'
      ? twgDashboard.fetchBoard(current.values, sprintId)
      : fetchBoard(current.values, sprintId));
    if (!board.issues.some((issue) => issue.key === key))
      throw new Error('This issue is no longer assigned to you in the selected sprint.');
    if (current.values.transport === 'twg') {
      const result = await twgDashboard.issue(current.values, key);
      if (!result) throw new Error('Issue details are unavailable.');
      return result.details;
    }
    return (await issueSession(current.values, key)).details(sprintId);
  });
  server.handle(workspaceIssueLink, async ({ workspaceId, candidates }, { paseo }) => {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Configure the Jira connection first.');
    return savedWorkspaceIssues(paseo, current.values, workspaceId, candidates);
  });
  server.handle(readWorkspaceIssue, async ({ key }) => {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Configure the Jira connection first.');
    if (current.values.transport === 'mcp') {
      const site = parseBoardUrl(current.values.boardUrl).site;
      return readMcpIssue(
        await mcp.ensureConnection({ hostId: current.values.mcpHostId, site }),
        site,
        key,
      );
    }
    return current.values.transport === 'twg'
      ? twgDashboard.issue(current.values, key)
      : fetchWorkspaceIssue(current.values, key);
  });
  server.handle(readDraftIdentity, async () => {
    const current = await settings.read();
    if (current.status !== 'ready') throw Error('Configure the Jira connection first.');
    return draftIdentity(current.values, async () => {
      const reader = await mcp.ensureConnection({
        hostId: current.values.mcpHostId,
        site: parseBoardUrl(current.values.boardUrl).site,
      });
      return reader.verifiedBinding();
    });
  });
  async function commentPage(
    config: import('./shared/contracts').Connection,
    key: string,
    startAt: number,
  ) {
    if (config.transport === 'mcp') {
      const site = parseBoardUrl(config.boardUrl).site;
      return mcpFiles.comments(
        await mcp.ensureConnection({ hostId: config.mcpHostId, site }),
        site,
        key,
        startAt,
      );
    }
    if (config.transport === 'twg') return content.comments(config, key, startAt);
    const { site, request } = await commentsSession(config);
    return readCommentPage(request, site, key, startAt);
  }
  function worklogs(config: import('./shared/contracts').Connection, key: string) {
    return worklogAdapter(config, key, () =>
      mcp.ensureConnection({ hostId: config.mcpHostId, site: parseBoardUrl(config.boardUrl).site }),
    );
  }
  server.handle(listWorklogs, async ({ key, revision, cursor }, { paseo }) => {
    const { scope, config } = await operationContext(revision, true);
    return queue(paseo).read(scope, async () => {
      const adapter = await worklogs(config, key);
      return { ...(await adapter.page(cursor)), scope, canWrite: adapter.canWrite };
    });
  });
  server.handle(logTime, async ({ key, scope, id, entry }, { paseo }) => {
    await verifyOperation(scope);
    const ops = queue(paseo);
    await ops.enqueue(scope, { id, issueKey: key, kind: 'worklog' }, { key, entry }, async () => {
      const config = await verifyOperation(scope);
      const adapter = await worklogs(config, key);
      const send = await adapter.prepare(entry, id);
      return async () => ({ resultId: await send() });
    });
    return ops.wait(scope, id);
  });
  server.handle(listComments, async ({ key, startAt }) => {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Configure the Jira connection first.');
    return commentPage(current.values, key, startAt);
  });
  server.handle(
    postComment,
    async ({ key, markdown, requestId, parentId, connectionRevision }, { paseo }) => {
      const { scope } = await operationContext(connectionRevision, true),
        operations = queue(paseo);
      let result: import('./shared/comments').JiraComment | undefined;
      await operations.enqueue(
        scope,
        { id: requestId, issueKey: key, kind: 'comment' },
        { key, markdown, parentId },
        async () => {
          const config = await verifyOperation(scope);
          let post: () => Promise<import('./shared/comments').JiraComment>;
          if (config.transport === 'mcp') {
            assertMcpWrites(config);
            const writer = mcpWrites(
              await mcp.ensureConnection({ hostId: config.mcpHostId, site: scope.site }),
              scope.site,
            );
            post = () => writer.post(key, markdown, parentId);
          } else if (config.transport === 'twg') {
            assertTwgWrites(config);
            post = () => writes.post(config, key, markdown, parentId);
          } else {
            const session = await commentsSession(config);
            post = () => createComment(session.request, session.site, key, markdown, parentId);
          }
          return async () => {
            result = await post();
            return { resultId: result.id };
          };
        },
      );
      const receipt = await operations.wait(scope, requestId);
      if (receipt.state !== 'confirmed')
        throw Error(
          receipt.state === 'unknown'
            ? 'Comment delivery could not be confirmed. Review it in Jira operations before another attempt.'
            : 'Comment was not sent or Jira rejected it. Check Jira operations.',
        );
      if (result) return result;
      const config = await verifyOperation(scope),
        page = await commentPage(config, key, 0),
        confirmed = page.comments.find((c) => c.id === receipt.resultId);
      if (!confirmed)
        throw Error(
          'This comment was already confirmed. Refresh comments; it will not be sent again.',
        );
      return confirmed;
    },
  );
  server.handle(readBoard, async ({ sprintId }, { paseo }) => {
    const current = await settings.read();
    if (current.status !== 'ready')
      throw new Error('Connection settings are unavailable. Open Jira Sprint Workspace settings.');
    const board = await (current.values.transport === 'mcp'
      ? mcpBoard(current.values, sprintId)
      : current.values.transport === 'twg'
        ? twgDashboard.fetchBoard(current.values, sprintId)
        : fetchBoard(current.values, sprintId));
    if (operations) {
      try {
        const { scope } = await operationContext(current.revision);
        const receipts = await operations.observeBoard(scope, board.issues);
        board.issues = board.issues.map((issue) => {
          const r = receipts
            .filter(
              (r) =>
                r.kind === 'move' &&
                r.issueKey === issue.key &&
                r.state !== 'failed' &&
                r.state !== 'cancelled',
            )
            .sort((a, b) => b.createdAt - a.createdAt)[0];
          const apply =
            r &&
            (r.state === 'queued' ||
              r.state === 'submitted' ||
              (r.state === 'unknown' && !r.reviewedAt) ||
              (r.state === 'confirmed' &&
                !r.boardObservedAt &&
                r.sourceStatusId === issue.statusId));
          const statusId = apply
            ? r.state === 'unknown'
              ? (r.observation?.statusId ?? r.targetStatusId)
              : r.targetStatusId
            : undefined;
          return statusId
            ? {
                ...issue,
                statusId,
                status:
                  board.columns.find((c) => c.statusIds.includes(statusId))?.name ?? issue.status,
              }
            : issue;
        });
      } catch {
        /* Receipt storage failure must not block read-only board navigation. */
      }
    }
    const workspaceLinks = await boardWorkspaceLinks(
      paseo,
      current.values,
      board.issues.map((issue) => issue.key),
    );
    return {
      ...board,
      ...(workspaceLinks.workspaceWarning
        ? { workspaceWarning: workspaceLinks.workspaceWarning }
        : {}),
      issues: board.issues.map((issue) => ({
        ...issue,
        linkedWorkspace: workspaceLinks.links[issue.key],
      })),
    };
  });
  async function attachmentContext(key?: string) {
    const current = await settings.read();
    if (current.status !== 'ready') throw new Error('Configure the Jira connection first.');
    const config = current.values;
    if (config.transport === 'mcp') {
      const site = parseBoardUrl(config.boardUrl).site,
        reader = await mcp.ensureConnection({ hostId: config.mcpHostId, site });
      if (key) return mcpFiles.session(reader, site, key);
      assertMcpWrites(config);
      const writer = mcpWrites(reader, site);
      return {
        site,
        identity: writer.identity,
        uploadSettings: async () => {
          await writer.uploadSettings();
          return publicAttachmentSettings(site);
        },
        upload: writer.upload,
        request: async (path: string) => {
          const match =
            /^\/rest\/api\/3\/issue\/([A-Z][A-Z0-9_]*-[1-9]\d*)\?fields=attachment$/.exec(path);
          if (!match) throw Error('Unsupported MCP attachment read.');
          return mcpFiles.session(reader, site, match[1]).request(path);
        },
      };
    }
    if (config.transport !== 'twg') return attachmentsSession(config);
    const session = content.session(config, key ?? '');
    if (key) return session;
    assertTwgWrites(config);
    return {
      ...session,
      identity: JSON.stringify([session.site, 'twg', config.twgExecutable, config.twgProfile]),
      uploadSettings: () => publicAttachmentSettings(session.site),
      upload: (issueKey: string, filename: string, bytes: Buffer) =>
        writes.upload(config, issueKey, filename, bytes),
    };
  }
  server.handle(listAttachments, async ({ key }) =>
    attachmentList(await attachmentContext(key), key),
  );
  server.handle(attachmentSettings, async () => readAttachmentSettings(await attachmentContext()));
  server.handle(readAttachment, async ({ key, id, offset }) =>
    attachmentBytes(await attachmentContext(key), key, id, offset),
  );
  server.handle(beginUpload, async (input) => {
    const { scope } = await operationContext(input.connectionRevision, true);
    const result = await uploads.begin(await attachmentContext(), input);
    pruneUploads();
    uploadScopes.set(result.uploadId, { key: input.key, scope, expires: Date.now() + 15 * 60000 });
    return result;
  });
  server.handle(uploadChunk, async ({ uploadId, offset, base64 }) => {
    const result = uploads.chunk(uploadId, offset, base64);
    const upload = uploadScopes.get(uploadId);
    if (upload) upload.expires = Date.now() + 15 * 60000;
    return result;
  });
  server.handle(finishUpload, async ({ uploadId }, { paseo }) => {
    const upload = uploadScopes.get(uploadId);
    if (!upload)
      throw Error('Upload expired. Check Jira operations before selecting the file again.');
    await verifyOperation(upload.scope);
    const operations = queue(paseo);
    let result: Awaited<ReturnType<typeof uploads.finish>> | undefined;
    await operations.enqueue(
      upload.scope,
      { id: uploadId, issueKey: upload.key, kind: 'attachment' },
      { uploadId },
      async () => {
        await verifyOperation(upload.scope);
        const session = await attachmentContext();
        return async () => {
          result = await uploads.finish(session, uploadId);
          return { resultId: result.map((file) => file.id).join(',') };
        };
      },
    );
    const receipt = await operations.wait(upload.scope, uploadId);
    if (receipt.state !== 'confirmed')
      throw Error(
        receipt.state === 'unknown'
          ? 'Upload delivery could not be confirmed. Review it in Jira operations before another attempt.'
          : 'Upload was not sent or Jira rejected it. Check Jira operations.',
      );
    if (result) return result;
    const ids = receipt.resultId?.split(',') ?? [];
    return (await attachmentList(await attachmentContext(upload.key), upload.key)).files.filter(
      (file) => ids.includes(file.id),
    );
  });
  server.handle(cancelUpload, async ({ uploadId }, { paseo }) => {
    const upload = uploadScopes.get(uploadId);
    if (upload) {
      const receipt = (await queue(paseo).list(upload.scope)).receipts.find(
        (r) => r.id === uploadId,
      );
      if (receipt?.state === 'submitted') return { cancelled: false };
      if (receipt?.state === 'queued') await queue(paseo).cancel(upload.scope, uploadId);
    }
    const result = uploads.cancel(uploadId);
    if (result.cancelled) uploadScopes.delete(uploadId);
    return result;
  });
  server.handle(prepareBrowserPreview, async () => previews.prepare());
  server.handle(loadBrowserPreview, async ({ key, id, token }) =>
    previews.load(await attachmentContext(key), key, id, token),
  );
  return async () => {
    await operations?.close();
    mcpFiles.close();
    mcp.close();
    writes.close();
    content.close();
    twgDashboard.close();
    twg.close();
    uploads.close();
    previews.close();
  };
}
