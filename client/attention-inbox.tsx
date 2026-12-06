import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { PluginScreenProps } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import { radii } from './radii';
import { type } from './design';
import { CompletionReview, useCompletions } from './completion-review';
import type { Issue, Mapping } from '../shared/contracts';
import type { CompletionContext } from '../shared/completion-review';
import { activityKey, type WorkspaceActivity } from '../shared/workspace-activity';
import { attentionGroups, attentionRows } from '../shared/attention-inbox';
import { IconAction } from './icon-action';
import { OverlayMenu } from './overlay-menu';
import { localDraftStorage } from './web';

const groupStyles = {
  'Needs input': { icon: 'MessageCircleQuestion', color: 'statusWarning' },
  Failed: { icon: 'CircleAlert', color: 'statusDanger' },
  'Awaiting inspection': { icon: 'Eye', color: 'accent' },
  'Activity unclear': { icon: 'CircleHelp', color: 'foregroundMuted' },
} as const;

const session = new Map<string, Map<string, string>>();
function readAcknowledgements(scope: string) {
  if (session.has(scope)) return session.get(scope)!;
  const saved = new Map<string, string>();
  try {
    const entries: unknown = JSON.parse(localDraftStorage()?.getItem(scope) ?? '[]');
    if (Array.isArray(entries))
      for (const entry of entries) {
        if (
          Array.isArray(entry) &&
          entry.length === 2 &&
          entry.every((value) => typeof value === 'string')
        )
          saved.set(entry[0], entry[1]);
      }
  } catch {
    /* Device storage can be unavailable. */
  }
  return saved;
}

