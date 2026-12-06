import { useSyncExternalStore } from 'react';
import { createTimerStore } from '../shared/work-timer';
import { localDraftStorage } from './web';
import { operationId } from './operations';
let singleton: ReturnType<typeof createTimerStore> | undefined;
function store() {
  if (singleton) return singleton;
  const timer = createTimerStore(localDraftStorage(), operationId());
  // Keep measuring across navigation. Stop the heartbeat when no interval is running.
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const schedule = () => {
    if (timer.snapshot().records.some((t) => t.phase === 'running'))
      heartbeat ??= setInterval(timer.tick, 1000);
    else {
      clearInterval(heartbeat);
      heartbeat = undefined;
    }
  };
  timer.subscribe(schedule);
  schedule();
  const events = globalThis as { addEventListener?: (name: string, fn: () => void) => void };
  events.addEventListener?.('storage', timer.sync);
  singleton = timer;
  return timer;
}
export function useWorkTimer() {
  const timer = store();
  return { timer, ...useSyncExternalStore(timer.subscribe, timer.snapshot, timer.snapshot) };
}
