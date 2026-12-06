import { Platform, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import type { SettingsTheme } from './settings-ui';
import { radii } from './radii';

// Shared control roles. Card content keeps its existing compact density.
export const ui = { dense: 32, control: 36, touch: 44, icon: 16, gap: 8, sectionGap: 16 } as const;
export const type = {
  meta: { fontSize: 12, lineHeight: 16, fontWeight: '400' },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
  section: { fontSize: 16, lineHeight: 22, fontWeight: '400' },
  title: { fontSize: 20, lineHeight: 28, fontWeight: '400' },
} satisfies Record<string, TextStyle>;
export function useControlHeight(dense = false, compact = false) {
  const { width } = useWindowDimensions();
  return compact || Platform.OS !== 'web' || width < 760 ? ui.touch : dense ? ui.dense : ui.control;
}
export function fieldStyle(
  theme: SettingsTheme,
  height: number = ui.control,
): ViewStyle & TextStyle {
  return {
    ...type.body,
    minHeight: height,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: radii.control,
    backgroundColor: theme.colors.surface0,
    color: theme.colors.foreground,
  };
}
