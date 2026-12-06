# Jira operation feedback (next minor, unreleased)

Moves, comments and attachment uploads share a host-owned queue and status history. Cards and issue details show the same most urgent unresolved operation, or the latest completed result, while unrelated issues remain usable. Start work keeps its existing behavior: Play does not change Jira, and a confirmed move into a configured column can still start work.

## Reading the result

| State           | Meaning                                                                | Next action                                                                                                               |
| --------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Saving · queued | The host is waiting to send the change.                                | Wait, or cancel the unsent change.                                                                                        |
| Saving          | The host has recorded submission intent and is processing the change.  | Wait. Cancellation cannot undo an in-flight call.                                                                         |
| Confirmed       | Jira returned a successful result.                                     | Continue working. A delayed board search does not immediately reverse a confirmed move.                                   |
| Failed          | Preflight prevented sending, or Jira definitively rejected the change. | Review the error/current issue and start a corrected request. Reversible optimistic moves return to their prior position. |
| Outcome unknown | The host cannot prove whether the change was applied.                  | Check Jira before allowing another attempt. The plugin never automatically repeats an uncertain write.                    |
| Cancelled       | The queued change was cancelled before submission.                     | Nothing was sent for that operation.                                                                                      |

Open **Jira operations** in the board's status row to see recent changes and recovery actions. Unresolved entries appear first; older entries can be loaded with **Show more operations**. Compact feedback also appears on the issue card; details include recovery actions.

A move confirmation closes when you submit it, so Jira's response does not block the rest of the board. A definitive rejection reopens the current move with its entered fields when you have not moved on to another issue. Otherwise, its failure remains available on the card and in the operation history.

For an uncertain move, **Check Jira status** reads the issue directly. “Target state observed” means Jira currently has the desired status; it does not prove that this particular request caused it. **I've checked Jira… → Mark reviewed** records your review and unlocks a separate new action. It neither retries nor undoes the original request. For comments and attachments, open the issue in Jira and compare the content before marking the operation reviewed. A retained uncertain comment draft also requires host review before enabling another attempt.

Authentication or rate-limit failures pause unsent changes for that connection. Resolve the connection problem, then use **Resume unsent changes**. A supplied rate-limit delay must expire first. Cancellation affects only the selected unsent operation; it never implies batch rollback.

## Host persistence and boundaries

- The journal is `jira-workbench-operations/receipts.json` under the connected daemon's home. The host identity is checked before selecting the directory. It is separate from the plugin source and managed installation folders.
- Receipts contain site/account/connection revision, operation and optional batch IDs, issue key, action kind, timestamps, state, status/result IDs and fixed diagnostic codes. Credentials, issue summaries, comment text and attachment bytes/names are not stored in the journal. An operation's input is represented by a SHA-256 fingerprint for duplicate detection.
- At most 1,000 receipts are retained. Completed/reviewed history older than 30 days is pruned at startup and when adding receipts; the oldest resolved entries can be evicted sooner at the size limit. Unresolved outcomes are never silently evicted. A full unresolved journal blocks new submissions until reviewed.
- Storage uses owner-only paths/files on POSIX, atomic replacement and a single-writer process lock. Corrupt or unwritable storage fails closed for mutations. Read-only board navigation remains available. Do not delete the journal to bypass an uncertain outcome.
- One mutation runs at a time for a Jira site/account, shared by clients on that host. Preflight jobs use a two-reader gate. Connection revision changes do not create an overlapping mutation lane; every queued job revalidates its connection/account before submission. Unresolved receipts from an older revision remain reviewable by the same site/account.
- Intent is saved before dispatch. Restart converts submitted operations to unknown and queued operations to cancelled. Request bodies and executable jobs are not persisted, so restart cannot replay them. This is duplicate protection within the retained history, **not an exactly-once delivery guarantee**.
- Client feedback survives ordinary dashboard navigation. A missing RPC acknowledgement can be recovered as an unknown host receipt; a delayed original request cannot then silently submit under that ID.
- The initiating client shows feedback immediately. Other clients poll the shared receipts every 15 seconds while idle, or every 1.5 seconds while they have unresolved work. Host duplicate protection does not depend on polling speed.
- Windows host behavior and physical mobile interaction are not newly certified by this change. Existing supported Paseo versions and all three connection methods remain unchanged.

## Reuse by follow-up tickets

`shared/operations.ts` defines states, scope, public receipts and RPC contracts. `server/operations.ts` owns locking, persistence order, pause/cancel/review and bounded history. A caller supplies `prepare()` for read-only validation and receives a `submit()` closure; only that closure may write to Jira. A known rejection uses `OperationFailure`; delivery uncertainty stays unknown. Future batch callers can supply `batchId` and use the same queue rather than creating a parallel scheduler.

REST preserves definitive HTTP failures and Retry-After; MCP preserves delivery uncertainty and transport auth/rate-limit pauses; TWG classifies its known no-dispatch/rejection failures. Existing adapter limitations still apply. The generic queue tests use fake transports, and the adapter/UI suites exercise all three methods with synthetic data. No live Jira write is needed for regression verification.

DEV-47 will extract a pure Jira transition service. This foundation deliberately preserves normal Start work on move. Recheck the combined implementation against the eventual reviewed merge of PR #56 before the next minor release.
