# DEV-58 — UI audit, design direction and implementation

Audit and implementation date: 5 December 2026. Status: direction approved; current UI implemented on `codex/dev-58-ui-consistency`. Final consistency review of upcoming next-minor flows remains open.

[Linear issue](https://linear.app/mbranicky/issue/DEV-58/un-slop-the-plugin-screens-dialogs-menus-and-the-whole-ui)

## Decision

Use the **polish** mode of the unslop workflow. The plugin already has a recognizable dark palette, useful density, restrained surfaces and meaningful priority/workspace signals. Its main problem is accumulated inconsistency: several implementations of the same control, different typography between views, and uneven form and dialog spacing. Preserve the existing product and consolidate these rules.

The first implementation priority is keyboard focus. The shared wrapper removes outlines broadly, while only some components supply a replacement. Restore a consistent theme-appropriate keyboard indicator without reintroducing the mouse-down outline or underlined issue titles previously removed.

## Five-line direction

- **Product:** A developer's daily workbench for moving from assigned Jira issues to the right Paseo workspace.
- **Character:** Calm, precise, compact.
- **World:** A charcoal engineering workbench inside Paseo, using its typography, neutral surfaces and blue action accent.
- **Moments:** Priority edges help scan the board; workspace and agent states make the next action legible.
- **Signature:** The same state-aware workspace action follows an issue from its card into its details.

## Evidence and limits

The audit covers the client UI source and shared primitives, existing synthetic dark-theme gallery images, and read-only inspection in the running Paseo app. The local baseline is `9705499` (package 1.4.5). The fetched `origin/main` at `8c20d5e` differs only in server/MCP files and tests, so that difference does not change this UI audit.

Live inspection covered the initial loading board, loaded wide board, issue details in modal mode, dashboard settings, expanded mapping controls and the Filters popover. Existing gallery images supplied additional evidence for narrow layouts, transitions, the project chooser, connection diagnostics, saved boards, appearance preferences and the empty selection panel. Source inspection covered the remaining states and entry points.

At the audit stage, this was a design review, not a completed accessibility or functional test run. The native plugins-list settings entry point, docked details, workspace Jira tab, mobile touch interaction and all error states still need fresh verification during implementation. Gallery rendering uses a browser adapter for some host components; it does not establish native parity. No Jira writes, workspace creation, agent starts, saved-setting changes or plugin reload were performed during the audit. Implementation verification and reload evidence are recorded below. Real Jira content from live inspection is not reproduced here.

## Screen and state inventory

“Source” below means inspected implementation, not a claim that every state was exercised live.

| Surface | Evidence | States included in the audit and implementation checks |
| --- | --- | --- |
| Dashboard header, toolbar and columns | Live, gallery, `dashboard.tsx`, `mobile-columns.tsx`, `board-loading.tsx` | Initial loading; refreshing; empty columns; populated board; search with no results; count/update feedback; narrow column navigation |
| Issue cards and card actions | Live, gallery, `issue-card.tsx`, `card-actions.tsx`, `start-work.tsx` | Normal, selected, keyboard focus, hover/press, dragging, pending move, agent/workspace states, disabled actions and action menu |
| Filters and saved views | Live Filters, gallery, `board-filters.tsx`, `overlay-menu.tsx` | Closed/open; nested selects; active filters; clear/save; crowded choices; narrow viewport; outside click/Escape |
| Saved boards | Gallery, `saved-boards.tsx` | Open popover; populated/empty form; disabled/pending save; validation; selection/removal |
| Details modal, docked panel and full-screen detail | Live modal, gallery, `issue-details.tsx`, `details-panel.tsx`, `issue-navigation.tsx` | Selected issue; collapsed/expanded panel; “Nothing selected”; pagination; loading/unavailable content; action pending/error; resize and narrow layout |
| Rich issue content and metadata | Live, gallery, `jira-content.tsx`, `issue-fields.tsx`, `issue-relationships.tsx` | Long titles, authored formatting, links, lists/tables/code, missing fields, relationships and long metadata |
| Comments and attachments | Live details, source, `comments.tsx`, `attachments.tsx` | Empty/populated; loading/error/retry; compose/reply/edit; upload; pending/success/failure; read-only capability |
| Workspace activity and workspace Jira tab | Source, `workspace-activity.tsx`, `workspace-issue.tsx` | Agent states; linked/unlinked workspace; loading; ambiguous/no detected issue; error/retry; read-only content |
| Transition choices and confirmations | Gallery, `moves.tsx`, `transition-dialog.tsx` | Multiple statuses; selected destination; required fields; disabled/pending confirmation; failures; long names and narrow screens |
| Start work and project choice | Gallery, `start-work.tsx`, `project-choices.tsx` | Single/multiple destinations; existing workspace; pending/error; mapping unavailable; cancel; long repository paths |
| Appearance and detail preferences | Live, gallery, `display-preferences.tsx`, `dashboard-preferences.tsx` | Compact/comfortable cards; column widths; visible metadata; preview; modal/panel preference; persistence |
| Project mappings, both settings entry points | Live dashboard entry, gallery, `mappings.tsx`, `provider-fields.tsx` | Collapsed/expanded groups; multiple destinations; add/remove; long model/project names; optional values; toggle; dirty/reverted/pending/error save |
| REST connection | Source and shared settings UI | Incomplete/valid fields; dirty/reverted values; connection test pending/success/failure; disabled save |
| Atlassian MCP and TWG connection | Gallery, source, `mcp-settings.tsx`, `twg-settings.tsx`, `connection-check.tsx` | Provider selection; diagnostics; read-only/write capabilities; pending/success/error; unavailable connection and recovery |
| Shared controls and overlays | Source plus live examples | Buttons; icon actions; selects; switches; fields; menus; tooltips; feedback; hover/focus/press/disabled/busy; reduced motion |

## Findings, ordered by implementation priority

| ID | Finding and evidence | Design response |
| --- | --- | --- |
| F01 | **Keyboard focus is suppressed too broadly.** [FocusScope](../client/focus-scope.tsx) sets `outline: none !important` on focused descendants. Its explicit replacement covers the card title path, while many custom actions have no equivalent indicator. Some selects/choices implement their own focus treatment, so coverage is inconsistent rather than universally absent. | Give every shared interactive primitive a keyboard-visible focus treatment, separate from hover, selection and pointer press. Verify the complete tab sequence and focus return after overlays. |
| F02 | **Desktop settings use a different control language.** [ResponsiveSelect](../client/responsive-select.tsx) delegates to host `SettingsSelect` on desktop but uses a custom rectangular control for compact/inline cases. Live expanded mappings mix pill selectors, rectangular inputs, varying right edges and a teal switch against the blue action accent. | Establish one field/control recipe with aligned right edges, consistent radii and explicit density. Use supported host customization where possible; avoid broad CSS overrides of host internals. Keep native accessibility and the expanded-mapping layout fix. |
| F03 | **Equivalent actions have different dimensions and states.** [Action](../client/settings-ui.tsx), [IconAction](../client/icon-action.tsx), [StartWork](../client/start-work.tsx), MCP actions, comments, attachments and dialog actions each define geometry and interaction styles. Current heights include 30, 34, 40 and 44px; icon sizes include 15, 16, 17 and 18px. | Consolidate button and icon-action recipes. Match the card's action and overflow geometry, while retaining their separate meanings and the compact footer footprint. Busy/disabled states must not change dimensions. |
| F04 | **Menus reuse content-sized form buttons.** Card actions and saved-view actions inherit `alignSelf: 'flex-start'` from [Action](../client/settings-ui.tsx). The selectable row can end at its label rather than occupy the menu width. | Use full-width menu rows with fixed icon slots, aligned labels and a trailing state slot. Keep project-destination choices as richer choices, not ordinary menu rows. |
| F05 | **Typography changes with the presentation.** [IssueDetails](../client/issue-details.tsx) uses a 22/29 bold summary; [WorkspaceIssue](../client/workspace-issue.tsx) uses 18/25 semibold. Settings and mapping headings use further weight/size combinations. This is visibly heavier than the compact regular-weight cards. | Use a small role-based scale and regular-weight UI headings. Keep the existing main board heading as the bold exception. Preserve bold/italic and headings authored inside Jira content. |
| F06 | **Form and details spacing accumulates.** Host settings rows, component gaps and field padding stack; detail sections combine tall heading targets with additional gaps. Mapping selectors are particularly far apart. Several 7/9/14/18px gaps coexist with the normal spacing scale. | Use consistent inner-group and between-group spacing. Reduce redundant vertical space without shrinking touch targets or compact-card text. Preserve intentional optical values, such as 11px padding plus a 1px border forming a 12px inset. |
| F07 | **The radius system is already useful, but not applied consistently.** [radii.ts](../client/radii.ts) has nested radius math and small values. Host pill selectors bypass that language; the overflow action's 2px radius differs from the play action's 4px radius. | Retain the 10/8/4px surface hierarchy. Use the same 4px radius for equivalent action controls. Reserve pills for genuinely compact semantic badges, not general form selectors. |
| F08 | **Some copy and labels no longer describe the interaction.** [Dashboard preferences](../client/dashboard-preferences.tsx) says details open when selecting a card title, although the whole card is selectable. Saved-board fields rely on placeholders as visible labels. Some dropdown arrows/check marks are text glyphs. | Say “Choose where issue details open.” Use persistent form labels and the shared icon set. Standardize plugin-owned wording around “issue”; retain external Jira status, column and issue-type names exactly. |
| F09 | **The same issue has different metadata treatment between views.** The workspace tab uses accented status text and a plain priority string; the detail view uses a status surface and priority badge. The workspace tab's Open in Jira action has an accessible name but no tooltip. | Share issue metadata presentation and icon-action behavior. Apply the existing compact, content-sized, left-aligned tooltip convention. Close and refresh controls may remain the established exceptions. |
| F10 | **Feedback has several unrelated presentations.** Errors can appear as neutral foreground text, danger text or boxed diagnostics. Pending content alternates between plain text, spinners and skeletons. Success notices and neutral information can share an accent treatment. | Define compact feedback roles: loading, information, success, warning and error. Use an icon or explicit wording as well as color, keep messages near the relevant action, and preserve retry/recovery and live announcements. |
| F11 | **Reduced-motion handling is incomplete.** Shared Action/IconAction honor [motion.tsx](../client/motion.tsx); several local press scales and modal fades do not use that preference. Overlay stability has already required dedicated fixes. | Honor reduced motion everywhere. Prefer surface/color feedback for small actions. Preserve non-animated anchored menus; do not introduce transform/size animation into nested popovers. |
| F12 | **Responsive behavior and hit areas vary by component.** Host compact mode, window-width conditions and local thresholds coexist. Some custom actions are 40px square or 34px wide while others provide 44px touch targets. These sizes alone do not prove a WCAG failure. | Base layout on available content width, especially for docked panels/workspace tabs. Use a consistent comfortable touch target and check that invisible hit areas do not overlap. Preserve horizontal filter controls and separate action rows where already requested. |
| F13 | **Loading geometry ignores the selected column width.** [BoardLoading](../client/board-loading.tsx) hardcodes 300px desktop columns; the loaded board can use 260/300/360px preferences. | Reuse the configured column geometry so loading does not visibly change the board's density. Actual columns can still replace neutral placeholders when data arrives. |
| F14 | **The visual harness does not reproduce every host control.** [The Cypress UI adapter](../cypress/support/paseo-ui.tsx) substitutes host selectors/rows, and preview styles differ from the live expanded mapping form. | Keep browser fixtures for reproducible state coverage, and verify both real settings entry points in Paseo. Refresh public screenshots from the final design only after that comparison. |

## Unslop checklist assessment

| Sign group | Assessment |
| --- | --- |
| Surfaces and color | Mostly sound. No decorative gradients, glows, glass effects or background blobs found in the audited application surfaces. Neutral layers already work. Unify control/feedback colors and reduce decorative accent use; retain semantic priority and agent colors. |
| Type | Weight/size proliferation is present in UI chrome (F05). Uppercase Jira column names are external content, not a reason to rewrite labels. Authored Jira formatting is not a styling defect. |
| Icons | The shared line-icon family is appropriate. Size/slot differences and text-glyph affordances need consolidation (F03, F08). No replacement icon family is needed. |
| Spacing | Inconsistent component geometry and accumulated section space are present (F03, F06). The board's compact information density is an asset. |
| Copy | Functional copy is generally specific, without marketing hype. Correct stale instructions and disappearing field labels (F08); retain meaningful capability and recovery explanations. |
| Components | Mixed pill and rectangular controls are the main visual inconsistency (F02, F07). Equal-width Kanban columns are functional structure, not a generic card-grid problem. |
| Landing pages/heroes | Not applicable to the application. No hero, promotional badge strip or new decorative section is proposed. |
| Visuals | Existing product screenshots are the appropriate visuals. Keep synthetic, plausible examples; regenerate affected screenshots after implementation rather than inventing artwork. |
| Motion | No decorative looping motion needs removal. Consolidate reduced-motion support and protect overlay stability (F11). Live pending-state spinners remain meaningful. |
| RTL/international content | The inspected UI is English/LTR. A complete RTL/localization project is outside this audit. Preserve authored non-English content and test long/mixed-script issue names without forcing case or typography changes. |
| Template look | The Jira-to-workspace relationship supplies the identity. Preserve its compact board and state-aware action instead of adding an unrelated visual motif or replacing the host font. |

## Proposed shared rules

These are implementation targets for the approved direction, not values already applied.

| Role | Rule |
| --- | --- |
| Palette | Use Paseo's theme tokens: `surface0/1/2`, border, primary/muted foreground, accent and semantic colors. No new hard-coded brand palette. Map any additional semantic aliases to supported theme values. |
| Accent | Blue identifies the primary workspace action and intentional selection. Priority and agent colors communicate state. Their repeated occurrence across cards is meaningful and should not be removed to enforce an arbitrary one-accent-per-screen rule. |
| Spacing | 4px base; common gaps 4/8/12/16/24px; 2px optical adjustments where needed. Keep edge-to-edge geometry correct rather than rounding every inline number mechanically. |
| Type | Host font. Card title 13/19 regular; body 14/20; metadata 12/16; section label 16/22 regular; detail title 20/28 regular. Existing compact tags may retain 11px. Main board heading retains its existing bold treatment. |
| Controls | 32px dense desktop controls, 36px standard desktop form controls, 44px comfortable touch targets. Treat these as minimums; long content can grow. Preserve the current card footprint if matching geometry needs a documented optical exception. |
| Icons | 16px action icons in a consistent slot; smaller metadata icons only where density warrants it; 20px major section icons when retained. Use the existing icon component and stroke treatment. |
| Corners | Outer surfaces 10px, overlays 8px, nested cards and controls 4px, tiny decorative elements 2px. Apply the existing inset calculation to nested surfaces. Equivalent action controls retain 4px for visual consistency. Pills/circles remain limited to badges/avatars. |
| Field layout | Visible label and associated description/error. Align desktop control right edges within each group; use a consistent control column. Stack label/control at narrow container widths. Long selected values must remain understandable. |
| Menu layout | Full-width rows, fixed icon slot, consistent text start and trailing indicator. Dense desktop rows; larger touch rows. No label-dependent hit-area width. |
| Focus | Persistent keyboard-visible themed indicator, distinct from selection. Start with a 2px outline and separation where it will not clip; use an equivalent inset treatment where necessary. Pointer clicks must not flash a browser outline or underline titles. |
| Tooltip | Shared compact, content-sized, left-aligned tooltip for unlabeled actions, preserving the established close/refresh exceptions. Verify portals at card/column edges and above dialogs. |
| Motion | Short color/surface transitions only where useful; no layout movement for hover or nested menus. Reduced motion removes optional fades/scales. Busy state retains stable label/icon space. |

Text contrast must be measured against the actual host theme, including blue actions and muted metadata; normal text targets at least 4.5:1. This audit does not claim that current colors have passed or failed measurement. See [W3C Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html).

Keyboard-operable controls need visible focus; the exact proposed ring is a product design choice, not a claim that WCAG mandates that shape. See [W3C Focus Visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html). The 44px touch target is a comfort target; WCAG 2.2's minimum criterion uses 24px with specified exceptions. See [W3C Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).

## Screen-level application

- **Board:** Preserve column order, compact card content and full-card selection. Tighten the toolbar's rhythm and keyboard-help presentation; keep search, Filters and Views together. Keep the detail panel below the toolbar. Preserve priority edges, state-aware workspace actions and the existing action menu.
- **Details:** Give the issue title a quieter regular weight, align metadata/action controls, and reduce duplicated space around section headings. Retain the section order and useful wide-modal split. The docked panel and workspace Jira tab should use the same content language at their available width.
- **Settings:** Align field values, reduce stacked row spacing and use one control shape. Keep Jira-key grouping with destinations inside the same card. Preserve dirty/revert save behavior, per-mapping toggles and both settings entry points.
- **Dialogs:** Keep a clear title/context, choice or field body, and stable action footer. Use explicit selectable surfaces for destinations/statuses. Keep the wide transition chooser low and horizontal, with a readable stacked version on narrow screens. Keep Start work inputs/errors in their separate dialog.
- **Menus/popovers:** Keep them anchored without shifting the board. Align complete menu rows, retain the filter select row/action row separation, and preserve stable nested overlays.
- **Feedback:** Use one compact vocabulary for waiting, success and failure. A disabled action remains understandable; an error offers the existing recovery path. Preserve the centered “Nothing selected” panel state.

## Implementation sequence after direction approval

1. Establish shared tokens and control contracts, including visible focus, pointer feedback, disabled/busy states and tooltip behavior. Start with the controls used by the next-minor shared action foundations.
2. Apply the unslop passes across existing screens in order: spacing, color, icons, copy, typography, layout, details, visuals, motion. Reuse shared Button/IconAction, Field/Select, MenuItem, Feedback and issue-metadata patterns; avoid a separate framework or wholesale component rewrite.
3. Validate board selection/actions and overlay stability early, then details/workspace content, then both settings entry points and all three connection methods.
4. Apply the same rules to the upcoming batch-action, completion-review and worklog flows as they are implemented. Their not-yet-built screens cannot be visually audited now.
5. Finish with focused regression checks, native Paseo verification and replacement public screenshots. Keep versioning and publication outside DEV-58.

## Implementation delivered — 5 December 2026

- **Shared controls:** `client/design.ts` defines 32px dense, 36px standard and 44px touch control minimums, a 16px action icon and regular-weight type roles. `settings-ui.tsx` provides full-width menu rows, common actions, aligned settings rows, themed switches and compact feedback. Long values can grow beyond these minimums. Compact card buttons retain their 30px colored inner surface inside the 32px target; comfortable desktop controls use 36px.
- **Fields and selectors:** Desktop and narrow layouts now use the same plugin selector. Desktop controls align in a right-hand column, stacking when the container is narrow. General form controls use 4px corners. React Native Web's active switch thumb is explicitly themed; the native Switch API remains intact. The old preview-only selector styling was removed so captures exercise the real selector.
- **Keyboard and pointer:** A scoped theme-color focus indicator covers controls, menus, modal content and the focused card. The card title stays unoutlined and un-underlined; its containing card receives keyboard focus. Pointer press does not scale controls or add a card outline. Browser-specific focus logic stays in `client/web.ts`. Menus retain Escape and focus return.
- **Details and feedback:** Details and the workspace Jira tab share issue metadata and icon actions. UI headings use regular weights and tighter spacing; Jira-authored rich content keeps its formatting. Existing title/card density and the main board-heading bold exception remain. Loading columns honor the configured width. Dialog fades respect reduced motion.
- **Public media:** The 14 dark-theme assets used by README, the visual tour, getting-started documentation and the manifest gallery are refreshed from synthetic fixtures. Gallery pointer selection uses real browser pointer input; separate tests exercise keyboard focus. No private Jira content appears in these images.

## Verification evidence and limits

The interaction suite covers light and dark themes, 320/390px mobile widths, wider desktop layouts, long values, nested filters, tooltip boundaries, keyboard focus/Escape/return, pointer card selection, dirty/reverted saves, multi-destination mappings, Start work, optimistic moves/rollback, removed selection and shared pending state. REST API, Atlassian MCP and TWG use mocked requests; no Jira write or agent-start semantics changed.

Native read-only verification in the running Paseo installation covered the board, modal issue details, Filters and nested Priority choices, plus expanded mappings from **both** dashboard settings and Settings → Plugins. Expanded content stays inside its mapping card, dropdown controls align, unchanged Save actions remain disabled, and the final switch thumb uses the theme. The plugin was reloaded from this local directory and the previous Follow-up view restored. No connection/mapping settings were saved, no Jira writes were made, and no workspaces or agents were created.

The synthetic dark gallery's white-on-blue action contrast measures 4.53:1; muted metadata on the elevated surface measures 6.17:1. The light fixture's white-on-blue action contrast is 6.67:1. These measurements apply to the fixture colors, not every custom Paseo theme. Focus color is explicitly tested in both themes. Physical mobile interaction, OS screen-reader output and actual 200% browser zoom were not manually verified. Narrow responsive tests cover reflow, but are not a substitute for those checks. Native docked/workspace-tab behavior is covered by source/component tests and gallery evidence, not a fresh live workspace-tab visit.

Final command results are recorded in [TESTING.md](TESTING.md#dev-58-ui-consistency--2026-12-05). This work does not change the version, supported Paseo range, server transports or release state.

## Before/after evidence

Before images are pinned to the audited main revision. After images are the refreshed assets delivered with this change.

| Surface | Before | After | Visible change |
| --- | --- | --- | --- |
| Details | [Before](https://github.com/mbranicky/jira-dashboard/blob/8c20d5e/assets/details.png) | [After](../assets/details.png) | Regular heading, compact sections and shared metadata/actions |
| Expanded mapping | [Before](https://github.com/mbranicky/jira-dashboard/blob/8c20d5e/assets/mapping-labels.png) | [After](../assets/mapping-labels.png) | Aligned rectangular selectors and theme-colored switch |
| Appearance | [Before](https://github.com/mbranicky/jira-dashboard/blob/8c20d5e/assets/appearance.png) | [After](../assets/appearance.png) | Consistent selector geometry, type and descriptive copy |
| Project choice | [Before](https://github.com/mbranicky/jira-dashboard/blob/8c20d5e/assets/project-chooser.png) | [After](../assets/project-chooser.png) | Quieter title and consistent action footer |
| Saved boards | [Before](https://github.com/mbranicky/jira-dashboard/blob/8c20d5e/assets/boards.png) | [After](../assets/boards.png) | Persistent field labels and aligned controls |
| Mobile details | [Before](https://github.com/mbranicky/jira-dashboard/blob/8c20d5e/assets/mobile.png) | [After](../assets/mobile.png) | Shared heading/action style and tighter spacing with 44px targets |

## Remaining next-minor delivery gate

DEV-58 stays In Progress until the upcoming batch-action, completion-review and worklog screens have been implemented and reviewed against these same rules. Their future design cannot be verified in this change. The current implementation establishes the shared rules for existing screens. Release preparation is tracked separately.

## Method and review gate

Method adapted from **unslop** by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), [source](https://github.com/heydamir/unslop/tree/main/skills/unslop), CC BY 4.0. The installed skill requires: “Show the audit and the direction to the user and wait for their answer before editing”. The user approved this direction before implementation. The review gate is satisfied; the findings above retain the original audit evidence.

The plugin's established compact radii, information density, semantic colors and main-heading exception take precedence over generic sample values in the skill.
