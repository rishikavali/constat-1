"use client";

import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { useStore } from "./store";
import { demoDashboardPreferenceKey, type DashboardTotalOption } from "@/lib/dashboard-totals";
import {
  demoDashboardSectionsKey, saveDashboardSectionChoice,
  type DashboardSection, type DashboardSectionPreference,
} from "@/lib/dashboard-section-preferences";

type LoadedPreference = { key: string; record: DashboardSectionPreference | null; loadError: string };
const storedSections = z.object({
  version: z.literal(2),
  legacySelected: z.array(z.string()),
  updatedAt: z.string().nullable(),
  dailySelected: z.array(z.string()).nullable(),
  dailyOffered: z.array(z.string()).nullable(),
  standingSelected: z.array(z.string()).nullable(),
  standingOffered: z.array(z.string()).nullable(),
});

export function useDashboardTotalPreference(projectId: string) {
  const { mode, user, workspace, supabase } = useStore();
  const actorId = mode === "supabase" ? workspace.authUser?.id : user?.id;
  const key = actorId && projectId ? `${mode}:${actorId}:${projectId}` : "";
  const [loaded, setLoaded] = useState<LoadedPreference>({ key: "", record: null, loadError: "" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const reload = useCallback(() => {
    if (!key || !actorId) return;
    let active = true;
    const read = async () => {
      if (mode === "demo") {
        try {
          const current = localStorage.getItem(demoDashboardSectionsKey(actorId, projectId));
          let record: DashboardSectionPreference | null = null;
          if (current !== null) {
            const { version: _version, ...parsed } = storedSections.parse(JSON.parse(current));
            void _version;
            record = parsed;
          } else {
            const legacy = localStorage.getItem(demoDashboardPreferenceKey(actorId, projectId));
            if (legacy !== null) {
              const parsed: unknown = JSON.parse(legacy);
              if (!Array.isArray(parsed) || !parsed.every(id => typeof id === "string")) throw new Error("Invalid Dashboard preference.");
              record = { legacySelected: parsed, updatedAt: null, dailySelected: null, dailyOffered: null,
                standingSelected: null, standingOffered: null };
            }
          }
          if (active) setLoaded({ key, record, loadError: "" });
        } catch {
          if (active) setLoaded({ key, record: null, loadError: "Dashboard totals could not be loaded." });
        }
        return;
      }
      const { data, error } = await supabase.from("dashboard_total_preferences")
        .select("selected_ids, updated_at, daily_selected_ids, daily_offered_ids, standing_selected_ids, standing_offered_ids")
        .eq("profile_id", actorId)
        .eq("project_id", projectId)
        .maybeSingle();
      if (!active) return;
      const record = data ? {
        legacySelected: data.selected_ids, updatedAt: data.updated_at,
        dailySelected: data.daily_selected_ids, dailyOffered: data.daily_offered_ids,
        standingSelected: data.standing_selected_ids, standingOffered: data.standing_offered_ids,
      } : null;
      setLoaded({ key, record, loadError: error ? "Dashboard totals could not be loaded. Retry to use your saved selection." : "" });
    };
    void read();
    return () => { active = false; };
  }, [actorId, key, mode, projectId, supabase]);

  useEffect(() => reload(), [reload]);

  const save = async (section: DashboardSection, selected: string[], options: DashboardTotalOption[]) => {
    if (!key || !actorId || saving || loaded.key !== key || loaded.loadError) return false;
    setSaving(true);
    setSaveError("");
    try {
      const now = new Date().toISOString();
      const next = saveDashboardSectionChoice(options, loaded.record, section, selected, now);
      if (mode === "demo") {
        localStorage.setItem(demoDashboardSectionsKey(actorId, projectId), JSON.stringify({ version: 2, ...next }));
      } else if (!loaded.record) {
        const { data, error } = await supabase.from("dashboard_total_preferences").insert({
          profile_id: actorId, project_id: projectId, selected_ids: [],
          daily_selected_ids: next.dailySelected, daily_offered_ids: next.dailyOffered,
          standing_selected_ids: next.standingSelected, standing_offered_ids: next.standingOffered,
          updated_at: now,
        }).select("updated_at").single();
        if (error || !data) throw error ?? new Error("Dashboard preference was not returned.");
        next.updatedAt = data.updated_at;
      } else {
        const migrating = loaded.record.dailySelected === null || loaded.record.standingSelected === null;
        const changes = migrating ? {
          daily_selected_ids: next.dailySelected, daily_offered_ids: next.dailyOffered,
          standing_selected_ids: next.standingSelected, standing_offered_ids: next.standingOffered,
        } : section === "daily" ? {
          daily_selected_ids: next.dailySelected, daily_offered_ids: next.dailyOffered,
        } : {
          standing_selected_ids: next.standingSelected, standing_offered_ids: next.standingOffered,
        };
        const { data, error } = await supabase.from("dashboard_total_preferences").update({ ...changes, updated_at: now })
          .eq("profile_id", actorId).eq("project_id", projectId).eq("updated_at", loaded.record.updatedAt!)
          .select("updated_at").maybeSingle();
        if (error || !data) throw error ?? new Error("Dashboard choices changed in another tab. Reload and try again.");
        next.updatedAt = data.updated_at;
      }
      setLoaded(current => current.key === key ? { key, record: next, loadError: "" } : current);
      return true;
    } catch (error) {
      setSaveError(error instanceof Error && error.message.includes("another tab")
        ? error.message : "Dashboard totals could not be saved. Please try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  return {
    ready: Boolean(key) && loaded.key === key && !loaded.loadError,
    record: loaded.key === key ? loaded.record : null,
    error: loaded.key === key ? loaded.loadError : "",
    saveError, saving, save, retry: reload,
    clearSaveError: () => setSaveError(""),
  };
}
