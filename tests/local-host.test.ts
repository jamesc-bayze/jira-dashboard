import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { daemonStatusCommand } from '../server/local-host';

test('runs the Paseo CLI directly on macOS and Linux', () => {
  assert.deepEqual(daemonStatusCommand('darwin'), ['paseo', ['daemon', 'status', '--json']]);
  assert.deepEqual(daemonStatusCommand('linux'), ['paseo', ['daemon', 'status', '--json']]);
});

test('runs the Paseo CLI through cmd.exe on Windows, where it is installed as paseo.cmd', () => {
  assert.deepEqual(daemonStatusCommand('win32'), [
    'cmd.exe',
    ['/d', '/s', '/c', 'paseo daemon status --json'],
  ]);
});

test(
  'the Windows command launches a paseo.cmd shim on PATH with the daemon status arguments',
  { skip: process.platform !== 'win32' },
  async () => {
    // A fixture shim stands in for the installed CLI, so the test needs no global Paseo install.
    const dir = await mkdtemp(join(tmpdir(), 'paseo-cmd-'));
    try {
      await writeFile(join(dir, 'paseo.cmd'), '@echo off\r\necho fixture-args:%*\r\n');
      const pathKey =
        Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
      const env = { ...process.env, [pathKey]: `${dir};${process.env[pathKey] ?? ''}` };
      const [command, args] = daemonStatusCommand('win32');
      const { stdout } = await promisify(execFile)(command, args, {
        env,
        timeout: 15000,
        windowsHide: true,
      });
      assert.equal(stdout.trim(), 'fixture-args:daemon status --json');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
