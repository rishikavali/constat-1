import { recordTrackingMetric } from "./tracking-access";
import { advanceDefaultVersions, validateVersionedStock, recordDefinition, validateVersionedValues, legacyMetricRecords, recordedMaterialStock, compatibleDailyLabour } from "./versioned-tracking";
import { trackingDeletionPlan, deleteTrackingSelection, type TrackingTarget } from "./tracking-removal";
import type { Access } from "./auth-models";
import { migrateDatabase } from "./migrations";
import { projectCollections, validateOperations } from "./operations-integrity";
import { canWrite } from "./permissions";
import { newId } from "./id";
import { today } from "./format";
import { siteTrackingWorkspace, type TrackingGroup } from "./tracking-workspace";
import {
  Collection,
  Database,
  RecordFor,
  databaseSchema,
  emptyDatabase,
  employeeTypeOf,
} from "./models";
import { defaultTrackingCatalog, type DefaultMetricId, defaultMetricConfiguration, defaultMetricForRecord, validateDefaultConfiguration, validateDefaultValues } from "./default-tracking";
import { advanceCustomConfiguration, customEntryDefinition, customMetricSnapshot, validateMetricEntry, customTrackingDefinitionSchema,
  type CustomTrackingDefinition,
  type CustomTrackingEntry,
} from "./custom-tracking";
import { validateLinkedDropdownRecord } from "./linked-metric";
import { validateWorkItemQuantity, workItemRateEventSchema, type WorkItemRateEvent } from "./work-sheet";
import { isCustomMaterial, validateCustomMaterialStock } from "./custom-material";
import { validateNewExpenseBill } from "./operations-models";

