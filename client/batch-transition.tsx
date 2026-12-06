import { Pressable, Text, View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { radii } from './radii';
import type { ReviewedOption } from '../shared/moves';
import { transitionValues } from '../shared/transition-fields';
import { TransitionInputs } from './transition-dialog';
import type { SettingsTheme } from './settings-ui';

export type MoveReview = {
  sourceStatusId: string;
  sourceName: string;
  options: ReviewedOption[];
  selected: string;
  values: Record<string, string>;
};
export function selectedTransition(move: MoveReview) {
  return move.options.find((option) => option.review === move.selected);
}
function transitionLabel(option: ReviewedOption) {
  return option.name === option.statusName
    ? option.statusName
    : option.name + ' → ' + option.statusName;
}
export function describeMove(move: MoveReview): {
  state: 'Ready' | 'Needs input' | 'Unavailable';
  detail: string;
} {
  const option = selectedTransition(move);
  if (!option)
    return { state: 'Needs input', detail: 'From ' + move.sourceName + ' · Choose a transition' };
  const destination =
    move.sourceName +
    ' → ' +
    option.statusName +
    (option.name === option.statusName ? '' : ' · ' + option.name);
  const unsupported = option.fields.filter(
    (field) => field.required && field.kind === 'unsupported',
  );
  if (unsupported.length)
    return {
      state: 'Unavailable',
      detail: destination + ' · Complete in Jira: ' + unsupported.map((f) => f.name).join(', '),
    };
  const missing = option.fields
    .filter((field) => field.required && !move.values[field.id]?.trim())
    .map((field) => field.name);
  if (missing.length)
    return { state: 'Needs input', detail: destination + ' · Required: ' + missing.join(', ') };
  try {
    transitionValues(option.fields, move.values);
  } catch (error) {
    return {
      state: 'Needs input',
      detail:
        destination +
        ' · ' +
        (error instanceof Error ? error.message : 'Check the entered values.'),
    };
  }
  return { state: 'Ready', detail: destination };
}
export function BatchTransitionInputs({
  issueKey,
  move,
  theme,
  disabled,
  onChange,
  alwaysChoose = false,
}: {
  alwaysChoose?: boolean;
  issueKey: string;
  move: MoveReview;
  theme: SettingsTheme;
  disabled: boolean;
  onChange: (move: MoveReview) => void;
}) {
  const option = selectedTransition(move);
  return (
    <View style={{ gap: 6 }}>
      {alwaysChoose || move.options.length > 1 ? (
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={'Transition for ' + issueKey}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}
        >
          {move.options.map((choice) => {
            const checked = choice.review === move.selected;
            return (
              <Pressable
                key={choice.review}
                accessibilityRole="radio"
                accessibilityLabel={transitionLabel(choice)}
                aria-checked={checked}
                accessibilityState={{ checked, disabled }}
                disabled={disabled}
                onPress={() => {
                  if (!checked) onChange({ ...move, selected: choice.review, values: {} });
                }}
                style={({ pressed }) => ({
                  maxWidth: '100%',
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 36,
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                  borderRadius: radii.control,
                  borderWidth: 1,
                  borderColor: checked ? theme.colors.accent : theme.colors.border,
                  backgroundColor: pressed ? theme.colors.surface2 : theme.colors.surface0,
                })}
              >
                <Icon
                  name={checked ? 'CircleCheck' : 'Circle'}
                  size={14}
                  color={checked ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <Text style={{ flexShrink: 1, fontSize: 13, color: theme.colors.foreground }}>
                  {transitionLabel(choice)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {option ? (
        <TransitionInputs
          fields={option.fields.filter((field) => field.kind !== 'unsupported')}
          values={move.values}
          theme={theme}
          busy={disabled}
          onChange={(id, value) => onChange({ ...move, values: { ...move.values, [id]: value } })}
        />
      ) : null}
    </View>
  );
}
