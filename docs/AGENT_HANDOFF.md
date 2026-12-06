# Jira Sprint Workspace — agent handoff

Updated: 2026-12-04. Current continuation brief; implementation detail lives in the linked implementation, specification and design documents.

Settings Save connection and Save mappings now stay disabled until their respective values differ from saved settings, and disable again after reverting or successful saving. Prefilled new mappings count as unsaved changes; failed saves retain editable drafts. Mock browser coverage includes all three connection methods and desktop/mobile mapping edits.

## Current support policy (1.4.5)

Support only the latest two stable Paseo release lines. For pre-1.0 releases these are minor lines: currently 0.18.x and 0.19.x, enforced by `>=0.18.0 <0.20.0`. From Paseo 1.0 onward, count major-version lines. Keep the locked minimum SDK at the lower bound and test the exact latest SDK separately; remove older CI suites when advancing the window. All three Jira connection methods remain supported. The version-neutral CI names and release verifier must move together with branch protection at merge time (see TESTING.md). This policy ships in 1.4.5 together with the refreshed dark-theme screenshot gallery. The user authorized patch preparation and publication on 2026-12-04. Preserve the daily installation and record post-publication evidence in mutable GitHub release notes.

## 1.4.4 compatibility release

The maintainer invoked `update-paseo-plugin` on 2026-12-03. Published baseline is 1.4.3; candidate is exactly patch +1, 1.4.4. Support extends to `>=0.14.0 <0.20.0` with exact 0.19.0 SDK/runtime verification and previous CI coverage retained. Compatible transitive security updates are included; all three Jira transports remain. Preserve the running daily Paseo daemon and its installation. Runtime checks use a separate daemon home and desktop profile. No live Jira writes. The maintainer excludes waiting for the directory PR/deployment. Require green PR and exact-main checks, identical release artifact, OIDC publication and a fresh isolated npm installation. Record final publication evidence in mutable GitHub release notes.

## 1.4.3 compatibility release

The maintainer invoked `update-paseo-plugin` on 2026-11-27, authorizing the full compatibility and patch-release workflow. Baseline 1.4.2 is published. 1.4.3 widens the range to `>=0.14.0 <0.19.0`, retaining locked 0.14.0 dependencies and all three transports. Exact 0.18.1 checks, isolated runtime activation/reload and desktop settings verification passed without application-code changes. Preserve the stopped daily daemon and its configuration. Final publication and catalog evidence belongs in mutable GitHub release notes and external verification records.

## 1.4.2 mapping fix release

The maintainer authorized 1.4.2 on 2026-11-26. It includes PR #53's Chat Polish compatibility guard for expanded mapping forms, verified in Paseo 0.17.4. Preserve the existing supported range and all three connection methods. Finish green release PR and exact-main checks, exact-artifact verification, tag, stable GitHub release and OIDC npm publication. Keep post-publication evidence outside immutable package contents. The earlier instruction below about a stopped live daemon describes the historical 1.4.1 test only.

## 1.4.1 compatibility release

The maintainer invoked the full update-paseo-plugin workflow on 2026-11-22. Published baseline: 1.4.0; candidate: exactly patch +1, 1.4.1. Range widens to `>=0.14.0 <0.18.0` after exact 0.17.1 SDK and isolated daemon/installed desktop verification. Preserve locked 0.14.0 dependencies and all three Jira transports. The three required CI names stay unchanged; the compatibility job adds full 0.17.1 coverage. Browser-only tooltip rendering now lives in client/web.ts with the existing native fallback. Preserve the live installation; do not start its stopped daemon. Require green PR/exact-main checks and identical artifact before tag and OIDC publication. Verify fresh npm installation, live catalog and final mutable release notes separately.

## 1.4.0 preparation

