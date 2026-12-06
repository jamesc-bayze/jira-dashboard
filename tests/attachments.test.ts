import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentUploads, attachmentBytes, type AttachmentSession } from '../server/attachments';
const file = {
  id: '123',
  filename: 'test.txt',
  size: 3,
  mimeType: 'text/plain',
  created: '2026-11-01',
  author: { displayName: 'User' },
};
function session() {
  let posts = 0;
  return {
    get posts() {
      return posts;
    },
    site: 'https://example.atlassian.net',
    async request(path: string, options?: { body?: Buffer; range?: string }) {
      if (path.endsWith('/meta')) return Response.json({ enabled: true, uploadLimit: 1024 });
      if (options?.body) {
        posts++;
        assert.match(options.body.toString(), /name="file"/);
        return Response.json([file]);
      }
      if (path.includes('/content/'))
        return new Response('abc', { status: 206, headers: { 'content-range': 'bytes 0-2/3' } });
      return Response.json({ fields: { attachment: [file] } });
    },
  };
}
test('upload validates order, completeness and submits exactly once', async () => {
  const manager = attachmentUploads(),
    s = session();
  try {
    const { uploadId } = await manager.begin(s, {
      key: 'TEST-1',
      filename: 'test.txt',
      size: 3,
      mimeType: 'text/plain',
    });
    assert.throws(() => manager.chunk(uploadId, 1, 'YWJj'));
    assert.throws(() => manager.finish(s, uploadId));
    manager.chunk(uploadId, 0, 'YWJj');
    const [a, b] = await Promise.all([manager.finish(s, uploadId), manager.finish(s, uploadId)]);
    assert.equal(s.posts, 1);
    assert.deepEqual(a, b);
    assert.equal(manager.cancel(uploadId).cancelled, false);
  } finally {
    manager.close();
  }
});
test('upload rejects unsafe names and oversized files', async () => {
  const manager = attachmentUploads(),
    s = session();
  try {
    await assert.rejects(
      manager.begin(s, { key: 'TEST-1', filename: '../secret', size: 3, mimeType: '' }),
    );
    await assert.rejects(
      manager.begin(s, { key: 'TEST-1', filename: 'large', size: 1025, mimeType: '' }),
    );
  } finally {
    manager.close();
  }
});
test('download checks issue membership and range', async () => {
  const s = session();
  assert.equal((await attachmentBytes(s, 'TEST-1', '123', 0)).base64, 'YWJj');
  await assert.rejects(attachmentBytes(s, 'TEST-1', '456', 0));
  await assert.rejects(attachmentBytes(s, 'TEST-1', '123', 3));
  const bad = {
    ...s,
    request: async (path: string) =>
      path.includes('/content/')
        ? new Response('abc', { status: 206, headers: { 'content-range': 'bytes 1-3/4' } })
        : s.request(path),
  };
  await assert.rejects(attachmentBytes(bad as AttachmentSession, 'TEST-1', '123', 0));
});
