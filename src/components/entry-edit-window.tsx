"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  businessDay,
  earliestEntryDay,
  entryDeadlineLabel,
  entryTimeError,
  entryWindowLocked,
  ENTRY_LOCKED,
  type TimedEntry,
} from "@/lib/entry-edit-window";
import { createClient } from "@/lib/supabase/client";
import { useStore } from "./store";

// Shared by all rows/forms: one request, not one per rendered entry. Advance
// from monotonic elapsed time so changing the computer clock cannot extend UI.
let serverTime: number | null = null;
let sampleAt = 0;
let snapshot: number | null = null;
let pending: Promise<void> | null = null;
let retryAt = 0;
const listeners = new Set<() => void>();
function emit() {
  for (const listener of listeners) listener();
}
async function syncClock() {
  if (pending || performance.now() < retryAt) return;
  const started = performance.now();
  pending = (async () => {
    try {
      const { data, error } = await createClient().rpc("tracking_entry_clock");
      const parsed = Date.parse(data ?? "");
      if (error || !Number.isFinite(parsed))
        throw new Error("Clock unavailable");
      // Conservative network allowance: controls may lock slightly early;
      // the database always makes the exact authoritative decision.
      serverTime = parsed + performance.now() - started;
      sampleAt = performance.now();
      snapshot = serverTime;
      retryAt = sampleAt + 60_000;
    } catch {
      serverTime = null;
      snapshot = null;
      retryAt = performance.now() + 5_000;
    } finally {
      pending = null;
      emit();
    }
  })();
  await pending;
}
function subscribeClock(listener: () => void) {
  listeners.add(listener);
  void syncClock();
  return () => {
    listeners.delete(listener);
  };
}
let timer: ReturnType<typeof setInterval> | undefined;
function subscribe(listener: () => void) {
  const unsubscribe = subscribeClock(listener);
  if (!timer)
    timer = setInterval(() => {
      snapshot =
        serverTime === null ? null : serverTime + performance.now() - sampleAt;
      emit();
      void syncClock();
    }, 1000);
  return () => {
    unsubscribe();
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}
const noSubscribe = () => () => {};
const emptySnapshot = () => null;
export function useEntryWindow(record?: TimedEntry, enabled = true) {
  const { role, mode } = useStore();
  const employee = enabled && role === "Employee";
  const cloud = employee && mode === "supabase";
  const serverNow = useSyncExternalStore(
    cloud ? subscribe : noSubscribe,
    () => snapshot,
    emptySnapshot,
  );
  // Demo has no server records. Its local demonstration follows the same UI rule.
  const [localNow, setLocalNow] = useState(() => Date.now());
  useEffect(() => {
    if (!employee || cloud) return;
    const timer = setInterval(() => setLocalNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [employee, cloud]);
  const now = cloud ? serverNow : localNow;
  const locked =
    employee &&
    (record ? entryWindowLocked(record, now) : now === null);
  const check = useCallback(
    (date?: string) => {
      if (!employee) return;
      const at = cloud
        ? serverTime === null
          ? null
          : serverTime + performance.now() - sampleAt
        : Date.now();
      const error = entryTimeError(record, date, at);
      if (error) throw new Error(error);
    },
    [employee, cloud, record],
  );
  function messageForDate(date = record?.date ?? businessDay(now ?? localNow)) {
    if (!employee) return "";
    if (now === null) return "Checking server time…";
    if (entryWindowLocked({ date }, now)) return ENTRY_LOCKED;
    return `${record ? "" : "Employees can add entries for today or yesterday (Asia/Kolkata). "}${entryDeadlineLabel(date)}`;
  }
  return {
    employee,
    locked,
    check,
    now,
    today: businessDay(now ?? localNow),
    dateProps: employee
      ? {
          min: record?.date ?? earliestEntryDay(now ?? localNow),
          max: record?.date ?? businessDay(now ?? localNow),
          readOnly: !!record,
        }
      : {},
    isDateLocked: (date?: string) => employee && entryWindowLocked({ date }, now),
    message: messageForDate(),
    messageForDate,
  };
}
export function EntryWindowNotice({ record, date }: { record?: TimedEntry; date?: string }) {
  const state = useEntryWindow(record);
  const message = state.messageForDate(date);
  return message ? (
    <p className="hint entry-window-notice" role="status">
      {message}
    </p>
  ) : null;
}
