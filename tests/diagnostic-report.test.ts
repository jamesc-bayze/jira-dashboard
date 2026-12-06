import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticReport } from '../shared/diagnostic-report';
import { connectionCheckResult } from '../shared/connection-check';

test('report excludes account, paths, unexpected labels and raw service errors', () => {
  const result = connectionCheckResult.parse({
    ok: false,
    steps: [
      { label: 'Authentication', state: 'failed', message: 'secret /private/path' },
      { label: 'private account', state: 'failed', message: 'private issue' },
    ],
    contracts: { move: false, comment: true, upload: null },
  });
  for (const transport of ['rest', 'mcp', 'twg'] as const) {
    const report = diagnosticReport(result, transport, true);
    assert.doesNotMatch(JSON.stringify(report), /secret|private/);
    assert.deepEqual(report.checks, [{ label: 'Authentication', state: 'failed' }]);
    assert.match(report.actions[0].capability, /Tool unavailable/);
    assert.deepEqual(report.actions[1], {
      label: 'Post comment',
      capability: 'Contract verified',
      permission: 'Issue permission not checked',
    });
    assert.equal(
      diagnosticReport(result, transport, false).actions[1].permission,
      'Write consent disabled',
    );
  }
  assert.equal(
    connectionCheckResult.safeParse({ ...result, version: 'private account' }).success,
    false,
  );
});