User requested the next minor version on 2026-11-20. Prepare 1.4.0 with the transition chooser redesign, agent-state workspace buttons and unclipped tooltips. All three connection methods and the existing Paseo range remain. The user subsequently authorized the whole publishing process: commit/push, PR and green checks, merge and exact-main verification, then immutable tag, release and npm publication. Keep the live installation unchanged during isolated package verification.

## 1.3.2 compatibility release

The user authorized preparation, PR/merge, tag and npm publication of 1.3.2 with both move fixes and Paseo 0.16 compatibility, using a separate instance. Range: `>=0.14.0 <0.17.0`; minimum SDK stays locked at 0.14.0. Exact 0.16.0 SDK checks and isolated host UI verification passed without plugin API changes. Preserve the live 0.15.4 app/daemon. CI retains all three required check names and adds full 0.16.0 checks inside the existing compatibility job. Require green exact-main checks and an identical verified package before tagging. Record publication and fresh npm installation in the release logs; never move tags or repeat an accepted publication.

## Existing workspace moves — merged in PR #49

Moves now reuse the same active saved/manual workspace discovery as board links, on both transition discovery and submission. Existing workspaces suppress Start work destinations and agent launch. A single transition with no fields submits directly; Jira fields and multiple transition choices still prompt. Workspace lookup failures stop the move, and a Jira-only request cannot silently become Start work if the workspace disappears. Existing-workspace drops now move immediately using a board-scoped optimistic position while Jira checks/submission run. Rejection or a required choice rolls back; confirmation survives stale board reads until Jira catches up. Board and workspace reads run in parallel. Verified: 327 Node tests, 30 mocked browser workflow tests across REST/TWG/MCP, both typechecks, and whitespace checks passed. Plugin reloaded and reported running. No version bump or live Jira writes.

## 1.3.1 release

PR #47 merged the labeling changes at `a646a50`. For 1.3.1, Test issues receive a violet Test workspace label. Each destination mapping exposes **Label workspaces by issue type**, default-on for old and new mappings. Turning it off skips Story/Bug/Test labeling and type-label color updates for both Play and Start work on move; it does not remove existing labels or change the In Progress label. The user authorized 1.3.1 preparation, refreshed screenshots, verification, tag and publication. Require green preparation PR/exact-main checks and an identical verified tarball before release; record completion in the GitHub release/workflow logs.

## 1.3.0 released baseline

The user requested multiple Paseo destinations for one Jira key, grouped in a single Settings card, with a chooser for Play and Start work on move. Work is on `codex/multiple-project-mappings`; the user authorized preparation of minor version 1.3.0. The user authorized commit/push, PR, merge after green checks, then tag and publication on 2026-11-13. The flat settings shape is retained; uniqueness is now the Jira/Paseo project pair. Explicit project IDs flow through branch preparation, Start work and moves. Stale/foreign choices fail before creation or transitions, and active saved issue receipts cannot be redirected to another project. Issue-type routing and simultaneous multi-repository workspaces are not included.

## 1.2.2 release

The user authorized release 1.2.2, including preparation, PR/merge after green checks, tag, GitHub release and npm publication. PR #44 merged the anchored toolbar popovers, Native Polish flicker fix, docked panel beneath the toolbar, shared Start work progress and empty selection after successful refresh. Eight synthetic screenshots and the visual tour cover the current UI. All three transports and the supported Paseo range remain unchanged.

Version 1.2.2 was published from `7186a5c4fff6e292236bbeac9bb23c4c3bf1823d` after PR #45. For the next release, require green preparation PR/exact-main checks and byte-identical package verification before tagging. Publication evidence belongs in the GitHub release and workflow logs, not a post-publication edit to package contents. Never move tags or republish an accepted version. Registry updates require separate approval/deployment and are not implied by npm publication.

## 1.2.1 completed baseline

Version 1.2.1 was published with tag v1.2.1 at `0c4a1d915a196cb0c4dcb20345467a2eaab22d74`. The release includes consolidated corners, compact cards, keyboard-only focus and refreshed media. The OIDC publishing run 42609393160 verified the npm download. PR #44 subsequently merged as `9a913b9`; its changes ship in 1.2.2.

