import { DueDateInput } from './due-date-input';
import { useRef, useState, type ReactNode } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { useQuery } from '@tanstack/react-query';
import { fieldStyle } from './design';
import { Action, Feedback, type SettingsTheme } from './settings-ui';
import { ResponsiveSelect } from './responsive-select';
import { useOperations, operationId } from './operations';
import { operationMessage, unresolvedOperation, type OperationReceipt } from '../shared/operations';
import {
  names,
  normalizeValue,
  readEditFields,
  saveEditFields,
  findAssignees,
  type FieldChoice,
  type EditField,
  type FieldId,
} from '../shared/field-edits';

type Props = { issueKey: string; revision: string; hostId: string; theme: SettingsTheme };
function Assignee({
  field,
  value,
  onChange,
  disabled,
  issueKey,
  revision,
  hostId,
  theme,
}: Props & {
  field: EditField;
  value: FieldChoice;
  onChange: (choice: FieldChoice) => void;
  disabled: boolean;
}) {
  const lookup = useRpc(findAssignees);
  const [search, setSearch] = useState('');
  const query = search.trim();
  const results = useQuery({
    queryKey: ['jira-edit-users', hostId, revision, issueKey, query],
    queryFn: () => lookup({ key: issueKey, revision, query }),
    enabled: !field.choices.length && query.length >= 2,
    retry: false,
  });
  const local = [
    ...(!field.required ? [{ value: '', label: 'Unassigned' }] : []),
    ...(value.value ? [value] : []),
    ...field.choices,
  ];
  const matches = local.filter((choice) =>
    choice.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
  );
  const options = [
    ...new Map(
      [...matches, ...(results.data ?? [])].map((choice) => [choice.value, choice]),
    ).values(),
  ];
  const hint = results.error
    ? results.error.message
    : results.isFetching
      ? 'Searching…'
      : !field.choices.length && query.length < 2
        ? 'Type at least two characters to search.'
        : !options.length
          ? 'No matching assignable users.'
          : '';
  return (
    <ResponsiveSelect
      compact
      theme={theme}
      label="Assignee"
      disabled={disabled}
      value={value.value}
      selectedLabel={value.label}
      options={options}
      onClose={() => setSearch('')}
      onValueChange={(id) => onChange(options.find((c) => c.value === id)!)}
      menuHeader={
        <View style={{ padding: 8, gap: 4 }}>
          <TextInput
            autoFocus
            accessibilityLabel="Find assignable users"
            placeholder="Find a user by name…"
            placeholderTextColor={theme.colors.foregroundMuted}
            value={search}
            onChangeText={setSearch}
            style={fieldStyle(theme)}
          />
          {hint ? (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: theme.colors.foregroundMuted, fontSize: 12 }}
            >
              {hint}
            </Text>
          ) : null}
        </View>
      }
    />
  );
}