export interface StorageAdapter {
  read(): string | null;
  write(value: string): void;
}
export const STORAGE_KEY = "constat.database.v1";
export class BrowserStorage implements StorageAdapter {
  constructor(private key = STORAGE_KEY) {}
  read() {
    return localStorage.getItem(this.key);
  }
  write(value: string) {
    localStorage.setItem(this.key, value);
  }
}
export function validateDatabase(input: unknown): Database {
  const db = databaseSchema.parse(migrateDatabase(input));
  const unique = (values: string[], message: string) => {
    if (new Set(values).size !== values.length) throw new Error(message);
  };
  for (const key of Object.keys(db).filter(
    (k) => k !== "version",
  ) as Collection[])
    unique(
      db[key].map((r) => r.id),
      "Duplicate record IDs are not allowed.",
    );
  const companies = new Set(db.companies.map((r) => r.id));
  const projects = new Set(db.projects.map((r) => r.id));
  for (const p of db.projects)
    if (!companies.has(p.companyId))
      throw new Error("Project company does not exist.");
  for (const key of projectCollections)
    for (const r of db[key])
      if (!projects.has(r.projectId))
        throw new Error("Record project does not exist.");
  for (const r of db.diesel)
    if (
      !db.machines.some(
        (m) => m.id === r.machineId && m.projectId === r.projectId,
      )
    )
      throw new Error("Choose a machine belonging to this project.");
  for (const r of db.attendance)
    if (
      !db.employees.some(
        (e) => e.id === r.employeeId && e.projectId === r.projectId,
      )
    )
      throw new Error("Attendance employee must belong to this project.");
  unique(
    db.labour.map((r) => `${r.projectId}:${r.date}`),
    "Labour attendance already exists for this date. Edit the existing record.",
  );
  unique(
    db.attendance.map((r) => `${r.projectId}:${r.employeeId}:${r.date}`),
    "Attendance already exists for this employee and date.",
  );
  unique(
    db.defaultTrackingEntries.filter((r) => r.metricId === "daily-work-notes").map((r) => `${r.projectId}:${r.date}`),
    "A daily note already exists for this date. Edit the existing entry.",
  );
  for (const p of db.projects)
    for (const metric of ["steel", "cement", "fine-aggregate", "coarse-aggregate"] as const)
    for (const row of recordedMaterialStock(db, p.id, metric))
      if (row.available < -0.000001)
        throw new Error(
          `Only ${Math.max(0, row.received)} received for ${metric} (${row.unit}). This change would leave stock below zero. Reduce consumption or add a receipt first.`,
        );
  validateOperations(db);
  return db;
}
export class Repository {
  private access: () => Access = () => null;
  setAccessProvider(provider: () => Access) {
    this.access = provider;
    this.refreshAccess();
  }
  private assertWrite(collection: Collection) {
    const access = this.access();
    if (!access || !canWrite(access.role, collection))
      throw new Error(
        "Only an approved Super Admin can configure master data.",
      );
  }
  private assertProject(projectId: string) {
    const access = this.access();
    if (
      !access ||
      (!(access.allProjects ?? access.role === "Super Admin") &&
        !access.projectIds.includes(projectId))
    )
      throw new Error("You do not have access to this construction site.");
  }
  private assertMetric(projectId: string, metric: string | undefined) {
    const access = this.access();
    if (metric && access?.role === "Employee" && !access.trackingMetricIds?.[projectId]?.includes(metric))
      throw new Error("Tracking entry permission is not available for this metric. Contact your company Super Admin.");
  }
  private assertRecord(record: RecordFor<Collection>, collection: Collection) {
    if ("projectId" in record) this.assertMetric(record.projectId, recordTrackingMetric(collection, record as unknown as Record<string, unknown>));
    if ("projectId" in record) this.assertProject(record.projectId);
  }
  private visible: Database = emptyDatabase();
  refreshAccess = () => {
    this.projectSnapshot();
    this.emit();
  };
  attendanceRoster(projectId: string) {
    this.assertProject(projectId);
    const access = this.access();
    const viewIds = access?.trackingViewMetricIds?.[projectId] ?? access?.trackingMetricIds?.[projectId] ?? [];
    if (access?.role === "Employee" && !viewIds.includes("attendance"))
      throw new Error("Attendance viewing permission is not available for this site.");
    const mayMark = access?.role !== "Employee" || Boolean(access.trackingMetricIds?.[projectId]?.includes("attendance"));
    const editableSite = this.db.projects.some(project => project.id === projectId && project.status !== "Completed");
    const savedEmployeeIds = new Set(this.db.attendance.filter(row => row.projectId === projectId).map(row => row.employeeId));
    return this.db.employees.filter(employee => employee.projectId === projectId &&
      (savedEmployeeIds.has(employee.id) || (mayMark && editableSite && employee.status === "Active")));
  }
  private projectSnapshot() {
    const access = this.access();
    if (!access) {
      this.visible = emptyDatabase();
      return;
    }
    if (access.allProjects ?? access.role === "Super Admin") {
      this.visible = access.role === "Employee" ? { ...this.db, workItemRateEvents: [] } : this.db;
      return;
    }
    const ids = new Set(access.projectIds);
    const next = { ...this.db };
    next.projects = this.db.projects.filter((p) => ids.has(p.id));
    next.companies = this.db.companies.filter(
      (company) =>
        company.id === access.organizationId ||
        next.projects.some((project) => project.companyId === company.id),
    );
    const filter = <K extends (typeof projectCollections)[number]>(key: K) => {
      next[key] = this.db[key].filter((r) =>
        ids.has(r.projectId) && (
          access.role !== "Employee" ||
          !recordTrackingMetric(key, r as unknown as Record<string, unknown>) ||
          (access.trackingViewMetricIds?.[r.projectId] ?? access.trackingMetricIds?.[r.projectId] ?? [])
            .includes(recordTrackingMetric(key, r as unknown as Record<string, unknown>)!)
        ),
      ) as Database[K];
    };
    for (const key of projectCollections) filter(key);
    if (access.role === "Employee") next.workItemRateEvents = [];
    this.visible = next;
  }
  // Deliberately minimal discovery catalogue: no location, costs, records or statistics.
  getSiteDirectory() {
    return this.access()
      ? this.db.projects.map(({ id, name }) => ({
          id,
          name,
        }))
      : [];
  }
  projectExists(id: string) {
    return this.db.projects.some((p) => p.id === id);
  }
  initialDemoProjectId() {
    return (
      this.db.projects.find((p) => p.id === "project-demo")?.id ??
      this.db.projects[0]?.id ??
      ""
    );
  }
  syncWorkspaceCatalog(
    companies: Array<{
      id: string;
      name: string;
      createdAt: string;
      updatedAt: string;
    }>,
    projects: Array<{
      id: string;
      companyId: string;
      name: string;
      siteName: string;
      location: string;
      description: string;
      startDate: string;
      legacyMaterialDefaults?: boolean;
      status: "Active" | "On Hold" | "Completed";
      createdAt: string;
      updatedAt: string;
    }>,
  ) {
    const next = structuredClone(this.db);
    for (const company of companies) {
      const index = next.companies.findIndex((row) => row.id === company.id);
      if (index === -1) next.companies.push(company);
      else next.companies[index] = company;
    }
    for (const project of projects) {
      const record = { ...project, nextAccountNumber: 1 };
      const index = next.projects.findIndex((row) => row.id === project.id);
      if (index === -1) {
        next.projects.push(record);
      } else {
        record.nextAccountNumber = next.projects[index].nextAccountNumber;
        next.projects[index] = record;
      }
    }
    this.commit(next);
  }
  private db: Database = emptyDatabase();
  private listeners = new Set<() => void>();
  constructor(private storage: StorageAdapter) {}
  useStorage(storage: StorageAdapter, seed?: () => Database) {
    this.storage = storage;
    return this.hydrate(seed);
  }
  getSnapshot = () => this.visible;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private emit() {
    this.projectSnapshot();
    this.listeners.forEach((fn) => fn());
  }
  hydrate(seed?: () => Database) {
    const raw = this.storage.read();
    if (raw) this.db = validateDatabase(JSON.parse(raw));
    else if (seed) this.commit(seed());
    else this.db = emptyDatabase();
    this.emit();
    return !!raw;
  }
  reload() {
    const raw = this.storage.read();
    this.db = raw ? validateDatabase(JSON.parse(raw)) : emptyDatabase();
    this.emit();
  }
  replace(input: unknown) {
    if (this.access()?.role !== "Super Admin")
      throw new Error("Only a Super Admin can replace application data.");
    this.commit(input);
  }
  private commit(input: unknown) {
    const next = validateDatabase(input);
    try {
      this.storage.write(JSON.stringify(next));
    } catch {
      throw new Error(
        "Browser storage is full or unavailable. Export a backup, remove unused photos, or try a smaller photo. Your existing records have not changed.",
      );
    }
    this.db = next;
    this.emit();
  }
  previewTrackingDeletion(projectId: string, target: TrackingTarget) {
    this.assertWrite("trackingWorkspaces"); this.assertProject(projectId);
    return trackingDeletionPlan(this.db, projectId, target);
  }
  permanentlyDeleteTracking(projectId: string, target: TrackingTarget, signature: string) {
    this.assertWrite("trackingWorkspaces"); this.assertProject(projectId);
    this.commit(deleteTrackingSelection(this.db, projectId, target, signature));
  }
  saveTrackingMetric(input: CustomTrackingDefinition, group: TrackingGroup, rate?: WorkItemRateEvent) {
    this.assertWrite("customTrackingDefinitions");
    this.assertProject(input.projectId);
    const definition = customTrackingDefinitionSchema.parse(input);
    const previous = this.db.customTrackingDefinitions.find(
      (row) => row.id === definition.id,
    );
    if (previous) {
      this.assertProject(previous.projectId);
      if (previous.projectId !== definition.projectId)
        throw new Error("Metrics cannot move to another site.");
    }
    const versioned = advanceCustomConfiguration(previous, definition);
    const next = structuredClone(this.db);
    next.customTrackingDefinitions = [
      ...next.customTrackingDefinitions.filter(
        (row) => row.id !== definition.id,
      ),
      versioned,
    ];
    if (previous) next.customTrackingEntries = next.customTrackingEntries.map(entry =>
      entry.definitionId === previous.id && entry.projectId === previous.projectId ? {...entry, definition: customEntryDefinition(entry, previous)} : entry);
    const settings = siteTrackingWorkspace(next, definition.projectId);
    const workspace = {
      ...settings,
      updatedAt: definition.updatedAt,
      customItems: [
        ...settings.customItems.filter(
          (row) => row.definitionId !== definition.id,
        ),
        {
          definitionId: definition.id,
          group,
          hidden:
            settings.customItems.find(
              (row) => row.definitionId === definition.id,
            )?.hidden ?? false,
        },
      ],
    };
    next.trackingWorkspaces = [
      ...next.trackingWorkspaces.filter(
        (row) => row.projectId !== definition.projectId,
      ),
      workspace,
    ];
    if (rate) {
      this.assertWrite("workItemRateEvents");
      next.workItemRateEvents.push(workItemRateEventSchema.parse(rate));
    }
    this.commit(next);
  }
  save<K extends Collection>(collection: K, record: RecordFor<K>) {
    this.assertWrite(collection);
    this.assertRecord(record, collection);
    const oldRecord = this.db[collection].find((r) => r.id === record.id);
    if (oldRecord) this.assertRecord(oldRecord, collection);
    if (collection === "storeUsage") {
      const usage = record as RecordFor<"storeUsage">;
      const previous = oldRecord as RecordFor<"storeUsage"> | undefined;
      if (usage.used === "No" && ((usage.quantity !== null && usage.quantity !== previous?.quantity) ||
        (usage.team.trim() && usage.team !== previous?.team) || (usage.workArea.trim() && usage.workArea !== previous?.workArea)))
        throw new Error("Only previously saved details can be kept for an unused item.");
    }
    if (collection === "trackingWorkspaces") {
      validateDefaultConfiguration(this.db, record.id, record as RecordFor<"trackingWorkspaces">);
      // Snapshot legacy definitions before any site configuration changes.
      const oldDb=structuredClone(this.db);
      for(const id of Object.keys(defaultTrackingCatalog) as DefaultMetricId[])for(const r of legacyMetricRecords(this.db,record.id,id)){
        const stored=(oldDb[defaultTrackingCatalog[id].collection as Collection] as Array<{id:string;trackingDefinition?:unknown}>).find(row=>row.id===r.id)!;
        stored.trackingDefinition ??= defaultMetricConfiguration(this.db,record.id,id);
      }
      this.db=oldDb;
      record=advanceDefaultVersions(this.db,record.id,record as RecordFor<"trackingWorkspaces">) as RecordFor<K>;
    }
    if(collection === "defaultTrackingEntries") {
      const entry=record as RecordFor<"defaultTrackingEntries">;
      if(oldRecord){const previous=oldRecord as typeof entry;if(previous.projectId!==entry.projectId||previous.metricId!==entry.metricId||JSON.stringify(previous.definition)!==JSON.stringify(entry.definition))throw new Error("Historical configuration cannot change.");}
      else if(JSON.stringify(entry.definition)!==JSON.stringify(defaultMetricConfiguration(this.db,entry.projectId,entry.metricId)))throw new Error("The configuration changed. Reopen the entry form.");
      if(!canWrite(this.access()!.role,defaultTrackingCatalog[entry.metricId].collection as Collection))throw new Error("Only a Super Admin can configure master data.");
      validateVersionedValues(entry.definition,entry.values);
      validateVersionedStock(this.db,entry);
    }
    const metricId = defaultMetricForRecord(collection, record as unknown as Record<string, unknown>);
    if (metricId && "projectId" in record) {
      const definition=recordDefinition(oldRecord??record,defaultMetricConfiguration(this.db,record.projectId,metricId));
      record={...record,trackingDefinition:definition};
      validateDefaultValues(definition,"trackingValues" in record ? record.trackingValues??{} : {},!oldRecord);
    }
    if (collection === "customTrackingDefinitions") {
      record = advanceCustomConfiguration(oldRecord as CustomTrackingDefinition | undefined, record as CustomTrackingDefinition) as RecordFor<K>;
    }
    if (collection === "customTrackingEntries") {
      const entry = record as CustomTrackingEntry;
      const previous = oldRecord as CustomTrackingEntry | undefined;
      if (previous && previous.definitionId !== entry.definitionId)
        throw new Error(
          "The parameter cannot change on an existing entry. Create a new entry instead.",
        );
      const definition = this.db.customTrackingDefinitions.find(
        (row) =>
          row.id === entry.definitionId && row.projectId === entry.projectId,
      );
      if (!definition)
        throw new Error(
          "Choose a custom tracking parameter belonging to this project.",
        );
      if (!previous && definition.status !== "Active")
        throw new Error(
          "This custom tracking parameter is inactive and cannot accept new entries.",
        );
      const expected = previous ? customEntryDefinition(previous, definition) : customMetricSnapshot(definition);
      if (entry.definition && JSON.stringify(entry.definition) !== JSON.stringify(expected))
        throw new Error(previous ? "Historical configuration cannot change." : "The configuration changed. Reopen the entry form.");
      const versioned = {...entry, definition: expected};
      validateMetricEntry(expected, versioned);
      validateWorkItemQuantity(definition, versioned);
      if (isCustomMaterial(this.db, definition)) validateCustomMaterialStock(this.db, definition, versioned);
      const access = this.access();
      validateLinkedDropdownRecord(this.db, versioned, previous,
        access?.role === "Employee" ? access.trackingViewMetricIds?.[entry.projectId] ?? access.trackingMetricIds?.[entry.projectId] ?? [] : null);
      record = versioned as RecordFor<K>;
    }
    if (collection === "employees") {
      const employee = record as RecordFor<"employees">;
      const previous = this.db.employees.find((row) => row.id === employee.id);
      if (previous && employeeTypeOf(previous) !== employeeTypeOf(employee) && this.db.attendance.some((row) => row.employeeId === employee.id)) throw new Error("Employee type cannot change after attendance has been recorded.");
    }
    if (collection === "labour" || collection === "defaultTrackingEntries" && compatibleDailyLabour(record as RecordFor<"defaultTrackingEntries">)) {
      const row = record as RecordFor<"labour">;
      const existing = [
        ...this.db.labour.filter(r => collection !== "labour" || r.id !== row.id),
        ...this.db.defaultTrackingEntries.filter(compatibleDailyLabour).filter(r => collection !== "defaultTrackingEntries" || r.id !== row.id),
      ];
      if (existing.some(r => r.projectId === row.projectId && r.date === row.date)) throw new Error("Labour count already exists for this site and date. Edit the existing count.");
    }
    const next = structuredClone(this.db);
    if (collection === "customTrackingDefinitions" && oldRecord) {
      const previous = oldRecord as CustomTrackingDefinition;
      next.customTrackingEntries = next.customTrackingEntries.map(entry =>
        entry.definitionId === previous.id && entry.projectId === previous.projectId ? {...entry, definition: customEntryDefinition(entry, previous)} : entry);
    }

    if (collection === "accounts") {
      const entry = record as RecordFor<"accounts">;
      const existing = next.accounts.find((r) => r.id === entry.id);
      validateNewExpenseBill(entry, existing?.type);
      if (existing)
        record = {
          ...entry,
          entryNumber: existing.entryNumber,
        } as RecordFor<K>;
      else {
        const project = next.projects.find((p) => p.id === entry.projectId);
        if (!project) throw new Error("Select a project first.");
        const highest = Math.max(
          0,
          ...next.accounts
            .filter((r) => r.projectId === entry.projectId)
            .map((r) => Number(r.entryNumber.replace("SITE-", "")) || 0),
        );
        const sequence = Math.max(project.nextAccountNumber, highest + 1);
        record = {
          ...entry,
          entryNumber: `SITE-${String(sequence).padStart(4, "0")}`,
        } as RecordFor<K>;
        project.nextAccountNumber = sequence + 1;
      }
    }
    if (collection === "issues") {
      const issue = record as RecordFor<"issues">;
      const prior = next.issues.find(row => row.id === issue.id);
      record = {
        ...issue,
        resolvedDate:
          issue.status === "Resolved" ? issue.resolvedDate || today() : "",
        resolvedAt: issue.status === "Resolved"
          ? prior?.status === "Resolved" ? prior.resolvedAt ?? issue.resolvedAt ?? new Date().toISOString() : new Date().toISOString()
          : null,
      } as RecordFor<K>;
    }
    const rows = next[collection] as RecordFor<K>[];
    const index = rows.findIndex((r) => r.id === record.id);
    if (index === -1) {
      rows.push(record);
    } else rows[index] = record;
    this.commit(next);
  }
  remove(collection: Collection, id: string) {
    this.assertWrite(collection);
    const record = this.db[collection].find((r) => r.id === id);
    if (!record) throw new Error("Record not found.");
    this.assertRecord(record, collection);
    const next = structuredClone(this.db);
    if (
      collection === "machines" &&
      next.diesel.some((r) => r.machineId === id)
    )
      throw new Error(
        "This machine has diesel entries. Delete its diesel entries before deleting the machine.",
      );
    if (
      collection === "machines" &&
      next.issues.some((r) => r.machineId === id)
    )
      throw new Error(
        "This machine is linked to a site issue. Unlink it before deleting.",
      );
    if (
      collection === "storeItems" &&
      (next.storeUsage.some((r) => r.storeItemId === id) ||
        next.defaultTrackingEntries.some((r) => r.projectId === (record as RecordFor<"storeItems">).projectId &&
          r.metricId === "stores" && r.values.storeItemId === id) ||
        next.issues.some((r) => r.storeItemId === id))
    )
      throw new Error(
        "This item has usage or issue history. Deactivate it instead, or remove its references first.",
      );
    if (
      collection === "workActivities" &&
      next.workLogs.some((r) => r.activityId === id)
    )
      throw new Error("This activity has work entries. Deactivate it instead.");
    if (
      collection === "accountCategories" &&
      next.accounts.some((r) => r.categoryId === id)
    )
      throw new Error(
        "This category has account entries. Deactivate it instead.",
      );
    if (
      collection === "customTrackingDefinitions" &&
      next.customTrackingEntries.some((r) => r.definitionId === id)
    )
      throw new Error(
        "This parameter has historical entries. Deactivate it instead.",
      );
    if (collection === "employees" && next.attendance.some((r) => r.employeeId === id))
      throw new Error("This employee has attendance history. Mark the employee inactive to keep those records.");
    if (collection === "companies" || collection === "projects") {
      const projectIds = new Set(
        next.projects
          .filter((r) =>
            collection === "companies" ? r.companyId === id : r.id === id,
          )
          .map((r) => r.id),
      );
      next.projects = next.projects.filter((r) => !projectIds.has(r.id));
      const removeProjectRecords = <
        K extends (typeof projectCollections)[number],
      >(
        key: K,
      ) => {
        next[key] = next[key].filter(
          (r) => !projectIds.has(r.projectId),
        ) as Database[K];
      };
      for (const key of projectCollections) removeProjectRecords(key);
    }
    // Assign through a generic helper to preserve each collection's record type.
    const filter = <K extends Collection>(key: K) => {
      next[key] = next[key].filter((r) => r.id !== id) as Database[K];
    };
    filter(collection);
    this.commit(next);
  }
  clearAttendance(projectId: string, date: string) {
    this.assertProject(projectId);
    this.assertMetric(projectId, "attendance");
    this.commit({
      ...this.db,
      attendance: this.db.attendance.filter(
        (r) => r.projectId !== projectId || r.date !== date,
      ),
    });
  }
  saveAttendance(
    projectId: string,
    date: string,
    entries: {
      employeeId: string;
      status: "Present" | "Absent";
      notes: string;
      trackingValues?: Record<string,string>;
    }[],
  ) {
    const next = structuredClone(this.db);
    this.assertProject(projectId);
    this.assertMetric(projectId, "attendance");
    const stamp = new Date().toISOString();
    for (const entry of entries) {
      const old = next.attendance.find(
        (r) =>
          r.projectId === projectId &&
          r.date === date &&
          r.employeeId === entry.employeeId,
      );
      const record = {
        ...entry,
        trackingValues:entry.trackingValues??old?.trackingValues,
        trackingDefinition:old?.trackingDefinition??defaultMetricConfiguration(this.db,projectId,"attendance"),
        projectId,
        date,
        id: old?.id ?? newId(),
        createdAt: old?.createdAt ?? stamp,
        updatedAt: stamp,
      };
      validateDefaultValues(recordDefinition(record,defaultMetricConfiguration(this.db, projectId, "attendance")), record.trackingValues ?? {}, !old);
      next.attendance = next.attendance.filter((r) => r.id !== record.id);
      next.attendance.push(record);
    }
    this.commit(next);
  }
}
