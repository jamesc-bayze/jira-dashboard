import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectFields, prepareFieldEdit, type EditAdapter } from '../server/field-edits';
import { mcpWrites, type McpWriter } from '../server/mcp-writes';
import { twgWrites } from '../server/twg-writes';
import { TwgConnection } from '../server/twg-client';
import { connectionSchema } from '../shared/contracts';
import { restFieldEditor } from '../server/rest-field-edits';
import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const key = 'TEST-1',
  scope = { site: 'https://example.atlassian.net', accountId: 'user', revision: '1' };
const editable = { operations: ['set'], required: false };
const metadata = {
  summary: { ...editable, required: true },
  priority: { ...editable, allowedValues: [{ id: '2', name: 'High' }] },
  labels: editable,
  duedate: editable,
  assignee: editable,
};
const values = {
  summary: 'Original',
  priority: { id: '2', name: 'High' },
  labels: ['b', 'a'],
  duedate: null,
  assignee: null,
};
function fixture() {
  const state = {
    values: structuredClone(values),
    metadata: structuredClone(metadata),
    writes: [] as unknown[],
  };
  const adapter: EditAdapter = {
    read: async () => state,
    users: async () => [{ value: 'new', label: 'New user' }],
    save: async (fields) => {
      state.writes.push(fields);
    },
  };
  return { state, adapter };
}
test('field changes preserve unrelated edits, use issue-scoped choices and detect stale reviews', async () => {
  const { adapter, state } = fixture();
  const { fields } = await inspectFields(adapter, scope, key);
  const change = (id: string, value: string) => ({ ...fields.find((f) => f.id === id)!, value });
  state.values.summary = 'Edited elsewhere';
  await assert.rejects(
    prepareFieldEdit(adapter, scope, key, [change('summary', 'New')]),
    /changed in Jira/,
  );
  for (const [id, value] of [
    ['duedate', '2026-02-31'],
    ['assignee', 'other'],
    ['priority', 'wrong'],
    ['labels', 'b a'],
  ])
    await assert.rejects(prepareFieldEdit(adapter, scope, key, [change(id, value)]));
  for (const other of [
    { ...scope, accountId: 'other' },
    { ...scope, revision: '2' },
    { ...scope, site: 'https://other.atlassian.net' },
  ])
    await assert.rejects(
      prepareFieldEdit(adapter, other, key, [change('labels', 'c')]),
      /changed in Jira/,
    );
  await (
    await prepareFieldEdit(adapter, scope, key, [
      change('assignee', 'new'),
      change('labels', 'b c b'),
    ])
  )();
  assert.deepEqual(state.writes, [{ assignee: { accountId: 'new' }, labels: ['b', 'c'] }]);
  state.metadata.labels.operations = [];
  await assert.rejects(
    prepareFieldEdit(adapter, scope, key, [change('labels', 'c')]),
    /no longer editable/,
  );
});

