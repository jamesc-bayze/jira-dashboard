import { useState, useRef } from 'react';
import { Text, TextInput, View, Switch } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { logTime, worklogEntry, type WorklogEntry } from '../shared/worklogs';
import {
  operationMessage,
  unresolvedOperation,
  type OperationReceipt,
  type OperationScope,
} from '../shared/operations';
import type { WorklogFields } from '../shared/work-timer';
import { Action, type SettingsTheme } from './settings-ui';
import { DueDateInput } from './due-date-input';
import { fieldStyle } from './design';
import { operationId, useOperations } from './operations';
export function WorklogForm({
  issueKey,
  scope,
  theme,
  fields,
  onChange,
  onClose,
  onConfirmed,
  onSend,
  requestId,
  onReceipt,
  canSubmit,
  notify,
}: {
  issueKey: string;
  scope: OperationScope;
  theme: SettingsTheme;
  fields: WorklogFields;
  onChange: (f: WorklogFields) => void;
  onClose: () => void;
  onConfirmed: () => void;
  requestId?: string;
  onSend?: (id: string) => boolean;
  onReceipt?: (r: OperationReceipt) => void;
  canSubmit: boolean;
  notify: (msg: string) => void;
}) {
  const { minutes, date, time, zone, comment, auto } = fields,
    c = theme.colors,
    add = useRpc(logTime),
    ops = useOperations();
  const set =
    <K extends keyof WorklogFields>(key: K) =>
    (v: WorklogFields[K]) =>
      onChange({ ...fields, [key]: v });
  const duration = set('minutes'),
    setDate = set('date'),
    setTime = set('time'),
    setZone = set('zone'),
    note = set('comment'),
    adjust = set('auto');
  const blocked = ops.feed.receipts.some(
    (r) => r.kind === 'worklog' && r.issueKey === issueKey && unresolvedOperation(r),
  );
  const [busy, saving] = useState(false),
    [review, setReview] = useState<{ scope: OperationScope; entry: WorklogEntry; id: string }>();
  const lock = useRef(false);
  const draft = worklogEntry.safeParse({
    minutes: Number(minutes),
    started: date + 'T' + time + ':00.000' + zone,
    comment,
    estimate: auto ? 'auto' : 'leave',
  });
  async function submit() {
    if (!review || busy || lock.current || blocked || !canSubmit) return;
    if (!draft.success || JSON.stringify(draft.data) !== JSON.stringify(review.entry)) {
      setReview(undefined);
      notify('The draft changed. Review the updated entry.');
      return;
    }
    lock.current = true;
    if (onSend && !onSend(review.id)) {
      lock.current = false;
      notify('The timer draft changed. Reopen its review.');
      return;
    }
    saving(true);
    const intent = {
      id: review.id,
      kind: 'worklog' as const,
      issueKey,
      state: 'queued' as const,
      createdAt: Date.now(),
      updatedAt: 0,
    };
    ops.record(intent);
    try {
      const receipt = await add({ key: issueKey, ...review });
      ops.record(receipt);
      notify(receipt.state === 'confirmed' ? 'Time logged in Jira.' : operationMessage(receipt));
      onReceipt?.(receipt);
      if (receipt.state === 'confirmed') {
        onConfirmed();
      }
    } catch {
      ops.record({ ...intent, state: 'unknown', code: 'delivery' });
      notify('Check Jira operations before logging time again.');
    } finally {
      setReview(undefined);
      ops.refresh();
      lock.current = false;
      saving(false);
    }
  }
  const muted = { color: c.foregroundMuted, fontSize: 12 },
    text = { color: c.foreground, fontSize: 13 };
  function input(label: string, value: string, set: (v: string) => void, hint: string) {
    return (
      <View style={{ gap: 3 }}>
        <Text style={muted}>{label}</Text>
        <TextInput
          accessibilityLabel={label}
          style={fieldStyle(theme)}
          value={value}
          onChangeText={set}
          placeholder={hint}
          placeholderTextColor={c.foregroundMuted}
        />
      </View>
    );
  }
  return (
    <>
      {!review && (
        <>
          <DueDateInput
            label="Start date"
            theme={theme}
            value={date}
            onChange={setDate}
            disabled={false}
          />
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {input('Start time', time, setTime, '09:30')}
            {input('UTC offset', zone, setZone, '+01:00')}
          </View>
          {input('Duration in minutes', minutes, duration, '30')}
          {input('Comment (optional)', comment, note, 'Work performed')}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Switch
              accessibilityLabel="Adjust remaining estimate"
              value={auto}
              onValueChange={adjust}
            />
            <Text style={text}>Adjust remaining estimate</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Action theme={theme} label="Cancel" onPress={onClose} />
            <Action
              theme={theme}
              primary
              label="Review worklog"
              disabled={!draft.success}
              onPress={() => {
                if (draft.success)
                  setReview({ scope, entry: draft.data, id: requestId ?? operationId() });
              }}
            />
          </View>
        </>
      )}
      {review && (
        <View style={{ gap: 5, padding: 10, backgroundColor: c.surface1 }}>
          <Text style={text}>
            {issueKey} · {review.entry.minutes} min
          </Text>
          <Text style={text}>{review.entry.started.replace('T', ' ').replace(':00.000', '')}</Text>
          <Text style={muted}>
            {review.scope.site} · {review.scope.accountId}
          </Text>
          <Text style={muted}>
            Default issue visibility ·{' '}
            {review.entry.estimate === 'auto'
              ? 'Automatically adjust remaining estimate'
              : 'Keep remaining estimate'}
          </Text>
          {!!review.entry.comment && <Text style={text}>{review.entry.comment}</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Action
              theme={theme}
              label="Back"
              disabled={busy}
              onPress={() => setReview(undefined)}
            />
            <Action
              theme={theme}
              primary
              label="Log time in Jira"
              busy={busy}
              disabled={blocked || !canSubmit}
              onPress={() => void submit()}
            />
          </View>
        </View>
      )}
    </>
  );
}
