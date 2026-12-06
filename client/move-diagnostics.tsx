import { useState } from 'react';
import { Text, View } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { useQuery } from '@tanstack/react-query';
import { readMoves } from '../shared/moves';
import { Action, type SettingsTheme } from './settings-ui';

export function MoveDiagnostics({
  issueKey,
  sprintId,
  status,
  targets,
  disabled,
  theme,
  openJira,
  scope,
}: {
  issueKey: string;
  sprintId: number;
  status: string;
  targets?: string[];
  disabled?: boolean;
  theme: SettingsTheme;
  openJira: () => void;
  scope: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const discover = useRpc(readMoves);
  const query = useQuery({
    queryKey: ['jira-move-diagnostics', scope, issueKey, sprintId, status, targets],
    queryFn: () => discover({ key: issueKey, sprintId }),
    enabled: expanded && !disabled,
    retry: false,
  });
  const choices = query.data?.filter((option) => !targets || targets.includes(option.statusId));
  return (
    <View style={{ gap: 4 }}>
      <Action
        theme={theme}
        icon="Info"
        label="Why can't I move this issue?"
        onPress={() => setExpanded(!expanded)}
      />
      {expanded ? (
        <View style={{ gap: 4 }}>
          <Text style={{ color: theme.colors.foreground }}>Current status · {status}</Text>
          <Text style={{ color: theme.colors.foregroundMuted }}>
            {disabled
              ? 'Jira changes are disabled. Review write access in connection settings.'
              : query.isFetching
                ? 'Checking advertised transitions…'
                : query.isError
                  ? 'Transition data and issue permissions could not be verified.'
                  : choices?.length
                    ? 'Advertised transitions · ' + choices.length
                    : 'Jira advertised no transition to the requested board destination.'}
          </Text>
          {!disabled &&
            !query.isError &&
            choices?.map((choice) => (
              <Text key={choice.id} style={{ color: theme.colors.foreground }}>
                {choice.name} → {choice.column}
                {choice.fields
                  ?.filter((field) => field.required)
                  .map(
                    (field) =>
                      ' · ' +
                      field.name +
                      (field.kind === 'unsupported' ? ' (complete in Jira)' : ' (required)'),
                  )
                  .join('')}
              </Text>
            ))}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {!disabled ? (
              <Action
                theme={theme}
                icon="RefreshCw"
                label="Refresh transitions"
                disabled={query.isFetching}
                onPress={() => void query.refetch()}
              />
            ) : null}
            <Action theme={theme} icon="ExternalLink" label="Open in Jira" onPress={openJira} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
