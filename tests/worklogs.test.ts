import test from 'node:test';
import assert from 'node:assert/strict';
import { restPage, worklogBody, worklogAdapter } from '../server/worklogs';
import { worklogEntry } from '../shared/worklogs';
import { TwgConnection } from '../server/twg-client';
import { connectionSchema } from '../shared/contracts';
const entry = worklogEntry.parse({
  minutes: 35,
  started: '2026-12-03T13:15:00.000+01:00',
  comment: 'Review',
  estimate: 'leave',
});
test('REST preserves user-entered time and paginates visible worklogs including restricted entries', () => {
  const body = worklogBody(entry, 'request');
  assert.equal(body.timeSpentSeconds, 2100);
  assert.equal(body.started, '2026-12-03T13:15:00.000+0100');
  const page = restPage(
    {
      startAt: 0,
      total: 2,
      worklogs: [
        {
          ...body,
          id: 23,
          visibility: { type: 'role' },
          author: { displayName: 'Tester', accountId: 'a' },
        },
      ],
    },
    0,
  );
  assert.equal(page.next, '1');
  assert.equal(page.rows[0].comment, 'Review');
  assert.equal(page.rows[0].restricted, true);
  assert.equal(page.rows[0].requestId, 'request');
  assert.throws(() => restPage({ startAt: 1, total: 2, worklogs: [] }, 1));
  assert.throws(() => worklogEntry.parse({ ...entry, minutes: 0 }));
});
test('TWG sends scoped worklog commands with independent pagination and explicit estimate behavior', async () => {
  const calls: string[][] = [];
  const cli = new TwgConnection('twg', async ({ args }) => {
    calls.push(args);
    return JSON.stringify({ apiVersion: 'v2', command: 'test', data: [] });
  });
  const target = { site: 'https://example.atlassian.net', profile: 'work' };
  await cli.worklogPage(target, 'TEST-1', 'second');
  await cli.addWorklog(target, 'TEST-1', entry, '[]');
  assert.equal(calls[0][calls[0].indexOf('--after') + 1], 'second');
  assert.ok(calls[1].includes('2100'));
  assert.ok(calls[1].includes('leave'));
  assert.ok(
    calls.every((call) => call.includes('--profile') && call.includes('example.atlassian.net')),
  );
});
test('MCP validates advertised write inputs before logging, and preserves a read-only connection', async () => {
  const config = connectionSchema.parse({
    transport: 'mcp',
    mcpWrites: true,
    boardUrl: 'https://example.atlassian.net/jira/software/projects/TEST/boards/1',
  });
  let writes = 0,
    supported = true;
  const connect = async () => ({
    verifiedBinding: () => ({
      cloudId: 'cloud',
      siteUrl: 'https://example.atlassian.net',
      accountId: 'alice',
      displayName: 'Tester',
    }),
    boardTools: async () =>
      supported
        ? [
            {
              name: 'addOrEditJiraIssueWorklog',
              inputSchema: {
                type: 'object' as const,
                properties: Object.fromEntries(
                  [
                    'cloudId',
                    'issueIdOrKey',
                    'timeSpentSeconds',
                    'started',
                    'comment',
                    'adjustEstimate',
                  ].map((k) => [k, {}]),
                ),
              },
            },
          ]
        : [],
    hasWriteAccess: () => true,
    readContentTool: async () => ({ startAt: 0, total: 0, worklogs: [] }),
    writeJiraTool: async (_name: unknown, args: Record<string, unknown>) => {
      writes++;
      assert.equal(args.timeSpentSeconds, 2100);
      return { id: '123' };
    },
  });
  const adapter = await worklogAdapter(config, 'TEST-1', connect);
  assert.equal(adapter.canWrite, true);
  assert.deepEqual(await adapter.page(), { rows: [], next: null });
  const send = await adapter.prepare(entry, 'request');
  assert.equal(writes, 0);
  assert.equal(await send(), '123');
  supported = false;
  const limited = await worklogAdapter(config, 'TEST-1', connect);
  assert.equal(limited.canWrite, false);
  await assert.rejects(limited.prepare(entry, 'request'));
  assert.equal(writes, 1);
});
