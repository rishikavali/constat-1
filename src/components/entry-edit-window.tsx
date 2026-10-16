"use client";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  businessDay,
  entryDeadline,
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
  const deadline = record ? entryDeadline(record, mode === "demo") : null;
  const locked =
    employee &&
    (record ? entryWindowLocked(record, now, mode === "demo") : now === null);
  const check = useCallback(
    (date?: string) => {
      if (!employee) return;
      const at = cloud
        ? serverTime === null
          ? null
          : serverTime + performance.now() - sampleAt
        : Date.now();
      const error = entryTimeError(record, date, at, mode === "demo");
      if (error) throw new Error(error);
    },
    [employee, cloud, record, mode],
  );
  return {
    employee,
    locked,
    check,
    now,
    demo: mode === "demo",
    today: businessDay(now ?? localNow),
    dateProps: employee
      ? {
          min: record?.date ?? businessDay(now ?? localNow),
          max: record?.date ?? businessDay(now ?? localNow),
          readOnly: !!record,
        }
      : {},
    message: !employee
      ? ""
      : now === null
        ? "Checking server time…"
        : record
          ? locked
            ? ENTRY_LOCKED
            : `Editing expires ${new Date(deadline!).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" })} IST`
          : "Employees can add entries for today (Asia/Kolkata) only. Editing is available for 24 hours after creation.",
  };
}
export function EntryWindowNotice({ record }: { record?: TimedEntry }) {
  const state = useEntryWindow(record);
  return state.message ? (
    <p className="hint entry-window-notice" role="status">
      {state.message}
    </p>
  ) : null;
}
