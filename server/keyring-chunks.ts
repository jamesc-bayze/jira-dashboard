import { createHash } from 'node:crypto';
import type { KeyringEntry } from './mcp-store';

// Windows Credential Manager limits one credential blob to 2,560 bytes, and keyring stores the
// password as UTF-16, so a single entry holds at most 1,280 characters. An OAuth record with an
// Atlassian access token exceeds that. On Windows, store a long value across several entries:
// the base account holds a header, and `<account>#<n>` holds each part.
//
// `<account>#slots` records how many part entries may exist. It is raised before any part is
// written and lowered only after stale parts are removed, so a failure at any step (part write,
// header commit, stale cleanup) leaves every written part discoverable by the next save or delete.
export const WINDOWS_CHUNK_CHARS = 1200;
const HEADER = /^jira-dashboard-chunks:v1:([1-9]\d{0,2}):([a-f0-9]{64})$/;
const SLOTS = /^jira-dashboard-chunk-slots:v1:([1-9]\d{0,2})$/;
const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex');

export function chunkedEntry(
  make: (account: string) => KeyringEntry,
  account: string,
  chunkChars = WINDOWS_CHUNK_CHARS,
): KeyringEntry {
  const base = make(account);
  const part = (index: number) => make(`${account}#${index}`);
  let slotsEntry: KeyringEntry | undefined;
  const slots = () => (slotsEntry ??= make(`${account}#slots`));
  const committed = () => {
    const value = base.getPassword();
    const match = value === null ? null : HEADER.exec(value);
    return match ? Number(match[1]) : 0;
  };
  const recorded = () => {
    const value = slots().getPassword();
    const match = value === null ? null : SLOTS.exec(value);
    return match ? Number(match[1]) : 0;
  };
  const record = (count: number) =>
    count
      ? slots().setPassword(`jira-dashboard-chunk-slots:v1:${count}`)
      : slots().deleteCredential();
  /** Attempts every delete in [from, to) and reports whether all succeeded. */
  const removeParts = (from: number, to: number) => {
    let ok = true;
    for (let i = from; i < to; i++) {
      try {
        part(i).deleteCredential();
      } catch {
        ok = false;
      }
    }
    return ok;
  };
  return {
    getPassword() {
      const value = base.getPassword();
      if (value === null) return null;
      const match = HEADER.exec(value);
      if (!match) return value;
      let joined = '';
      for (let i = 0; i < Number(match[1]); i++) {
        const piece = part(i).getPassword();
        if (piece === null) throw new Error('Incomplete chunked credential.');
        joined += piece;
      }
      if (digest(joined) !== match[2]) throw new Error('Inconsistent chunked credential.');
      return joined;
    },
    setPassword(value) {
      const pieces: string[] = [];
      if (value.length > chunkChars)
        for (let i = 0; i < value.length; i += chunkChars)
          pieces.push(value.slice(i, i + chunkChars));
      if (pieces.length > 999) throw new Error('Credential too large.');
      const known = recorded(),
        used = Math.max(known, committed()),
        reach = Math.max(used, pieces.length);
      // Record every slot this save can leave behind before writing anything.
      if (reach > known) record(reach);
      pieces.forEach((piece, i) => part(i).setPassword(piece));
      // The header is written last; a failure before it leaves a record that fails its hash check.
      base.setPassword(
        pieces.length ? `jira-dashboard-chunks:v1:${pieces.length}:${digest(value)}` : value,
      );
      // The value is saved. A failed cleanup keeps the higher slot count for the next save or delete.
      if (reach > pieces.length && !removeParts(pieces.length, reach)) return;
      if (reach !== pieces.length || known !== pieces.length) {
        try {
          record(pieces.length);
        } catch {
          /* A stale count only costs extra deletes. */
        }
      }
    },
    deleteCredential() {
      const used = Math.max(recorded(), committed());
      let complete = removeParts(0, used),
        existed = false;
      try {
        existed = base.deleteCredential();
      } catch {
        complete = false;
      }
      // Keep the slot count until every part is gone, so Disconnect can be retried.
      if (!complete) throw new Error('Could not remove every saved credential entry.');
      if (used) {
        try {
          record(0);
        } catch {
          /* Holds only a count, not a credential. */
        }
      }
      return existed || used > 0;
    },
  };
}
