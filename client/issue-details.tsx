import { FieldEditor } from './field-editor';
import { MoveDiagnostics } from './move-diagnostics';
import { type } from './design';
import { OperationFeedback } from './operations';
import { FocusScope } from './focus-scope';
import { IconAction } from './icon-action';
import { IssueMeta } from './issue-meta';
import type { WorkspaceActivity } from '../shared/workspace-activity';
import { radii } from './radii';
import { IssueNavigation, type IssueNavigationProps } from './issue-navigation';
import { WorkspaceActivityDetails } from './workspace-activity';
import { useReducedMotion } from './motion';
import { IssueRelationships } from './issue-relationships';
import { DetailsPanel } from './details-panel';
import { IssueFields } from './issue-fields';
import { StartWork } from './start-work';
import { canStartWork } from '../shared/work-eligibility';
import { JiraContent } from './jira-content';
import { SectionHeading } from './section-heading';
import { useState } from 'react';
import { IssueAttachments } from './attachments';
import { IssueWorklogs } from './worklogs';
import { IssueComments } from './comments';
import { Icon } from '@getpaseo/plugin/client/ui';
import { useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { useQuery } from '@tanstack/react-query';
import {
  Modal as NativeModal,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import type { ReactNode } from 'react';
import { readIssueDetails, type Issue } from '../shared/contracts';
import { Action, Feedback } from './settings-ui';
export function IssueDetails({
  activity,
  issueNavigation,
  startAvailable = true,
  contentAvailable = true,
  readOnly = false,
  connectionRevision = '',
  issue,
  sprintId,
  theme,
  onClose,
  onOpenJira,
  hostId,
  navigation,
  mappingReady,
  onConfigureMapping,
  onStarted,
  presentation = 'modal',
  panelWidth = 480,
  panelCollapsed = false,
  onTogglePanel = onClose,
  onResizePanel = () => {},
}: {
  activity?: WorkspaceActivity;
  issueNavigation?: IssueNavigationProps;
  startAvailable?: boolean;
  contentAvailable?: boolean;
  readOnly?: boolean;
  connectionRevision?: string;
  presentation?: 'modal' | 'panel' | 'fullscreen';
  panelWidth?: number;
  panelCollapsed?: boolean;
  onTogglePanel?: () => void;
  onResizePanel?: (width: number) => void;
  navigation: PluginScreenProps['navigation'];
  mappingReady: boolean;
  onConfigureMapping?: () => void;
  onStarted: () => void;
  hostId: string;
  issue: Issue;
  sprintId: number;
  theme: PluginScreenProps['theme'];
  onClose: () => void;
  onOpenJira: () => void;
}) {
  const [descriptionExpanded, setDescriptionExpanded] = useState(true);
  const read = useRpc(readIssueDetails);
  const query = useQuery({
    queryKey: ['jira-issue-details', hostId, connectionRevision, issue.key, sprintId],
    queryFn: () => read({ key: issue.key, sprintId }),
    retry: false,
  });
  const c = theme.colors;
  const { width } = useWindowDimensions();
  const wide = presentation === 'modal' && width >= 760;
  return (
    <DetailsShell
      panelCollapsed={panelCollapsed}
      onTogglePanel={onTogglePanel}
      onResizePanel={onResizePanel}
      presentation={presentation}
      panelWidth={panelWidth}
      issueKey={issue.key}
      theme={theme}
      onClose={onClose}
    >
      {issueNavigation ? <IssueNavigation {...issueNavigation} theme={theme} /> : null}
      <Text selectable style={{ color: c.foreground, ...type.title }}>
        {issue.summary}
      </Text>
      <OperationFeedback issueKey={issue.key} theme={theme} />
      <StartWork
        activity={activity}
        showLabel
        linkedWorkspace={issue.linkedWorkspace}
        canStart={startAvailable && canStartWork(issue)}
        mappingReady={mappingReady}
        onConfigureMapping={startAvailable ? onConfigureMapping : undefined}
        theme={theme}
        navigation={navigation}
        issueKey={issue.key}
        sprintId={sprintId}
        onStarted={onStarted}
        footer={
          <IssueMeta grow issue={issue} theme={theme}>
            <IconAction
              dense
              role="link"
              theme={theme}
              label="Open in Jira"
              icon="ExternalLink"
              align="left"
              onPress={onOpenJira}
            />
          </IssueMeta>
        }
      />
      <MoveDiagnostics
        issueKey={issue.key}
        sprintId={sprintId}
        status={issue.status}
        scope={JSON.stringify([hostId, connectionRevision])}
        disabled={readOnly}
        theme={theme}
        openJira={onOpenJira}
      />
      <WorkspaceActivityDetails
        link={issue.linkedWorkspace}
        hostId={hostId}
        theme={theme}
        navigation={navigation}
      />
      <View
        style={{
          flexDirection: wide ? 'row' : 'column',
          gap: wide ? 24 : 12,
          alignItems: 'flex-start',
        }}
      >
        <View
          style={{
            gap: 12,
            flex: wide ? 1 : undefined,
            width: wide ? undefined : '100%',
            minWidth: 0,
          }}
        >
          <View style={{ flexDirection: 'row' }}>
            <SectionHeading
              title="Description"
              icon="FileText"
              theme={theme}
              expanded={descriptionExpanded}
              onPress={() => setDescriptionExpanded(!descriptionExpanded)}
            />
          </View>
          <View style={{ display: descriptionExpanded ? 'flex' : 'none', gap: 12 }}>
            {query.isPending ? (
              <Feedback theme={theme} kind="loading">
                Loading issue details…
              </Feedback>
            ) : query.error ? (
              <View>
                <Text accessibilityRole="alert" style={{ color: c.statusDanger }}>
                  {query.error.message
                    .replace(/^Request failed: /, '')
                    .replace(/\s+requestType=.*$/, '')}
                </Text>
                <Action
                  theme={theme}
                  icon="RefreshCw"
                  label="Retry"
                  onPress={() => void query.refetch()}
                />
              </View>
            ) : (
              <JiraContent
                onOpenJira={onOpenJira}
                blocks={query.data?.richDescription ?? []}
                theme={theme}
              />
            )}
          </View>
          {query.data ? (
            <IssueRelationships value={query.data.relationships} theme={theme} />
          ) : null}
          {contentAvailable ? (
            <>
              <IssueAttachments
                readOnly={readOnly}
                connectionRevision={connectionRevision}
                issueKey={issue.key}
                hostId={hostId}
                theme={theme}
              />
              <IssueWorklogs
                key={JSON.stringify([hostId, connectionRevision, issue.key])}
                issueKey={issue.key}
                hostId={hostId}
                revision={connectionRevision ?? ''}
                readOnly={readOnly}
                theme={theme}
              />
              <IssueComments
                readOnly={readOnly}
                connectionRevision={connectionRevision}
                issueKey={issue.key}
                hostId={hostId}
                theme={theme}
              />
            </>
          ) : null}
        </View>
        <View
          style={{
            padding: wide ? 16 : 0,
            paddingTop: 16,
            borderRadius: wide ? radii.card : 0,
            backgroundColor: wide ? c.surface1 : 'transparent',
            borderTopWidth: wide ? 0 : 1,
            borderTopColor: c.border,
            width: wide ? 300 : '100%',
            gap: 16,
            flexShrink: 0,
          }}
        >
          {readOnly ? (
            <>
              <Text style={{ color: c.foreground, fontSize: 16, fontWeight: '400' }}>
                Jira fields
              </Text>
              <IssueFields issue={issue} details={query.data} theme={theme} />
            </>
          ) : (
            <FieldEditor
              key={JSON.stringify([hostId, connectionRevision, issue.key])}
              issueKey={issue.key}
              hostId={hostId}
              revision={connectionRevision}
              theme={theme}
            >
              <IssueFields issue={issue} details={query.data} theme={theme} />
            </FieldEditor>
          )}
        </View>
      </View>
    </DetailsShell>
  );
}
function DetailsShell({
  issueKey,
  theme,
  onClose,
  children,
  presentation,
  panelWidth,
  panelCollapsed,
  onTogglePanel,
  onResizePanel,
}: {
  panelCollapsed: boolean;
  onTogglePanel: () => void;
  onResizePanel: (width: number) => void;
  presentation: 'modal' | 'panel' | 'fullscreen';
  panelWidth: number;
  issueKey: string;
  theme: PluginScreenProps['theme'];
  onClose: () => void;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const c = theme.colors;
  if (presentation === 'panel')
    return (
      <DetailsPanel
        theme={theme}
        issueKey={issueKey}
        width={panelWidth}
        collapsed={panelCollapsed}
        onToggle={onTogglePanel}
        onResize={onResizePanel}
      >
        {children}
      </DetailsPanel>
    );
  if (width < 760 || presentation === 'fullscreen')
    return (
      <NativeModal
        visible
        presentationStyle="fullScreen"
        animationType={reduced ? 'none' : 'slide'}
        onRequestClose={onClose}
      >
        <FocusScope theme={theme}>
          <SafeAreaView style={{ flex: 1, backgroundColor: c.surface0 }}>
            <View accessibilityViewIsModal style={{ flex: 1, minHeight: 0 }}>
              <View
                style={{
                  paddingLeft: 16,
                  paddingRight: 8,
                  paddingVertical: 6,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderBottomWidth: 1,
                  borderBottomColor: c.border,
                  flexShrink: 0,
                }}
              >
                <Icon name="FileText" size={18} color={c.accent} />
                <Text
                  accessibilityRole="header"
                  style={{ color: c.foreground, fontSize: 15, fontWeight: '400', flex: 1 }}
                >
                  {issueKey}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close issue details"
                  onPress={onClose}
                  style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Icon name="X" size={20} color={c.foregroundMuted} />
                </Pressable>
              </View>
              <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={{ flex: 1, minHeight: 0 }}
              >
                <ScrollView
                  testID="details-mobile-scroll"
                  style={{ flex: 1 }}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ padding: 16, gap: 16, alignItems: 'stretch' }}
                >
                  {children}
                </ScrollView>
              </KeyboardAvoidingView>
            </View>
          </SafeAreaView>
        </FocusScope>
      </NativeModal>
    );
  return (
    <NativeModal
      visible
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
    >
      <FocusScope theme={theme}>
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.6)',
            padding: 24,
          }}
        >
          <Pressable
            accessibilityLabel="Dismiss issue details"
            onPress={onClose}
            style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }}
          />
          <View
            accessibilityViewIsModal
            style={{
              width: Math.min(1180, width - 48),
              maxHeight: height - 48,
              backgroundColor: c.surface0,
              borderRadius: radii.overlay,
              borderWidth: 1,
              borderColor: c.border,
              overflow: 'hidden',
            }}
          >
            <View
              style={{
                paddingHorizontal: 20,
                paddingVertical: 8,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                borderBottomWidth: 1,
                borderBottomColor: c.border,
              }}
            >
              <Icon name="FileText" size={18} color={c.accent} />
              <Text
                accessibilityRole="header"
                style={{ color: c.foreground, fontSize: 15, fontWeight: '400', flex: 1 }}
              >
                {issueKey}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close issue details"
                onPress={onClose}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="X" size={20} color={c.foregroundMuted} />
              </Pressable>
            </View>
            <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 20, gap: 16 }}>
              {children}
            </ScrollView>
          </View>
        </View>
      </FocusScope>
    </NativeModal>
  );
}
