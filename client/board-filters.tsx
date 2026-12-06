import { radii } from './radii';
import { IconAction } from './icon-action';
import { useState, useEffect, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import type { Issue } from '../shared/contracts';
import {
  emptyFilters,
  filterFields,
  filterOptions,
  type BoardFilters,
  type SavedView,
} from '../shared/board-filters';
import { Action, MenuItem, type SettingsTheme } from './settings-ui';
import { OverlayMenu } from './overlay-menu';
const labels = {
  labels: 'Label',
  priority: 'Priority',
  type: 'Issue type',
  parent: 'Parent',
  fixVersions: 'Version',
  activity: 'Activity',
};
function FilterMenu({
  theme,
  label,
  options,
  selected,
  onChange,
}: {
  theme: SettingsTheme;
  label: string;
  options: string[];
  selected: string[];
  onChange: (values: string[]) => void;
}) {
  const compact = useWindowDimensions().width < 760;
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState('');
  const c = theme.colors;
  const matches = options.filter((value) =>
    value.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <OverlayMenu
      theme={theme}
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) setQuery('');
      }}
      maxHeight={340}
      trigger={(toggle) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Filter by ${label}`}
          accessibilityState={{ expanded: open }}
          onPress={toggle}
          style={({ pressed }) => ({
            minHeight: compact ? 44 : 32,
            paddingHorizontal: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            borderRadius: radii.control,
            borderWidth: 1,
            borderColor: selected.length ? c.accent : c.border,
            backgroundColor: pressed ? c.surface2 : c.surface1,
          })}
        >
          <Text style={{ color: c.foreground, fontSize: 13 }}>{label}</Text>
          {selected.length ? (
            <Text style={{ color: c.accent, fontSize: 12, fontWeight: '400' }}>
              {selected.length}
            </Text>
          ) : null}
          <Icon name="ChevronDown" size={14} color={c.foregroundMuted} />
        </Pressable>
      )}
    >
      <View style={{ padding: 8, gap: 8 }}>
        <TextInput
          accessibilityLabel={`Search ${label} options`}
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${label.toLowerCase()}…`}
          placeholderTextColor={c.foregroundMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            minHeight: compact ? 44 : 32,
            paddingHorizontal: 10,
            borderRadius: radii.control,
            backgroundColor: c.surface0,
            color: c.foreground,
            fontSize: 13,
          }}
        />
        <Text style={{ color: c.foregroundMuted, fontSize: 11, paddingHorizontal: 4 }}>
          Select one or more · matches any
        </Text>
      </View>
      <ScrollView
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 196 }}
      >
        {matches.map((value) => (
          <Pressable
            key={value}
            accessibilityRole="checkbox"
            accessibilityLabel={`${label}: ${value}`}
            accessibilityState={{ checked: selected.includes(value) }}
            aria-checked={selected.includes(value)}
            onPress={() =>
              onChange(
                selected.includes(value)
                  ? selected.filter((v) => v !== value)
                  : [...selected, value],
              )
            }
            style={({ pressed }) => ({
              minHeight: compact ? 44 : 32,
              paddingHorizontal: 12,
              paddingVertical: 6,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: pressed ? c.surface2 : 'transparent',
            })}
          >
            <Icon
              name={selected.includes(value) ? 'SquareCheck' : 'Square'}
              size={16}
              color={selected.includes(value) ? c.accent : c.foregroundMuted}
            />
            <Text style={{ color: c.foreground, fontSize: 13, flex: 1 }}>{value}</Text>
          </Pressable>
        ))}
        {!matches.length ? (
          <Text style={{ padding: 12, color: c.foregroundMuted, fontSize: 13 }}>
            No matching options.
          </Text>
        ) : null}
      </ScrollView>
    </OverlayMenu>
  );
}
export function BoardFilterBar({
  theme,
  issues,
  filters,
  search,
  onChange,
  views,
  onSave,
  disabled,
  renderToolbar,
  resetKey,
}: {
  theme: SettingsTheme;
  issues: Issue[];
  filters: BoardFilters;
  search: string;
  onChange: (filters: BoardFilters, search: string) => void;
  views: SavedView[];
  onSave: (views: SavedView[]) => Promise<boolean>;
  disabled: boolean;
  resetKey?: string;
  renderToolbar?: (actions: ReactNode) => ReactNode;
}) {
  const compact = useWindowDimensions().width < 760;
  const [open, setOpen] = useState(false),
    [saving, setSaving] = useState(false),
    [viewsOpen, setViewsOpen] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const c = theme.colors;
  useEffect(() => {
    setOpen(false);
    setSaving(false);
    setViewsOpen(false);
    setName('');
    setError('');
  }, [resetKey]);
  const count = filterFields.reduce((n, f) => n + (filters[f]?.length ?? 0), 0);
  const activeCount = count + Number(!!search.trim());
  async function save(next: SavedView[]) {
    if (disabled || busy) return;
    setBusy(true);
    setError('');
    try {
      if (await onSave(next)) {
        setName('');
        setSaving(false);
      } else setError('Could not save views. Retry after refreshing settings.');
    } catch {
      setError('Could not save views. Retry after refreshing settings.');
    } finally {
      setBusy(false);
    }
  }
  const actions = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <OverlayMenu
        theme={theme}
        title="Filters"
        align="end"
        preferredWidth={760}
        maxHeight={520}
        open={open}
        onOpenChange={setOpen}
        trigger={(toggle) => (
          <IconAction
            dense
            theme={theme}
            label={open ? 'Hide filters' : `Filters${activeCount ? ` (${activeCount})` : ''}`}
            icon="Filter"
            badge={activeCount}
            onPress={toggle}
          />
        )}
      >
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
          Filter this board. Changes apply immediately.
        </Text>
        <ScrollView
          horizontal
          testID="filter-options"
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0 }}
          contentContainerStyle={{
            flexDirection: 'row',
            flexGrow: 1,
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: 8,
            paddingBottom: 4,
          }}
        >
          {filterFields.map((field) => (
            <FilterMenu
              key={field}
              theme={theme}
              label={labels[field]}
              options={filterOptions(issues, field, filters[field] ?? [])}
              selected={filters[field] ?? []}
              onChange={(values) => onChange({ ...filters, [field]: values }, search)}
            />
          ))}
        </ScrollView>
        <View
          testID="filter-actions"
          style={{ flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8 }}
        >
          {count || search ? (
            <Action
              dense
              theme={theme}
              label="Clear filters"
              icon="X"
              onPress={() => onChange(emptyFilters(), '')}
            />
          ) : null}
          {open || count || search ? (
            <Action
              dense
              theme={theme}
              label="Save as view"
              icon="Save"
              disabled={disabled || busy}
              onPress={() => {
                setSaving(!saving);
                setError('');
              }}
            />
          ) : null}
        </View>
        {saving ? (
          <View
            style={{ gap: 8, padding: 12, borderRadius: radii.card, backgroundColor: c.surface1 }}
          >
            <Text style={{ color: c.foreground, fontSize: 13, fontWeight: '400' }}>
              Save current filters and search
            </Text>
            <Text style={{ color: c.foreground, fontSize: 13 }}>View name</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <TextInput
                accessibilityLabel="Saved view name"
                value={name}
                onChangeText={setName}
                maxLength={60}
                placeholder="View name"
                placeholderTextColor={c.foregroundMuted}
                style={{
                  flexGrow: 1,
                  flexBasis: 180,
                  minWidth: 0,
                  minHeight: compact ? 44 : 32,
                  color: c.foreground,
                  borderWidth: 1,
                  borderColor: c.border,
                  borderRadius: radii.control,
                  padding: 10,
                }}
              />
              <Action
                dense
                theme={theme}
                label="Save view"
                icon="Check"
                primary
                disabled={
                  disabled ||
                  busy ||
                  !name.trim() ||
                  views.length >= 30 ||
                  views.some((v) => v.name.toLowerCase() === name.trim().toLowerCase())
                }
                onPress={() => void save([...views, { name: name.trim(), filters, search }])}
              />
              <Action
                dense
                theme={theme}
                label="Cancel"
                icon="X"
                onPress={() => {
                  setSaving(false);
                  setName('');
                  setError('');
                }}
              />
            </View>
            <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
              Available to everyone using this board on this host.
            </Text>
            {views.some((v) => v.name.toLowerCase() === name.trim().toLowerCase()) ? (
              <Text style={{ color: c.foregroundMuted }}>Choose a different view name.</Text>
            ) : null}
            {views.length >= 30 ? (
              <Text style={{ color: c.foregroundMuted }}>
                Maximum 30 views per board. Delete a view to save another.
              </Text>
            ) : null}
          </View>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={{ color: c.statusDanger }}>
            {error}
          </Text>
        ) : null}
      </OverlayMenu>
      {views.length ? (
        <OverlayMenu
          theme={theme}
          open={viewsOpen}
          onOpenChange={setViewsOpen}
          trigger={(toggle) => (
            <IconAction dense theme={theme} label="Views" icon="Bookmark" onPress={toggle} />
          )}
        >
          <ScrollView style={{ maxHeight: 240 }}>
            {views.map((view) => (
              <View
                key={view.name}
                style={{
                  padding: 4,
                  flexDirection: 'row',
                  alignItems: 'center',
                  borderBottomWidth: 1,
                  borderBottomColor: c.border,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <MenuItem
                    theme={theme}
                    label={`View: ${view.name}`}
                    icon="Bookmark"
                    onPress={() => {
                      onChange(view.filters, view.search);
                      setViewsOpen(false);
                    }}
                  />
                </View>
                <IconAction
                  dense
                  theme={theme}
                  label={`Delete view: ${view.name}`}
                  icon="Trash2"
                  onPress={() => {
                    if (!disabled && !busy) void save(views.filter((v) => v.name !== view.name));
                  }}
                />
              </View>
            ))}
          </ScrollView>
          {error ? (
            <Text accessibilityRole="alert" style={{ padding: 10, color: c.statusDanger }}>
              {error}
            </Text>
          ) : null}
        </OverlayMenu>
      ) : null}
    </View>
  );
  return (
    <View testID="board-filters" style={{ gap: 8 }}>
      {renderToolbar ? renderToolbar(actions) : actions}
      {count ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {filterFields.flatMap((field) =>
            (filters[field] ?? []).map((value) => (
              <Pressable
                key={`${field}/${value}`}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${labels[field]}: ${value}`}
                onPress={() =>
                  onChange(
                    { ...filters, [field]: filters[field].filter((v) => v !== value) },
                    search,
                  )
                }
                style={({ pressed }) => ({
                  maxWidth: '100%',
                  minHeight: compact ? 40 : 28,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: radii.control,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: pressed ? c.surface1 : c.surface2,
                })}
              >
                <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{labels[field]}</Text>
                <Text style={{ color: c.foreground, fontSize: 12, flexShrink: 1 }}>{value}</Text>
                <Icon name="X" size={13} color={c.foregroundMuted} />
              </Pressable>
            )),
          )}
        </View>
      ) : null}
    </View>
  );
}
