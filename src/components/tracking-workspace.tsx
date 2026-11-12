"use client";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ClipboardList, Layers3, MoreHorizontal, Package, Plus, RotateCcw, Search, Truck, Users, Wallet, Warehouse, X } from "lucide-react";
import { toast } from "sonner";
import {
  resetTrackingMetricsToDefaults,
  trackingDefaultsResetPlan,
  trackingWorkspaceSchema,
  trackingGroups,
  type SiteTrackingGroup,
  type TrackingWorkspace,
} from "@/lib/tracking-workspace";
import {
  trackingLayout,
  setMetricRemoved,
  restoreTrackingMetric,
  type ManagedMetric,
  type TrackingTarget,
  type TrackingDeletionPlan,
} from "@/lib/tracking-removal";
import { metricParameters, type CustomTrackingDefinition } from "@/lib/custom-tracking";
import { trackingMetricRole } from "@/lib/tracking-group-navigation";
import { newId } from "@/lib/id";
import { useStore } from "./store";
import { Button, Confirm, Field, Modal, ModalDismiss } from "./ui";
import { DefaultMetricEditor } from "./default-metric-editor";
import { TrackingAccordion } from "./tracking-accordion";
import { TrackingActionMenu } from "./tracking-action-menu";
import { defaultMetricConfiguration, defaultMetricLabel, validateDefaultConfiguration, type DefaultMetricId } from "@/lib/default-tracking";
import { AddWorkItem } from "./work-sheet";
import { QuickTrackerForm } from "./quick-tracker-form";

