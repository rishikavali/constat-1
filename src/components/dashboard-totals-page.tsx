"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { canonicalDashboardTotalId, dashboardTotalOptions, visibleDashboardTotalIds } from "@/lib/dashboard-totals";
import { useDashboardTotalPreference } from "./dashboard-total-preference";
import { useStore } from "./store";
import { Button, PageHeading } from "./ui";

export function DashboardTotalsPage({ projectId }: { projectId: string }) {
  const router = useRouter();
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const preference = useDashboardTotalPreference(projectId);
  const options = useMemo(() => dashboardTotalOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds), [db, projectId, trackingViewMetricIds, trackingMetricIds]);
  const saved = useMemo(() => visibleDashboardTotalIds(options, preference.selected), [options, preference.selected]);
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const selected = draft ?? saved;
  const groups = new Map<string, typeof options>();
  for (const option of options) groups.set(option.group, [...(groups.get(option.group) ?? []), option]);

  async function save() {
    const eligible = new Set(options.map((option) => option.id));
    const retained = preference.selected?.filter((id) => !eligible.has(canonicalDashboardTotalId(id))) ?? [];
    const ids = options.filter((option) => selected.has(option.id)).map((option) => option.id);
    if (await preference.save([...retained, ...ids])) router.push("/dashboard");
  }

  return <div className="dashboard-totals-page">
    <PageHeading title="Dashboard totals" description="Choose the totals shown on your Dashboard. Your choices apply only to this site and your account." />
    {preference.error && <div className="info-note" role="alert"><p>{preference.error}</p><Button type="button" variant="secondary" onClick={preference.retry}>Retry</Button></div>}
    {!preference.ready ? <p className="hint" role="status">Loading Dashboard totals…</p> : <div className="panel dashboard-totals-settings">
      <div className="dashboard-totals-list">
        {[...groups].map(([group, rows]) => <fieldset key={group} className="dashboard-totals-group">
          <legend>{group}</legend>
          {rows.map((option) => <label key={option.id} className="dashboard-total-choice">
            <input type="checkbox" checked={selected.has(option.id)} onChange={() => {
              const next = new Set(selected);
              if (next.has(option.id)) next.delete(option.id); else next.add(option.id);
              setDraft(next);
            }} />
            <span>{option.label}{option.unit && !option.label.toLocaleLowerCase().endsWith(option.unit.toLocaleLowerCase()) && <small>{option.unit}</small>}</span>
          </label>)}
        </fieldset>)}
      </div>
      {preference.saveError && <p className="error-message" role="alert">{preference.saveError}</p>}
      <div className="form-actions dashboard-totals-actions">
        <Link className="btn btn-secondary" href="/dashboard">Cancel</Link>
        <Button type="button" disabled={preference.saving} onClick={() => void save()}>{preference.saving ? "Saving…" : "Save"}</Button>
      </div>
    </div>}
  </div>;
}
