import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { fieldStyle, useControlHeight } from './design';
import { IconAction } from './icon-action';
import { OverlayMenu } from './overlay-menu';
import { radii } from './radii';
import type { SettingsTheme } from './settings-ui';

const weekdays = Array.from({ length: 7 }, (_, i) =>
  new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: 'short' }),
);
const dateKey = (date: Date) =>
  [
    String(date.getFullYear()).padStart(4, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
function initialMonth(value: string) {
  const parsed = new Date(value + 'T12:00:00');
  const date = dateKey(parsed) === value ? parsed : new Date();
  return new Date(date.getFullYear(), date.getMonth(), 1);
}
export function DueDateInput({
  theme,
  value,
  onChange,
  label = 'Due date',
  disabled,
}: {
  theme: SettingsTheme;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  label?: string;
}) {
  const c = theme.colors,
    height = useControlHeight(true);
  const [open, setOpen] = useState(false),
    [month, setMonth] = useState(() => initialMonth(value));
  const offset = (month.getDay() + 6) % 7;
  const day = (n: number) => new Date(month.getFullYear(), month.getMonth(), n, 12);
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const shift = (months: number) =>
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + months, 1));
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 13, color: c.foreground }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <TextInput
          accessibilityLabel={label}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={c.foregroundMuted}
          editable={!disabled}
          value={value}
          onChangeText={onChange}
          style={[fieldStyle(theme), { flex: 1, minWidth: 0 }]}
        />
        <OverlayMenu
          open={open && !disabled}
          onOpenChange={(next) => {
            if (next) setMonth(initialMonth(value));
            setOpen(next);
          }}
          theme={theme}
          align="end"
          preferredWidth={324}
          maxHeight={360}
          trigger={(toggle) => (
            <IconAction
              theme={theme}
              icon="CalendarDays"
              label={'Choose ' + label.toLowerCase()}
              disabled={disabled}
              expanded={open}
              onPress={toggle}
            />
          )}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 8, gap: 4 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <IconAction
                dense
                theme={theme}
                icon="ChevronLeft"
                label="Previous month"
                onPress={() => shift(-1)}
              />
              <Text
                accessibilityLiveRegion="polite"
                style={{ flex: 1, textAlign: 'center', color: c.foreground, fontSize: 14 }}
              >
                {month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
              </Text>
              <IconAction
                dense
                theme={theme}
                icon="ChevronRight"
                label="Next month"
                onPress={() => shift(1)}
              />
            </View>
            <View style={{ flexDirection: 'row' }}>
              {weekdays.map((name) => (
                <Text
                  key={name}
                  style={{ flex: 1, textAlign: 'center', fontSize: 12, color: c.foregroundMuted }}
                >
                  {name}
                </Text>
              ))}
            </View>
            {Array.from({ length: Math.ceil((offset + count) / 7) }, (_, week) => (
              <View key={week} style={{ flexDirection: 'row' }}>
                {weekdays.map((_, weekday) => {
                  const n = week * 7 + weekday - offset + 1;
                  if (n < 1 || n > count) return <View key={weekday} style={{ flex: 1 }} />;
                  const key = dateKey(day(n)),
                    selected = key === value;
                  return (
                    <Pressable
                      key={weekday}
                      accessibilityRole="button"
                      accessibilityLabel={key}
                      accessibilityState={{ selected }}
                      onPress={() => {
                        onChange(key);
                        setOpen(false);
                      }}
                      style={({ pressed }) => ({
                        flex: 1,
                        minHeight: height,
                        justifyContent: 'center',
                        alignItems: 'center',
                        borderRadius: radii.control,
                        backgroundColor: selected ? c.accent : pressed ? c.surface2 : 'transparent',
                      })}
                    >
                      <Text
                        style={{
                          color: selected ? c.accentForeground : c.foreground,
                          fontSize: 14,
                        }}
                      >
                        {n}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
        </OverlayMenu>
      </View>
    </View>
  );
}
