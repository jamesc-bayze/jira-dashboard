import { diagnosticReport } from '../shared/diagnostic-report';
import { radii } from './radii';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { z } from 'zod';
import { testConnection, type connectionCheckResult } from '../shared/connection-check';
import { Action, type SettingsTheme } from './settings-ui';
export function ConnectionCheck({
  theme,
  boardUrl,
  envPath,
}: {
  theme: SettingsTheme;
  boardUrl: string;
  envPath: string;
}) {
  const check = useRpc(testConnection);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<z.infer<typeof connectionCheckResult>>();
  const [error, setError] = useState('');
  const c = theme.colors;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Action
          theme={theme}
          icon="PlugZap"
          label={busy ? 'Checking…' : 'Test connection'}
          disabled={busy || !boardUrl.trim() || !envPath.trim()}
          onPress={() => {
            setBusy(true);
            setError('');
            setResult(undefined);
            void check({ boardUrl, envPath })
              .then(setResult)
              .catch((e) =>
                setError(
                  e.message.replace(/^Request failed: /, '').replace(/\s+requestType=.*$/, ''),
                ),
              )
              .finally(() => setBusy(false));
          }}
        />
        {busy ? <ActivityIndicator size="small" color={c.accent} /> : null}
      </View>
      {result ? <ConnectionCheckResult theme={theme} result={result} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={{ color: c.statusDanger }}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

export function ConnectionCheckResult({
  theme,
  result,
  transport = 'rest',
  consent = true,
}: {
  transport?: 'rest' | 'twg' | 'mcp';
  consent?: boolean;
  theme: SettingsTheme;
  result: z.infer<typeof connectionCheckResult>;
}) {
  const c = theme.colors;
  const [tab, setTab] = useState<'Connection results' | 'Diagnostic report'>('Connection results');
  const details = tab === 'Connection results';
  const [gridWidth, setGridWidth] = useState(0);
  const columnGap = 20;
  const columns = Math.max(
    1,
    Math.floor((gridWidth + columnGap) / ((details ? 300 : 210) + columnGap)),
  );
  const cellWidth = gridWidth
    ? Math.floor((gridWidth - columnGap * (columns - 1)) / columns)
    : undefined;
  const report = diagnosticReport(result, transport, consent);
  const permissionNote = result.permissionCheckReason
    ? {
        'missing-scope':
          'The Jira token lacks read:permission:jira. Create a replacement token with your current scopes plus read:permission:jira, update the token in your configured credentials file, then select Test connection again.',
        'no-issue':
          'No issue is assigned to you in the checked sprint. Select Test connection again once you have an assigned issue there.',
        'no-sprint': 'There is no active or future sprint to check for assigned issues.',
        unavailable: 'The Jira permission lookup failed. Select Test connection again to retry.',
      }[result.permissionCheckReason]
    : result.issuePermissions
      ? 'Permissions apply to the first assigned issue in the checked sprint.'
      : !result.ok
        ? 'The connection check did not finish. Resolve the failed check in Connection results and select Test connection again.'
        : transport !== 'rest'
          ? 'This connection does not provide an issue permission lookup.'
          : undefined;
  const checks = details ? result.steps : report.checks;
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{ gap: 8, padding: 12, borderRadius: radii.card, backgroundColor: c.surface2 }}
    >
      <View
        accessibilityRole="tablist"
        style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.border }}
      >
        {(['Connection results', 'Diagnostic report'] as const).map((name) => (
          <Pressable
            key={name}
            accessibilityRole="tab"
            aria-selected={tab === name}
            accessibilityState={{ selected: tab === name }}
            onPress={() => setTab(name)}
            style={{
              minHeight: 40,
              justifyContent: 'center',
              paddingHorizontal: 10,
              borderBottomWidth: 2,
              borderBottomColor: tab === name ? c.accent : 'transparent',
            }}
          >
            <Text style={{ fontSize: 13, color: tab === name ? c.foreground : c.foregroundMuted }}>
              {name}
            </Text>
          </Pressable>
        ))}
      </View>
      <View style={{ gap: 12 }}>
        <View style={{ gap: 6 }}>
          <Text selectable style={{ color: c.foregroundMuted, fontSize: 12 }}>
            {report.connection}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 4,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{ color: c.foreground, fontSize: 13, lineHeight: 18 }}
            >
              {details
                ? result.ok
                  ? 'Read connection verified'
                  : 'Connection needs attention'
                : 'Connection checks'}
            </Text>
            <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
              {checks.filter((check) => check.state === 'passed').length} of {checks.length} passed
            </Text>
          </View>
          <View
            onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}
            style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap, rowGap: 4 }}
          >
            {checks.map((check) => {
              const { label, state } = check;
              const color =
                state === 'passed'
                  ? c.statusSuccess
                  : state === 'failed'
                    ? c.statusDanger
                    : c.foregroundMuted;
              return (
                <View
                  key={label}
                  testID="diagnostic-check"
                  style={{ width: cellWidth ?? '100%', gap: 2, paddingVertical: details ? 2 : 0 }}
                >
                  <View
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22 }}
                  >
                    <Icon
                      name={
                        state === 'passed' ? 'Check' : state === 'failed' ? 'CircleAlert' : 'Minus'
                      }
                      size={15}
                      color={color}
                    />
                    <Text selectable style={{ flex: 1, color: c.foreground, fontSize: 13 }}>
                      {label}
                    </Text>
                    <Text selectable style={{ color, fontSize: 12 }}>
                      {{ passed: 'Passed', failed: 'Failed', skipped: 'Skipped' }[state]}
                    </Text>
                  </View>
                  {details && 'message' in check ? (
                    <Text
                      selectable
                      style={{
                        marginLeft: 23,
                        color: c.foregroundMuted,
                        fontSize: 12,
                        lineHeight: 16,
                      }}
                    >
                      {String(check.message)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
        {details ? (
          <Text style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 18 }}>
            Read-only check of the values above. Settings are not saved.{' '}
            {result.issuePermissions
              ? 'Issue permissions checked for ' + result.issuePermissions.issueKey + '.'
              : ''}
          </Text>
        ) : (
          <View style={{ gap: 4 }}>
            <Text
              accessibilityRole="header"
              style={{ color: c.foreground, fontSize: 13, lineHeight: 18 }}
            >
              Jira actions
            </Text>
            {permissionNote ? (
              <Text selectable style={{ color: c.foregroundMuted, fontSize: 12, lineHeight: 16 }}>
                {permissionNote}
              </Text>
            ) : null}
            {report.actions.map((action) => {
              const color =
                action.permission === 'Permission granted'
                  ? c.statusSuccess
                  : action.permission === 'Permission denied'
                    ? c.statusDanger
                    : c.foregroundMuted;
              return (
                <View
                  key={action.label}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                    paddingVertical: 6,
                    borderBottomWidth: 1,
                    borderColor: c.border,
                  }}
                >
                  <View style={{ minWidth: 136, gap: 2 }}>
                    <Text selectable style={{ color: c.foreground, fontSize: 14 }}>
                      {action.label}
                    </Text>
                    <Text selectable style={{ color: c.foregroundMuted, fontSize: 12 }}>
                      {action.capability}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name="Info" size={14} color={color} />
                    <Text selectable style={{ color, fontSize: 12 }}>
                      {action.permission}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}