export function AttentionInbox({
  scope,
  issues,
  activity,
  loading,
  stale,
  theme,
  openIssue,
  navigation,
  mappings,
  mappingRevision,
  revision,
  sprintId,
  readOnly,
  observedAt,
}: {
  mappings: Mapping[];
  mappingRevision: string;
  revision: string;
  sprintId: number;
  readOnly: boolean;
  observedAt: number;
  scope: string;
  issues: Issue[];
  activity?: Record<string, WorkspaceActivity>;
  loading: boolean;
  stale: boolean;
  theme: PluginScreenProps['theme'];
  openIssue: (issue: Issue) => void;
  navigation: PluginScreenProps['navigation'];
}) {
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(() => readAcknowledgements(scope));
  const [error, setError] = useState('');
  const completion = useCompletions(
    issues,
    mappings,
    JSON.stringify([scope, revision, mappingRevision, sprintId]),
    activity,
    observedAt,
    stale,
  );
  const all = attentionRows(issues, activity ?? {});
  const offers = new Map<string, { event: CompletionContext; signature: string }>();
  for (const issue of issues) {
    const link = issue.linkedWorkspace;
    const event = completion(issue.key);
    if (stale || !link?.agentId || !link.projectId || !event?.finishedAt) continue;
    const value = activity?.[activityKey(link)];
    if (value?.state !== 'finished' || (value.activityAt ?? value.updatedAt) !== event.finishedAt)
      continue;
    const signature = JSON.stringify([issue.key, link.agentId, event.turnId ?? event.finishedAt]);
    if (seen.get('review:' + link.workspaceId) === signature) continue;
    offers.set(link.workspaceId, {
      event: {
        workspaceId: link.workspaceId,
        agentId: link.agentId,
        projectId: link.projectId,
        turnId: event.turnId,
        finishedAt: event.finishedAt,
        mappingRevision,
      },
      signature,
    });
    if (!all.some((row) => row.workspaceId === link.workspaceId))
      all.push({ workspaceId: link.workspaceId, issues: [issue], group: 'Awaiting inspection' });
  }
  const rows = all.filter((row) => !row.signature || seen.get(row.workspaceId) !== row.signature);
  const count = rows.filter((row) => row.signature || offers.has(row.workspaceId)).length;
  const c = theme.colors;
  const muted = { color: c.foregroundMuted, fontSize: 12 };
  function acknowledge(id: string, signature: string) {
    const next = new Map(seen).set(id, signature);
    session.set(scope, next);
    setSeen(next);
    try {
      localDraftStorage()?.setItem(scope, JSON.stringify([...next]));
    } catch {
      /* Retain the acknowledgement in this session. */
    }
  }
  return (
    <OverlayMenu
      title="Attention inbox"
      theme={theme}
      align="end"
      preferredWidth={456}
      maxHeight="viewport"
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setError('');
      }}
      trigger={(toggle) => (
        <IconAction
          dense
          theme={theme}
          icon="Inbox"
          label="Attention inbox"
          tooltip={count ? `Attention inbox · ${count} to review` : 'Attention inbox'}
          expanded={open}
          badge={count}
          onPress={toggle}
        />
      )}
    >
      {stale ? (
        <Text style={muted}>Refresh incomplete. Showing the last available results.</Text>
      ) : null}
      {error ? (
        <Text accessibilityLiveRegion="polite" style={{ color: c.statusDanger }}>
          {error}
        </Text>
      ) : null}
      {loading ? (
        <Text style={muted}>Checking workspace activity…</Text>
      ) : !rows.length ? (
        <Text style={muted}>No work needs your attention in this sprint.</Text>
      ) : (
        attentionGroups.map((group) => {
          const items = rows.filter((row) => row.group === group);
          if (!items.length) return null;
          return (
            <View key={group} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Icon
                  name={groupStyles[group].icon}
                  size={15}
                  color={c[groupStyles[group].color]}
                />
                <Text
                  accessibilityRole="header"
                  style={{ ...type.meta, color: c.foreground, fontWeight: '600' }}
                >
                  {group} · {items.length}
                </Text>
              </View>
              <View
                style={{
                  backgroundColor: c.surface0,
                  borderColor: c.border,
                  borderWidth: 1,
                  borderRadius: radii.card,
                }}
              >
                {items.map((row, index) => {
                  const offer = offers.get(row.workspaceId);
                  return (
                    <View
                      key={row.workspaceId}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        gap: 6,
                        borderTopWidth: index ? 1 : 0,
                        borderColor: c.border,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
                        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                          {row.issues.map((issue) => (
                            <Pressable
                              key={issue.key}
                              accessibilityRole="button"
                              accessibilityLabel={`Inspect ${issue.key}`}
                              style={({ pressed }) => ({
                                gap: 3,
                                borderRadius: radii.small,
                                backgroundColor: pressed ? c.surface2 : undefined,
                              })}
                              onPress={() => {
                                setOpen(false);
                                openIssue(issue);
                              }}
                            >
                              <Text
                                numberOfLines={3}
                                style={{ ...type.body, fontWeight: '500', color: c.foreground }}
                              >
                                {issue.summary}
                              </Text>
                              <Text style={muted}>
                                {issue.key} · {issue.status}
                              </Text>
                            </Pressable>
                          ))}
                          {row.reason ? <Text style={muted}>{row.reason}</Text> : null}
                        </View>
                        <IconAction
                          dense
                          theme={theme}
                          icon="ArrowUpRight"
                          label={`Open workspace for ${row.issues[0].key}`}
                          disabled={!navigation}
                          onPress={() => {
                            void Promise.resolve()
                              .then(() =>
                                navigation?.openWorkspace({ workspaceId: row.workspaceId }),
                              )
                              .then(() => setOpen(false))
                              .catch(() => setError('Could not open this workspace.'));
                          }}
                        />
                        {row.signature && !offer ? (
                          <IconAction
                            dense
                            theme={theme}
                            icon="Check"
                            label={`Acknowledge ${row.issues[0].key}`}
                            disabled={stale}
                            onPress={() => acknowledge(row.workspaceId, row.signature!)}
                          />
                        ) : null}
                      </View>
                      {offer && (
                        <CompletionReview
                          key={offer.signature}
                          issue={row.issues[0]}
                          event={offer.event}
                          theme={theme}
                          revision={revision}
                          sprintId={sprintId}
                          readOnly={readOnly}
                          onDismiss={() =>
                            acknowledge('review:' + row.workspaceId, offer.signature)
                          }
                        />
                      )}
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })
      )}
    </OverlayMenu>
  );
}