test('REST uses issue edit metadata and scoped user search, sends only reviewed fields and propagates Jira rejection', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jira-edit-'));
  try {
    const path = join(dir, 'jira.env');
    await writeFile(path, 'JIRA_EMAIL=a@example.test\nJIRA_API_TOKEN=test', { mode: 0o600 });
    const config = connectionSchema.parse({ envPath: path, boardUrl: scope.site + '/boards/1' });
    let writes = 0,
      deny = false;
    const adapter = await restFieldEditor(config, key, async (raw, init) => {
      const url = new URL(String(raw));
      if (url.pathname.endsWith('tenant_info'))
        return Response.json({ cloudId: '11111111-1111-4111-8111-111111111111' });
      if (url.pathname.endsWith('/editmeta')) return Response.json({ fields: metadata });
      if (url.pathname.endsWith('/assignable/search')) {
        assert.equal(url.searchParams.get('issueKey'), key);
        assert.equal(url.searchParams.get('accountId'), 'new');
        return Response.json([{ accountId: 'new', displayName: 'New user' }]);
      }
      if (init?.method === 'PUT') {
        writes++;
        assert.deepEqual(JSON.parse(String(init.body)), {
          fields: { assignee: { accountId: 'new' } },
        });
        return new Response(null, { status: deny ? 403 : 204 });
      }
      return Response.json({ key, fields: values });
    });
    const assignee = (await inspectFields(adapter, scope, key)).fields.find(
      (f) => f.id === 'assignee',
    )!;
    const submit = await prepareFieldEdit(adapter, scope, key, [{ ...assignee, value: 'new' }]);
    await submit();
    deny = true;
    await assert.rejects(submit(), /403/);
    assert.equal(writes, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('TWG uses issue-specific update metadata and a single scoped update, and confirms saved values', async () => {
  const state = { ...values };
  let writes = 0;
  const service = twgWrites(
    (path) =>
      new TwgConnection(path, async ({ args }) => {
        if (args[0] === '--help') return '  --profile <name>';
        assert.ok(args.includes('work'));
        assert.ok(args.includes('example.atlassian.net'));
        let command, data;
        if (args.includes('bulk-get')) {
          command = 'jira.workitem.bulk-get';
          data = { items: [{ ok: true, data: { key, ...state } }] };
        } else if (args.includes('update-metadata')) {
          command = 'jira.workitem.field.update-metadata';
          assert.ok(args.includes('--include-system-fields'));
          data = { fields: Object.entries(metadata).map(([id, f]) => ({ id, ...f })) };
        } else {
          assert.ok(args.includes('update'));
          const payload = JSON.parse(args[args.indexOf('--fields-json') + 1]);
          assert.deepEqual(payload, { summary: 'Changed' });
          writes++;
          Object.assign(state, payload);
          command = 'jira.workitem.update';
          data = { success: true, issue: { key } };
        }
        return JSON.stringify({ apiVersion: 'v2', command, data });
      }),
  );
  try {
    const config = connectionSchema.parse({
      transport: 'twg',
      twgWrites: true,
      twgProfile: 'work',
      boardUrl: scope.site + '/boards/1',
    });
    const adapter = service.editor(config, key),
      snapshot = await inspectFields(adapter, scope, key);
    assert.match(snapshot.note!, /assignable users/);
    const summary = snapshot.fields.find((f) => f.id === 'summary')!;
    await (
      await prepareFieldEdit(adapter, scope, key, [{ ...summary, value: 'Changed' }])
    )();
    assert.equal(writes, 1);
    await assert.rejects(
      service.editor({ ...config, twgWrites: false }, key).read(),
      /Enable Jira changes/,
    );
  } finally {
    service.close();
  }
});
test('MCP checks issue-specific editableFields and verifies cleared values omitted by the tool', async () => {
  const state: Record<string, unknown> = { ...values, duedate: '2026-12-10' };
  let writes = 0;
  const reader = {
    verifiedBinding: () => ({ ...scope, siteUrl: scope.site, cloudId: 'cloud' }),
    hasWriteAccess: () => true,
    boardTools: async () => [
      { name: 'getJiraIssue', inputSchema: { properties: { includeEditableFields: {} } } },
      {
        name: 'editJiraIssue',
        inputSchema: {
          type: 'object',
          properties: { fields: { type: 'object' }, cloudId: {}, issueIdOrKey: {} },
        },
      },
    ],
    readContentTool: async (name: string, args: Record<string, unknown>) => {
      assert.equal(name, 'getJiraIssue');
      assert.equal(args.includeEditableFields, true);
      return { data: { key, fields: { ...state }, editableFields: metadata } };
    },
    readIssueTool: async (args: Record<string, unknown>) => {
      assert.equal(args.jql, 'key = "TEST-1" AND duedate is EMPTY');
      return { data: { issues: [{ key }] } };
    },
    writeJiraTool: async (name: string, args: Record<string, unknown>) => {
      assert.equal(name, 'editJiraIssue');
      assert.deepEqual(args.fields, { duedate: null });
      delete state.duedate;
      writes++;
      return { data: { success: true } };
    },
  } as unknown as McpWriter;
  const adapter = mcpWrites(reader, scope.site).editor(key),
    snapshot = await inspectFields(adapter, scope, key);
  await (
    await prepareFieldEdit(adapter, scope, key, [
      { ...snapshot.fields.find((f) => f.id === 'duedate')!, value: '' },
    ])
  )();
  assert.equal(writes, 1);
  reader.boardTools = async () => [];
  await assert.rejects(adapter.read(), /does not advertise/);
});
