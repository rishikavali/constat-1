"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { newId } from "@/lib/id";
import { useStore } from "./store";

export type WorkLogType = {
  id: string;
  projectId: string;
  description: string;
  unit: string;
  sortOrder: number;
  active: boolean;
};

const ordered = (rows: WorkLogType[]) => rows.toSorted((a, b) =>
  a.sortOrder - b.sortOrder || a.description.localeCompare(b.description));
const demoKey = (projectId: string) => `constat:work-log-types:${projectId}`;

export function useWorkLogTypes(projectId: string) {
  const { mode, selection } = useStore();
  const [types, setTypes] = useState<WorkLogType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const reload = useCallback(async () => {
    const request = ++requestId.current;
    await Promise.resolve();
    if (request !== requestId.current) return;
    setLoading(true);
    setError("");
    try {
      if (mode === "demo") {
        const stored = JSON.parse(localStorage.getItem(demoKey(projectId)) ?? "[]") as WorkLogType[];
        if (request === requestId.current) setTypes(ordered(stored));
      } else if (mode === "supabase") {
        const result = await createClient().from("work_log_types")
          .select("id,project_id,description,unit,sort_order,active")
          .eq("project_id", projectId).order("sort_order").order("created_at");
        if (result.error) throw result.error;
        if (request === requestId.current) setTypes(ordered((result.data ?? []).map(row => ({
          id: row.id, projectId: row.project_id, description: row.description,
          unit: row.unit, sortOrder: row.sort_order, active: row.active,
        }))));
      }
    } catch (cause) {
      if (request === requestId.current) setError(cause instanceof Error ? cause.message : "Could not load work types.");
    } finally { if (request === requestId.current) setLoading(false); }
  }, [mode, projectId]);
  useEffect(() => {
    const request = requestId;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void reload(); });
    return () => { cancelled = true; request.current++; };
  }, [reload]);

  const persistDemo = (rows: WorkLogType[]) => {
    const next = ordered(rows.filter(row => row.projectId === projectId));
    localStorage.setItem(demoKey(projectId), JSON.stringify(next));
    setTypes(next);
  };
  async function save(input: { id?: string; description: string; unit: string; active?: boolean }) {
    const scoped = types.filter(row => row.projectId === projectId);
    const description = input.description.trim();
    const unit = input.unit.trim();
    if (!description || !unit) throw new Error("Description and unit are required.");
    if (mode === "demo") {
      const item: WorkLogType = { id: input.id ?? newId(), projectId, description, unit,
        active: input.active ?? true, sortOrder: scoped.find(row => row.id === input.id)?.sortOrder ?? scoped.length };
      persistDemo(input.id ? scoped.map(row => row.id === input.id ? item : row) : [...scoped, item]);
      return;
    }
    if (mode !== "supabase") throw new Error("Site records are still loading.");
    const client = createClient();
    const result = input.id
      ? await client.from("work_log_types").update({description,unit,active:input.active}).eq("id",input.id).eq("project_id",projectId)
      : await client.from("work_log_types").insert({id:newId(),organization_id:selection.companyId,
          project_id:projectId,description,unit,sort_order:scoped.length,active:true});
    if (result.error) throw result.error;
    await reload();
  }
  async function move(id: string, direction: -1 | 1) {
    const scoped = types.filter(row => row.projectId === projectId);
    const index = scoped.findIndex(item => item.id === id);
    const other = index + direction;
    if (index < 0 || other < 0 || other >= scoped.length) return;
    const next = [...scoped];
    [next[index], next[other]] = [next[other], next[index]];
    const ranked = next.map((row, sortOrder) => ({...row,sortOrder}));
    if (mode === "demo") { persistDemo(ranked); return; }
    if (mode !== "supabase") throw new Error("Site records are still loading.");
    const client = createClient();
    for (const row of [ranked[index], ranked[other]]) {
      const result = await client.from("work_log_types").update({sort_order:row.sortOrder})
        .eq("id",row.id).eq("project_id",projectId);
      if (result.error) { await reload(); throw result.error; }
    }
    setTypes(ranked);
  }
  return { types: types.filter(row => row.projectId === projectId), loading, error, reload, save, move };
}
