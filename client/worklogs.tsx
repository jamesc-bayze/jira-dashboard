import { useState, useRef } from 'react';
import { Text, TextInput, View, Switch } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { useInfiniteQuery } from '@tanstack/react-query';
import { SectionHeading } from './section-heading';
import { Action, type SettingsTheme } from './settings-ui';
import { DueDateInput } from './due-date-input';
import { fieldStyle } from './design';
import { operationId, useOperations } from './operations';
import { operationMessage, unresolvedOperation, type OperationScope } from '../shared/operations';
import { listWorklogs, logTime, worklogEntry, type WorklogEntry } from '../shared/worklogs';

export function IssueWorklogs({
  issueKey,
  revision,
  hostId,
  readOnly,
  theme,
}: {
  issueKey: string;
  revision: string;
  hostId: string;
  readOnly?: boolean;
  theme: SettingsTheme;
}) {
  const c = theme.colors,
    list = useRpc(listWorklogs),
    add = useRpc(logTime),
    ops = useOperations();
  const [open, setOpen] = useState(false),
    [editing, edit] = useState(false),
    [minutes, duration] = useState(''),
    [date, setDate] = useState(''),
    [time, setTime] = useState(''),
    [zone, setZone] = useState(''),
    [comment, note] = useState(''),
    [auto, adjust] = useState(false),
    [message, notify] = useState(''),
    [busy, saving] = useState(false);
  const [review, setReview] = useState<{
    scope: OperationScope;
    entry: WorklogEntry;
    id: string;
  }>();
  const lock = useRef(false);
  const history = useInfiniteQuery({
    queryKey: ['jira-worklogs', hostId, revision, issueKey],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => list({ key: issueKey, revision, cursor: pageParam }),
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: open,
    retry: false,
  });
  const first = history.data?.pages[0],
    blocked = ops.feed.receipts.some(
      (r) => r.kind === 'worklog' && r.issueKey === issueKey && unresolvedOperation(r),
    );
  function start() {
    const now = new Date(),
      offset = -now.getTimezoneOffset(),
      pad = (n: number) => String(n).padStart(2, '0');
    setDate([now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-'));
    setTime(pad(now.getHours()) + ':' + pad(now.getMinutes()));
    setZone(
      (offset < 0 ? '-' : '+') +
        pad(Math.floor(Math.abs(offset) / 60)) +
        ':' +
        pad(Math.abs(offset) % 60),
    );
    edit(true);
    notify('');
  }
  const draft = worklogEntry.safeParse({
    minutes: Number(minutes),
    started: date + 'T' + time + ':00.000' + zone,
    comment,
    estimate: auto ? 'auto' : 'leave',
  });
  async function submit() {
    if (!review || busy || lock.current || blocked) return;
    lock.current = true;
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
      if (receipt.state === 'confirmed') {
        edit(false);
        duration('');
        note('');
        adjust(false);
        void history.refetch();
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
    <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 8 }}>
      <SectionHeading
        title="Worklogs"
        expanded={open}
        onPress={() => setOpen(!open)}
        theme={theme}
        icon="Clock"
      />
      {open && (
        <>
          <View style={{ gap: 6 }}>
            {history.isPending ? (
              <Text style={muted}>Loading logged time…</Text>
            ) : history.error ? (
              <>
                <Text style={muted}>
                  {history.error.message
                    .replace(/^Request failed: /, '')
                    .replace(/\s+requestType=.*$/, '')}
                </Text>
                <Action theme={theme} label="Retry" onPress={() => void history.refetch()} />
              </>
            ) : null}
            {history.data?.pages
              .flatMap((page) => page.rows)
              .map((row) => (
                <View
                  key={row.id}
                  style={{ paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: c.border }}
                >
                  <Text style={text}>
                    {row.author} · {row.seconds / 60} min
                  </Text>
                  <Text style={muted}>
                    {new Date(row.started).toLocaleString()}
                    {row.restricted ? ' · Restricted' : ''}
                  </Text>
                  {row.comment ? <Text style={text}>{row.comment}</Text> : null}
                </View>
              ))}
            {first && !first.rows.length ? <Text style={muted}>No visible worklogs.</Text> : null}
            {history.hasNextPage && (
              <Action
                label="Load more worklogs"
                theme={theme}
                disabled={history.isFetching}
                onPress={() => void history.fetchNextPage()}
              />
            )}
          </View>
          {first &&
            !readOnly &&
            !editing &&
            (first.canWrite ? (
              <Action
                theme={theme}
                icon="Clock"
                label="Log time"
                disabled={blocked}
                onPress={start}
              />
            ) : (
              <Text style={muted}>This connection supports viewing worklogs only.</Text>
            ))}
          {editing && !review && (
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
                <Action theme={theme} label="Cancel" onPress={() => edit(false)} />
                <Action
                  theme={theme}
                  primary
                  label="Review worklog"
                  disabled={!draft.success || !first || blocked}
                  onPress={() => {
                    if (draft.success && first)
                      setReview({ scope: first.scope, entry: draft.data, id: operationId() });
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
              <Text style={text}>
                {review.entry.started.replace('T', ' ').replace(':00.000', '')}
              </Text>
              <Text style={muted}>
                {review.scope.site} · {review.scope.accountId}
              </Text>
              <Text style={muted}>
                Default issue visibility ·{' '}
                {auto ? 'Automatically adjust remaining estimate' : 'Keep remaining estimate'}
              </Text>
              {comment && <Text style={text}>{comment}</Text>}
              <View style={{ flexDirection: 'row', gap: 6 }}>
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
                  disabled={blocked}
                  onPress={() => void submit()}
                />
              </View>
            </View>
          )}
          {message && (
            <Text accessibilityRole="alert" style={muted}>
              {message}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
