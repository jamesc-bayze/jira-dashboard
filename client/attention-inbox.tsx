import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { PluginScreenProps } from '@getpaseo/plugin/client';
import type { Issue } from '../shared/contracts';
import type { WorkspaceActivity } from '../shared/workspace-activity';
import { attentionGroups, attentionRows } from '../shared/attention-inbox';
import { IconAction } from './icon-action';
import { OverlayMenu } from './overlay-menu';
import { localDraftStorage } from './web';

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
}: {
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
  const rows = attentionRows(issues, activity ?? {}).filter(
    (row) => !row.signature || seen.get(row.workspaceId) !== row.signature,
  );
  const count = rows.filter((row) => row.signature).length;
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
      preferredWidth={420}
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
            <View key={group} style={{ gap: 2 }}>
              <Text accessibilityRole="header" style={{ ...muted, fontWeight: '600' }}>
                {group} · {items.length}
              </Text>
              {items.map((row) => (
                <View
                  key={row.workspaceId}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingVertical: 4,
                    borderBottomWidth: 1,
                    borderBottomColor: c.border,
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    {row.issues.map((issue) => (
                      <Pressable
                        key={issue.key}
                        accessibilityRole="button"
                        accessibilityLabel={`Inspect ${issue.key}`}
                        onPress={() => {
                          setOpen(false);
                          openIssue(issue);
                        }}
                      >
                        <Text style={{ ...muted, color: c.accent }}>{issue.key}</Text>
                        <Text numberOfLines={2} style={{ color: c.foreground, fontSize: 13 }}>
                          {issue.summary}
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
                        .then(() => navigation?.openWorkspace({ workspaceId: row.workspaceId }))
                        .then(() => setOpen(false))
                        .catch(() => setError('Could not open this workspace.'));
                    }}
                  />
                  {row.signature ? (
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
              ))}
            </View>
          );
        })
      )}
    </OverlayMenu>
  );
}
