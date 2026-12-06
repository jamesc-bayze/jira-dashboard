import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { listWorklogs } from '../shared/worklogs';
import { readDraftIdentity } from '../shared/comment-drafts';
import { timestamp, type WorklogFields } from '../shared/work-timer';
import { SectionHeading } from './section-heading';
import { Action, type SettingsTheme } from './settings-ui';
import { WorklogForm } from './worklog-form';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconAction } from './icon-action';
import { LocalTimer } from './local-timer';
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
    identify = useRpc(readDraftIdentity);
  const [open, setOpen] = useState(false),
    [fields, edit] = useState<WorklogFields>(),
    [message, notify] = useState(''),
    [showErrorDetails, setShowErrorDetails] = useState(false);
  const history = useInfiniteQuery({
    queryKey: ['jira-worklogs', hostId, revision, issueKey],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => list({ key: issueKey, revision, cursor: pageParam }),
    getNextPageParam: (last) => last.next ?? undefined,
    enabled: open,
    retry: false,
  });
  const pages = history.isError ? undefined : history.data?.pages;
  const first = pages?.[0];
  const identity = useQuery({
    queryKey: ['jira-timer-identity', hostId, revision],
    queryFn: () => identify({}),
    enabled: open && !first && history.isError,
    retry: false,
  });
  const scope = first?.scope ?? (identity.data ? { ...identity.data, revision } : undefined);
  const muted = { color: c.foregroundMuted, fontSize: 12 },
    text = { color: c.foreground, fontSize: 13 };
  function start() {
    edit({
      ...timestamp(Date.now(), -new Date().getTimezoneOffset()),
      minutes: '',
      comment: '',
      auto: false,
    });
    notify('');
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
          {scope && (
            <LocalTimer
              key={JSON.stringify([scope.site, scope.accountId, scope.revision])}
              hostId={hostId}
              issueKey={issueKey}
              scope={scope}
              theme={theme}
              canSubmit={!!first?.canWrite && !readOnly && !history.isError}
              rows={pages?.flatMap((p) => p.rows) ?? []}
              onConfirmed={() => void history.refetch()}
              notify={notify}
            />
          )}
          {first &&
            !readOnly &&
            (fields ? (
              <WorklogForm
                key={JSON.stringify(first.scope)}
                fields={fields}
                scope={first.scope}
                theme={theme}
                issueKey={issueKey}
                canSubmit={first.canWrite && !history.isError}
                onChange={edit}
                onClose={() => edit(undefined)}
                onConfirmed={() => {
                  edit(undefined);
                  void history.refetch();
                }}
                notify={notify}
              />
            ) : first.canWrite ? (
              <Action theme={theme} icon="Clock" label="Log time" onPress={start} />
            ) : (
              <Text style={muted}>This connection supports viewing worklogs only.</Text>
            ))}
          <View style={{ gap: 6 }}>
            {history.isPending ? (
              <Text style={muted}>Loading logged time…</Text>
            ) : history.error ? (
              <View style={{ gap: 4, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon name="Info" size={16} color={c.foregroundMuted} />
                  <Text style={{ ...text, flex: 1 }}>Worklog history unavailable</Text>
                  <IconAction
                    dense
                    theme={theme}
                    icon={showErrorDetails ? 'ChevronUp' : 'ChevronDown'}
                    label="Worklog error details"
                    expanded={showErrorDetails}
                    onPress={() => setShowErrorDetails((v) => !v)}
                  />
                  <IconAction
                    dense
                    theme={theme}
                    icon="RefreshCw"
                    label="Retry"
                    disabled={history.isFetching}
                    onPress={() => void history.refetch()}
                  />
                </View>
                {showErrorDetails && (
                  <Text selectable style={{ ...muted, lineHeight: 17, paddingHorizontal: 4 }}>
                    {history.error.message
                      .replace(/^Request failed: /, '')
                      .replace(/\s+requestType=.*$/, '')}
                  </Text>
                )}
              </View>
            ) : null}
            {pages
              ?.flatMap((page) => page.rows)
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
          {!!message && (
            <Text accessibilityRole="alert" style={muted}>
              {message}
            </Text>
          )}
        </>
      )}
    </View>
  );
}
