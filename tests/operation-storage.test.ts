import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import type { PaseoApi } from '@getpaseo/client';
import { fileReceiptStorage, receiptDirectory } from '../server/operation-storage';

test(
  'finds the receipt folder through a paseo.cmd shim on Windows',
  { skip: process.platform !== 'win32' },
  async () => {
    // A fixture shim stands in for the installed CLI and reports this folder as the daemon home.
    const dir = await mkdtemp(join(tmpdir(), 'paseo-cmd-'));
    const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
    const original = process.env[pathKey];
    try {
      const status = JSON.stringify({ home: dir, serverId: 'fixture-server' });
      await writeFile(join(dir, 'paseo.cmd'), `@echo off\r\necho ${status}\r\n`);
      process.env[pathKey] = `${dir};${original ?? ''}`;
      const paseo = {
        hosts: { list: async () => ({ self: { serverId: 'fixture-server' } }) },
      } as unknown as PaseoApi;
      assert.equal(await receiptDirectory(paseo), join(dir, 'jira-workbench-operations'));
    } finally {
      process.env[pathKey] = original;
      await rm(dir, { recursive: true, force: true });
    }
  },
);
test('atomic receipt storage survives reopening, leaves no temporary files and excludes a second writer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'jira-operation-test-')),
    path = join(root, 'journal'),
    one = fileReceiptStorage(async () => path),
    two = fileReceiptStorage(async () => path);
  try {
    assert.equal(await one.read(), undefined);
    await assert.rejects(two.read(), /Another plugin/);
    const journal = { version: 1 as const, receipts: [], pauses: {} };
    await one.write(journal);
    assert.deepEqual(JSON.parse(await readFile(join(path, 'receipts.json'), 'utf8')), journal);
    assert.deepEqual((await readdir(path)).sort(), ['receipts.json', 'writer.lock']);
    if (process.platform !== 'win32')
      assert.equal((await stat(join(path, 'receipts.json'))).mode & 0o077, 0);
    await one.close!();
    assert.deepEqual(await two.read(), journal);
    await two.close!();
  } finally {
    await one.close!();
    await two.close!();
    await rm(root, { recursive: true, force: true });
  }
});
test('a corrupt receipt journal fails closed instead of silently resetting duplicate protection', async () => {
  const path = await mkdtemp(join(tmpdir(), 'jira-operation-test-')),
    store = fileReceiptStorage(async () => path);
  try {
    await writeFile(join(path, 'receipts.json'), 'not json', { mode: 0o600 });
    await assert.rejects(store.read(), /Cannot read operation receipts/);
  } finally {
    await store.close!();
    await rm(path, { recursive: true, force: true });
  }
});
