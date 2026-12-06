import { z } from 'zod';
import { operationScope, type OperationScope } from './operations';
import type { DraftStorage } from './comment-drafts';

const interval = z.object({ start: z.number(), end: z.number(), offset: z.number() });
export type Interval = z.infer<typeof interval>;
export const timerFields = z.object({
  date: z.string(),
  time: z.string(),
  zone: z.string(),
  minutes: z.string(),
  comment: z.string(),
  auto: z.boolean(),
});
export type WorklogFields = z.infer<typeof timerFields>;
const part = z.object({
  fields: timerFields,
  requestId: z.string().uuid().optional(),
  submitted: z.string().uuid().optional(),
});
const timer = z.object({
  id: z.string(),
  host: z.string(),
  key: z.string(),
  scope: operationScope,
  phase: z.enum(['running', 'paused', 'stopped']),
  intervals: z.array(interval).nonempty(),
  updated: z.number(),
  warning: z.string().optional(),
  parts: z.array(part),
  split: z.boolean().default(false),
  owner: z.string(),
});
export type WorkTimer = z.infer<typeof timer>;
export const timerStorageKey = 'jira-workspace:work-timers:v1';
export const dayMs = 86400000;
export function timestamp(ms: number, offset: number) {
  const local = new Date(ms + offset * 60000).toISOString(),
    abs = Math.abs(offset);
  return {
    date: local.slice(0, 10),
    time: local.slice(11, 16),
    zone:
      (offset < 0 ? '-' : '+') +
      String(Math.floor(abs / 60)).padStart(2, '0') +
      ':' +
      String(abs % 60).padStart(2, '0'),
  };
}
export function timerParts(intervals: Interval[], split: boolean) {
  const groups = new Map<string, { start: number; offset: number; total: number }>();
  for (const span of intervals) {
    let start = span.start;
    do {
      const shifted = start + span.offset * 60000;
      const end = split
        ? Math.min(span.end, (Math.floor(shifted / dayMs) + 1) * dayMs - span.offset * 60000)
        : span.end;
      const key = split ? timestamp(start, span.offset).date : 'all';
      const group = groups.get(key) ?? { start, offset: span.offset, total: 0 };
      group.total += end - start;
      groups.set(key, group);
      start = end;
    } while (start < span.end);
  }
  return [...groups.values()].map(({ start, offset, total }) => ({
    fields: {
      ...timestamp(start, offset),
      minutes: String(Math.round(total / 60000)),
      comment: '',
      auto: false,
    },
  }));
}
export function sameTimerAccount(t: WorkTimer, host: string, scope: OperationScope) {
  return t.host === host && t.scope.site === scope.site && t.scope.accountId === scope.accountId;
}
export function createTimerStore(
  storage: DraftStorage | undefined,
  owner: string,
  clock = () => ({
    wall: Date.now(),
    mono: performance.now(),
    offset: -new Date().getTimezoneOffset(),
  }),
) {
  let records: WorkTimer[] = [],
    durable = !!storage,
    raw: string | null = null,
    previous = clock();
  const subscribers = new Set<() => void>();
  let snapshot = { records, durable };
  function emit() {
    snapshot = { records, durable };
    subscribers.forEach((fn) => fn());
  }
  function sync() {
    if (!durable) return;
    try {
      const value = storage!.getItem(timerStorageKey);
      if (value === raw) return;
      records = value ? z.array(timer).parse(JSON.parse(value)) : [];
      raw = value;
      emit();
    } catch {
      durable = false;
      emit();
    }
  }
  function write() {
    if (durable)
      try {
        const next = JSON.stringify(records);
        if (records.length) storage!.setItem(timerStorageKey, next);
        else storage!.removeItem(timerStorageKey);
        raw = records.length ? next : null;
      } catch {
        durable = false;
      }
    emit();
  }
  function tick() {
    sync();
    const now = clock(),
      delta = now.wall - previous.wall,
      mono = now.mono - previous.mono;
    previous = now;
    const active = records.find((t) => t.phase === 'running');
    if (!active) return;
    const last = active.intervals.at(-1)!;
    if (active.owner !== owner && now.wall >= last.end && now.wall - last.end < 15000) return;
    const gap = now.wall - last.end;
    if (
      active.owner !== owner ||
      gap < 0 ||
      gap > 15000 ||
      Math.abs(delta - mono) > 2500 ||
      now.offset !== last.offset
    ) {
      records = records.map((t) =>
        t !== active
          ? t
          : {
              ...t,
              phase: 'paused',
              warning:
                'Timing was interrupted. Review the recorded intervals and correct any missing time.',
            },
      );
    } else {
      if (!gap) return;
      records = records.map((t) =>
        t !== active
          ? t
          : {
              ...t,
              updated: now.wall,
              intervals: [...t.intervals.slice(0, -1), { ...last, end: now.wall }],
            },
      );
    }
    write();
  }
  function change(id: string, fn: (t: WorkTimer) => WorkTimer | null) {
    sync();
    const t = records.find((t) => t.id === id);
    if (!t) return;
    const next = fn(t);
    if (next === t) return;
    records = records.flatMap((r) =>
      r !== t ? [r] : next ? [{ ...next, updated: clock().wall }] : [],
    );
    write();
  }
  function begin(host: string, key: string, scope: OperationScope, id: string) {
    tick();
    if (
      records.some(
        (t) => t.phase === 'running' || (t.key === key && sameTimerAccount(t, host, scope)),
      )
    )
      return;
    const now = clock();
    previous = now;
    records = [
      ...records,
      {
        host,
        key,
        scope,
        id,
        phase: 'running',
        owner,
        updated: now.wall,
        intervals: [{ start: now.wall, end: now.wall, offset: now.offset }],
        parts: [],
        split: false,
      },
    ];
    write();
  }
  function control(id: string, action: 'pause' | 'resume' | 'stop') {
    tick();
    change(id, (t) => {
      if (t.phase === 'stopped') return t;
      if (action === 'resume') {
        if (t.phase !== 'paused' || records.some((r) => r.phase === 'running')) return t;
        const now = clock();
        previous = now;
        return {
          ...t,
          phase: 'running',
          owner,
          intervals: [...t.intervals, { start: now.wall, end: now.wall, offset: now.offset }],
        };
      }
      return action === 'pause'
        ? { ...t, phase: 'paused' }
        : { ...t, phase: 'stopped', parts: timerParts(t.intervals, false) };
    });
  }
  sync();
  return {
    sync,
    tick,
    begin,
    control,
    change,
    snapshot: () => snapshot,
    subscribe: (fn: () => void) => {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
  };
}
