import { IconAction } from './icon-action';
import { radii } from './radii';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { safeLink, type RichBlock } from '../shared/comments';
import { openExternal } from './web';
import type { Action } from './settings-ui';
type Theme = Parameters<typeof Action>[0]['theme'];
export function JiraContent({
  blocks,
  theme,
  empty = 'No description.',
  onOpenJira,
}: {
  onOpenJira?: () => void;
  blocks: RichBlock[];
  theme: Theme;
  empty?: string;
}) {
  const c = theme.colors;
  const [availableWidth, setAvailableWidth] = useState(0);
  const runs = (values: RichBlock['runs'], heading = false) =>
    values.map((run, j) => (
      <Text
        key={j}
        accessibilityRole={safeLink(run.href) ? 'link' : undefined}
        onPress={safeLink(run.href) ? () => void openExternal(run.href!) : undefined}
        style={{
          fontWeight: run.bold || heading ? '600' : '400',
          fontStyle: run.italic ? 'italic' : 'normal',
          textDecorationLine: run.strike
            ? run.underline
              ? 'underline line-through'
              : 'line-through'
            : run.underline || safeLink(run.href)
              ? 'underline'
              : 'none',
          ...(run.code ? { fontFamily: 'monospace', backgroundColor: c.surface2 } : {}),
          ...(safeLink(run.href) ? { color: c.accent } : {}),
        }}
      >
        {run.text}
      </Text>
    ));
  return (
    <View
      onLayout={(e) => setAvailableWidth(e.nativeEvent.layout.width)}
      style={{ gap: 10, minWidth: 0, alignSelf: 'stretch' }}
    >
      {blocks.length ? (
        blocks.map((block, i) =>
          block.kind === 'attachment' ? (
            <AttachmentReference key={i} theme={theme} prefix={block.prefix} onOpen={onOpenJira} />
          ) : block.kind === 'table' ? (
            <ScrollView
              key={i}
              horizontal
              style={{ alignSelf: 'stretch' }}
              accessibilityLabel="Jira table; scroll horizontally for more columns"
            >
              <View
                style={{
                  width: Math.max(
                    availableWidth,
                    Math.max(1, ...(block.rows ?? []).map((row) => row.length)) * 180,
                  ),
                  borderWidth: 1,
                  borderColor: c.border,
                }}
              >
                {block.rows?.map((row, r) => (
                  <View key={r} style={{ flexDirection: 'row' }}>
                    {row.map((cell, col) => (
                      <View
                        key={col}
                        style={{
                          width:
                            (Math.max(
                              availableWidth,
                              Math.max(1, ...(block.rows ?? []).map((row) => row.length)) * 180,
                            ) -
                              2) /
                            Math.max(1, ...(block.rows ?? []).map((row) => row.length)),
                          padding: 10,
                          borderRightWidth: 1,
                          borderBottomWidth: 1,
                          borderColor: c.border,
                        }}
                      >
                        <Text
                          selectable
                          style={{ fontSize: 14, lineHeight: 21, color: c.foreground }}
                        >
                          {runs(cell)}
                        </Text>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          ) : (
            <View
              key={i}
              style={
                block.kind === 'panel'
                  ? {
                      padding: 12,
                      backgroundColor: c.surface1,
                      borderLeftWidth: 3,
                      borderLeftColor: c.accent,
                      borderRadius: radii.control,
                      gap: 6,
                    }
                  : block.prefix?.startsWith('›')
                    ? { paddingLeft: 12, borderLeftWidth: 2, borderLeftColor: c.border }
                    : {}
              }
            >
              {block.kind === 'panel' ? (
                <Text style={{ color: c.foregroundMuted, fontSize: 12, fontWeight: '600' }}>
                  {block.panel ?? 'Info'}
                </Text>
              ) : null}
              <Text
                selectable
                style={{
                  color: c.foreground,
                  fontSize:
                    block.kind === 'heading' ? Math.max(15, 22 - (block.level ?? 1) * 2) : 14,
                  lineHeight: block.kind === 'heading' ? 26 : 22,
                  ...(block.kind === 'code'
                    ? {
                        fontFamily: 'monospace',
                        backgroundColor: c.surface2,
                        padding: 12,
                        borderRadius: radii.control,
                      }
                    : {}),
                }}
              >
                {block.prefix}
                {runs(block.runs, block.kind === 'heading')}
              </Text>
            </View>
          ),
        )
      ) : (
        <Text style={{ color: c.foregroundMuted }}>{empty}</Text>
      )}
    </View>
  );
}
function AttachmentReference({
  theme,
  prefix,
  onOpen,
}: {
  theme: Theme;
  prefix?: string;
  onOpen?: () => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 14 }}>{prefix}Attachment</Text>
      {onOpen ? (
        <IconAction
          theme={theme}
          dense
          role="link"
          label="Open attachment in Jira"
          tooltip="Open in Jira"
          icon="ExternalLink"
          align="left"
          onPress={onOpen}
        />
      ) : null}
    </View>
  );
}
