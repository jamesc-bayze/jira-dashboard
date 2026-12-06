import { MoveDiagnostics } from './move-diagnostics';
import { IconAction } from './icon-action';
import { useOperations, operationId } from './operations';
import { unresolvedOperation, operationMessage, type OperationReceipt } from '../shared/operations';
import { radii, columnGeometry } from './radii';
import type { TransitionField } from '../shared/transition-fields';
import { openExternal } from './web';
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  createElement,
  type ReactNode,
} from 'react';
import { Platform, View, Text, Pressable } from 'react-native';
import { TransitionDialog } from './transition-dialog';
import { useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import { readMoves, moveIssue } from '../shared/moves';
type Option = {
  statusName?: string;
  id: string;
  name: string;
  statusId: string;
  column: string;
  development: boolean;
  existingWorkspace?: boolean;
  required: string[];
  destinations?: { projectId: string; name: string }[];
  fields?: TransitionField[];
};
type MoveContext = {
  begin: (key: string, statusId: string, existingWorkspace: boolean) => void;
  drop: (statuses: string[]) => void;
  cancel: () => void;
  allowed: (statuses: string[]) => boolean;
  busy: boolean;
  locked: (key: string) => boolean;
  issueKey: string;
  dragging: boolean;
  end: () => void;
};
const Context = createContext<MoveContext>({
  begin: () => {},
  drop: () => {},
  cancel: () => {},
  allowed: () => false,
  busy: false,
  locked: () => false,
  issueKey: '',
  dragging: false,
  end: () => {},
});
function TransitionChoice({
  option,
  theme,
  disabled,
  onPress,
}: {
  option: Option;
  theme: PluginScreenProps['theme'];
  disabled: boolean;
  onPress: () => void;
}) {
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false);
  const c = theme.colors;
  const label =
    option.statusName && option.statusName !== option.name
      ? option.name + ' → ' + option.statusName
      : option.name;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Choose transition: ${label}`}
      accessibilityHint="Review this transition before confirming the move."
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: 200,
        minWidth: 0,
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderWidth: 1,
        borderColor: focused ? c.accent : c.border,
        borderRadius: radii.control,
        backgroundColor: hovered || focused || pressed ? c.surface2 : c.surface0,
        opacity: disabled ? 0.5 : 1,
      })}
    >
      <Icon name="ArrowRight" size={18} color={c.accent} />
      <Text style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 20, color: c.foreground }}>
        {label}
      </Text>
      <Icon name="ChevronRight" size={16} color={c.foregroundMuted} />
    </Pressable>
  );
}
export function BoardMoves({
  children,
  sprintId,
  theme,
  onChanged,
  onOptimistic,
  site,
  disabled = false,
}: {
  disabled?: boolean;
  children: ReactNode;
  site: string;
  sprintId: number;
  theme: PluginScreenProps['theme'];
  onChanged: () => void;
  onOptimistic: (key: string, statusId: string | undefined, pending?: boolean) => void;
}) {
  const read = useRpc(readMoves),
    move = useRpc(moveIssue),
    operations = useOperations();
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set());
  const pending = useRef(new Set<string>());
  const lock = (key: string, value: boolean) => {
    if (value) pending.current.add(key);
    else pending.current.delete(key);
    setPendingKeys(new Set(pending.current));
  };
  const locked = (key: string) =>
    pendingKeys.has(key) ||
    operations.feed.receipts.some(
      (r) => r.issueKey === key && r.kind === 'move' && unresolvedOperation(r),
    );
  type Job = {
    key: string;
    sourceStatus: string;
    optimistic: boolean;
    id: string;
    generation: number;
  };
  const selectedJob = useRef<Job | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const [key, setKey] = useState(''),
    [options, setOptions] = useState<Option[]>([]),
    [targets, setTargets] = useState<string[]>();
  const busy = pendingKeys.has(key);
  const [message, setMessage] = useState('');
  const [panelWidth, setPanelWidth] = useState(0);
  const wide = panelWidth >= 900;
  const [projectId, setProjectId] = useState<string>();
  const [selected, setSelected] = useState<Option>();
  const [values, setValues] = useState<Record<string, string>>({});
  const sourceStatus = useRef('');
  const existingWorkspace = useRef(false);
  const optimistic = useRef(false);
  const generation = useRef(0);
  const latest = useRef({ key: '', options: [] as Option[] });
  function begin(issueKey: string, statusId: string, linked: boolean) {
    if (disabled || pending.current.has(issueKey) || locked(issueKey)) return;
    setDragging(true);
    sourceStatus.current = statusId;
    existingWorkspace.current = linked;
    optimistic.current = false;
    setProjectId(undefined);
    ++generation.current;
    setKey(issueKey);
    setOptions([]);
    setTargets(undefined);
    setSelected(undefined);
    setValues({});
    setMessage('Choose a destination column.');
    latest.current = { key: issueKey, options: [] };
  }
  function rollback(job: Job) {
    if (job.optimistic) {
      onOptimistic(job.key, undefined);
      job.optimistic = false;
    }
  }
  async function resolve(ids: string[], job: Job) {
    lock(job.key, true);
    setTargets(ids);
    setMessage(
      job.optimistic ? 'Moving issue… Waiting for Jira.' : 'Checking this move with Jira…',
    );
    try {
      const choices = (await read({ key: job.key, sprintId })).filter((o) =>
        ids.includes(o.statusId),
      );
      if (
        choices.length === 1 &&
        choices[0].existingWorkspace &&
        !choices[0].development &&
        !choices[0].required.length &&
        !choices[0].fields?.length
      ) {
        await execute(choices[0], true, job);
        return;
      }
      rollback(job);
      if (job.generation !== generation.current) {
        operations.record({
          id: job.id,
          issueKey: job.key,
          kind: 'move',
          state: 'cancelled',
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        return;
      }
      latest.current.options = choices;
      setOptions(choices);
      selectedJob.current = job;
      setMessage(
        choices.length
          ? ''
          : 'Jira offers no transition to this column from the current status. The issue remains in its original position.',
      );
      if (choices.length === 1) {
        setSelected(choices[0]);
        setValues({});
      }
    } catch (e) {
      rollback(job);
      if (job.generation === generation.current)
        setMessage(
          (e instanceof Error ? e.message : String(e))
            .replace(/^.*?Request failed: /, '')
            .replace(/\s+requestType=.*$/, ''),
        );
    } finally {
      lock(job.key, false);
    }
  }
  async function execute(option: Option, direct = false, job = selectedJob.current) {
    if (!job || (pending.current.has(job.key) && !direct)) return;
    const current = () => job.generation === generation.current;
    const base: OperationReceipt = {
      id: job.id,
      issueKey: job.key,
      kind: 'move',
      state: 'queued',
      sourceStatusId: job.sourceStatus,
      targetStatusId: option.statusId,
      createdAt: Date.now(),
      updatedAt: 0,
    };
    operations.record(base);
    lock(job.key, true);
    if (!direct) setSelected(undefined);
    if (current()) setMessage(job.optimistic ? 'Moving issue… Waiting for Jira.' : '');
    try {
      const result = await move({
        key: job.key,
        sprintId,
        operationId: job.id,
        connectionRevision: operations.revision || undefined,
        sourceStatusId: job.sourceStatus,
        transitionId: option.id,
        statusId: option.statusId,
        fields: direct ? {} : values,
        ...(option.existingWorkspace ? { jiraOnly: true } : {}),
        ...(projectId ? { projectId } : {}),
      });
      const receipt = result.operation ?? {
        ...base,
        state: 'confirmed' as const,
        updatedAt: Date.now(),
      };
      operations.record(receipt);
      if (receipt.state === 'confirmed') {
        onOptimistic(job.key, option.statusId, false);
        job.optimistic = false;
        if (current()) {
          setOptions([]);
          latest.current.options = [];
          setSelected(undefined);
          setMessage(result.warning ?? 'Issue moved.');
        }
      } else if (receipt.state === 'failed' || receipt.state === 'cancelled') {
        rollback(job);
        if (current()) {
          setMessage(result.errorMessage ?? operationMessage(receipt));
          if (direct) setSelected(undefined);
          else {
            job.id = operationId();
            setSelected(option);
          }
        }
      } else if (current()) {
        setSelected(undefined);
        setMessage(operationMessage(receipt));
      }
    } catch (e) {
      // A lost RPC response does not prove that the host/Jira rejected the write.
      operations.record({ ...base, state: 'unknown', code: 'delivery' });
      if (current()) {
        setSelected(undefined);
        setMessage('Outcome unknown. Check Jira operations before trying again.');
      }
    } finally {
      lock(job.key, false);
      operations.refresh();
      onChanged();
    }
  }
  const allowed = (_ids: string[]) =>
    !disabled &&
    !!latest.current.key &&
    !pending.current.has(latest.current.key) &&
    !locked(latest.current.key);
  function drop(ids: string[]) {
    setDragging(false);
    if (!allowed(ids)) return;
    if (ids.includes(sourceStatus.current)) {
      cancel();
      return;
    }
    const job: Job = {
      key: latest.current.key,
      sourceStatus: sourceStatus.current,
      optimistic: existingWorkspace.current && ids.length > 0,
      id: operationId(),
      generation: generation.current,
    };
    if (job.optimistic) onOptimistic(job.key, ids[0]);
    void resolve(ids, job);
  }
  function cancel() {
    if (busy) return;
    ++generation.current;
    setSelected(undefined);
    setKey('');
    setOptions([]);
    setMessage('');
    latest.current = { key: '', options: [] };
  }
  const controls = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 0 }}>
      <IconAction
        dense
        theme={theme}
        role="link"
        label={`Open ${key} in Jira`}
        tooltip="Open in Jira"
        icon="ExternalLink"
        onPress={() => void openExternal(site + '/browse/' + key)}
      />
      <IconAction
        dense
        theme={theme}
        label="Dismiss move status"
        icon="X"
        disabled={busy}
        onPress={cancel}
      />
    </View>
  );
  const choices = options.length > 1;
  return (
    <Context.Provider
      value={{
        begin,
        drop,
        cancel,
        allowed,
        busy: disabled,
        locked,
        issueKey: key,
        dragging,
        end: () => setDragging(false),
      }}
    >
      {key && targets ? (
        <View
          testID="move-status-panel"
          onLayout={(event) => setPanelWidth(event.nativeEvent.layout.width)}
          style={{
            width: '100%',
            paddingHorizontal: 12,
            paddingVertical: 8,
            gap: 10,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: radii.surface,
            backgroundColor: theme.colors.surface1,
            flexDirection: choices && wide ? 'row' : 'column',
            alignItems: choices && wide ? 'center' : undefined,
          }}
        >
          {choices ? (
            <>
              <View
                style={{
                  flex: wide ? 1 : undefined,
                  maxWidth: wide ? 460 : undefined,
                  minWidth: 0,
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text
                    accessibilityRole="header"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: 14,
                      lineHeight: 20,
                      color: theme.colors.foreground,
                    }}
                  >
                    {key} · Choose a transition
                  </Text>
                  {!wide ? controls : null}
                </View>
                <Text style={{ fontSize: 12, lineHeight: 18, color: theme.colors.foregroundMuted }}>
                  To {options[0].column} · Review before confirming
                </Text>
                {message ? (
                  <Text
                    accessibilityRole="alert"
                    style={{ fontSize: 13, lineHeight: 19, color: theme.colors.foregroundMuted }}
                  >
                    {message}
                  </Text>
                ) : null}
              </View>
              <View
                style={{
                  flex: wide ? 1 : undefined,
                  minWidth: 0,
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                {options.map((o) => (
                  <TransitionChoice
                    key={o.id}
                    option={o}
                    theme={theme}
                    disabled={busy}
                    onPress={() => {
                      setProjectId(undefined);
                      setSelected(o);
                      setValues({});
                      setMessage('');
                    }}
                  />
                ))}
              </View>
              {wide ? controls : null}
            </>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="Info" size={16} color={theme.colors.foregroundMuted} />
              <Text
                accessibilityRole={message ? 'alert' : undefined}
                style={{
                  flex: 1,
                  minWidth: 0,
                  color: theme.colors.foregroundMuted,
                  fontSize: 13,
                  lineHeight: 19,
                }}
              >
                <Text style={{ color: theme.colors.foreground }}>{key}</Text>
                {message ? ' · ' + message : ''}
              </Text>
              {controls}
            </View>
          )}
          {!busy && !choices && message && message !== 'Issue moved.' ? (
            <MoveDiagnostics
              key={key}
              issueKey={key}
              sprintId={sprintId}
              status={sourceStatus.current}
              targets={targets}
              scope={JSON.stringify([site, operations.revision])}
              theme={theme}
              openJira={() => void openExternal(site + '/browse/' + key)}
            />
          ) : null}
        </View>
      ) : null}
      {selected ? (
        <TransitionDialog
          destinations={selected.destinations}
          projectId={projectId}
          onProjectChange={setProjectId}
          theme={theme}
          issueKey={key}
          site={site}
          column={selected.statusName ?? selected.column}
          development={selected.development}
          fields={selected.fields ?? []}
          values={values}
          message={message}
          busy={busy}
          onChange={(id, value) => setValues((v) => ({ ...v, [id]: value }))}
          onClose={() => setSelected(undefined)}
          onConfirm={() => void execute(selected)}
        />
      ) : null}
      {children}
    </Context.Provider>
  );
}
export function DragIssue({
  issueKey,
  statusId,
  existingWorkspace = false,
  children,
}: {
  issueKey: string;
  statusId: string;
  existingWorkspace?: boolean;
  children: ReactNode;
}) {
  const moves = useContext(Context);
  if (Platform.OS !== 'web') return <>{children}</>;
  return createElement(
    'div',
    {
      draggable: !moves.busy && !moves.locked(issueKey),
      onDragEnd: () => moves.end(),
      onDragStart: (event: any) => {
        event.dataTransfer.setData('text/plain', issueKey);
        event.dataTransfer.effectAllowed = 'move';
        moves.begin(issueKey, statusId, existingWorkspace);
      },
    },
    children,
  );
}
export function DropColumn({
  statusIds,
  children,
  compact,
}: {
  statusIds: string[];
  children: (hovered: boolean) => ReactNode;
  compact: boolean;
}) {
  const moves = useContext(Context);
  const [hovered, setHovered] = useState(false);
  useEffect(() => {
    if (!moves.dragging) setHovered(false);
  }, [moves.dragging]);
  if (Platform.OS !== 'web') return <>{children(false)}</>;
  return createElement(
    'div',
    {
      style: {
        display: 'flex',
        flexDirection: 'column',
        borderRadius: columnGeometry.radius,
        flexShrink: 0,
        minHeight: 0,
        ...(compact ? { width: '100%' } : { height: '100%', overflow: 'hidden' }),
      },
      onDragLeave: (event: any) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHovered(false);
      },
      onDragOver: (event: any) => {
        if (moves.allowed(statusIds)) {
          event.preventDefault();
          setHovered(true);
          event.dataTransfer.dropEffect = 'move';
        }
      },
      onDrop: (event: any) => {
        setHovered(false);
        event.preventDefault();
        if (event.dataTransfer.getData('text/plain') === moves.issueKey) moves.drop(statusIds);
      },
    },
    children(hovered && moves.dragging),
  );
}
