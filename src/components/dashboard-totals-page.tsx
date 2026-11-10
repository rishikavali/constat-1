"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { dashboardTotalOptions } from "@/lib/dashboard-totals";
import { dashboardSectionOptions, visibleDashboardSectionIds, type DashboardSection } from "@/lib/dashboard-section-preferences";
import { useDashboardTotalPreference } from "./dashboard-total-preference";
import { useStore } from "./store";
import { Button, PageHeading } from "./ui";

export function DashboardTotalsPage({ projectId }: { projectId: string }) {
  return <Suspense fallback={<p className="hint" role="status">Loading Dashboard choices…</p>}>
    <DashboardSectionSettings projectId={projectId} />
  </Suspense>;
}

function DashboardSectionSettings({ projectId }: { projectId: string }) {
  const params = useSearchParams();
  const section: DashboardSection = params.get("section") === "daily" ? "daily" : "standing";
  return <DashboardSectionSettingsForm key={section} projectId={projectId} section={section} />;
}

function DashboardSectionSettingsForm({ projectId, section }: { projectId: string; section: DashboardSection }) {
  const router = useRouter();
  const { db, trackingViewMetricIds, trackingMetricIds } = useStore();
  const preference = useDashboardTotalPreference(projectId);
  const allOptions = useMemo(() => dashboardTotalOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds), [db, projectId, trackingViewMetricIds, trackingMetricIds]);
  const options = useMemo(() => dashboardSectionOptions(allOptions, section), [allOptions, section]);
  const saved = useMemo(() => visibleDashboardSectionIds(allOptions, preference.record, section), [allOptions, preference.record, section]);
  const [draft, setDraft] = useState<Set<string> | null>(null);
  const selected = draft ?? saved;
  const returnHref = section === "daily" ? "/dashboard#today-on-site-title" : "/dashboard#site-standing";
  const groups = new Map<string, typeof options>();
  for (const option of options) groups.set(option.group, [...(groups.get(option.group) ?? []), option]);

  async function save() {
    const ids = options.filter((option) => selected.has(option.id)).map((option) => option.id);
    if (await preference.save(section, ids, allOptions)) router.push(returnHref);
  }

  return <div className="dashboard-totals-page">
    <PageHeading title={section === "daily" ? "Customize Today on site" : "Customize Site standing"}
      description="Choose what appears in this Dashboard section. Your choices apply only to this site and your account." />
    {preference.error && <div className="info-note" role="alert"><p>{preference.error}</p><Button type="button" variant="secondary" onClick={preference.retry}>Retry</Button></div>}
    {!preference.ready ? <p className="hint" role="status">Loading Dashboard totals…</p> : <div className="panel dashboard-totals-settings">
      <div className="dashboard-totals-list">
        {!options.length && <p className="hint">No totals are available for this section at this site.</p>}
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
        <Link className="btn btn-secondary" href={returnHref}>Cancel</Link>
        <Button type="button" disabled={preference.saving} onClick={() => void save()}>{preference.saving ? "Saving…" : "Save"}</Button>
      </div>
    </div>}
  </div>;
}