type Pending = {
  title: string;
  description: string;
  details?: ReactNode;
  run: () => Promise<boolean>;
  destructive?: boolean;
  label: string;
};
const groupIcons: Record<string, ReactNode> = {
  Machinery: <Truck size={18} />,
  Attendance: <Users size={18} />,
  Materials: <Package size={18} />,
  Accounts: <Wallet size={18} />,
  "Daily Work": <ClipboardList size={18} />,
  "Site Operations": <Warehouse size={18} />,
};
export function TrackingWorkspaceSettings({
  projectId,
  onEditMetric,
}: {
  projectId: string;
  onEditMetric: (
    metric: CustomTrackingDefinition | "new",
    group: string,
  ) => void;
}) {
  const {
    db,
    role,
    saveOperationalRecord,
    previewTrackingDeletion,
    permanentlyDeleteTracking,
  } = useStore();
  const layout = trackingLayout(db, projectId),
    settings = layout.settings;
  const resetPlan = trackingDefaultsResetPlan(db, projectId);
  const alreadyDefault = !resetPlan.removeGroups.length && !resetPlan.remove.length && !resetPlan.restoreOrAdd.length;
  const isAdmin = !useStore().readOnly && role === "Super Admin";
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [errorNotice, setErrorNotice] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [defaultEditor, setDefaultEditor] = useState<{ id: DefaultMetricId; settings: TrackingWorkspace } | null>(null);
  const [groupEditor, setGroupEditor] = useState<
    { group: SiteTrackingGroup | "new"; settings: TrackingWorkspace } | null
  >(null);
  const [query, setQuery] = useState("");
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [searchExpansion, setSearchExpansion] = useState<Record<string, boolean>>({});
  const [removedOpen, setRemovedOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [setupForm, setSetupForm] = useState<null | { kind: "work" } | { kind: "custom"; group: string; groupName: string }>(null);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 850px)");
    const update = () => setMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    const group = new URLSearchParams(window.location.search).get("group");
    if (!group) return;
    const frame = requestAnimationFrame(() => setExpandedGroup(group));
    return () => cancelAnimationFrame(frame);
  }, [projectId]);
  useEffect(() => {
    if (!expandedGroup || new URLSearchParams(window.location.search).get("group") !== expandedGroup) return;
    const frame = requestAnimationFrame(() => document.getElementById(`manage-group-${encodeURIComponent(expandedGroup)}`)?.scrollIntoView({ block: "start" }));
    return () => cancelAnimationFrame(frame);
  }, [expandedGroup]);
  async function save(next: TrackingWorkspace, message: string) {
    if (busy) return false;
    setBusy(true);
    setNotice("");
    setErrorNotice("");
    try {
      validateDefaultConfiguration(db, projectId, next);
      await saveOperationalRecord("trackingWorkspaces", {
        ...next,
        updatedAt: new Date().toISOString(),
      });
      setNotice(message);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not update this site's metrics.";
      setErrorNotice(message);
      toast.error(message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function removeMetric(item: ManagedMetric) {
    setPending({
      title: `Remove ${item.label}?`,
      label: "Remove metric",
      description: `Remove ${item.label} from this site's sidebar and active Tracking setup layout. Its records will be kept in Removed items, where you can restore it.`,
      run: () =>
        save(
          setMetricRemoved(settings, item, true),
          `${item.label} removed. Its records were kept.`,
        ),
    });
  }
  function removeGroup(group: (typeof layout.groups)[number]) {
    const children = group.items
      .filter((item) => !item.hidden)
      .map((item) => item.label);
    setPending({
      title: `Remove ${group.name} group?`,
      label: "Remove group",
      description: `Remove this group and its ${children.length} active metrics${children.length ? ` (${children.join(", ")})` : ""} from this site's sidebar and active layout. The group, its metrics and their records will be kept together in Removed groups and metrics.`,
      run: () =>
        save(
          {
            ...settings,
            hiddenGroups: [...(settings.hiddenGroups ?? []), group.id],
          },
          `${group.name} group removed. Its metrics and records were kept.`,
        ),
    });
  }
  function defaults() {
    const plan = trackingDefaultsResetPlan(db, projectId);
    if (!plan.removeGroups.length && !plan.remove.length && !plan.restoreOrAdd.length) {
      setErrorNotice("");
      setNotice("");
      return;
    }
    const metrics = plan.restoreOrAdd.filter(item => item.kind === "metric");
    const groups = plan.restoreOrAdd.filter(item => item.kind === "group");
    const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`;
    setPending({
      title: "Reset tracking metrics to defaults?",
      label: "Reset to defaults",
      description: "Removed custom groups and metrics remain in Removed items with their entries. Active built-ins keep their configuration and records. Permanently erased records cannot be recovered. Expense categories are unchanged.",
      details: <div className="tracking-defaults-reset-details">
        <section aria-label="Custom groups to remove">
          <h3>Custom groups to remove</h3>
          {plan.removeGroups.length ? <ul>{plan.removeGroups.map(item => <li key={item.id}>Remove {item.name}</li>)}</ul> : <p>None</p>}
        </section>
        <section aria-label="Custom metrics to remove">
          <h3>Custom metrics to remove</h3>
          {plan.remove.length ? <ul>{plan.remove.map(item => <li key={item.id}>Remove {item.name}</li>)}</ul> : <p>None</p>}
        </section>
        <section aria-label="Restore or add">
          <h3>Restore or add</h3>
          {plan.restoreOrAdd.length ? <ul>{plan.restoreOrAdd.map(item => <li key={`${item.kind}:${item.id}`}>{item.action} {item.name}{item.kind === "group" ? " group" : ""}{item.destination ? ` to ${item.destination}` : ""}</li>)}</ul> : <p>None</p>}
        </section>
      </div>,
      run: () =>
        save(
          resetTrackingMetricsToDefaults(db, projectId),
          `${count(plan.removeGroups.length, "custom group")} and ${count(plan.remove.length, "custom metric")} removed from active tracking. ${count(metrics.filter(item => item.action === "Restore").length, "default metric")} restored; ${count(metrics.filter(item => item.action === "Add").length, "default metric")} added.${groups.length ? ` ${count(groups.length, "default group")} restored or added.` : ""}`,
        ),
    });
  }
  async function askDelete(target: TrackingTarget) {
    if (busy) return;
    setBusy(true);
    try {
      const plan: TrackingDeletionPlan = await previewTrackingDeletion(
        projectId,
        target,
      );
      const label = target.kind === "metric" && target.id === "daily-machinery-usage"
        ? defaultMetricLabel(db, projectId, "daily-machinery-usage") : plan.label;
      setPending({
        title: `Permanently delete ${label}?`,
        label: "Permanently delete",
        destructive: true,
        description: `${plan.recordCount ? `${plan.recordCount} associated records or setup items will be erased.` : "No recorded data will be erased."} ${plan.details} Attached private photos will also be removed.`,
        run: async () => {
          setBusy(true);
          try {
            const cleaned = await permanentlyDeleteTracking(
              projectId,
              target,
              plan.signature,
            );
            setNotice(
              `${label} permanently deleted.${cleaned ? "" : " Records were erased; photo cleanup is queued for retry."}`,
            );
            return true;
          } catch (error) {
            toast.error(
              error instanceof Error
                ? error.message
                : "Could not delete this item.",
            );
            return false;
          } finally {
            setBusy(false);
          }
        },
      });
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not check this item's records.",
      );
    } finally {
      setBusy(false);
    }
  }
  const archiveActions = (
    target: TrackingTarget,
    label: string,
    restore: () => void,
  ) =>
    isAdmin && (
      <div className="tracking-item-actions">
        <button
          type="button"
          className="tracking-remove"
          disabled={busy}
          aria-label={`Restore ${label}`}
          onClick={restore}
        >
          Restore
        </button>
        <button
          type="button"
          className="tracking-remove tracking-delete"
          disabled={busy}
          aria-label={`Permanently delete ${label}`}
          onClick={() => void askDelete(target)}
        >
          Permanently delete
        </button>
      </div>
    );
  const removedMetric = (item: ManagedMetric, nested = false) => (
    <li key={item.id}>
      <div className="tracking-item-label">
        <Link href={item.href}>{item.label}</Link>
        <small>
          {nested
            ? "Records kept"
            : `${layout.groups.find((group) => group.id === item.group)?.name ?? "Site Operations"} · records kept`}
        </small>
      </div>
      {archiveActions(
        { kind: "metric", id: item.id },
        item.label,
        () =>
          void save(
            restoreTrackingMetric(db, projectId, item),
            `${item.label} restored to the active layout and sidebar.`,
          ),
      )}
    </li>
  );
  const term = query.trim().toLocaleLowerCase();
  const matches = (value: string) => value.toLocaleLowerCase().includes(term);
  const displayedGroups = layout.active.flatMap((group) => {
    const items = group.items.filter((item) => !item.hidden && item.id !== "work");
    const groupMatches = !term || matches(group.name);
    const visibleItems = groupMatches ? items : items.filter((item) => matches(item.label));
    return groupMatches || visibleItems.length ? [{ group, items: visibleItems, total: items.length }] : [];
  });
  const removedGroups = layout.removedGroups.filter((group) => !term || matches(group.name) || group.items.some((item) => matches(item.label)));
  const removedMetrics = layout.removedMetrics.filter((item) => !term || matches(item.label) || matches(layout.groups.find((group) => group.id === item.group)?.name ?? ""));
  const hasResults = displayedGroups.length > 0 || removedGroups.length > 0 || removedMetrics.length > 0;
  const removedMatches = term && (removedGroups.length > 0 || removedMetrics.length > 0);
  const removedExpanded = removedMatches || removedOpen;
  const form = isAdmin && setupForm && (setupForm.kind === "work"
    ? <AddWorkItem key={`${projectId}:work`} projectId={projectId} inline={!mobile} onClose={() => setSetupForm(null)} />
    : <QuickTrackerForm key={`${projectId}:${setupForm.group}`} projectId={projectId} group={setupForm.group}
      groupName={setupForm.groupName} inline={!mobile} onClose={() => setSetupForm(null)} />);
  const fieldPreview = (item: ManagedMetric) => {
    const fields = item.definition ? metricParameters(item.definition)
      : defaultMetricConfiguration(db, projectId, item.id as DefaultMetricId).parameters;
    const names = fields.filter(field => field.id !== "removed").slice(0, 3).map(field => field.name);
    if (trackingMetricRole(db, projectId, item.id) === "activity" && !fields.some(field => field.id === "date")) names.unshift("Date");
    return names.slice(0, 3).join(" · ");
  };
  return (
    <section
      className="tracking-section"
      aria-labelledby="workspace-tracking-title"
    >
      <h2 id="workspace-tracking-title" className="sr-only">Tracking groups</h2>
      <div className="tracking-workspace-toolbar">
        <label className="tracking-workspace-search">
          <Search size={17} aria-hidden="true" />
          <span className="sr-only">Search groups and metrics</span>
          <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setSearchExpansion({}); }} placeholder="Search groups and metrics…" />
          {query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(""); setSearchExpansion({}); }}><X size={15} /></button>}
        </label>
        {isAdmin && <div className="tracking-workspace-actions">
          {alreadyDefault && <span className="tracking-defaults-current" role="status">This site already uses the default metrics</span>}
          <DropdownMenu.Root modal={false}><DropdownMenu.Trigger className="tracking-setup-menu-trigger" disabled={busy} aria-label="Tracking setup actions">
            <MoreHorizontal size={20} aria-hidden="true" /></DropdownMenu.Trigger><DropdownMenu.Portal>
            <DropdownMenu.Content className="compact-record-menu" align="end" sideOffset={5} collisionPadding={8}>
              <DropdownMenu.Item onSelect={() => setGroupEditor({ group: "new", settings })}><Plus size={16} /> Add tracking group</DropdownMenu.Item>
              <DropdownMenu.Item onSelect={defaults}><RotateCcw size={16} /> Load defaults</DropdownMenu.Item>
            </DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>
        </div>}
      </div>
      {!isAdmin && (
        <p className="info-note">
          A Super Admin can configure this site’s metrics.
        </p>
      )}
      <div className={`tracking-setup-layout${form && !mobile ? " has-form" : ""}`}>
      <div className="tracking-setup-list">
      <div className="tracking-workspace-groups" aria-busy={busy}>
        {displayedGroups.map(({ group, items, total }) => {
          const expanded = term ? (searchExpansion[group.id] ?? true) : expandedGroup === group.id;
          return <TrackingAccordion key={group.id} id={`manage-group-${encodeURIComponent(group.id)}`} title={group.name}
            icon={groupIcons[group.id] ?? <Layers3 size={18} />} expanded={expanded} onToggle={() => {
            if (term) setSearchExpansion((current) => ({ ...current, [group.id]: !expanded }));
            else setExpandedGroup((current) => current === group.id ? null : group.id);
          }} actions={isAdmin && <>
            {group.id === "Daily Work" && <button type="button" className="tracking-setup-add-work" onClick={() => { setExpandedGroup(group.id); setSetupForm({ kind: "work" }); }}><Plus size={15} /> Add work item</button>}
            <TrackingActionMenu name={`${group.name} group`} disabled={busy} onEdit={() => setGroupEditor({ group, settings })} onRemove={() => removeGroup(group)} />
          </>}>
            {group.description && <p className="tracking-group-description">{group.description}</p>}
            <ul className="tracking-compact-items">
              {items.map((item) => <li key={item.id}>
                <div className="tracking-item-label"><Link href={item.href}>{item.label}</Link>
                  {fieldPreview(item) && <small className="tracking-setup-preview">{fieldPreview(item)}</small>}
                  {item.definition?.status === "Inactive" && <small>Inactive · history available</small>}</div>
                <span className="tracking-setup-role">{trackingMetricRole(db, projectId, item.id) === "register" ? "List" : "Activity"}</span>
                {isAdmin && <div className="tracking-item-actions">
                  <button type="button" className="tracking-setup-edit-form" disabled={busy} aria-label={`Edit form for ${item.label}`} onClick={() => item.definition ? onEditMetric(item.definition, group.id) : setDefaultEditor({ id: item.id as DefaultMetricId, settings })}>Edit form</button>
                  <TrackingActionMenu name={item.label} disabled={busy} onRemove={() => removeMetric(item)} />
                </div>}
              </li>)}
            </ul>
            {!items.length && <p className="tracking-workspace-empty">{total === 0 ? "No active metrics. Add a metric or restore one below." : "No matching metrics in this group."}</p>}
            {isAdmin && <Button variant="secondary" className="tracking-group-add" disabled={busy} aria-label={`Add custom tracker to ${group.name}`} onClick={() => setSetupForm({ kind: "custom", group: group.id, groupName: group.name })}><Plus size={15} /> Add custom tracker</Button>}
            {group.id === "Daily Work" && <p className="hint"><Link href="/work-activities">Work Log & earlier records</Link></p>}
          </TrackingAccordion>;
        })}
      </div>
      {!term && !layout.active.length && <p className="tracking-workspace-empty">No active groups. Add a group, restore one below, or load defaults.</p>}
      {term && !hasResults && <p className="tracking-search-empty" role="status">No groups or metrics match “{query}”.</p>}
      {(!term || removedMatches) && <div className="tracking-archive">
        <TrackingAccordion title="Removed items" count={`(${layout.removedGroups.length + layout.removedMetrics.length})`} expanded={!!removedExpanded} onToggle={() => setRemovedOpen((current) => !current)} className="tracking-archive-accordion">
          {!removedGroups.length && !removedMetrics.length && <p className="tracking-workspace-empty">No removed items.</p>}
          {removedGroups.map((group) => <section className="tracking-removed-group" key={group.id} aria-label={`Removed ${group.name} group`}>
            <div className="tracking-removed-heading"><h4>{group.name}</h4>
              {archiveActions({ kind: "group", id: group.id }, `${group.name} group`, () => void save({ ...settings, hiddenGroups: (settings.hiddenGroups ?? []).filter((id) => id !== group.id) }, `${group.name} group restored. Individually removed metrics stay below.`))}
            </div>
            <ul>{group.items.filter((item) => !term || matches(group.name) || matches(item.label)).map((item) => removedMetric(item, true))}</ul>
          </section>)}
          {!!removedMetrics.length && <ul className="tracking-removed-metrics">{removedMetrics.map((item) => removedMetric(item))}</ul>}
        </TrackingAccordion>
      </div>}
      </div>
      {form && !mobile && form}
      </div>
      {form && mobile && form}
      {pending && (
        <Confirm
          open
          onClose={() => {
            if (!busy) setPending(null);
          }}
          title={pending.title}
          description={pending.description}
          details={pending.details}
          busy={busy}
          confirmLabel={pending.label}
          busyLabel={pending.title === "Reset tracking metrics to defaults?" ? "Resetting…" : "Working…"}
          variant={pending.destructive ? "danger" : "primary"}
          onConfirm={() =>
            void pending.run().then((done) => {
              if (done) setPending(null);
            })
          }
        />
      )}
      {isAdmin && groupEditor && (
        <TrackingGroupForm
          group={groupEditor.group === "new" ? undefined : groupEditor.group}
          onClose={() => setGroupEditor(null)}
          onSave={async (group) => {
            if (
              groupEditor.settings.groups
                ?.find((old) => old.id === group.id)
                ?.name.trim()
                .toLowerCase() !== group.name.trim().toLowerCase() &&
              layout.groups.some(
                (existing) =>
                  existing.id !== group.id &&
                  existing.name.trim().toLowerCase() ===
                    group.name.trim().toLowerCase(),
              )
            )
              throw new Error("Choose a unique tracking group name.");
            const parsed = trackingWorkspaceSchema.safeParse({
              ...groupEditor.settings,
              ...(trackingGroups.some(id=>id===group.id) ? {defaultGroupOverrides:[...(groupEditor.settings.defaultGroupOverrides ?? []).filter(row=>row.id!==group.id),group]} : {groups: [
                ...(groupEditor.settings.groups ?? []).filter((row) => row.id !== group.id),
                group,
              ]}),
            });
            if (!parsed.success)
              throw new Error(
                parsed.error.issues[0]?.message ?? "Check the group details.",
              );
            if (await save(parsed.data, `${group.name} group saved.`))
              setGroupEditor(null);
          }}
        />
      )}
      {isAdmin && defaultEditor && <DefaultMetricEditor key={`${projectId}:${defaultEditor.id}`} id={defaultEditor.id} projectId={projectId} settings={defaultEditor.settings} onClose={()=>setDefaultEditor(null)} onSave={async config=>{
        const next=trackingWorkspaceSchema.parse({...defaultEditor.settings,defaultMetricOverrides:[...(defaultEditor.settings.defaultMetricOverrides??[]).filter(row=>row.id!==config.id),config]});
        if(!await save(next,`${config.name} configured.`))throw new Error("The configuration was not saved. Check the error and try again.");
      }}/>}
      {notice && <p className="tracking-workspace-notice" role="status">{notice}</p>}
      {errorNotice && <p className="tracking-workspace-notice error-message" role="alert">{errorNotice}</p>}
    </section>
  );
}

function TrackingGroupForm({
  group,
  onSave,
  onClose,
}: {
  group?: SiteTrackingGroup;
  onSave: (group: SiteTrackingGroup) => Promise<void>;
  onClose: () => void;
}) {
  const [id] = useState(() => group?.id ?? newId());
  const [name, setName] = useState(group?.name ?? "");
  const [description, setDescription] = useState(group?.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onSave({ id, name: name.trim(), description: description.trim() });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save the group.",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={group ? "Configure tracking group" : "Add tracking group"}
      description="A group is a collapsible sidebar heading. Add its metrics after saving."
    >
      <form onSubmit={submit}>
        <fieldset disabled={saving} className="metric-form-fields">
          <Field label="Group name" required>
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Blasting"
            />
          </Field>
          <Field label="Description">
            <textarea
              rows={2}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional guidance for this group"
            />
          </Field>
        </fieldset>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <ModalDismiss><Button type="button" variant="secondary" disabled={saving}>
            Cancel
          </Button></ModalDismiss>
          <Button type="submit" disabled={saving}>
            {saving ? "Saving…" : group ? "Save group" : "Create group"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
