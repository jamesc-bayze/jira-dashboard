import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { OperationScope } from '../shared/operations';
import {
  fieldIds,
  names,
  normalizeValue,
  type FieldChange,
  type EditField,
  type FieldChoice,
} from '../shared/field-edits';

const meta = z.object({
  required: z.boolean(),
  operations: z.array(z.string()),
  allowedValues: z.array(z.unknown()).optional(),
});
const user = z.object({
  accountId: z.string().min(1),
  displayName: z.string(),
  active: z.boolean().optional(),
});
const priority = z.object({ id: z.string(), name: z.string() });
export function userChoices(raw: unknown): FieldChoice[] {
  return z
    .array(user)
    .parse(raw)
    .filter((u) => u.active !== false)
    .map((u) => ({ value: u.accountId, label: u.displayName }));
}
export interface EditAdapter {
  read(): Promise<{ values: Record<string, unknown>; metadata: Record<string, unknown> }>;
  users?: (query: string, accountId?: string) => Promise<FieldChoice[]>;
  save(fields: Record<string, unknown>): Promise<void>;
}
export function fieldReview(scope: OperationScope, key: string, id: string, value: string) {
  return createHash('sha256')
    .update(JSON.stringify([scope.site, scope.accountId, scope.revision, key, id, value]))
    .digest('hex');
}
export async function inspectFields(adapter: EditAdapter, scope: OperationScope, key: string) {
  const { values, metadata } = await adapter.read();
  const fields: EditField[] = [];
  let note: string | undefined;
  for (const id of fieldIds) {
    if (!Object.hasOwn(values, id) || !metadata[id]) continue;
    const definition = meta.parse(metadata[id]);
    if (!definition.operations.includes('set')) continue;
    let choices: FieldChoice[] = [],
      value: string,
      display: string;
    if (id === 'priority') {
      choices = z
        .array(priority)
        .parse(definition.allowedValues ?? [])
        .map((p) => ({ value: p.id, label: p.name }));
      if (!choices.length) continue;
      const current = priority.nullable().parse(values[id]);
      value = current?.id ?? '';
      display = current?.name ?? '';
    } else if (id === 'assignee') {
      choices = userChoices(definition.allowedValues ?? []);
      if (!adapter.users && !choices.length) {
        note =
          'This connection does not list assignable users for this issue. Change the assignee in Jira.';
        continue;
      }
      const current = user.nullable().parse(values[id]);
      value = current?.accountId ?? '';
      display = current?.displayName ?? '';
    } else {
      value =
        id === 'labels'
          ? normalizeValue(id, z.array(z.string()).parse(values[id]).join(' '))
          : (z.string().nullable().parse(values[id]) ?? '');
      display = value;
    }
    const review = fieldReview(scope, key, id, value);
    fields.push({ id, value, display, choices, required: definition.required, review });
  }
  return { fields, note };
}

export async function prepareFieldEdit(
  adapter: EditAdapter,
  scope: OperationScope,
  key: string,
  changes: FieldChange[],
) {
  const fresh = await inspectFields(adapter, scope, key);
  const payload: Record<string, unknown> = {};
  for (const change of changes) {
    const { id } = change,
      field = fresh.fields.find((f) => f.id === id);
    if (!field || field.review !== change.review)
      throw Error(
        names[id] +
          ' changed in Jira or is no longer editable. Reload fields and review your change.',
      );
    if (Object.hasOwn(payload, id)) throw Error('Repeated field change.');
    const value = normalizeValue(id, change.value);
    if (value === field.value) continue;
    if (!value && (field.required || id === 'summary')) throw Error(names[id] + ' is required.');
    if (
      id === 'duedate' &&
      value &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        new Date(value + 'T00:00:00Z').toJSON()?.slice(0, 10) !== value)
    )
      throw Error('Enter a valid due date in YYYY-MM-DD format.');
    if (id === 'priority' && value && !field.choices.some((c) => c.value === value))
      throw Error('Priority is no longer available. Reload fields.');
    if (id === 'assignee' && value && !field.choices.some((c) => c.value === value)) {
      const users = await adapter.users?.(change.label ?? value, value);
      if (!users?.some((u) => u.value === value))
        throw Error('This user is no longer assignable to the issue. Reload fields.');
    }
    if (id === 'labels') payload[id] = value ? value.split(' ') : [];
    else if (id === 'priority') payload[id] = value ? { id: value } : null;
    else if (id === 'assignee') payload[id] = value ? { accountId: value } : null;
    else payload[id] = value || null;
  }
  if (!Object.keys(payload).length) throw Error('There are no changed fields to save.');
  return () => adapter.save(payload);
}
export function verifySavedFields(
  values: Record<string, unknown>,
  payload: Record<string, unknown>,
) {
  for (const [id, expected] of Object.entries(payload)) {
    let actual = values[id];
    if (id === 'priority' && actual) actual = { id: priority.parse(actual).id };
    if (id === 'assignee' && actual) actual = { accountId: user.parse(actual).accountId };
    if (id === 'labels' && Array.isArray(actual)) actual = [...actual].sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw Error('Jira field update could not be confirmed. Check the issue before retrying.');
  }
}
