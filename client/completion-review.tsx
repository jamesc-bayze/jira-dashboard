import { useEffect, useRef, useState } from 'react';
import { focusManager, onlineManager } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { Text, View } from 'react-native';
import type { CompletionContext, Observation } from '../shared/completion-review';
import { observeCompletions } from '../shared/completion-review';
import type { Issue, Mapping } from '../shared/contracts';
import { activityKey, type WorkspaceActivity } from '../shared/workspace-activity';
import { previewTransitions, applyTransition } from '../shared/moves';
import { Action, type SettingsTheme } from './settings-ui';
import {
  BatchTransitionInputs,
  describeMove,
  selectedTransition,
  type MoveReview,
} from './batch-transition';
import { operationMessage } from '../shared/operations';
import { useOperations } from './operations';

// Keep only previously witnessed completions across workspace navigation. Never carry a
// working baseline across an unmount: the next fresh poll may have missed an entire run.
const witnessed = new Map<string, ReturnType<typeof observeCompletions>>();
export function useCompletions(
  issues: Issue[],
  mappings: Mapping[],
  scope: string,
  activity: Record<string, WorkspaceActivity> | undefined,
  observedAt: number,
  stale: boolean,
) {
  const samples: Observation[] = [];
  const ids = new Map<string, string>();
  const counts = new Map<string, number>();
  for (const { linkedWorkspace: link } of issues)
    if (link) counts.set(link.workspaceId, (counts.get(link.workspaceId) ?? 0) + 1);
  for (const issue of issues) {
    const link = issue.linkedWorkspace;
    if (
      !link?.agentId ||
      !link.projectId ||
      counts.get(link.workspaceId) !== 1 ||
      !mappings.some(
        (m) =>
          m.reviewOnCompletion &&
          m.paseoProjectId === link.projectId &&
          m.jiraProjectKey === issue.projectKey,
      )
    )
      continue;
    const value = activity?.[activityKey(link)];
    if (!value || value.agentId !== link.agentId) continue;
    const id = JSON.stringify([
      scope,
      issue.key,
      issue.statusId,
      link.workspaceId,
      link.agentId,
      link.projectId,
    ]);
    samples.push({
      id,
      state: value.state,
      turnId: value.turnId,
      stamp: value.activityAt ?? value.updatedAt,
    });
    ids.set(issue.key, id);
  }
  const snapshot = JSON.stringify(samples);
  const [entries, setEntries] = useState<ReturnType<typeof observeCompletions>>(() => new Map());
  const current = useRef<ReturnType<typeof observeCompletions>>(new Map());
  const last = useRef(Date.now());
  useEffect(() => {
    function reset() {
      last.current = Date.now();
      current.current = new Map();
      setEntries(new Map());
    }
    const offFocus = focusManager.subscribe((focused) => {
      if (!focused) reset();
    });
    const offOnline = onlineManager.subscribe((online) => {
      if (!online) reset();
    });
    return () => {
      offFocus();
      offOnline();
    };
  }, []);
  useEffect(() => {
    if (
      stale ||
      !onlineManager.isOnline() ||
      !focusManager.isFocused() ||
      !observedAt ||
      observedAt < last.current
    ) {
      current.current = new Map();
      setEntries(new Map());
      return;
    }
    const gap = observedAt - last.current;
    last.current = observedAt;
    const baseline = new Map(witnessed.get(scope));
    if (gap <= 35000) for (const [id, entry] of current.current) baseline.set(id, entry);
    const next = observeCompletions(baseline, JSON.parse(snapshot));
    current.current = next;
    const completed = new Map([...next].filter(([, entry]) => entry.finishedAt));
    if (completed.size) witnessed.set(scope, completed);
    else witnessed.delete(scope);
    setEntries(next);
  }, [scope, snapshot, observedAt, stale]);
  return (key: string) => entries.get(ids.get(key) ?? '');
}

export function CompletionReview({
  issue,
  event,
  revision,
  sprintId,
  theme,
  readOnly,
  onDismiss,
}: {
  issue: Issue;
  event: CompletionContext;
  revision: string;
  sprintId: number;
  theme: SettingsTheme;
  readOnly: boolean;
  onDismiss: () => void;
}) {
  const preview = useRpc(previewTransitions),
    apply = useRpc(applyTransition),
    ops = useOperations();
  const [move, setMove] = useState<MoveReview>(),
    [id, setId] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const locked = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const context = { key: issue.key, sprintId, connectionRevision: revision, completion: event };
  async function review() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage('');
    try {
      const fresh = await preview(context);
      if (fresh.sourceStatusId !== issue.statusId)
        throw Error('The issue status changed. Refresh the board.');
      if (!fresh.options.length || !fresh.completionOperationId)
        throw Error('No Jira transition is available for this issue.');
      const existing = ops.feed.receipts.find((r) => r.id === fresh.completionOperationId);
      if (existing) {
        setSubmitted(true);
        setMessage(operationMessage(existing));
        return;
      }
      setId(fresh.completionOperationId);
      setMove({ ...fresh, sourceName: issue.status, selected: '', values: {} });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load Jira transitions.');
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function confirm() {
    const target = move && selectedTransition(move);
    if (!target || !move || locked.current || submitted) return;
    locked.current = true;
    setBusy(true);
    setSubmitted(true);
    try {
      const result = await apply({
        ...context,
        operationId: id,
        sourceStatusId: move.sourceStatusId,
        transitionId: target.id,
        statusId: target.statusId,
        review: target.review,
        fields: move.values,
      });
      ops.record(result.operation);
      if (result.operation.state === 'confirmed') onDismiss();
      else setMessage(result.errorMessage ?? 'Check Jira operations for the outcome.');
    } catch (error) {
      ops.record({
        id,
        issueKey: issue.key,
        kind: 'move',
        state: 'unknown',
        code: 'delivery',
        sourceStatusId: move.sourceStatusId,
        targetStatusId: target.statusId,
        createdAt: Date.now(),
        updatedAt: 0,
      });
      setMessage(
        (error instanceof Error ? error.message + '. ' : '') +
          'Check Jira operations before taking further action.',
      );
    } finally {
      ops.refresh();
      setMove(undefined);
      setBusy(false);
      locked.current = false;
    }
  }
  return (
    <View style={{ gap: 6 }}>
      {readOnly ? (
        <Text style={{ color: theme.colors.foregroundMuted }}>
          Status review requires Jira writes for this connection.
        </Text>
      ) : move ? (
        <>
          <Text style={{ color: theme.colors.foreground }}>Move from {move.sourceName}</Text>
          <BatchTransitionInputs
            alwaysChoose
            issueKey={issue.key}
            move={move}
            theme={theme}
            disabled={busy}
            onChange={setMove}
          />
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {describeMove(move).detail}
          </Text>
          <Action
            theme={theme}
            label="Confirm Jira transition"
            primary
            disabled={busy || describeMove(move).state !== 'Ready'}
            onPress={() => void confirm()}
          />
        </>
      ) : submitted ? null : (
        <Action theme={theme} label="Review status" disabled={busy} onPress={() => void review()} />
      )}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={{ color: theme.colors.foregroundMuted }}>
          {message}
        </Text>
      ) : null}
      <Action theme={theme} label="Dismiss" disabled={busy} onPress={onDismiss} />
    </View>
  );
}
