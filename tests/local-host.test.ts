import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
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
  'the Windows command line resolves a .cmd shim on PATH',
  { skip: process.platform !== 'win32' },
  async () => {
    const [command, args] = daemonStatusCommand('win32');
    const { stdout } = await promisify(execFile)(command, [...args.slice(0, 3), 'where paseo'], {
      timeout: 15000,
      windowsHide: true,
    });
    assert.match(stdout, /paseo/i);
  },
);
