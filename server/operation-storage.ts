import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, open, readFile, rename, unlink, lstat } from 'node:fs/promises';
import { join, isAbsolute } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { PaseoApi } from '@getpaseo/client';
import { daemonStatusCommand } from './local-host';
import { operationJournal, type ReceiptStorage } from './operations';

/** Resolve the daemon's own home, never the source/managed plugin directory. */
export async function receiptDirectory(paseo: PaseoApi) {
  const [command, args] = daemonStatusCommand();
  const [{ self }, { stdout }] = await Promise.all([
    paseo.hosts.list(),
    promisify(execFile)(command, args, { timeout: 15000, windowsHide: true }),
  ]);
  const status = JSON.parse(stdout) as { home?: string; serverId?: string };
  if (!status.home || !isAbsolute(status.home) || status.serverId !== self.serverId)
    throw Error('Cannot identify this host’s operation storage.');
  return join(status.home, 'jira-workbench-operations');
}
/** One writer per host. A stale process lock is recovered only after its PID is gone. */
export function fileReceiptStorage(directory: () => Promise<string>): ReceiptStorage {
  let root: string | undefined, lock: string | undefined;
  async function initialize() {
    if (root) return root;
    const path = await directory();
    await mkdir(path, { recursive: true, mode: 0o700 });
    const info = await lstat(path);
    if (
      !info.isDirectory() ||
      info.isSymbolicLink() ||
      (process.platform !== 'win32' &&
        (info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0))
    )
      throw Error('Operation storage must be an owner-only directory.');
    const lockPath = join(path, 'writer.lock');
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const file = await open(lockPath, 'wx', 0o600);
        try {
          await file.writeFile(String(process.pid));
          await file.sync();
        } finally {
          await file.close();
        }
        root = path;
        lock = lockPath;
        return path;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        const pid = Number(await readFile(lockPath, 'utf8'));
        if (!Number.isSafeInteger(pid) || pid < 1)
          throw Error('Operation storage has an invalid writer lock.');
        try {
          process.kill(pid, 0);
          throw Error('Another plugin process owns this host’s operation queue.');
        } catch (probe) {
          if ((probe as NodeJS.ErrnoException).code !== 'ESRCH') throw probe;
        }
        await unlink(lockPath);
      }
    }
    throw Error('Could not acquire operation storage.');
  }
  return {
    async read() {
      const path = join(await initialize(), 'receipts.json');
      try {
        const info = await lstat(path);
        if (!info.isFile() || info.isSymbolicLink() || info.size > 4 * 1024 * 1024)
          throw Error('Invalid operation journal.');
        return operationJournal.parse(JSON.parse(await readFile(path, 'utf8')));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw Error('Cannot read operation receipts. Restore host storage before sending changes.');
      }
    },
    async write(value) {
      const path = await initialize(),
        temporary = join(path, `.receipts-${randomUUID()}.tmp`);
      let file;
      try {
        file = await open(temporary, 'wx', 0o600);
        await file.writeFile(JSON.stringify(operationJournal.parse(value)));
        await file.sync();
        await file.close();
        file = undefined;
        await rename(temporary, join(path, 'receipts.json'));
        if (process.platform !== 'win32') {
          const dir = await open(path, 'r');
          try {
            await dir.sync();
          } finally {
            await dir.close();
          }
        }
      } finally {
        await file?.close();
        await unlink(temporary).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
        });
      }
    },
    async close() {
      if (lock) {
        await unlink(lock);
        lock = undefined;
        root = undefined;
      }
    },
  };
}
