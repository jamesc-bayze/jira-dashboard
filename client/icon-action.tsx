import { radii } from './radii';
import { ui, useControlHeight } from './design';
import { useState, useRef, useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { Tooltip } from './tooltip';
import type { SettingsTheme } from './settings-ui';

// Close, refresh and paired navigation arrows are self-explanatory in their controls.
const iconsWithoutTooltip = new Set(['X', 'RefreshCw', 'ChevronLeft', 'ChevronRight']);

export function IconAction({
  theme,
  label,
  icon,
  onPress,
  align = 'right',
  dense = false,
  disabled = false,
  focusOnMount = false,
  compactVisual = false,
  role = 'button',
  expanded,
  tooltip,
  badge,
}: {
  theme: SettingsTheme;
  label: string;
  icon: string;
  onPress: () => void;
  align?: 'left' | 'right';
  dense?: boolean;
  disabled?: boolean;
  focusOnMount?: boolean;
  compactVisual?: boolean;
  role?: 'button' | 'link';
  expanded?: boolean;
  tooltip?: string;
  badge?: number;
}) {
  const button = useRef<View>(null),
    height = useControlHeight(dense);
  useEffect(() => {
    if (focusOnMount) button.current?.focus();
  }, [focusOnMount]);
  const [tip, setTip] = useState(false);
  return (
    <View style={{ position: 'relative', flexShrink: 0, zIndex: tip ? 10 : 0 }}>
      {tip && !disabled && !iconsWithoutTooltip.has(icon) ? (
        <Tooltip
          theme={theme}
          text={tooltip ?? label}
          align={align}
          placement="below"
          offset={height + 2}
        />
      ) : null}
      <Pressable
        ref={button}
        disabled={disabled}
        aria-expanded={expanded}
        accessibilityState={{ disabled, expanded }}
        accessibilityRole={role}
        accessibilityLabel={label}
        onHoverIn={() => setTip(true)}
        onHoverOut={() => setTip(false)}
        onFocus={() => setTip(true)}
        onBlur={() => setTip(false)}
        onLongPress={() => setTip(true)}
        onPress={() => {
          setTip(false);
          onPress();
        }}
        style={({ pressed }) => ({
          opacity: disabled ? 0.5 : 1,
          width: height,
          height,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radii.control,
          backgroundColor:
            !compactVisual && !disabled && (pressed || tip) ? theme.colors.surface2 : 'transparent',
        })}
      >
        <View
          style={
            compactVisual
              ? {
                  width: 30,
                  height: 30,
                  borderRadius: radii.control,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: tip && !disabled ? theme.colors.surface2 : 'transparent',
                }
              : undefined
          }
        >
          <Icon name={icon} size={ui.icon} color={theme.colors.foregroundMuted} />
        </View>
        {badge ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              right: 0,
              top: 0,
              minWidth: 14,
              height: 14,
              paddingHorizontal: 3,
              borderRadius: radii.pill,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: theme.colors.accent,
            }}
          >
            <Text style={{ fontSize: 10, lineHeight: 14, color: theme.colors.accentForeground }}>
              {badge}
            </Text>
          </View>
        ) : null}
      </Pressable>
    </View>
  );
}
