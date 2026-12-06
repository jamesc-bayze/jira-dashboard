import { useState } from 'react';
import { Text, View } from 'react-native';
import type { OperationScope } from '../shared/operations';
import { dayMs, sameTimerAccount, timerParts, timestamp } from '../shared/work-timer';
import { Action, type SettingsTheme } from './settings-ui';
import { useWorkTimer } from './work-timer';
import { WorklogForm } from './worklog-form';
import { operationId, useOperations } from './operations';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconAction } from './icon-action';
import { radii } from './radii';
export function LocalTimer({
  issueKey,
  hostId,
  scope,
  theme,
  canSubmit,
  rows,
  onConfirmed,
  notify,
}: {
  issueKey: string;
  hostId: string;
  scope: OperationScope;
  theme: SettingsTheme;
  canSubmit: boolean;
  rows: { started: string; seconds: number; accountId?: string }[];
  onConfirmed: () => void;
  notify: (msg: string) => void;
}) {
  const { timer, records, durable } = useWorkTimer(),
    ops = useOperations();
  const [discard, askDiscard] = useState(false),
    [editing, setEditing] = useState(true);
  const current = records.find((t) => t.key === issueKey && sameTimerAccount(t, hostId, scope)),
    active = records.find((t) => t.phase === 'running' && t.id !== current?.id);
  const c = theme.colors,
    muted = { fontSize: 12, color: c.foregroundMuted },
    row = {
      flexDirection: 'row' as const,
      flexWrap: 'wrap' as const,
      alignItems: 'center' as const,
      gap: 6,
    };
  const fallback = !durable ? (
    <Text style={muted}>Session only · Timer data may be lost when Paseo closes.</Text>
  ) : null;
  const other = active ? (
    <Text style={muted}>
      {sameTimerAccount(active, hostId, scope)
        ? 'Timer running on ' + active.key
        : 'A timer is running on another connection'}
      . Pause it before starting another.
    </Text>
  ) : null;
  if (!current)
    return (
      <View>
        {fallback}
        {other}
        <Action
          dense
          theme={theme}
          icon="Timer"
          label="Start timer"
          disabled={!!active}
          onPress={() => {
            askDiscard(false);
            setEditing(true);
            timer.begin(hostId, issueKey, scope, operationId());
          }}
        />
      </View>
    );
  const { id, intervals, phase, parts } = current,
    part = parts[0],
    receipt = ops.feed.receipts.find((r) => part?.submitted && r.id === part.submitted);
  const total = Math.floor(intervals.reduce((sum, i) => sum + i.end - i.start, 0) / 1000);
  const elapsed = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  const overlaps = intervals.some(
    (i) =>
      rows.some((r) => {
        const start = Date.parse(r.started);
        return (
          r.accountId === scope.accountId && i.start < start + r.seconds * 1000 && start < i.end
        );
      }) ||
      records.some(
        (r) =>
          sameTimerAccount(r, hostId, scope) &&
          r.intervals.some((j) => i !== j && i.start < j.end && j.start < i.end),
      ),
  );
  function finish(submitted: string) {
    timer.change(id, (t) => {
      if (t.parts[0]?.submitted !== submitted) return t;
      return t.parts.length > 1 ? { ...t, parts: t.parts.slice(1) } : null;
    });
  }
  return (
    <View
      style={{
        gap: 6,
        padding: 10,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: radii.card,
        backgroundColor: c.surface1,
      }}
    >
      <View style={{ ...row, gap: 12 }}>
        <View style={{ ...row, gap: 10, flexGrow: 1 }}>
          <Icon name="Timer" size={20} color={phase === 'running' ? c.accent : c.foregroundMuted} />
          <View>
            <Text
              style={{
                color: c.foreground,
                fontSize: 20,
                lineHeight: 24,
                fontWeight: '600',
                fontVariant: ['tabular-nums'],
              }}
            >
              {elapsed}
            </Text>
            <Text style={muted}>
              {phase === 'stopped'
                ? 'Timer draft'
                : phase === 'paused'
                  ? 'Timer paused'
                  : 'Timer running'}
            </Text>
          </View>
        </View>
        <View style={{ ...row, gap: 4 }}>
          {phase !== 'stopped' && (
            <>
              <View style={{ borderRadius: radii.control, backgroundColor: c.surface2 }}>
                <IconAction
                  dense
                  theme={theme}
                  icon={phase === 'paused' ? 'Play' : 'Pause'}
                  label={phase === 'paused' ? 'Resume timer' : 'Pause timer'}
                  disabled={!!active}
                  onPress={() => timer.control(id, phase === 'paused' ? 'resume' : 'pause')}
                />
              </View>
              <Action
                dense
                primary
                theme={theme}
                label="Stop and review"
                onPress={() => {
                  timer.control(id, 'stop');
                  setEditing(true);
                }}
              />
            </>
          )}
          {!part?.submitted && !discard && (
            <IconAction
              dense
              theme={theme}
              icon="Trash2"
              label="Discard timer"
              onPress={() => askDiscard(true)}
            />
          )}
        </View>
      </View>
      {fallback}
      {other}
      {current.warning && (
        <Text accessibilityRole="alert" style={muted}>
          {current.warning}
        </Text>
      )}
      {Date.now() - current.updated > 30 * dayMs && (
        <Text style={muted}>This timer is over 30 days old. Review or discard it.</Text>
      )}
      {overlaps && (
        <Text style={muted}>
          Recorded time overlaps another visible interval. Check the duration before logging.
        </Text>
      )}
      {phase === 'stopped' && (
        <>
          <Text style={muted}>
            {issueKey} · {scope.site} · {scope.accountId}
          </Text>
          {intervals.map((i, n) => {
            const a = timestamp(i.start, i.offset),
              b = timestamp(i.end, i.offset);
            return (
              <Text key={n} style={muted}>
                {a.date} · {a.time} – {a.date === b.date ? '' : b.date + ' '}
                {b.time} UTC{a.zone}
              </Text>
            );
          })}
          {!canSubmit && (
            <Text style={muted}>
              The draft is local. Verify worklog access for this issue to submit it.
            </Text>
          )}
          {part?.submitted ? (
            <>
              <Text style={muted}>
                {receipt?.state === 'confirmed'
                  ? 'Jira confirmed this entry.'
                  : receipt?.state === 'failed' || receipt?.state === 'cancelled'
                    ? 'This entry was not logged.'
                    : 'Check Jira operations before continuing with this draft.'}
              </Text>
              {receipt?.state === 'confirmed' || receipt?.reviewedAt ? (
                <Action
                  theme={theme}
                  label="Clear reviewed entry"
                  onPress={() => finish(part.submitted!)}
                />
              ) : receipt?.state === 'failed' || receipt?.state === 'cancelled' ? (
                <Action
                  theme={theme}
                  label="Edit draft"
                  onPress={() =>
                    timer.change(id, (t) => ({
                      ...t,
                      parts: t.parts.map((p, n) =>
                        n ? p : { fields: p.fields, requestId: operationId() },
                      ),
                    }))
                  }
                />
              ) : !receipt ? (
                <Action
                  theme={theme}
                  label="Review delivery in Jira operations"
                  onPress={() =>
                    ops.record({
                      id: part.submitted!,
                      issueKey,
                      kind: 'worklog',
                      state: 'unknown',
                      createdAt: current.updated,
                      updatedAt: 0,
                      code: 'delivery',
                    })
                  }
                />
              ) : null}
            </>
          ) : (
            part && (
              <>
                {!current.split && timerParts(intervals, true).length > 1 && (
                  <Action
                    dense
                    theme={theme}
                    label="Split by recorded date"
                    onPress={() =>
                      timer.change(id, (t) => ({
                        ...t,
                        split: true,
                        parts: timerParts(t.intervals, true).map((p) => ({
                          requestId: operationId(),
                          fields: {
                            ...p.fields,
                            comment: part.fields.comment,
                            auto: part.fields.auto,
                          },
                        })),
                      }))
                    }
                  />
                )}
                {current.split && (
                  <Text style={muted}>
                    {parts.length} daily {parts.length === 1 ? 'entry' : 'entries'} left · Review
                    each separately.
                  </Text>
                )}
                {editing ? (
                  <WorklogForm
                    key={part.requestId ?? id}
                    requestId={part.requestId ?? id}
                    issueKey={issueKey}
                    scope={scope}
                    theme={theme}
                    fields={part.fields}
                    onChange={(fields) =>
                      timer.change(id, (t) =>
                        t.parts[0]?.submitted
                          ? t
                          : { ...t, parts: [{ ...t.parts[0], fields }, ...t.parts.slice(1)] },
                      )
                    }
                    onClose={() => setEditing(false)}
                    canSubmit={canSubmit}
                    notify={notify}
                    onSend={(request) => {
                      let marked = false;
                      timer.change(id, (t) => {
                        if (
                          !t.parts[0] ||
                          (t.parts[0].requestId ?? t.id) !== request ||
                          t.parts[0].submitted ||
                          JSON.stringify(t.parts[0].fields) !== JSON.stringify(part.fields)
                        )
                          return t;
                        marked = true;
                        return {
                          ...t,
                          parts: [{ ...t.parts[0], submitted: request }, ...t.parts.slice(1)],
                        };
                      });
                      return marked;
                    }}
                    onReceipt={(r) => {
                      if (r.state === 'confirmed') finish(r.id);
                    }}
                    onConfirmed={onConfirmed}
                  />
                ) : (
                  <Action theme={theme} label="Edit timer draft" onPress={() => setEditing(true)} />
                )}
              </>
            )
          )}
        </>
      )}
      {!part?.submitted && discard && (
        <View style={row}>
          <Text style={muted}>Discard the recorded intervals and draft?</Text>
          <Action dense theme={theme} label="Keep timer" onPress={() => askDiscard(false)} />
          <Action
            dense
            danger
            theme={theme}
            label="Confirm discard"
            onPress={() => {
              timer.change(id, (t) => (t.parts.some((p) => p.submitted) ? t : null));
              askDiscard(false);
            }}
          />
        </View>
      )}
    </View>
  );
}
