import { radii } from './radii';
import { type, ui, useControlHeight } from './design';
import { OverlayMenu } from './overlay-menu';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { SettingsTheme } from './settings-ui';

type Props = {
  menuHeader?: ReactNode;
  selectedLabel?: string;
  onClose?: () => void;
  theme: SettingsTheme;
  compact?: boolean;
  inline?: boolean;
  label: string;
  value: string;
  options: { label: string; value: string }[];
  disabled?: boolean;
  onValueChange: (value: string) => void;
};
export function ResponsiveSelect({
  theme,
  compact = false,
  inline = false,
  label,
  value,
  options,
  disabled,
  onValueChange,
  menuHeader,
  selectedLabel,
  onClose,
}: Props) {
  const [open, setOpen] = useState(false),
    [width, setWidth] = useState(0),
    [hover, setHover] = useState(false);
  const height = useControlHeight(inline, compact),
    stacked = !inline && (compact || (width > 0 && width < 560)),
    c = theme.colors;
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) onClose?.();
  };
  const selected = selectedLabel ?? options.find((o) => o.value === value)?.label ?? value;
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{
        gap: 8,
        flexDirection: stacked ? 'column' : 'row',
        alignItems: stacked ? 'stretch' : 'center',
        minWidth: 0,
      }}
    >
      <Text
        style={{
          ...type.body,
          color: c.foreground,
          ...(!inline ? { flex: stacked ? undefined : 1 } : {}),
          flexShrink: 1,
        }}
      >
        {label}
      </Text>
      <View
        style={
          inline
            ? { flexShrink: 1, minWidth: 0 }
            : stacked
              ? {}
              : { flex: 1, maxWidth: 360, minWidth: 0 }
        }
      >
        <OverlayMenu
          open={open && !disabled}
          onOpenChange={changeOpen}
          theme={theme}
          trigger={(toggle) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label + ': ' + selected}
              accessibilityState={{ expanded: open, disabled }}
              disabled={disabled}
              onHoverIn={() => setHover(true)}
              onHoverOut={() => setHover(false)}
              onPress={toggle}
              style={({ pressed }) => ({
                minHeight: height,
                paddingHorizontal: 12,
                paddingVertical: inline ? 4 : 6,
                borderRadius: radii.control,
                borderWidth: 1,
                borderColor: c.border,
                backgroundColor: (pressed || hover) && !disabled ? c.surface2 : c.surface0,
                flexDirection: 'row',
                alignItems: 'center',
                gap: ui.gap,
                opacity: disabled ? 0.5 : 1,
              })}
            >
              <Text
                style={{
                  ...type.body,
                  color: c.foreground,
                  flexShrink: 1,
                  ...(!inline ? { flex: 1 } : {}),
                }}
              >
                {selected}
              </Text>
              <Icon
                name={open ? 'ChevronUp' : 'ChevronDown'}
                size={ui.icon}
                color={c.foregroundMuted}
              />
            </Pressable>
          )}
        >
          {menuHeader}
          <ScrollView
            nestedScrollEnabled
            style={{ maxHeight: 240, flexShrink: 1 }}
            keyboardShouldPersistTaps="handled"
          >
            {options.map((option) => (
              <SelectOption
                key={option.value}
                theme={theme}
                label={option.label}
                selected={value === option.value}
                height={height}
                onPress={() => {
                  onValueChange(option.value);
                  changeOpen(false);
                }}
              />
            ))}
          </ScrollView>
        </OverlayMenu>
      </View>
    </View>
  );
}
function SelectOption({
  theme,
  label,
  selected,
  height,
  onPress,
}: {
  theme: SettingsTheme;
  label: string;
  selected: boolean;
  height: number;
  onPress: () => void;
}) {
  const [hover, setHover] = useState(false),
    c = theme.colors;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: height,
        paddingHorizontal: 12,
        paddingVertical: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: pressed || hover || selected ? c.surface2 : 'transparent',
      })}
    >
      <Text style={{ ...type.body, color: c.foreground, flex: 1 }}>{label}</Text>
      <View style={{ width: 16 }}>
        {selected ? <Icon name="Check" size={16} color={c.foreground} /> : null}
      </View>
    </Pressable>
  );
}
