"use client";

import { useCallback, useEffect, useState } from "react";
import { useStore } from "./store";
import { demoDashboardPreferenceKey } from "@/lib/dashboard-totals";

type LoadedPreference = { key: string; selected: string[] | null; loadError: string };

export function useDashboardTotalPreference(projectId: string) {
  const { mode, user, workspace, supabase } = useStore();
  const actorId = mode === "supabase" ? workspace.authUser?.id : user?.id;
  const key = actorId && projectId ? `${mode}:${actorId}:${projectId}` : "";
  const [loaded, setLoaded] = useState<LoadedPreference>({ key: "", selected: null, loadError: "" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const reload = useCallback(() => {
    if (!key || !actorId) return;
    let active = true;
    const read = async () => {
      if (mode === "demo") {
        try {
          const raw = localStorage.getItem(demoDashboardPreferenceKey(actorId, projectId));
          const parsed: unknown = raw === null ? null : JSON.parse(raw);
          if (active) setLoaded({ key, selected: Array.isArray(parsed) && parsed.every((id) => typeof id === "string") ? parsed : null, loadError: "" });
        } catch {
          if (active) setLoaded({ key, selected: null, loadError: "Dashboard totals could not be loaded." });
        }
        return;
      }
      const { data, error } = await supabase.from("dashboard_total_preferences")
        .select("selected_ids")
        .eq("profile_id", actorId)
        .eq("project_id", projectId)
        .maybeSingle();
      if (!active) return;
      setLoaded({ key, selected: data?.selected_ids ?? null, loadError: error ? "Dashboard totals could not be loaded. Retry to use your saved selection." : "" });
    };
    void read();
    return () => { active = false; };
  }, [actorId, key, mode, projectId, supabase]);

  useEffect(() => reload(), [reload]);

  const save = async (selected: string[]) => {
    if (!key || !actorId || saving) return false;
    setSaving(true);
    setSaveError("");
    try {
      if (mode === "demo") localStorage.setItem(demoDashboardPreferenceKey(actorId, projectId), JSON.stringify(selected));
      else {
        const { error } = await supabase.from("dashboard_total_preferences").upsert({
          profile_id: actorId,
          project_id: projectId,
          selected_ids: selected,
          updated_at: new Date().toISOString(),
        }, { onConflict: "profile_id,project_id" });
        if (error) throw error;
      }
      setLoaded((current) => current.key === key ? { key, selected, loadError: "" } : current);
      return true;
    } catch {
      setSaveError("Dashboard totals could not be saved. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    ready: Boolean(key) && loaded.key === key && !loaded.loadError,
    selected: loaded.key === key ? loaded.selected : null,
    error: loaded.key === key ? loaded.loadError : "",
    saveError,
    saving,
    save,
    retry: reload,
    clearSaveError: () => setSaveError(""),
  };
}
