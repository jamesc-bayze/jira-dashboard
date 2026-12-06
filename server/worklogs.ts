import { z } from 'zod';
import type { Connection } from '../shared/contracts';
import type { WorklogEntry } from '../shared/worklogs';
import { richBlocks, type AdfNode } from '../shared/comments';
import { authorization, loadCredentials } from './credentials';
import { parseBoardUrl, timeoutSignal } from './jira';
import { metadataFetch } from './metadata-cache';
import { OperationFailure, rejectedResponse } from './operation-errors';
import { TwgConnection } from './twg-client';
import { assertTwgWrites } from './twg-writes';
import type { JiraMcpConnection } from './mcp-client';
import { writeTool } from './mcp-tools';

const id = z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform(String);
const raw = z.object({
  id,
  author: z.object({ displayName: z.string(), accountId: z.string().optional() }).nullish(),
  started: z.string(),
  timeSpentSeconds: z.number().int().positive(),
  comment: z.unknown(),
  visibility: z.unknown(),
  properties: z.array(z.object({ key: z.string(), value: z.unknown() })).optional(),
});
const property = 'paseo-jira-worklog-request';
export function worklogRecord(input: unknown) {
  const item = raw.parse(input);
  return {
    id: item.id,
    author: item.author?.displayName ?? 'Former user',
    started: item.started,
    seconds: item.timeSpentSeconds,
    restricted: !!item.visibility,
    comment:
      typeof item.comment === 'string'
        ? item.comment
        : richBlocks(item.comment)
            .map((b) => b.runs.map((r) => r.text).join(''))
            .join('\n'),
    requestId: item.properties?.find((p) => p.key === property)?.value,
    accountId: item.author?.accountId,
  };
}
export function restPage(input: unknown, offset: number) {
  const page = z
    .object({
      startAt: z.literal(offset),
      total: z.number().int().nonnegative(),
      worklogs: z.array(z.unknown()),
    })
    .parse(input);
  const end = offset + page.worklogs.length;
  if (end < page.total && !page.worklogs.length)
    throw Error('Jira returned an incomplete worklog page.');
  return { rows: page.worklogs.map(worklogRecord), next: end < page.total ? String(end) : null };
}
export function worklogBody(entry: WorklogEntry, requestId: string) {
  const comment: AdfNode & { version: number } = {
    version: 1,
    type: 'doc',
    content: entry.comment
      .split('\n')
      .map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })),
  };
  return {
    started: entry.started.replace(/:(\d\d)$/, '$1').replace(/Z$/, '+0000'),
    timeSpentSeconds: entry.minutes * 60,
    ...(entry.comment ? { comment } : {}),
    properties: [{ key: property, value: requestId }],
  };
}
export async function worklogAdapter(
  config: Connection,
  key: string,
  connect: () => Promise<
    Pick<
      JiraMcpConnection,
      'verifiedBinding' | 'boardTools' | 'hasWriteAccess' | 'readContentTool' | 'writeJiraTool'
    >
  >,
) {
  const { site } = parseBoardUrl(config.boardUrl);
  if (config.transport === 'twg') {
    const target = { site, profile: config.twgProfile };
    async function run<T>(fn: (cli: TwgConnection) => Promise<T>) {
      const cli = new TwgConnection(config.twgExecutable);
      try {
        await cli.requireProfileSupport();
        return await fn(cli);
      } finally {
        cli.close();
      }
    }
    return {
      canWrite: !!config.twgWrites,
      async page(cursor?: string) {
        const value = z
          .object({
            command: z.literal('jira.workitem.worklog.query'),
            data: z.array(z.unknown()),
            pageInfo: z.object({ hasNextPage: z.boolean(), nextCursor: z.string().nullable() }),
          })
          .parse(await run((cli) => cli.worklogPage(target, key, cursor)));
        if (
          value.pageInfo.hasNextPage &&
          (!value.pageInfo.nextCursor || value.pageInfo.nextCursor === cursor)
        )
          throw Error('TWG returned an incomplete worklog page.');
        return {
          rows: value.data.map(worklogRecord),
          next: value.pageInfo.hasNextPage ? value.pageInfo.nextCursor : null,
        };
      },
      async prepare(entry: WorklogEntry, requestId: string) {
        assertTwgWrites(config);
        return async () => {
          const result = z
            .object({ command: z.literal('jira.workitem.worklog.add'), data: z.object({ id }) })
            .parse(
              await run((cli) =>
                cli.addWorklog(
                  target,
                  key,
                  entry,
                  JSON.stringify(worklogBody(entry, requestId).properties),
                ),
              ),
            );
          return result.data.id;
        };
      },
    };
  }
  if (config.transport === 'mcp') {
    const cli = await connect(),
      cloudId = cli.verifiedBinding().cloudId,
      tools = await cli.boardTools();
    const args = (entry: WorklogEntry) => ({
      cloudId,
      issueIdOrKey: key,
      started: entry.started,
      timeSpentSeconds: entry.minutes * 60,
      adjustEstimate: entry.estimate,
      ...(entry.comment ? { comment: entry.comment } : {}),
    });
    let canWrite = cli.hasWriteAccess() && !!config.mcpWrites;
    try {
      writeTool(
        tools,
        'addOrEditJiraIssueWorklog',
        args({ started: new Date().toISOString(), minutes: 1, comment: '', estimate: 'leave' }),
      );
    } catch {
      canWrite = false;
    }
    return {
      canWrite,
      async page(cursor?: string) {
        const startAt = offset(cursor);
        return restPage(
          await cli.readContentTool('listJiraIssueWorklogs', {
            cloudId,
            issueIdOrKey: key,
            startAt,
            maxResults: 25,
          }),
          startAt,
        );
      },
      async prepare(entry: WorklogEntry, _requestId: string) {
        if (!canWrite) throw Error('This MCP connection cannot record the reviewed worklog.');
        const input = args(entry);
        writeTool(tools, 'addOrEditJiraIssueWorklog', input);
        return async () =>
          z.object({ id }).parse(await cli.writeJiraTool('addOrEditJiraIssueWorklog', input)).id;
      },
    };
  }
  const tenant = await metadataFetch(site + '/_edge/tenant_info', {
    signal: timeoutSignal(15000),
    redirect: 'error',
  });
  if (!tenant.ok) throw Error('Cannot resolve the Jira site.');
  const { cloudId } = z.object({ cloudId: z.string().uuid() }).parse(await tenant.json());
  const base = 'https://api.atlassian.com/ex/jira/' + cloudId + '/rest/api/3/';
  const credentials = await loadCredentials(config.envPath);
  async function request(path: string, body?: unknown) {
    const r = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: authorization(credentials),
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      signal: timeoutSignal(30000),
    });
    if (!r.ok)
      throw rejectedResponse(
        r.status,
        r.status === 401
          ? body
            ? 'Jira rejected worklog access (HTTP 401). Check the token and its write:issue-worklog:jira and write:issue-worklog.property:jira scopes.'
            : 'Jira rejected worklog access (HTTP 401). Check the token and its read:issue-worklog:jira and read:issue-worklog.property:jira scopes, then retry.'
          : 'Jira worklog request failed (HTTP ' +
              r.status +
              '). Check time tracking and issue permissions.',
        r.headers.get('retry-after'),
      );
    return r.json();
  }
  const path = 'issue/' + encodeURIComponent(key) + '/worklog';
  // Granular tokens may read/add worklogs without permission-inspection scope.
  // Jira still enforces the permission on every POST.
  let canWrite = true;
  try {
    const permissions = await request(
      'mypermissions?issueKey=' + encodeURIComponent(key) + '&permissions=WORK_ON_ISSUES',
    );
    canWrite = z
      .object({
        permissions: z.object({ WORK_ON_ISSUES: z.object({ havePermission: z.boolean() }) }),
      })
      .parse(permissions).permissions.WORK_ON_ISSUES.havePermission;
  } catch (error) {
    if (!(error instanceof OperationFailure && error.code === 'auth')) throw error;
  }
  return {
    canWrite,
    async page(cursor?: string) {
      const start = offset(cursor);
      return restPage(
        await request(path + '?expand=properties&maxResults=25&startAt=' + start),
        start,
      );
    },
    async prepare(entry: WorklogEntry, requestId: string) {
      if (!canWrite) throw Error('Jira has denied the Work on issues permission for this issue.');
      return async () =>
        z
          .object({ id })
          .parse(
            await request(
              path + '?adjustEstimate=' + entry.estimate,
              worklogBody(entry, requestId),
            ),
          ).id;
    },
  };
}
function offset(cursor?: string) {
  if (cursor && !/^\d{1,9}$/.test(cursor)) throw Error('Invalid worklog page.');
  return Number(cursor ?? 0);
}