## 1.2.0 completed baseline

Version 1.2.0 is published on npm with GitHub release/tag v1.2.0 at `7e39a4178ada9ffaf5a8431eef9511a224cf4209`. PR #40 and exact-main CI passed; GitHub OIDC publication verified the downloaded tarball. The first-run plugin UI was verified on an isolated macOS arm64 Paseo 0.15.3 host. PR #41 simplified CI without changing the release; PR #42 added compact card and selection fixes at `b935014`.

## Repository and delivery status

The repository is public. **Historical version 1.1.0 was published**, with [GitHub release/tag v1.1.0](https://github.com/mbranicky/jira-dashboard/releases/tag/v1.1.0) pinned to `5c738db438238222198927ff7fec6659efa7dd1b`. Preparation PR #28 and all four [exact-main checks](https://github.com/mbranicky/jira-dashboard/actions/runs/42390391099) passed before publication. REST API, Teamwork Graph CLI OAuth and Atlassian MCP OAuth all remain included.

[npm publication](https://github.com/mbranicky/jira-dashboard/actions/runs/42391878271) used the approved GitHub OIDC trusted publisher (`mbranicky/jira-dashboard`, `publish.yml`, environment `npm`) and verified the registry download against the tested tarball. A fresh npm installation on an isolated macOS arm64 Paseo 0.15.3 host started, reloaded and opened first-run settings with all three methods. The test host was stopped; the user's active installation and settings were preserved. The local main installation had also loaded Runtime 225 with 28 issues.

**The Paseo registry migrated to npm 1.1.0 on 2026-11-07**, preserving listing ID `mbranicky/jira-dashboard`. Migration [issue #2089](https://github.com/getpaseo/plugins/issues/2089) led to approved and merged [PR #2090](https://github.com/getpaseo/plugins/pull/2090). The [deployment](https://github.com/getpaseo/plugins/actions/runs/42409290244) passed and the npm artifact was verified in the [live index](https://plugins.paseo.sh/index.json). Future npm releases can receive automatic update PRs; a PR alone does not establish registry approval or live deployment.

PRs #23–#27 supplied quick filters/saved views, related issues, keyboard navigation, saved boards and private drafts, with compact responsive controls and tooltip icons. Drafts use device-local browser/app storage; native mobile storage is session-only. Host-scoped board bookmarks and saved views are shared, not private drafts.

Release verification: 296 Node tests, 143 Chrome tests, 14 release-script tests, both typechecks, source/package checks and clean extracted manifest build passed. See [testing](TESTING.md#110-candidate-verification--2026-11-07) and the [release checklist](../.claude/plans/first-version-checklist.md). Screenshot-only PR #29 subsequently merged as `58d404d`; those refreshed assets are on main but are not in the immutable npm 1.1.0 artifact or tag. The registry uses the media shipped with npm 1.1.0.

Version 1.3.0 was published from `fc0d7e2` after PR #46; npm verification passed in run 43396239513. Completion evidence belongs in the GitHub release and workflow logs. Never move the existing release tag or replace published package bytes.

Historical MCP fix: transition discovery returned `to.name` and `to.statusCategory.key` without destination `id`, causing raw validation JSON before any submission. User-triggered value-free diagnostics confirmed the shape and `listJiraStatuses` site lookup output `{data:{statuses:[{id,name}]}}`. The adapter now resolves an omitted ID through `mode: site, nameContains`, requires one exact case-sensitive name match, rejects malformed/ambiguous/explicitly incomplete results, and rechecks the mapping before writing. Existing IDs bypass lookup. The transition ID remains the submitted action; fresh issue status must match the resolved destination afterward. REST/TWG adapters are unchanged. The temporary lookup probe was removed; readable preflight errors remain.

No live move was tested or submitted by the agent. The fix is covered by mocked response/ambiguity/change/readback regression tests; live successful transition remains unverified. No user diagnostic reply is pending.

## Constraints

- Implement and test writes with mocks only. **No live Jira test writes**, including comments, uploads and transitions. Do not retry a user's submission.
- Preserve selected transport, configuration and saved OAuth authorization. Never reset or disconnect for development convenience.
- Reload only `paseo plugin reload paseo-jira-sprint-workspace`, then require running. Never restart the daemon.
- Never read actual credentials or expose tokens, authorization URLs/codes, comment bodies, attachment bytes or raw provider errors in diagnostics.
- All unlabeled action icons use compact, content-sized, left-aligned shared tooltips; obvious close and refresh controls may omit them. No Cypress thank-you sign-off.
- Keep cards content-focused; forms, branch choices and errors belong in separate dialogs. Reuse existing branches/worktrees, without random suffixes. External Jira actions use icon buttons with tooltips.
- Check desktop/mobile for UI changes. No release-readiness claim from focused tests alone.

## Implemented state

REST, TWG and MCP share the board, details, comments/attachments and local Start work UI. Settings uses one connection-method dropdown while preserving other methods' settings. The MCP option is labelled “Atlassian MCP”.

MCP OAuth, board/details/comments and attachment preview/download/Open in browser work on the user's host. Write controls require saved `mcpWrites` and granted write consent. The user completed that consent. Status, comment/reply and upload adapters are implemented; upload outputs remain partly unverified, and transition destination resolution has the mock-tested fix above. Do not claim unrestricted live parity.

The user observed a created MCP reply after manual refresh despite an uncertain-delivery error. Its actual response was a receipt with `data.commentId`, not a full REST comment. The fixed adapter reads back that exact ID through paginated comments; it never invents authors/timestamps or repeats writes. Post-fix UI success is mock-tested, not separately live verified by the agent. The existing comment must not be reposted.

## Implementation map

| Area                 | Owning files and behavior                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OAuth/lifecycle      | `server/mcp-oauth.ts`, `mcp-callback.ts`, `mcp-settings.ts`, `mcp-binding.ts`, `mcp-identity.ts`: explicit host-browser consent; passive restoration; account/cloud/site pin; cancelled upgrade retains saved grant. Same-grant refresh preserves omitted scope, but explicit reductions/new consent/client or issuer changes/invalidation do not inherit old scope. |
| Protected storage    | `server/mcp-store.ts`, `mcp-keyring-helper.ts`, `scripts/prepare-native.mjs`: host OS store through standalone Node helper; no plaintext fallback. Installation-local native path is ignored and regenerated. Other OS/runtime packaging still needs verification.                                                                                                   |
| MCP boundary         | `server/mcp-client.ts`, `mcp-tools.ts`: schema validation, separate read/write allowlists, bounded catalogue pagination, sanitized errors, no mutation retries.                                                                                                                                                                                                      |
| Reads                | `server/mcp-dashboard.ts`, `mcp-issue.ts`, `mcp-content.ts`: complete bounded pagination, full issue views, exact-key lookup, binding checks. Sprint `all` is filtered to active/future; historical-page overhead remains.                                                                                                                                           |
| Rich text            | `server/jira-html.ts`, `server/jira.ts`, `client/jira-content.tsx`: inert HTML/ADF/wiki normalization, shared native renderer, media placeholder; never execute remote HTML.                                                                                                                                                                                         |
| Writes               | `server/mcp-writes.ts`, `mcp-upload.ts`: fresh workflow/parent preflight; status/comment/attachment readback; restricted upload command parsed as data, never executed.                                                                                                                                                                                              |
| Attachment settings  | `server/attachment-settings.ts`, `index.server.ts`: anonymous, credential-free Jira attachment metadata HTTP supplement for MCP/TWG; strict origin/schema/size/time/redirect rules. Not a native MCP/TWG tool. Fallback is explicitly plugin-only, not verified Jira enabled status.                                                                                 |
| Connection report    | `server/mcp-connection-check.ts`, `client/mcp-settings.tsx`: shared step report for unsaved values, fresh reads, no save/consent/writes; other draft site cannot replace active authorization.                                                                                                                                                                       |
| Workspace navigation | `server/work.ts`, `index.server.ts`: saved links win; otherwise discover a unique active workspace name/title key in the mapped Paseo project. Exclude ambiguous/background/internal/archiving workspaces. Discovery failure keeps board and saved links, discards partial discoveries and shows `workspaceWarning`; successful refresh clears it.                   |
| Shared presentation  | `shared/search-highlights.ts`, `client/search-highlight.tsx`: literal case-insensitive key/title matches using theme accent colors. `shared/comments.ts`, `client/comments.tsx`: linked replies rendered nested across all transports.                                                                                                                               |

## Linked-reply maintenance rule

Writes currently create top-level comments with a source link. The dashboard recognizes only a standalone leading “Linked reply to …” link for the same site/issue with one numeric parent ID. Native parent IDs take precedence. Missing parents and cycles never hide comments; the original body/link remains visible.

This is a presentation workaround. Before future comment integration changes, recheck REST and advertised MCP/TWG contracts for native parent/back references on both reads and writes. Adopt verified native support per transport while retaining recognition of historical linked replies. MCP `commentId` is an edit target, not a parent. Do not claim Jira universally lacks threading.

## Verification and remaining work

Pre-merge verification is summarized below. [Testing](TESTING.md) records the focused regression checks and full suite results.

Remaining work includes verifying the MCP upload preparation and media response formats without live test writes, checking native credential storage on other hosts, and tracking the unresolved [Atlassian authentication policy questions](ATLASSIAN_AUTH_POLICY.md) in ECOHELP-182681. The maintainer authorized npm 1.1.0 with all three methods and separately authorized the registry migration. Registry acceptance does not establish Atlassian policy clearance.

## Production diagnostics

Temporary response shapes, OAuth progress events and catalogue schema/description logs have been removed. `server/mcp-diagnostics.ts` now accepts only fixed failure codes, with compile-time and runtime allowlists and no response/error payload parameter. Sanitized client errors and uncertain-delivery behavior are unchanged. Successful connection/catalogue discovery is tested to emit no logs. Do not restore provider payload logging to investigate future contracts without an explicit, narrowly scoped need.

Useful checks: `npm run typecheck`, `npm run typecheck:ui`, focused `node --import tsx --test tests/…`, and `npm run test:ui -- --spec cypress/component/…`. Cypress/Paseo may need elevated execution. A macOS trash warning alone is not a failed test; inspect actual results.

Final transition-fix verification (2026-11-05): 50 mocked MCP/TWG/shared-move tests passed, source and UI typechecks passed, whitespace check passed. Plugin reloaded successfully and reported running. No live Jira writes performed.

## Full verification completed — 2026-11-05

Locked 0.14 and isolated 0.15 SDK configurations each passed both typechecks, 277 backend tests, 109 browser tests across 13 specs, source audit and 118-file package validation. Gitleaks history/current-source scans passed after narrowly annotating three synthetic curl fixtures; npm audit reported zero vulnerabilities. Clean production installation/native preparation/imports and temporary unconfigured Paseo loading succeeded on macOS; temporary registration removed, original dashboard running. Representative light/mobile and dark/desktop screenshots inspected. Verification used mocks for Jira writes. See [Testing](TESTING.md) for evidence boundaries. Full current automated/local gates are complete; upload response contracts, other OS native-store verification, public-distribution clearance remain separate gates.

Diagnostics reduction verified (2026-11-05): `npm run check` passed both typechecks, all 278 backend tests, source audit and 118-file package validation. Added no-log success coverage and replaced shape tests with failure-code/no-payload privacy tests. Browser behavior is unchanged; the preceding 109-test suites were not rerun for this backend logging-only change.
