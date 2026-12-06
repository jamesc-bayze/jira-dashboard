import { radii } from './radii';
import { type, ui, useControlHeight } from './design';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { PluginSurfaceProps } from '@getpaseo/plugin/client';
import { useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  Switch,
  Text,
  View,
  type SwitchProps,
} from 'react-native';
export type SettingsTheme = PluginSurfaceProps['theme'];
export function ThemedSwitch({ theme, ...props }: SwitchProps & { theme: SettingsTheme }) {
  // React Native Web exposes a separate active thumb color; native uses thumbColor for both states.
  return (
    <Switch
      {...props}
      trackColor={{ false: theme.colors.border, true: theme.colors.accent }}
      thumbColor={theme.colors.foreground}
      {...(Platform.OS === 'web' ? { activeThumbColor: theme.colors.foreground } : {})}
    />
  );
}
type ActionProps = {
  theme: SettingsTheme;
  label: string;
  icon?: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  primary?: boolean;
  danger?: boolean;
  flushLeft?: boolean;
  paddingRight?: number;
  paddingLeft?: number;
  dense?: boolean;
  fullWidth?: boolean;
};
export function Action({
  theme,
  label,
  icon,
  onPress,
  disabled = false,
  busy = false,
  primary = false,
  danger = false,
  flushLeft = false,
  paddingRight = 12,
  paddingLeft = 12,
  dense = false,
  fullWidth = false,
}: ActionProps) {
  const height = useControlHeight(dense),
    [hover, setHover] = useState(false);
  const c = theme.colors,
    color = primary ? c.accentForeground : danger ? c.statusDanger : c.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={onPress}
      style={({ pressed }) => ({
        alignSelf: fullWidth ? 'stretch' : 'flex-start',
        minHeight: height,
        paddingLeft: flushLeft ? 0 : paddingLeft,
        paddingRight,
        paddingVertical: 6,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: fullWidth ? 'flex-start' : 'center',
        gap: ui.gap,
        borderRadius: radii.control,
        backgroundColor: primary
          ? c.accent
          : (pressed || hover) && !disabled
            ? c.surface2
            : 'transparent',
        opacity: disabled || busy ? 0.5 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator size="small" color={color} />
      ) : icon ? (
        <Icon name={icon} size={ui.icon} color={color} />
      ) : null}
      <Text style={{ ...type.body, color, flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}
export function MenuItem(props: Omit<ActionProps, 'fullWidth' | 'dense'>) {
  return <Action {...props} fullWidth dense />;
}
export function SectionTitle({
  theme,
  icon,
  title,
  description,
}: {
  theme: SettingsTheme;
  icon: string;
  title: string;
  description: string;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
      <View
        style={{ padding: 8, borderRadius: radii.control, backgroundColor: theme.colors.surface2 }}
      >
        <Icon name={icon} size={20} color={theme.colors.foregroundMuted} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={{ ...type.title, color: theme.colors.foreground }}>{title}</Text>
        <Text style={{ ...type.meta, color: theme.colors.foregroundMuted }}>{description}</Text>
      </View>
    </View>
  );
}
export function SettingsRow({
  theme,
  label,
  hint,
  children,
}: {
  theme: SettingsTheme;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  const height = useControlHeight();
  return (
    <View style={{ minHeight: height, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ ...type.body, color: theme.colors.foreground }}>{label}</Text>
        {hint ? (
          <Text style={{ ...type.meta, color: theme.colors.foregroundMuted }}>{hint}</Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}
export function Feedback({
  theme,
  kind = 'info',
  children,
}: {
  theme: SettingsTheme;
  kind?: 'info' | 'error' | 'success' | 'loading';
  children: ReactNode;
}) {
  const c = theme.colors,
    color =
      kind === 'error' ? c.statusDanger : kind === 'success' ? c.statusSuccess : c.foregroundMuted;
  return (
    <View
      accessibilityRole={kind === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
    >
      {kind === 'loading' ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Icon
          name={kind === 'error' ? 'CircleAlert' : kind === 'success' ? 'CircleCheck' : 'Info'}
          size={16}
          color={color}
        />
      )}
      <Text style={{ ...type.body, color, flex: 1 }}>{children}</Text>
    </View>
  );
}
