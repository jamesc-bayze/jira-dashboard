import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import type { Issue } from '../shared/contracts';
import type { SettingsTheme } from './settings-ui';
import { PriorityBadge } from './priority-badge';
import { radii } from './radii';
export function IssueMeta({
  issue,
  theme,
  children,
  grow = false,
}: {
  grow?: boolean;
  issue: Pick<Issue, 'status' | 'type' | 'priority'>;
  theme: SettingsTheme;
  children?: ReactNode;
}) {
  const c = theme.colors;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 8,
        flex: grow ? 1 : undefined,
        flexShrink: 1,
        minWidth: 0,
      }}
    >
      <View
        style={{
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderRadius: radii.control,
          backgroundColor: c.surface2,
        }}
      >
        <Text style={{ color: c.foreground, fontSize: 13, lineHeight: 20 }}>{issue.status}</Text>
      </View>
      <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{issue.type}</Text>
      {issue.priority ? <PriorityBadge priority={issue.priority} /> : null}
      {children}
    </View>
  );
}