export function FieldEditor({
  issueKey,
  revision,
  hostId,
  theme,
  children,
}: Props & { children: ReactNode }) {
  const read = useRpc(readEditFields),
    save = useRpc(saveEditFields),
    ops = useOperations();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const lock = useRef(false);
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof read>>>();
  const [draft, setDraft] = useState<Partial<Record<FieldId, string>>>({}),
    [user, setUser] = useState<FieldChoice>();
  const blocked = ops.feed.receipts.some(
    (r) => r.kind === 'fields' && r.issueKey === issueKey && unresolvedOperation(r),
  );
  async function load() {
    if (lock.current) return;
    lock.current = true;
    setOpen(true);
    setBusy(true);
    setMessage('');
    if (!open) setSnapshot(undefined);
    try {
      const next = await read({ key: issueKey, revision });
      setSnapshot(next);
      setDraft({});
      setUser(undefined);
    } catch (e) {
      setSnapshot(undefined);
      setMessage(e instanceof Error ? e.message : 'Could not load editable fields.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const changes = (snapshot?.fields ?? []).flatMap((f) => {
    const value = normalizeValue(f.id, draft[f.id] ?? f.value);
    return value === normalizeValue(f.id, f.value)
      ? []
      : [
          {
            id: f.id,
            value,
            review: f.review,
            ...(f.id === 'assignee' && user ? { label: user.label } : {}),
          },
        ];
  });
  async function submit() {
    if (lock.current || !changes.length || blocked) return;
    lock.current = true;
    setBusy(true);
    setMessage('');
    const intent: OperationReceipt = {
      kind: 'fields',
      id: operationId(),
      issueKey,
      state: 'queued',
      createdAt: Date.now(),
      updatedAt: 0,
    };
    ops.record(intent);
    try {
      const result = await save({ key: issueKey, revision, operationId: intent.id, changes });
      ops.record(result.operation);
      if (result.operation.state === 'confirmed') {
        setOpen(false);
      } else setMessage(result.errorMessage ?? operationMessage(result.operation));
    } catch {
      ops.record({ ...intent, state: 'unknown', code: 'delivery' });
      setMessage('Save outcome unknown. Check the issue in Jira before trying again.');
    } finally {
      lock.current = false;
      setBusy(false);
      ops.refresh();
    }
  }
  const set = (id: FieldId, value: string) => setDraft((current) => ({ ...current, [id]: value }));
  const c = theme.colors;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: c.foreground, fontSize: 14 }}>
          {open ? 'Edit Jira fields' : 'Jira fields'}
        </Text>
        {!open ? (
          <Action
            dense
            theme={theme}
            label="Edit fields"
            icon="Pencil"
            disabled={!revision || blocked}
            onPress={() => void load()}
          />
        ) : null}
      </View>
      {open ? (
        <>
          {busy && !snapshot ? (
            <Feedback theme={theme} kind="loading">
              Loading editable fields…
            </Feedback>
          ) : null}
          {message ? (
            <Feedback theme={theme} kind="error">
              {message}
            </Feedback>
          ) : null}
          {snapshot?.fields.map((f) => {
            const value = draft[f.id] ?? f.value;
            if (f.id === 'assignee')
              return (
                <Assignee
                  key={f.id}
                  issueKey={issueKey}
                  revision={revision}
                  hostId={hostId}
                  theme={theme}
                  field={f}
                  disabled={busy}
                  value={user ?? { value: f.value, label: f.display || 'Unassigned' }}
                  onChange={(choice) => {
                    setUser(choice);
                    set(f.id, choice.value);
                  }}
                />
              );
            if (f.id === 'priority') {
              const options = [...f.choices];
              if (f.value && !options.some((o) => o.value === f.value))
                options.unshift({ value: f.value, label: f.display });
              if (!f.required) options.unshift({ value: '', label: 'None' });
              return (
                <ResponsiveSelect
                  key={f.id}
                  compact
                  label="Priority"
                  theme={theme}
                  disabled={busy}
                  options={options}
                  value={value}
                  onValueChange={(v) => set(f.id, v)}
                />
              );
            }
            if (f.id === 'duedate')
              return (
                <DueDateInput
                  key={f.id}
                  theme={theme}
                  value={value}
                  disabled={busy}
                  onChange={(v) => set('duedate', v)}
                />
              );
            const label = names[f.id];
            return (
              <View key={f.id} style={{ gap: 4 }}>
                <Text style={{ fontSize: 13, color: c.foreground }}>{label}</Text>
                <TextInput
                  accessibilityLabel={label}
                  editable={!busy}
                  value={value}
                  placeholder={f.id === 'labels' ? 'Separate labels with spaces' : label}
                  placeholderTextColor={c.foregroundMuted}
                  style={fieldStyle(theme)}
                  onChangeText={(v) => set(f.id, v)}
                />
              </View>
            );
          })}
          {snapshot && !snapshot.fields.length ? (
            <Text style={{ color: c.foregroundMuted }}>
              Jira offers no editable fields for this issue.
            </Text>
          ) : null}
          {snapshot?.note ? (
            <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{snapshot.note}</Text>
          ) : null}
          <View
            style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}
          >
            {message ? (
              <Action
                dense
                theme={theme}
                label="Reload fields"
                disabled={busy}
                onPress={() => void load()}
              />
            ) : null}
            <Action
              dense
              theme={theme}
              label="Cancel"
              disabled={busy}
              onPress={() => setOpen(false)}
            />
            <Action
              dense
              primary
              theme={theme}
              label="Save changes"
              disabled={busy || blocked || !changes.length}
              onPress={() => void submit()}
            />
          </View>
        </>
      ) : (
        children
      )}
    </View>
  );
}
