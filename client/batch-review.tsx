import { useEffect, useId, useRef, useState } from 'react';
import { Platform, Pressable, Text, TextInput, View } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Board, Issue } from '../shared/contracts';
import { previewTransitions, queueBatchMoves } from '../shared/moves';
import {
  normalizeValue,
  readEditFields,
  queueBatchFields,
  type FieldChange,
} from '../shared/field-edits';
import { Action, type SettingsTheme } from './settings-ui';
import { ResponsiveSelect } from './responsive-select';
import { fieldStyle } from './design';
import { radii } from './radii';

import { operationId, useOperations } from './operations';
import { operationLabel, operationMessage, unresolvedOperation } from '../shared/operations';
import { DueDateInput } from './due-date-input';

import {
  BatchTransitionInputs,
  describeMove,
  selectedTransition,
  type MoveReview,
} from './batch-transition';

export const batchLimit = 20;
export function SelectableIssue({
  issue,
  checked,
  disabled,
  toggle,
  theme,
}: {
  issue: Issue;
  checked: boolean;
  disabled: boolean;
  toggle: (extend: boolean) => void;
  theme: SettingsTheme;
}) {
  const c = theme.colors;
  return (
    <Pressable
      testID="batch-issue-checkbox"
      accessibilityRole="checkbox"
      aria-checked={checked}
      accessibilityLabel={issue.key + ' ' + issue.summary}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={(event) => {
        const input = event.nativeEvent ?? event;
        toggle('shiftKey' in input && input.shiftKey === true);
      }}
      style={{
        ...(Platform.OS === 'web' ? { userSelect: 'none' } : {}),
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 12,
        minHeight: 44,
        borderRadius: radii.control,
        borderWidth: 1,
        borderColor: checked ? c.accent : c.border,
        backgroundColor: c.surface0,
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <Icon
        name={checked ? 'SquareCheck' : 'Square'}
        size={18}
        color={checked ? c.accent : c.foregroundMuted}
      />
      <View style={{ flex: 1, gap: 3 }}>
        <Text selectable={false} style={{ color: c.foregroundMuted, fontSize: 11 }}>
          {issue.key}
        </Text>
        <Text selectable={false} style={{ color: c.foreground, fontSize: 13 }}>
          {issue.summary}
        </Text>
      </View>
    </Pressable>
  );
}

type Row = {
  key: string;
  state: 'Ready' | 'Needs input' | 'Unavailable';
  detail: string;
  move?: MoveReview;
  change?: FieldChange;
};
type Props = {
  theme: SettingsTheme;
  keys: string[];
  visible: Issue[];
  board: Board;
  revision: string;
  refreshing: boolean;
};
export function BatchReview({ theme, keys, visible, board, revision, refreshing }: Props) {
  const c = theme.colors;
  const fields = useRpc(readEditFields),
    moves = useRpc(previewTransitions);
  const [action, setAction] = useState('label'),
    [label, setLabel] = useState(''),
    [column, setColumn] = useState('');
  const submit = useRpc(queueBatchFields),
    submitMoves = useRpc(queueBatchMoves),
    operations = useOperations();
  const [edit, setEdit] = useState('add'),
    [date, setDate] = useState('');
  const [outcomes, setOutcomes] = useState<Record<string, { id?: string; error?: string }>>({});
  const [priority, setPriority] = useState('');
  const [priorityNames, setPriorityNames] = useState<string[]>([]);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const tabId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const [rows, setRows] = useState<Row[]>(),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const lock = useRef(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const included = (key: string) => action !== 'move' || !excluded.includes(key);
  const ready = rows?.filter((row) => row.state === 'Ready' && included(row.key)).length ?? 0;
  function invalidate() {
    setExcluded([]);
    setOutcomes({});
    setRows(undefined);
    setMessage('');
    setConfirmed(false);
  }
  async function chooseEdit(value: string) {
    setEdit(value);
    invalidate();
    if (value !== 'priority') return;
    setBusy(true);
    setPriority('');
    setPriorityNames([]);
    try {
      const names = new Set<string>();
      const selected = keys.filter((key) => visible.some((issue) => issue.key === key));
      for (let i = 0; i < selected.length && active.current; i += 2) {
        const results = await Promise.allSettled(
          selected.slice(i, i + 2).map((key) => fields({ key, revision })),
        );
        for (const result of results)
          if (result.status === 'fulfilled') {
            const choices =
              result.value.fields.find((field) => field.id === 'priority')?.choices ?? [];
            for (const choice of choices) names.add(choice.label);
          }
      }
      setPriorityNames([...names].sort());
      if (!names.size) setMessage('No editable priorities found for the visible selection.');
    } finally {
      setBusy(false);
    }
  }
  async function inspect(key: string): Promise<Row> {
    const issue = visible.find((i) => i.key === key);
    if (!issue)
      return {
        key,
        state: 'Unavailable',
        detail: board.issues.some((i) => i.key === key)
          ? 'Hidden by current filters.'
          : 'No longer on this board.',
      };
    try {
      if (action === 'label') {
        if (
          operations.feed.receipts.some(
            (r) => r.issueKey === key && r.kind === 'fields' && unresolvedOperation(r),
          )
        )
          return {
            key,
            state: 'Unavailable',
            detail: 'Resolve the unfinished field edit in Jira operations.',
          };
        const id = edit === 'date' ? 'duedate' : edit === 'priority' ? 'priority' : 'labels';
        const result = await fields({ key, revision }),
          field = result.fields.find((f) => f.id === id);
        if (!field)
          return {
            key,
            state: 'Unavailable',
            detail:
              (id === 'labels' ? 'Labels are' : id === 'priority' ? 'Priority is' : 'Due date is') +
              ' not editable for this issue.',
          };
        if (id === 'priority') {
          const matches = field.choices.filter((choice) => choice.label === priority);
          if (matches.length !== 1)
            return {
              key,
              state: 'Unavailable',
              detail: 'Priority is unavailable or ambiguous for this issue.',
            };
          if (matches[0].value === field.value)
            return { key, state: 'Unavailable', detail: 'Already at the requested priority.' };
          return {
            key,
            state: 'Ready',
            detail: (field.display || 'No priority') + ' → ' + priority,
            change: { id, review: field.review, value: matches[0].value },
          };
        }
        const before = normalizeValue(id, field.value);
        const after =
          edit === 'date'
            ? date
            : edit === 'remove'
              ? before
                  .split(' ')
                  .filter((item) => item !== label.trim())
                  .join(' ')
              : normalizeValue(id, before + ' ' + label.trim());
        if (before === after)
          return { key, state: 'Unavailable', detail: 'Already at the requested value.' };
        if (!after && field.required)
          return { key, state: 'Unavailable', detail: 'This field is required.' };
        return {
          key,
          state: 'Ready',
          detail:
            (before || (id === 'labels' ? 'No labels' : 'No due date')) +
            ' → ' +
            (after || 'No labels'),
          change: { id, review: field.review, value: after },
        };
      }
      if (
        operations.feed.receipts.some(
          (r) => r.issueKey === key && r.kind === 'move' && unresolvedOperation(r),
        )
      )
        return {
          key,
          state: 'Unavailable',
          detail: 'Resolve the unfinished move in Jira operations.',
        };
      const result = await moves({
        key,
        connectionRevision: revision,
        sprintId: board.selectedSprintId!,
      });
      if (result.sourceStatusId !== issue.statusId)
        return { key, state: 'Unavailable', detail: 'Status changed in Jira. Refresh the board.' };
      const options = result.options.filter((option) => option.column === column);
      if (!options.length)
        return {
          key,
          state: 'Unavailable',
          detail: 'No available transition from ' + issue.status + ' to ' + column + '.',
        };
      const previous = rows?.find((row) => row.key === key)?.move;
      const retained = options.find((option) => option.review === previous?.selected);
      const move: MoveReview = {
        sourceStatusId: issue.statusId,
        sourceName: issue.status,
        options,
        selected: retained?.review ?? (options.length === 1 ? options[0].review : ''),
        values: retained && previous ? previous.values : {},
      };
      return { key, ...describeMove(move), move };
    } catch (error) {
      return {
        key,
        state: 'Unavailable',
        detail: error instanceof Error ? error.message : 'Could not read this issue from Jira.',
      };
    }
  }
  async function review(confirm: boolean) {
    if (lock.current || !board.selectedSprintId) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    setConfirmed(false);
    try {
      setOutcomes({});
      const next: Row[] = [];
      for (let i = 0; i < keys.length; i += 2)
        next.push(...(await Promise.all(keys.slice(i, i + 2).map(inspect))));
      if (!active.current) return;
      const unchanged = JSON.stringify(next) === JSON.stringify(rows);
      setConfirmed(confirm && unchanged);
      if (confirm && unchanged && ready) {
        const batchId = operationId(),
          sprintId = board.selectedSprintId;
        const results =
          action === 'move'
            ? await submitMoves({
                connectionRevision: revision,
                sprintId,
                batchId,
                rows: next.flatMap(({ key, move, state }) => {
                  const option = move && selectedTransition(move);
                  return included(key) && state === 'Ready' && move && option
                    ? [
                        {
                          key,
                          operationId: operationId(),
                          sourceStatusId: move.sourceStatusId,
                          transitionId: option.id,
                          statusId: option.statusId,
                          review: option.review,
                          fields: move.values,
                        },
                      ]
                    : [];
                }),
              })
            : await submit({
                revision,
                batchId,
                boardId: board.boardId,
                sprintId,
                rows: next.flatMap((row) =>
                  row.change
                    ? [{ key: row.key, change: row.change, operationId: operationId() }]
                    : [],
                ),
              });
        for (const result of results) if (result.operation) operations.record(result.operation);
        setOutcomes(
          Object.fromEntries(
            results.map((result) => [
              result.key,
              { id: result.operation?.id, error: result.error },
            ]),
          ),
        );
        operations.refresh();
        setMessage('Track each issue in Jira operations.');
      } else if (confirm)
        setMessage('The preview changed. Review the updated issues before confirming.');
      setRows(next);
    } catch (error) {
      operations.refresh();
      setConfirmed(true);
      setMessage(
        'Check Jira operations before previewing again. ' +
          (error instanceof Error ? error.message : 'The host did not acknowledge the request.'),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function rowFeedback(row: Row) {
    const outcome = outcomes[row.key];
    if (outcome?.error)
      return { label: 'Unavailable', detail: outcome.error, color: c.statusDanger };
    const receipt = operations.feed.receipts.find((r) => r.id === outcome?.id);
    if (receipt)
      return {
        label: operationLabel(receipt),
        detail:
          receipt.code || receipt.state === 'unknown' ? operationMessage(receipt) : row.detail,
        color:
          receipt.state === 'failed'
            ? c.statusDanger
            : receipt.state === 'unknown'
              ? c.statusWarning
              : receipt.state === 'confirmed'
                ? c.statusSuccess
                : c.foregroundMuted,
      };
    const label = included(row.key) ? row.state : 'Excluded';
    return {
      label,
      detail: row.detail,
      color: label === 'Ready' ? c.statusSuccess : c.foregroundMuted,
    };
  }
  const needsInput =
    rows?.filter((row) => included(row.key) && row.state === 'Needs input').length ?? 0;
  const excludedCount = (rows?.length ?? 0) - ready - needsInput;
  const validDate =
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    new Date(date + 'T00:00:00Z').toJSON()?.slice(0, 10) === date;
  const validEdit =
    edit === 'priority'
      ? !!priority
      : edit === 'date'
        ? validDate
        : /^\S+$/.test(label.trim()) && label.trim().length <= 255;
  return (
    <View style={{ gap: 8 }}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Bulk operation"
        style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border }}
        {...(Platform.OS === 'web'
          ? {
              onKeyDown: (
                event: React.KeyboardEvent<{
                  querySelectorAll(selector: string): ArrayLike<{ focus(): void; click(): void }>;
                }>,
              ) => {
                if (busy || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const tabs = event.currentTarget.querySelectorAll('[role="tab"]');
                const index =
                  event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? tabs.length - 1
                      : action === 'label'
                        ? 1
                        : 0;
                tabs[index]?.focus();
                tabs[index]?.click();
              },
            }
          : {})}
      >
        {[
          { value: 'label', label: 'Edit fields' },
          { value: 'move', label: 'Move to column' },
        ].map((option) => (
          <Pressable
            key={option.value}
            nativeID={tabId + option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            aria-controls={tabId + 'panel'}
            tabIndex={action === option.value ? 0 : -1}
            aria-selected={action === option.value}
            accessibilityState={{ selected: action === option.value, disabled: busy }}
            disabled={busy}
            onPress={() => {
              if (action !== option.value) {
                setAction(option.value);
                invalidate();
              }
            }}
            style={{
              paddingHorizontal: 10,
              minHeight: 40,
              justifyContent: 'center',
              borderBottomWidth: 2,
              borderBottomColor: action === option.value ? c.accent : 'transparent',
            }}
          >
            <Text
              style={{
                color: action === option.value ? c.foreground : c.foregroundMuted,
                fontSize: 13,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <View
        nativeID={tabId + 'panel'}
        role="tabpanel"
        aria-labelledby={tabId + action}
        style={{ gap: 8 }}
      >
        {action === 'label' ? (
          <>
            <ResponsiveSelect
              compact
              theme={theme}
              label="Field change"
              value={edit}
              selectedLabel={
                {
                  add: 'Add label',
                  remove: 'Remove label',
                  date: 'Set due date',
                  priority: 'Change priority',
                }[edit] ?? ''
              }
              options={[
                { value: 'add', label: 'Add label' },
                { value: 'remove', label: 'Remove label' },
                { value: 'date', label: 'Set due date' },
                { value: 'priority', label: 'Change priority' },
              ]}
              disabled={busy}
              onValueChange={(value) => void chooseEdit(value)}
            />
            {edit === 'priority' ? (
              <ResponsiveSelect
                compact
                theme={theme}
                label="Priority"
                value={priority}
                selectedLabel={priority || 'Choose priority'}
                disabled={busy || !priorityNames.length}
                options={priorityNames.map((name) => ({ label: name, value: name }))}
                onValueChange={(value) => {
                  setPriority(value);
                  invalidate();
                }}
              />
            ) : edit === 'date' ? (
              <DueDateInput
                theme={theme}
                value={date}
                disabled={busy}
                onChange={(value) => {
                  setDate(value);
                  invalidate();
                }}
              />
            ) : (
              <TextInput
                accessibilityLabel={edit === 'add' ? 'Label to add' : 'Label to remove'}
                placeholder={edit === 'add' ? 'Label to add' : 'Label to remove'}
                placeholderTextColor={c.foregroundMuted}
                editable={!busy}
                value={label}
                onChangeText={(value) => {
                  setLabel(value);
                  invalidate();
                }}
                style={fieldStyle(theme)}
              />
            )}
          </>
        ) : (
          <ResponsiveSelect
            compact
            theme={theme}
            label="Destination column"
            value={column}
            selectedLabel={column || 'Choose a column'}
            disabled={busy}
            options={board.columns.map((col) => ({ label: col.name, value: col.name }))}
            onValueChange={(value) => {
              setColumn(value);
              invalidate();
            }}
          />
        )}
        {action === 'move' && !rows ? (
          <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
            Moves update Jira only, including columns configured to start work.
          </Text>
        ) : null}
        {rows && !confirmed ? (
          <Text
            accessibilityLiveRegion="polite"
            style={{ paddingTop: 8, fontSize: 12, color: c.foregroundMuted }}
          >
            {ready} ready
            {needsInput
              ? ' · ' + needsInput + (needsInput === 1 ? ' needs input' : ' need input')
              : ''}
            {excludedCount || action !== 'move' ? ' · ' + excludedCount + ' excluded' : ''}
          </Text>
        ) : null}
        {rows?.map((row) => {
          const feedback = rowFeedback(row);
          const summary =
            action === 'move' && board.issues.find((issue) => issue.key === row.key)?.summary;
          return (
            <View
              key={row.key}
              style={{ paddingVertical: 8, gap: 4, borderTopWidth: 1, borderColor: c.border }}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  {row.move && row.state === 'Ready' && !confirmed ? (
                    <Pressable
                      accessibilityRole="checkbox"
                      aria-checked={included(row.key)}
                      accessibilityLabel={'Include ' + row.key}
                      disabled={busy}
                      onPress={() =>
                        setExcluded((current) =>
                          current.includes(row.key)
                            ? current.filter((key) => key !== row.key)
                            : [...current, row.key],
                        )
                      }
                      style={{ flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 32 }}
                    >
                      <Icon
                        name={included(row.key) ? 'SquareCheck' : 'Square'}
                        size={16}
                        color={included(row.key) ? c.accent : c.foregroundMuted}
                      />
                      <Text style={{ fontSize: 13, color: c.foreground }}>{row.key}</Text>
                    </Pressable>
                  ) : (
                    <Text style={{ fontSize: 13, color: c.foreground }}>{row.key}</Text>
                  )}
                </View>
                <Text style={{ fontSize: 12, color: feedback.color }}>{feedback.label}</Text>
              </View>
              {summary ? (
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 13, lineHeight: 18, color: c.foreground }}
                >
                  {summary}
                </Text>
              ) : null}
              <Text style={{ fontSize: 12, lineHeight: 17, color: c.foregroundMuted }}>
                {feedback.detail}
              </Text>
              {row.move &&
              !confirmed &&
              (row.move.options.length > 1 ||
                selectedTransition(row.move)?.fields.some((f) => f.kind !== 'unsupported')) ? (
                <BatchTransitionInputs
                  issueKey={row.key}
                  move={row.move}
                  theme={theme}
                  disabled={busy}
                  onChange={(move) => {
                    setMessage('');
                    setRows((current) =>
                      current?.map((item) =>
                        item.key === row.key
                          ? { key: item.key, ...describeMove(move), move }
                          : item,
                      ),
                    );
                  }}
                />
              ) : null}
            </View>
          );
        })}
        {message ? (
          <Text accessibilityLiveRegion="polite" style={{ color: c.foreground }}>
            {message}
          </Text>
        ) : null}
        <View
          style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}
        >
          {action !== 'move' || !rows || confirmed ? (
            <Action
              theme={theme}
              label={
                busy
                  ? 'Checking issues…'
                  : action === 'move' && confirmed
                    ? 'Review again'
                    : 'Preview changes'
              }
              disabled={
                busy || refreshing || !keys.length || (action === 'label' ? !validEdit : !column)
              }
              primary={!rows}
              onPress={() => void review(false)}
            />
          ) : null}
          {rows && (action !== 'move' || !confirmed) ? (
            <Action
              theme={theme}
              primary
              label={
                action === 'label'
                  ? 'Apply to ' + ready + (ready === 1 ? ' issue' : ' issues')
                  : 'Move ' + ready + (ready === 1 ? ' issue' : ' issues')
              }
              disabled={!ready || busy || refreshing || confirmed}
              onPress={() => void review(true)}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}
