import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkedEntry } from '../server/keyring-chunks';
import { keyringHelperEntry } from '../server/mcp-keyring-helper';
import type { KeyringEntry } from '../server/mcp-store';

// In-memory keyring with Credential Manager's per-entry size limit and injectable failures.
function memory(limit = 1280) {
  const values = new Map<string, string>();
  const failSet = new Set<string>(),
    failDelete = new Set<string>();
  const make = (account: string): KeyringEntry => ({
    getPassword: () => values.get(account) ?? null,
    setPassword: (value) => {
      if (failSet.has(account) || value.length > limit) throw new Error('write failed');
      values.set(account, value);
    },
    deleteCredential: () => {
      if (failDelete.has(account)) throw new Error('delete failed');
      return values.delete(account);
    },
  });
  const parts = () => [...values.keys()].filter((key) => /#\d+$/.test(key)).sort();
  return { values, make, failSet, failDelete, parts };
}
const long = (n: number, seed = 'a') =>
  Array.from({ length: n }, (_, i) =>
    String.fromCharCode(97 + ((i + seed.charCodeAt(0)) % 26)),
  ).join('');

test('a value that fits is stored in one entry, exactly as before', () => {
  const { values, make } = memory();
  const entry = chunkedEntry(make, 'acct');
  entry.setPassword('{"version":1}');
  assert.deepEqual([...values.keys()], ['acct']);
  assert.equal(entry.getPassword(), '{"version":1}');
});

test('a value over the platform limit is split, read back intact, and deleted completely', () => {
  const { values, make, parts } = memory();
  const entry = chunkedEntry(make, 'acct');
  const value = long(5000);
  entry.setPassword(value);
  assert.equal(parts().length, 5);
  assert.equal(entry.getPassword(), value);
  assert.equal(entry.deleteCredential(), true);
  assert.equal(values.size, 0);
  assert.equal(entry.getPassword(), null);
});

test('rewriting with a shorter value removes the parts it no longer needs', () => {
  const { values, make, parts } = memory();
  const entry = chunkedEntry(make, 'acct');
  entry.setPassword(long(5000));
  entry.setPassword(long(2000, 'b'));
  assert.equal(parts().length, 2);
  assert.equal(entry.getPassword(), long(2000, 'b'));
  entry.setPassword('short');
  assert.deepEqual([...values.keys()], ['acct']);
  assert.equal(entry.getPassword(), 'short');
});

test('a missing or altered part fails instead of returning a corrupt record', () => {
  const { values, make } = memory();
  const entry = chunkedEntry(make, 'acct');
  entry.setPassword(long(3000));
  values.set('acct#1', long(1200, 'z'));
  assert.throws(() => entry.getPassword(), /Inconsistent/);
  values.delete('acct#1');
  assert.throws(() => entry.getPassword(), /Incomplete/);
});

test('a record saved before chunking existed is still read', () => {
  const { values, make } = memory();
  values.set('acct', '{"version":1,"legacy":true}');
  assert.equal(chunkedEntry(make, 'acct').getPassword(), '{"version":1,"legacy":true}');
});

test('a failed header commit leaves no part behind after delete', () => {
  const { values, make, failSet } = memory();
  const entry = chunkedEntry(make, 'acct');
  failSet.add('acct');
  assert.throws(() => entry.setPassword(long(5000)));
  assert.equal(entry.getPassword(), null);
  failSet.clear();
  entry.deleteCredential();
  assert.deepEqual([...values.keys()], []);
});

test('a failed header commit over an existing record still cleans up every part', () => {
  const { values, make, failSet } = memory();
  const entry = chunkedEntry(make, 'acct');
  entry.setPassword(long(2000));
  failSet.add('acct');
  assert.throws(() => entry.setPassword(long(5000, 'b')));
  assert.throws(() => entry.getPassword(), /Inconsistent/);
  failSet.clear();
  entry.deleteCredential();
  assert.deepEqual([...values.keys()], []);
});

test('a failed part write leaves no earlier part behind after delete', () => {
  const { values, make, failSet } = memory();
  const entry = chunkedEntry(make, 'acct');
  failSet.add('acct#2');
  assert.throws(() => entry.setPassword(long(5000)));
  failSet.clear();
  entry.deleteCredential();
  assert.deepEqual([...values.keys()], []);
});

test('failed stale-part cleanup after shrinking keeps the new value and is finished later', () => {
  const { values, make, failDelete, parts } = memory();
  const entry = chunkedEntry(make, 'acct');
  entry.setPassword(long(6000));
  failDelete.add('acct#3');
  entry.setPassword(long(2000, 'b'));
  assert.equal(entry.getPassword(), long(2000, 'b'));
  assert.ok(parts().includes('acct#3'));
  failDelete.clear();
  entry.setPassword(long(2000, 'c'));
  assert.deepEqual(parts(), ['acct#0', 'acct#1']);
  failDelete.add('acct#4');
  entry.setPassword(long(6000, 'd'));
  entry.setPassword('short');
  assert.equal(entry.getPassword(), 'short');
  assert.deepEqual(parts(), ['acct#4']);
  failDelete.clear();
  entry.deleteCredential();
  assert.deepEqual([...values.keys()], []);
});

test('a failed delete reports the failure, removes the usable credential and can be retried', () => {
  const { values, make, failDelete } = memory();
  const entry = chunkedEntry(make, 'acct');
  entry.setPassword(long(5000));
  failDelete.add('acct#1');
  assert.throws(() => entry.deleteCredential(), /Could not remove/);
  assert.equal(entry.getPassword(), null);
  assert.ok(values.has('acct#1'));
  failDelete.clear();
  entry.deleteCredential();
  assert.deepEqual([...values.keys()], []);
});

test(
  'round-trips a long value through Windows Credential Manager',
  { skip: process.platform !== 'win32' },
  () => {
    const service = 'paseo-jira-dashboard.chunk-test';
    const account = `test-${process.pid}`;
    const entry = chunkedEntry((name) => keyringHelperEntry(service, name), account);
    const value = long(4000);
    try {
      entry.setPassword(value);
      assert.equal(entry.getPassword(), value);
    } finally {
      entry.deleteCredential();
    }
    assert.equal(entry.getPassword(), null);
    assert.equal(keyringHelperEntry(service, `${account}#slots`).getPassword(), null);
  },
);
