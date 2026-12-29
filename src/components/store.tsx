"use client";
import { employeeMetricIds, employeeViewMetricIds } from "@/lib/tracking-access";
import { expandWorkSheetGrant, WHOLE_WORK_SHEET } from "@/lib/whole-work-sheet-access";
import { sameAccessIds } from "@/lib/unsaved-changes";
import { onSiteAccessChanged } from "@/lib/site-access-refresh";
import { saveProjectAssignment } from "@/lib/supabase/projects";
import { SiteReadOnlyContext } from "./site-read-only";
import { usePathname } from "next/navigation";
import { isSummaryRoute, workspaceEntry } from "@/lib/workspace-access";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import { resolveDemoProjectSelection, resolveProjectSelection } from "@/lib/project-selection";
import { newId } from "@/lib/id";
import type { Access } from "@/lib/auth-models";
import { AuthRepository, AUTH_KEY, SESSION_KEY } from "@/lib/auth-repository";
import {
  PURCHASE_KEY,
  PurchaseRequestRepository,
} from "@/lib/purchase-repository";
import { BrowserStorage, Repository, STORAGE_KEY } from "@/lib/repository";
import type { Collection, Database, RecordFor } from "@/lib/models";
import { createDemoSeed, createSeed, samplePhoto } from "@/lib/seed";
import { createClient } from "@/lib/supabase/client";
import { clearCloudAttendanceDay, readAttendanceDay, saveCloudAttendanceDay, type AttendanceMarkInput, type AttendanceSubmission } from "@/lib/supabase/attendance-day";
import { readAllRows } from "@/lib/supabase/read-all";
import {
  authUserFromResult,
  shouldReloadWorkspaceForAuthEvent,
  WorkspaceReadGate,
  workspaceReadFailureMessage,
} from "@/lib/supabase/session-state";
import { workActivityFromRow, workLogFromRow } from "@/lib/supabase/daily-work";
import {
  emptyCloudWorkspace,
  publicUserFromWorkspace,
  workspaceSummaryAccess,
  workspaceWorkValueAccess,
  type CloudWorkspace,
} from "@/lib/supabase/workspace";
import type { CustomTrackingDefinition, TrackingMetricRevision } from "@/lib/custom-tracking";
import type {
  TrackingTarget,
  TrackingDeletionPlan,
} from "@/lib/tracking-removal";
import type { TrackingGroup } from "@/lib/tracking-workspace";
import type { Database as SupabaseDatabase } from "@/lib/supabase/database.types";
import type { WorkActivity, WorkLog } from "@/lib/operations-models";
import { machineFromRow } from "@/lib/supabase/machinery";
import {
  accountCategoryFromRow,
  accountFromRow,
  attendanceFromRow,
  cloudLoadFailure,
  collectionDomain,
  concreteFromRow,
  customDefinitionFromRow,
  customEntryFromRow,
  trackingWorkspaceFromRow,
  versionedEntryFromRow,
  deleteCloudRecord,
  dieselFromRow,
  employeeFromRow,
  issueFromRow,
  labourFromRow,
  materialFromRow,
  operationalErrorMessage,
  saveCloudRecord,
  saveNewCloudExpense,
  UnconfirmedExpenseSave,
  storeItemFromRow,
  storeUsageFromRow,
  workItemRateEventFromRow,
  type CloudCollection,
  type CloudDomain,
  type CloudDomainData,
} from "@/lib/supabase/operations";
import {
  isMediaCollection,
  versionedMediaRecord,
  mediaPaths,
  removePrivateMedia,
  queueMediaCleanup,
  retryPendingMediaCleanup,
  uploadRecordMedia,
  uploadDiaryMedia,
  type MediaRecord,
} from "@/lib/supabase/media";

import { pendingSitePayload, type ProjectInput } from "@/lib/project-entry";

export type IdentityMode = "loading" | "demo" | "supabase";

type SignupInput = {
  fullName: string;
  email: string;
  username: string;
  password: string;
};

type ContextValue = {
  supabase: ReturnType<typeof createClient>;
  repo: Repository;
  auth: AuthRepository;
  purchases: PurchaseRequestRepository;
  ready: boolean;
  error: string;
  authError: string;
  clearError: () => void;
  mode: IdentityMode;
  workspace: CloudWorkspace;
  selection: { companyId: string; projectId: string };
  selectWorkspace: (companyId: string, projectId: string) => void;
  login: (identifier: string, password: string, onSessionReady?: () => void) => Promise<void>;
  startDemo: (role: "super_admin" | "employee") => Promise<void>;
  signup: (input: SignupInput) => Promise<{ confirmationRequired: boolean }>;
  logout: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  confirmReportAccess: (projectId: string) => Promise<boolean>;
  refreshSiteData: (projectId: string) => void;
  createOrganization: (name: string) => Promise<string>;
  createEmployeeInvitation: (email: string, summaryAccess?: boolean) => Promise<string>;
  acceptEmployeeInvitation: (code: string) => Promise<void>;
  approveEmployeeMembership: (
    membershipId: string,
    projectIds: string[],
    summaryAccess?: boolean,
  ) => Promise<void>;
  setEmployeeSummaryAccess: (membershipId: string, enabled: boolean) => Promise<void>;
  summaryAccess: "allowed" | "denied" | "checking" | "error";
  deactivateEmployeeMembership: (membershipId: string) => Promise<void>;
  createProject: (input: ProjectInput, requestId?: string) => Promise<string>;
  setProjectAccess: (
    profileId: string,
    projectId: string,
    enabled: boolean,
  ) => Promise<void>;
  cloudDailyWork: CloudDailyWorkState;
  refreshDailyWork: () => void;
  cloudDomains: Record<CloudDomain, CloudDomainState>;
  refreshCloudDomain: (domain: CloudDomain) => void;
  prepareDailyRecording: (projectId: string, metric: DailyRecordingMetric) => () => void;
  saveOperationalRecord: <K extends Collection>(
    collection: K,
    record: RecordFor<K>,
    newExpense?: "submit" | "retry",
  ) => Promise<void>;
  previewTrackingDeletion: (
    projectId: string,
    target: TrackingTarget,
  ) => Promise<TrackingDeletionPlan>;
  permanentlyDeleteTracking: (
    projectId: string,
    target: TrackingTarget,
    signature: string,
  ) => Promise<boolean>;
  saveTrackingMetric: (
    definition: CustomTrackingDefinition,
    group: TrackingGroup,
    revision: TrackingMetricRevision,
    workRate?: { unit: string; rate: number },
  ) => Promise<void>;
  setWorkItemRate: (projectId: string, definitionId: string, unit: string, rate: number) => Promise<void>;
  deleteOperationalRecord: (
    collection: Collection,
    id: string,
  ) => Promise<void>;
  saveAttendanceDay: (
    projectId: string,
    date: string,
    entries: AttendanceMarkInput[],
    submission?: AttendanceSubmission,
    refreshInPlace?: boolean,
  ) => Promise<void>;
  clearAttendanceDay: (projectId: string, date: string, submission?: AttendanceSubmission, refreshInPlace?: boolean) => Promise<void>;
};

export type DailyRecordingMetric = "attendance" | "labour" | "daily-machinery-usage" | "daily-work-notes";

type CloudDailyWorkState = {
  organizationId: string;
  projectId: string;
  activities: WorkActivity[];
  logs: WorkLog[];
  loading: boolean;
  error: string;
};

export type CloudDomainState = {
  organizationId: string;
  projectId: string;
  data: CloudDomainData;
  loading: boolean;
  error: string;
  recordingMetric?: DailyRecordingMetric;
};

const cloudDomainNames: CloudDomain[] = [
  "machinery",
  "workforce",
  "customTracking",
  "materials",
  "costs",
  "issues",
];

function emptyCloudDomain(
  organizationId = "",
  projectId = "",
  loading = false,
): CloudDomainState {
  return { organizationId, projectId, data: {}, loading, error: "" };
}

function emptyCloudDomains(): Record<CloudDomain, CloudDomainState> {
  return Object.fromEntries(
    cloudDomainNames.map((domain) => [domain, emptyCloudDomain()]),
  ) as Record<CloudDomain, CloudDomainState>;
}

function emptyCloudDailyWork(
  organizationId = "",
  projectId = "",
  loading = false,
): CloudDailyWorkState {
  return {
    organizationId,
    projectId,
    activities: [],
    logs: [],
    loading,
    error: "",
  };
}

const Context = createContext<ContextValue | null>(null);

function statusLabel(status: "active" | "on_hold" | "completed") {
  if (status === "on_hold") return "On Hold" as const;
  if (status === "completed") return "Completed" as const;
  return "Active" as const;
}

function isoTimestamp(value: string) {
  return new Date(value).toISOString();
}

export function workspacePreferenceKey(userId: string) {
  return `constat.workspace.v2.${userId}`;
}

function operationalStorageKey(userId: string) {
  return `${STORAGE_KEY}.${userId}`;
}

export function StoreProvider({
  children,
  initialDemoMode = false,
}: {
  children: React.ReactNode;
  initialDemoMode?: boolean;
}) {
  const [services] = useState(() => {
    const repo = new Repository(new BrowserStorage());
    const auth = new AuthRepository(
      new BrowserStorage(AUTH_KEY),
      new BrowserStorage(SESSION_KEY),
      (id) => repo.projectExists(id),
    );
    const purchases = new PurchaseRequestRepository(
      new BrowserStorage(PURCHASE_KEY),
    );
    return { repo, auth, purchases, supabase: createClient() };
  });
  const { repo, auth, purchases, supabase } = services;
  const pathname = usePathname();
  const [selection, setSelection] = useState({ companyId: "", projectId: "" });
  const [mode, setMode] = useState<IdentityMode>("loading");
  const [workspace, setWorkspace] =
    useState<CloudWorkspace>(emptyCloudWorkspace);
  const [verifiedSummary, setVerifiedSummary] = useState<{
    key: string; result: "allowed" | "denied" | "error";
  } | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [authError, setAuthError] = useState("");
  const [cloudDailyWork, setCloudDailyWork] =
    useState<CloudDailyWorkState>(emptyCloudDailyWork);
  const [dailyWorkReloadToken, setDailyWorkReloadToken] = useState(0);
  const [cloudDomains, setCloudDomains] = useState(emptyCloudDomains);
  const [dailyRecording, setDailyRecording] = useState<{
    userId: string | undefined; projectId: string; metric: DailyRecordingMetric;
  } | null>(null);
  const actorId = workspace.authUser?.id;
  const prepareDailyRecording = useCallback((projectId: string, metric: DailyRecordingMetric) => {
    const scope = { userId: actorId, projectId, metric };
    setDailyRecording(scope);
    return () => setDailyRecording(current => current === scope ? null : current);
  }, [actorId]);
  const [cloudDomainReloads, setCloudDomainReloads] = useState<
    Record<CloudDomain, number>
  >(
    () =>
      Object.fromEntries(
        cloudDomainNames.map((domain) => [domain, 0]),
      ) as Record<CloudDomain, number>,
  );
  const modeRef = useRef<IdentityMode>("loading");
  const workspaceRef = useRef(workspace);
  const selectionRef = useRef(selection);
  const membership = workspace.organizationMemberships.find(row =>
    row.organization_id === selection.companyId && row.profile_id === workspace.authUser?.id &&
    row.status === "approved");
  const mayViewWorkValues = mode === "supabase" && workspaceWorkValueAccess(workspace, selection.companyId, selection.projectId);
  const cachedTracking = cloudDomains.customTracking;
  if (!mayViewWorkValues && cachedTracking.data.workItemRateEvents?.length) {
    setCloudDomains({ ...cloudDomains, customTracking: { ...cachedTracking,
      data: { ...cachedTracking.data, workItemRateEvents: [] } } });
  }
  const summaryRoute = isSummaryRoute(pathname);
  const coAdminSummarySite = mode === "supabase" && summaryRoute && membership?.role === "employee" &&
    membership.can_view_summaries ? selection.projectId : "";
  const summaryKey = coAdminSummarySite ? `${workspace.authUser?.id}:${coAdminSummarySite}:${pathname}` : "";
  if (verifiedSummary && verifiedSummary.key !== summaryKey) setVerifiedSummary(null);
  const summaryAccess = summaryKey
    ? verifiedSummary?.key === summaryKey ? verifiedSummary.result : "checking"
    : membership?.role === "super_admin" || mode === "demo" ? "allowed" : "denied";
  const restrictedDailyData = pathname === "/on-site" || pathname === "/login" || pathname === workspaceEntry ||
    (summaryRoute && summaryAccess !== "allowed");
  const recordingMetric = pathname === "/on-site" && dailyRecording?.projectId === selection.projectId &&
    dailyRecording.userId === workspace.authUser?.id ? dailyRecording.metric : undefined;
  const workforceRecording = recordingMetric === "attendance" || recordingMetric === "labour" ? recordingMetric : undefined;
  const trackingRecording = recordingMetric === "attendance" ? undefined : recordingMetric;
  useEffect(() => {
    if (!summaryKey) return;
    let current = true;
    void supabase.rpc("can_view_site_summaries", { target_project_id: coAdminSummarySite }).then(result => {
      if (current) setVerifiedSummary({
        key: summaryKey, result: result.error ? "error" : result.data === true ? "allowed" : "denied",
      });
    }, () => {
      if (current) setVerifiedSummary({ key: summaryKey, result: "error" });
    });
    return () => { current = false; };
  }, [summaryKey, coAdminSummarySite, supabase]);
  const repositoryKeyRef = useRef(STORAGE_KEY);
  const freshDemoSeedRef = useRef(false);
  const explicitAuthOperationRef = useRef(false);
  const workspaceReadGateRef = useRef(new WorkspaceReadGate());
  const dailyWorkRequestRef = useRef(0);
  const cloudDomainRequestsRef = useRef<Record<CloudDomain, number>>(
    Object.fromEntries(cloudDomainNames.map((domain) => [domain, 0])) as Record<
      CloudDomain,
      number
    >,
  );

  const switchRepositoryStorage = useCallback(
    (key: string, seed?: () => ReturnType<typeof createSeed>) => {
      if (repositoryKeyRef.current === key) return;
      repositoryKeyRef.current = key;
      const hadSavedData = repo.useStorage(new BrowserStorage(key), seed);
      if (key === STORAGE_KEY && !hadSavedData) freshDemoSeedRef.current = true;
    },
    [repo],
  );

  const updateMode = useCallback((next: IdentityMode) => {
    modeRef.current = next;
    setMode(next);
  }, []);

  const updateSelection = useCallback(
    (next: { companyId: string; projectId: string }) => {
      selectionRef.current = next;
      setSelection(next);
    },
    [],
  );

  const clearCloudWorkspace = useCallback(() => {
    const empty = emptyCloudWorkspace();
    workspaceRef.current = empty;
    setWorkspace(empty);
    updateSelection({ companyId: "", projectId: "" });
    dailyWorkRequestRef.current += 1;
    for (const domain of cloudDomainNames)
      cloudDomainRequestsRef.current[domain] += 1;
    setCloudDailyWork(emptyCloudDailyWork());
    setCloudDomains(emptyCloudDomains());
    switchRepositoryStorage(STORAGE_KEY, () =>
      createDemoSeed(samplePhoto(), samplePhoto("bill")),
    );
    updateMode("supabase");
    repo.refreshAccess();
  }, [repo, switchRepositoryStorage, updateMode, updateSelection]);

  const transitionIdentity = useCallback(
    (userId: string | null, loading: boolean) => {
      workspaceReadGateRef.current.transition(userId);
      clearCloudWorkspace();
      setAuthError("");
      setReady(!loading);
    },
    [clearCloudWorkspace],
  );

  const refreshDailyWork = useCallback(() => {
    setCloudDailyWork((current) =>
      current.organizationId === selectionRef.current.companyId &&
      current.projectId === selectionRef.current.projectId
        ? { ...current, loading: true, error: "" }
        : current,
    );
    setDailyWorkReloadToken((token) => token + 1);
  }, []);

  const refreshCloudDomain = useCallback((domain: CloudDomain) => {
    setCloudDomains((current) => ({
      ...current,
      [domain]:
        current[domain].organizationId === selectionRef.current.companyId &&
        current[domain].projectId === selectionRef.current.projectId
          ? { ...current[domain], loading: true, error: "" }
          : current[domain],
    }));
    setCloudDomainReloads((current) => ({
      ...current,
      [domain]: current[domain] + 1,
    }));
  }, []);

  const refreshSiteData = useCallback((projectId: string) => {
    if (modeRef.current !== "supabase" || selectionRef.current.projectId !== projectId) return;
    for (const domain of cloudDomainNames) refreshCloudDomain(domain);
    refreshDailyWork();
  }, [refreshCloudDomain, refreshDailyWork]);

  useEffect(() => onSiteAccessChanged(refreshSiteData), [refreshSiteData]);

  const cloudAccess = useCallback((): Access => {
    const current = workspaceRef.current;
    const userId = current.authUser?.id;
    if (!userId || !selectionRef.current.companyId) return null;
    const membership = current.organizationMemberships.find(
      (row) =>
        row.organization_id === selectionRef.current.companyId &&
        row.profile_id === userId &&
        row.status === "approved",
    );
    if (!membership) return null;
    return {
      role: membership.role === "super_admin" ? "Super Admin" : "Employee",
      projectIds: current.projects
        .filter(
          (project) => project.organization_id === membership.organization_id,
        )
        .map((project) => project.id),
      allProjects: false,
      organizationId: membership.organization_id,
    };
  }, []);

  function selectWorkspace(companyId: string, projectId: string) {
    if (typeof window !== "undefined" &&
      (companyId !== selectionRef.current.companyId || projectId !== selectionRef.current.projectId) &&
      !window.dispatchEvent(new Event("constat:before-site-switch", { cancelable: true }))) return;
    if (modeRef.current === "supabase") {
      const current = workspaceRef.current;
      const userId = current.authUser?.id;
      const organizationAllowed = current.organizationMemberships.some(
        (row) =>
          row.organization_id === companyId &&
          row.profile_id === userId &&
          row.status === "approved",
      );
      const projectAllowed =
        !projectId ||
        current.projects.some(
          (project) =>
            project.id === projectId && project.organization_id === companyId,
        );
      if (!organizationAllowed || !projectAllowed) {
        toast.error("This site is not assigned to you.");
        return;
      }
    } else if (
      projectId &&
      !repo
        .getSnapshot()
        .projects.some(
          (project) =>
            project.id === projectId && project.companyId === companyId,
        )
    ) {
      toast.error("This site is not assigned to you.");
      return;
    }

    const next = { companyId, projectId };
    updateSelection(next);
    repo.refreshAccess();
    try {
      const key =
        modeRef.current === "supabase" && workspaceRef.current.authUser
          ? workspacePreferenceKey(workspaceRef.current.authUser.id)
          : "constat.workspace.v1";
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      toast.error("Selection could not be remembered.");
    }
  }

  const loadWorkspace = useCallback(
    async (authUserOverride?: CloudWorkspace["authUser"]) => {
      const gate = workspaceReadGateRef.current;
      const requestId = gate.begin();
      let requestUserId: string | null | undefined;
      try {
        const authUser =
          authUserOverride === undefined
            ? authUserFromResult(await supabase.auth.getUser())
            : authUserOverride;
        if (!gate.isLatest(requestId)) return false;
        requestUserId = authUser?.id ?? null;
        const adopted = gate.adopt(requestId, requestUserId);
        if (!adopted.current) return false;
        if (adopted.changed) {
          clearCloudWorkspace();
          setReady(false);
        }
        if (!authUser) {
          clearCloudWorkspace();
          if (!gate.isCurrent(requestId, requestUserId)) return false;
          setAuthError("");
          setReady(true);
          return true;
        }

        switchRepositoryStorage(operationalStorageKey(authUser.id));

        const profileResult = await supabase.rpc("ensure_my_profile");
        if (profileResult.error) throw profileResult.error;
        if (!gate.isCurrent(requestId, requestUserId)) return false;

        const [
          profile,
          organizations,
          memberships,
          projects,
          projectMemberships,
        ] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", authUser.id).single(),
          readAllRows((from, to) => supabase
            .from("organizations")
            .select("*", { count: "exact" })
            .eq("status", "active")
            .order("name").order("id").range(from, to)),
          readAllRows((from, to) => supabase
            .from("organization_memberships")
            .select("*", { count: "exact" })
            .order("created_at").order("id").range(from, to)),
          readAllRows((from, to) => supabase.from("projects").select("*", { count: "exact" }).order("name").order("id").range(from, to)),
          readAllRows((from, to) => supabase.from("project_memberships").select("*", { count: "exact" }).order("created_at").order("id").range(from, to)),
        ]);
        const firstError = [
          profile.error,
          organizations.error,
          memberships.error,
          projects.error,
          projectMemberships.error,
        ].find(Boolean);
        if (firstError) throw firstError;

        const memberRows = memberships.data ?? [];
        const profileIds = [
          ...new Set(memberRows.map((row) => row.profile_id)),
        ];
        const memberProfiles = profileIds.length
          ? await readAllRows((from, to) => supabase
              .from("profiles")
              .select("id, full_name, username", { count: "exact" })
              .in("id", profileIds).order("id").range(from, to))
          : { data: [], error: null };
        if (memberProfiles.error) throw memberProfiles.error;
        const profileById = new Map(
          (memberProfiles.data ?? []).map((row) => [row.id, row]),
        );

        if (!gate.isCurrent(requestId, requestUserId)) return false;
        const next: CloudWorkspace = {
          authUser,
          profile: profile.data,
          organizations: organizations.data ?? [],
          organizationMemberships: memberRows.map((row) => ({
            ...row,
            profile: profileById.get(row.profile_id) ?? null,
          })),
          projects: projects.data ?? [],
          projectMemberships: projectMemberships.data ?? [],
        };
        const previousProjects = workspaceRef.current.projects;
        workspaceRef.current = next;
        setWorkspace(next);
        updateMode("supabase");

        const ownOrganizationIds = new Set(
          next.organizationMemberships
            .filter(
              (row) =>
                row.profile_id === authUser.id && row.status === "approved",
            )
            .map((row) => row.organization_id),
        );
        let saved = { companyId: "", projectId: "" };
        try {
          saved = JSON.parse(
            localStorage.getItem(workspacePreferenceKey(authUser.id)) ?? "null",
          ) ?? { companyId: "", projectId: "" };
        } catch {
          /* Workspace selection is optional. */
        }
        const companyId = ownOrganizationIds.has(saved.companyId)
          ? saved.companyId
          : (next.organizations.find((row) => ownOrganizationIds.has(row.id))
              ?.id ?? "");
        const allowedProjects = next.projects.filter(
          (project) => project.organization_id === companyId,
        );
        const projectId = resolveProjectSelection(
          allowedProjects,
          saved.projectId,
          previousProjects,
        );
        updateSelection({ companyId, projectId });
        if (companyId !== saved.companyId || projectId !== saved.projectId) {
          try {
            localStorage.setItem(
              workspacePreferenceKey(authUser.id),
              JSON.stringify({ companyId, projectId }),
            );
          } catch {
            /* Workspace selection is optional. */
          }
        }

        repo.syncWorkspaceCatalog(
          next.organizations.map((organization) => ({
            id: organization.id,
            name: organization.name,
            createdAt: isoTimestamp(organization.created_at),
            updatedAt: isoTimestamp(organization.updated_at),
          })),
          next.projects.map((project) => ({
            id: project.id,
            companyId: project.organization_id,
            name: project.name,
            siteName: project.site_name,
            location: project.location,
            description: project.description ?? "",
            startDate: project.start_date ?? "",
            legacyMaterialDefaults: project.legacy_material_defaults,
            status: statusLabel(project.status),
            createdAt: isoTimestamp(project.created_at),
            updatedAt: isoTimestamp(project.updated_at),
          })),
        );
        repo.refreshAccess();
        setAuthError("");
        setReady(true);
        return true;
      } catch (caught) {
        if (
          gate.isLatest(requestId) &&
          (requestUserId === undefined ||
            gate.isCurrent(requestId, requestUserId))
        ) {
          setAuthError(workspaceReadFailureMessage(caught));
          setReady(true);
          throw caught;
        }
        return false;
      }
    },
    [
      clearCloudWorkspace,
      repo,
      supabase,
      switchRepositoryStorage,
      updateMode,
      updateSelection,
    ],
  );

  async function login(identifier: string, password: string, onSessionReady?: () => void) {
    setAuthError("");
    const normalized = identifier.trim().toLowerCase();
    if (!normalized.includes("@"))
      throw new Error("Use your email address to sign in.");
    await fetch("/auth/demo", { method: "DELETE" });
    auth.logout();
    explicitAuthOperationRef.current = true;
    try {
      const result = await supabase.auth.signInWithPassword({
        email: normalized,
        password,
      });
      if (result.error) throw new Error(result.error.message);
      if (workspaceReadGateRef.current.currentUserId !== result.data.user.id)
        transitionIdentity(result.data.user.id, true);
      // The protected route can start loading while workspace data is fetched.
      // A navigation failure must not invalidate an otherwise valid sign-in.
      if (result.data.session) {
        try { onSessionReady?.(); } catch { /* Navigation can retry after workspace loading. */ }
      }
      if (!(await loadWorkspace(result.data.user)))
        throw new Error("The signed-in account changed. Please try again.");
    } finally {
      explicitAuthOperationRef.current = false;
    }
  }

  async function startDemo(role: "super_admin" | "employee") {
    if (!ready || modeRef.current === "loading")
      throw new Error("The sample workspace is still loading. Please try again.");
    const { data, error } = await supabase.auth.getSession();
    if (error) throw new Error("Account status is unavailable. Please try again.");
    if (data.session)
      throw new Error("Sign out of your registered account before opening the sample workspace.");
    const response = await fetch("/auth/demo", { method: "POST" });
    if (!response.ok) {
      if (response.status === 409)
        throw new Error("Sign out of your registered account before opening the sample workspace.");
      throw new Error("Could not start the sample workspace. Please try again.");
    }
    try {
      transitionIdentity(null, false);
      switchRepositoryStorage(STORAGE_KEY, () =>
        createDemoSeed(samplePhoto(), samplePhoto("bill")),
      );
      await auth.hydrate(repo.initialDemoProjectId(), freshDemoSeedRef.current);
      auth.enterDemo(role);
      const localProject = repo.getSnapshot().projects[0];
      updateMode("demo");
      updateSelection({
        companyId: localProject?.companyId ?? "",
        projectId: localProject?.id ?? "",
      });
      repo.refreshAccess();
    } catch (caught) {
      await fetch("/auth/demo", { method: "DELETE" });
      auth.logout();
      throw caught;
    }
  }

  async function signup(input: SignupInput) {
    setAuthError("");
    await fetch("/auth/demo", { method: "DELETE" });
    auth.logout();
    explicitAuthOperationRef.current = true;
    try {
      const result = await supabase.auth.signUp({
        email: input.email.trim().toLowerCase(),
        password: input.password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/onboarding/company`,
          data: {
            full_name: input.fullName.trim(),
            username: input.username.trim().toLowerCase(),
          },
        },
      });
      if (result.error) throw new Error(result.error.message);
      if (result.data.session && result.data.user) {
        if (workspaceReadGateRef.current.currentUserId !== result.data.user.id)
          transitionIdentity(result.data.user.id, true);
        if (!(await loadWorkspace(result.data.user)))
          throw new Error("The signed-in account changed. Please try again.");
      }
      return { confirmationRequired: !result.data.session };
    } finally {
      explicitAuthOperationRef.current = false;
    }
  }

  async function logout() {
    const previousMode = modeRef.current;
    const demoResponse = await fetch("/auth/demo", { method: "DELETE" });
    if (!demoResponse.ok) throw new Error("Could not clear the demo session.");
    if (previousMode === "demo") {
      transitionIdentity(null, false);
      auth.logout();
    } else {
      // Hide the workspace immediately, but do not navigate to /login until
      // Supabase has cleared the server-visible session cookie.
      transitionIdentity(null, true);
      explicitAuthOperationRef.current = true;
      try {
        const result = await supabase.auth.signOut();
        if (result.error) throw new Error(result.error.message);
        setReady(true);
      } catch (caught) {
        // A failed sign-out may leave a valid session. Re-verify it without
        // restoring any workspace from a stale pre-sign-out request.
        await loadWorkspace().catch(() => undefined);
        throw caught;
      } finally {
        explicitAuthOperationRef.current = false;
      }
    }
  }

  async function createOrganization(name: string) {
    const result = await supabase.rpc("create_organization_with_owner", {
      organization_name: name,
    });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
    return result.data;
  }

  async function createEmployeeInvitation(email: string, summaryAccess = false) {
    const organizationId = selectionRef.current.companyId;
    if (!organizationId) throw new Error("Select a company first.");
    const result = await supabase.rpc("create_employee_invitation_with_access", {
      target_organization_id: organizationId,
      target_email: email.trim().toLowerCase(),
      enabled: summaryAccess,
    });
    if (result.error) throw new Error(result.error.message);
    return result.data;
  }

  async function acceptEmployeeInvitation(code: string) {
    const result = await supabase.rpc("accept_employee_invitation", {
      invitation_code: code.trim(),
    });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
  }

  async function approveEmployeeMembership(
    membershipId: string,
    projectIds: string[],
    summaryAccess = false,
  ) {
    const result = await supabase.rpc("approve_employee_membership_with_access", {
      target_membership_id: membershipId,
      target_project_ids: projectIds,
      enabled: summaryAccess,
    });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
  }

  async function setEmployeeSummaryAccess(membershipId: string, enabled: boolean) {
    const result = await supabase.rpc("set_employee_summary_access", { target_membership_id: membershipId, enabled });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
  }

  async function deactivateEmployeeMembership(membershipId: string) {
    const result = await supabase.rpc("deactivate_employee_membership", {
      target_membership_id: membershipId,
    });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
  }

  async function createProject(
    input: ProjectInput,
    requestId = crypto.randomUUID(),
  ) {
    const organizationId = selectionRef.current.companyId;
    if (!organizationId) throw new Error("Create or select a company first.");
    const projectId = requestId;
    const mode = await supabase.rpc("billing_runtime_mode");
    if (mode.error || !["test", "live"].includes(mode.data ?? ""))
      throw new Error(
        "Site billing configuration could not be checked. Please try again.",
      );
    const result = await supabase.rpc(
      mode.data === "live"
        ? "create_pending_live_paid_site"
        : "create_pending_paid_site",
      pendingSitePayload(input, organizationId, projectId),
    );
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
    return projectId;
  }

  async function setProjectAccess(
    profileId: string,
    projectId: string,
    enabled: boolean,
  ) {
    const organizationId = selectionRef.current.companyId;
    const existing = workspaceRef.current.projectMemberships.find(
      (row) => row.profile_id === profileId && row.project_id === projectId,
    );
    await saveProjectAssignment(supabase, { organizationId, projectId, profileId, enabled,
      actorId: workspaceRef.current.authUser?.id ?? null, existingId: existing?.id });
    await loadWorkspace(workspaceRef.current.authUser);
  }

  useEffect(() => {
    let active = true;
    repo.setAccessProvider(() =>
      modeRef.current === "demo" ? auth.getAccess() : cloudAccess(),
    );
    const unsubscribeLocal = auth.subscribe(() => repo.refreshAccess());
    const initialize = async () => {
      try {
        const hasSavedDemo = repo.hydrate(() => createDemoSeed(samplePhoto(), samplePhoto("bill")));
        if (!hasSavedDemo) freshDemoSeedRef.current = true;
      } catch (caught) {
        if (active)
          setError(
            `Saved operational data could not be loaded and has not been overwritten. ${caught instanceof Error ? caught.message : ""}`,
          );
      }
      try {
        purchases.hydrate();
      } catch {
        toast.error("Saved purchase requests could not be loaded.");
      }
      try {
        if (initialDemoMode) {
          await auth.hydrate(repo.initialDemoProjectId(), freshDemoSeedRef.current);
          const account = auth.getSnapshot().user;
          if (account) {
            updateMode("demo");
            // Hydration began while access was still cloud/loading. Refresh
            // the demo view before resolving a remembered project from it.
            repo.refreshAccess();
            let saved = { companyId: "", projectId: "" };
            try {
              saved =
                JSON.parse(
                  localStorage.getItem("constat.workspace.v1") ?? "null",
                ) ?? saved;
            } catch {
              /* Workspace selection is optional. */
            }
            const projects = repo.getSnapshot().projects;
            const selected =
              projects.find((row) => row.id === saved.projectId) ?? projects[0];
            updateSelection({
              companyId: selected?.companyId ?? "",
              projectId: selected?.id ?? "",
            });
            repo.refreshAccess();
          } else {
            await fetch("/auth/demo", { method: "DELETE" });
            await loadWorkspace();
          }
        } else {
          await loadWorkspace();
        }
      } catch (caught) {
        if (active)
          setAuthError(
            `Could not open your account. ${workspaceReadFailureMessage(caught)}`,
          );
      } finally {
        if (
          active &&
          (modeRef.current === "demo" ||
            !workspaceReadGateRef.current.hasStarted)
        )
          setReady(true);
      }
    };
    void initialize();

    const authSubscription = supabase.auth.onAuthStateChange(
      (event, session) => {
        const eventUserId = session?.user.id ?? null;
        if (
          !active ||
          modeRef.current === "demo" ||
          explicitAuthOperationRef.current ||
          !shouldReloadWorkspaceForAuthEvent(
            event,
            eventUserId,
            workspaceReadGateRef.current.currentUserId,
          )
        )
          return;
        if (event === "SIGNED_OUT") {
          transitionIdentity(null, false);
          return;
        }
        if (event === "SIGNED_IN" && eventUserId)
          transitionIdentity(eventUserId, true);
        window.setTimeout(() => {
          if (
            !active ||
            modeRef.current === "demo" ||
            workspaceReadGateRef.current.currentUserId !== eventUserId
          )
            return;
          void loadWorkspace(session?.user ?? null).catch(() => undefined);
        }, 0);
      },
    );
    const storageHandler = (event: StorageEvent) => {
      try {
        if (event.key === repositoryKeyRef.current || event.key === null)
          repo.reload();
        if (
          modeRef.current === "demo" &&
          (event.key === AUTH_KEY ||
            event.key === SESSION_KEY ||
            event.key === null)
        )
          auth.reload();
        if (event.key === PURCHASE_KEY || event.key === null)
          purchases.hydrate();
      } catch {
        toast.error(
          "Saved data changed in another tab but could not be loaded.",
        );
      }
    };
    window.addEventListener("storage", storageHandler);
    return () => {
      active = false;
      unsubscribeLocal();
      authSubscription.data.subscription.unsubscribe();
      window.removeEventListener("storage", storageHandler);
    };
  }, [
    auth,
    cloudAccess,
    initialDemoMode,
    loadWorkspace,
    purchases,
    repo,
    supabase,
    transitionIdentity,
    updateMode,
    updateSelection,
  ]);

  const refreshEmployeeAccess = useCallback(async (
    current: CloudWorkspace, scope: ContextValue["selection"],
  ) => {
    const { companyId, projectId } = scope;
    const userId = current.authUser?.id;
    const companyMembership = current.organizationMemberships.find(row =>
      row.organization_id === companyId && row.profile_id === userId && row.status === "approved");
    if (!userId || companyMembership?.role !== "employee") return false;

    const [company, site] = await Promise.all([
      supabase.from("organization_memberships").select("id, role, status, can_view_summaries")
        .eq("organization_id", companyId).eq("profile_id", userId).maybeSingle(),
      projectId
        ? supabase.from("project_memberships").select("*").eq("project_id", projectId)
          .eq("organization_id", companyId).eq("profile_id", userId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (workspaceRef.current !== current || selectionRef.current !== scope) return false;
    if (company.error || site.error) throw new Error("Access could not be checked. Try again.");

    const previous = current.projectMemberships.find(row =>
      row.organization_id === companyId && row.project_id === projectId && row.profile_id === userId);
    if (company.data?.id !== companyMembership.id || company.data.role !== companyMembership.role ||
        company.data.status !== companyMembership.status ||
        site.data?.id !== previous?.id || site.data?.status !== previous?.status) {
      refreshSiteData(projectId);
      await loadWorkspace(current.authUser);
      return false;
    }
    const assignment = site.data;
    const assignmentChanged = Boolean(assignment && (
      !sameAccessIds(assignment.tracking_metric_ids, previous?.tracking_metric_ids ?? []) ||
      !sameAccessIds(assignment.tracking_view_metric_ids, previous?.tracking_view_metric_ids ?? []) ||
      assignment.view_work_values !== previous?.view_work_values));
    const approved = company.data;
    const summaryAccessChanged = approved.can_view_summaries !== companyMembership.can_view_summaries;
    if (assignmentChanged || summaryAccessChanged) {
      const next = {
        ...current,
        organizationMemberships: current.organizationMemberships.map(row => row.id === approved.id ? { ...row, ...approved } : row),
        projectMemberships: current.projectMemberships.map(row => assignment && row.id === assignment.id ? assignment : row),
      };
      workspaceRef.current = next;
      setWorkspace(next);
      if (assignmentChanged) refreshSiteData(projectId);
      else if (summaryAccessChanged) refreshCloudDomain("customTracking");
    }
    return assignment?.status === "active" && !assignmentChanged && !summaryAccessChanged;
  }, [loadWorkspace, refreshCloudDomain, refreshSiteData, supabase]);

  // Refresh visible permissions after returning to the workspace and while it is open.
  useEffect(() => {
    if (mode !== "supabase" || membership?.role !== "employee") return;
    let pending = false;
    const onReturn = async () => {
      if (pending || document.visibilityState !== "visible") return;
      pending = true;
      try {
        await refreshEmployeeAccess(workspaceRef.current, selectionRef.current);
      } catch {
        // Protected requests independently check the current database grants.
      } finally {
        pending = false;
      }
    };
    const timer = window.setInterval(onReturn, 30_000);
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [mode, membership, refreshEmployeeAccess]);

  async function confirmReportAccess(projectId: string) {
    if (mode !== "supabase" || !membership || selection.projectId !== projectId ||
        workspaceRef.current !== workspace || selectionRef.current !== selection) return false;

    const [billing, accessUnchanged] = await Promise.all([
      supabase.rpc("project_billing_access_status", { target_project_id: projectId }),
      membership.role === "employee" ? refreshEmployeeAccess(workspace, selection) : true,
    ]);
    if (billing.error && billing.error.code !== "42501") throw new Error("Site access could not be checked. Try again.");
    return accessUnchanged && workspaceRef.current === workspace && selectionRef.current === selection &&
      ["legacy", "covered", "completed", "history"].includes(billing.data ?? "");
  }

  const loadCloudDomain = useCallback(
    async (domain: CloudDomain, metadataOnly: boolean, recordingMetric?: DailyRecordingMetric) => {
      const organizationId = selectionRef.current.companyId;
      const projectId = selectionRef.current.projectId;
      const requestId = ++cloudDomainRequestsRef.current[domain];

      if (modeRef.current !== "supabase" || !organizationId || !projectId || metadataOnly && domain !== "customTracking") {
        setCloudDomains((current) => ({
          ...current,
          [domain]: emptyCloudDomain(),
        }));
        return;
      }

      setCloudDomains((current) => ({
        ...current,
        [domain]: { ...emptyCloudDomain(organizationId, projectId, true), recordingMetric },
      }));

      const requestIsCurrent = () =>
        requestId === cloudDomainRequestsRef.current[domain] &&
        selectionRef.current.companyId === organizationId &&
        selectionRef.current.projectId === projectId;
      const failRequest = (error: unknown) => {
        if (!requestIsCurrent()) return;
        setCloudDomains((current) => ({
          ...current,
          [domain]: {
            organizationId,
            projectId,
            recordingMetric,
            ...cloudLoadFailure(error),
          },
        }));
      };

      try {
        let data: CloudDomainData = {};
        let firstError: { message?: string } | null = null;
        if (domain === "machinery") {
          const result = await readAllRows((from, to) => supabase
            .from("machines")
            .select("*", { count: "exact" })
            .eq("organization_id", organizationId)
            .eq("project_id", projectId)
            .order("created_at", { ascending: false }).order("id").range(from, to));
          firstError = result.error;
          data = { machines: (result.data ?? []).map(machineFromRow) };
        } else if (domain === "workforce") {
          const [employees, attendance, labour] = await Promise.all([
            recordingMetric === "labour" ? Promise.resolve({ data: [], error: null }) : readAllRows((from, to) => supabase
              .from("technical_employees")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("name").order("id").range(from, to)),
            recordingMetric === "labour" ? Promise.resolve({ data: [], error: null }) : readAllRows((from, to) => supabase
              .from("technical_attendance")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
            recordingMetric === "attendance" ? Promise.resolve({ data: [], error: null }) : readAllRows((from, to) => supabase
              .from("labour_attendance")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
          ]);
          firstError = employees.error ?? attendance.error ?? labour.error;
          data = {
            employees: (employees.data ?? []).map(employeeFromRow),
            attendance: (attendance.data ?? []).map(attendanceFromRow),
            labour: (labour.data ?? []).map(labourFromRow),
          };
        } else if (domain === "customTracking") {
          const readRates = !metadataOnly && !recordingMetric &&
            workspaceWorkValueAccess(workspaceRef.current, organizationId, projectId);
          const [definitions, entries, trackingWorkspace, versionedEntries, rateEvents] =
            await Promise.all([
              readAllRows((from, to) => supabase
                .from("custom_tracking_definitions")
                .select("*", { count: "exact" })
                .eq("organization_id", organizationId)
                .eq("project_id", projectId)
                .order("name").order("id").range(from, to)),
              metadataOnly || recordingMetric ? Promise.resolve({ data: [], error: null }) : readAllRows((from, to) => supabase
                .from("custom_tracking_entries")
                .select("*", { count: "exact" })
                .eq("organization_id", organizationId)
                .eq("project_id", projectId)
                .order("record_date", { ascending: false }).order("id").range(from, to)),
              readAllRows((from, to) => supabase
                .from("project_tracking_workspaces")
                .select("*", { count: "exact" })
                .eq("organization_id", organizationId)
                .eq("project_id", projectId).order("id").range(from, to)),
              metadataOnly ? Promise.resolve({ data: [], error: null }) : readAllRows((from, to) => {
                const entries = supabase.from("default_tracking_entries").select("*", { count: "exact" })
                  .eq("organization_id", organizationId).eq("project_id", projectId);
                return (recordingMetric ? entries.eq("metric_id", recordingMetric) : entries)
                  .order("record_date", { ascending: false }).order("id").range(from, to);
              }),
              readRates ? readAllRows((from, to) => supabase
                .from("work_item_rate_events")
                .select("*", { count: "exact" })
                .eq("organization_id", organizationId)
                .eq("project_id", projectId)
                .order("effective_at").order("id").range(from, to)) : Promise.resolve({ data: [], error: null }),
            ]);
          firstError =
            definitions.error ??
            entries.error ??
            trackingWorkspace.error ??
            versionedEntries.error;
          firstError = firstError ?? rateEvents.error;
          data = {
            customTrackingDefinitions: (definitions.data ?? []).map(
              customDefinitionFromRow,
            ),
            customTrackingEntries: (entries.data ?? []).map(customEntryFromRow),
            workItemRateEvents: workspaceWorkValueAccess(workspaceRef.current, organizationId, projectId)
              ? (rateEvents.data ?? []).map(workItemRateEventFromRow) : [],
            trackingWorkspaces: (trackingWorkspace.data ?? []).map(
              trackingWorkspaceFromRow,
            ),
            defaultTrackingEntries: (versionedEntries.data ?? []).map(
              versionedEntryFromRow,
            ),
          };
        } else if (domain === "materials") {
          const [transactions, items, usage, concrete] = await Promise.all([
            readAllRows((from, to) => supabase
              .from("material_transactions")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
            readAllRows((from, to) => supabase
              .from("store_items")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("name").order("id").range(from, to)),
            readAllRows((from, to) => supabase
              .from("store_usage")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
            readAllRows((from, to) => supabase
              .from("concrete_consumption")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
          ]);
          firstError =
            transactions.error ?? items.error ?? usage.error ?? concrete.error;
          data = {
            transactions: (transactions.data ?? []).map(materialFromRow),
            storeItems: (items.data ?? []).map(storeItemFromRow),
            storeUsage: (usage.data ?? []).map(storeUsageFromRow),
            concrete: (concrete.data ?? []).map(concreteFromRow),
          };
        } else if (domain === "costs") {
          const [diesel, categories, accounts] = await Promise.all([
            readAllRows((from, to) => supabase
              .from("diesel_logs")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
            readAllRows((from, to) => supabase
              .from("account_categories")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("name").order("id").range(from, to)),
            readAllRows((from, to) => supabase
              .from("account_entries")
              .select("*", { count: "exact" })
              .eq("organization_id", organizationId)
              .eq("project_id", projectId)
              .order("record_date", { ascending: false }).order("id").range(from, to)),
          ]);
          firstError = diesel.error ?? categories.error ?? accounts.error;
          data = {
            diesel: (diesel.data ?? []).map(dieselFromRow),
            accountCategories: (categories.data ?? []).map(
              accountCategoryFromRow,
            ),
            accounts: (accounts.data ?? []).map(accountFromRow),
          };
        } else {
          const result = await readAllRows((from, to) => supabase
            .from("site_issues")
            .select("*", { count: "exact" })
            .eq("organization_id", organizationId)
            .eq("project_id", projectId)
            .order("record_date", { ascending: false }).order("id").range(from, to));
          firstError = result.error;
          data = { issues: (result.data ?? []).map(issueFromRow) };
        }

        if (!requestIsCurrent()) return;

        if (firstError) {
          failRequest(firstError);
          return;
        }

        setCloudDomains((current) => ({
          ...current,
          [domain]: {
            organizationId,
            projectId,
            recordingMetric,
            data,
            loading: false,
            error: "",
          },
        }));
        if (!metadataOnly && !recordingMetric && (domain === "costs" || domain === "issues" || domain === "customTracking"))
          void retryPendingMediaCleanup(
            supabase,
            organizationId,
            projectId,
          ).catch(() => undefined);
      } catch (error) {
        failRequest(error);
      }
    },
    [supabase],
  );

  useEffect(() => {
    void loadCloudDomain("machinery", restrictedDailyData);
  }, [cloudDomainReloads.machinery, loadCloudDomain, mode, selection, restrictedDailyData]);
  useEffect(() => {
    void loadCloudDomain("workforce", restrictedDailyData && !workforceRecording, workforceRecording);
  }, [cloudDomainReloads.workforce, loadCloudDomain, mode, selection, restrictedDailyData, workforceRecording]);
  useEffect(() => {
    void loadCloudDomain("customTracking", restrictedDailyData && !trackingRecording, trackingRecording);
  }, [cloudDomainReloads.customTracking, loadCloudDomain, mode, selection, restrictedDailyData, trackingRecording]);
  useEffect(() => {
    void loadCloudDomain("materials", restrictedDailyData);
  }, [cloudDomainReloads.materials, loadCloudDomain, mode, selection, restrictedDailyData]);
  useEffect(() => {
    void loadCloudDomain("costs", restrictedDailyData);
  }, [cloudDomainReloads.costs, loadCloudDomain, mode, selection, restrictedDailyData]);
  useEffect(() => {
    void loadCloudDomain("issues", restrictedDailyData);
  }, [cloudDomainReloads.issues, loadCloudDomain, mode, selection, restrictedDailyData]);

  useEffect(() => {
    const organizationId = selection.companyId;
    const projectId = selection.projectId;
    const requestId = ++dailyWorkRequestRef.current;

    if (mode !== "supabase" || !organizationId || !projectId || restrictedDailyData) {
      return;
    }

    const load = async () => {
      const requestIsCurrent = () =>
        requestId === dailyWorkRequestRef.current &&
        selectionRef.current.companyId === organizationId &&
        selectionRef.current.projectId === projectId;
      try {
        const [activitiesResult, logsResult] = await Promise.all([
          readAllRows((from, to) => supabase
            .from("work_activities")
            .select("*", { count: "exact" })
            .eq("organization_id", organizationId)
            .eq("project_id", projectId)
            .order("name").order("id").range(from, to)),
          readAllRows((from, to) => supabase
            .from("work_logs")
            .select("*", { count: "exact" })
            .eq("organization_id", organizationId)
            .eq("project_id", projectId)
            .order("record_date", { ascending: false })
            .order("created_at", { ascending: false }).order("id").range(from, to)),
        ]);
        if (!requestIsCurrent()) return;

        const firstError = activitiesResult.error ?? logsResult.error;
        if (firstError) {
          setCloudDailyWork({
            ...emptyCloudDailyWork(organizationId, projectId),
            error: firstError.message || "Daily Work could not be loaded.",
          });
          return;
        }
        setCloudDailyWork({
          organizationId,
          projectId,
          activities: (activitiesResult.data ?? []).map(workActivityFromRow),
          logs: (logsResult.data ?? []).map(workLogFromRow),
          loading: false,
          error: "",
        });
      } catch (error) {
        if (!requestIsCurrent()) return;
        setCloudDailyWork({
          ...emptyCloudDailyWork(organizationId, projectId),
          error: operationalErrorMessage(error),
        });
      }
    };
    void load();
  }, [dailyWorkReloadToken, mode, selection, supabase, restrictedDailyData]);

  async function previewTrackingDeletion(
    projectId: string,
    target: TrackingTarget,
  ): Promise<TrackingDeletionPlan> {
    const activeProjectId = modeRef.current === "demo"
      ? resolveDemoProjectSelection(repo.getSnapshot(), selectionRef.current)
      : selectionRef.current.projectId;
    if (projectId !== activeProjectId)
      throw new Error("Select this site before deleting its metrics.");
    if (modeRef.current === "demo")
      return repo.previewTrackingDeletion(projectId, target);
    const { data, error } = await supabase.rpc("preview_tracking_deletion", {
      target_project_id: projectId,
      target_kind: target.kind,
      target_id: target.id,
    });
    if (error) throw new Error(error.message);
    return data as unknown as TrackingDeletionPlan;
  }
  async function permanentlyDeleteTracking(
    projectId: string,
    target: TrackingTarget,
    signature: string,
  ) {
    const activeProjectId = modeRef.current === "demo"
      ? resolveDemoProjectSelection(repo.getSnapshot(), selectionRef.current)
      : selectionRef.current.projectId;
    if (projectId !== activeProjectId)
      throw new Error("Select this site before deleting its metrics.");
    if (modeRef.current === "demo") {
      repo.permanentlyDeleteTracking(projectId, target, signature);
      return true;
    }
    const companyId = selectionRef.current.companyId;
    const { data, error } = await supabase.rpc("permanently_delete_tracking", {
      target_project_id: projectId,
      target_kind: target.kind,
      target_id: target.id,
      expected_signature: signature,
      confirm_erase: true,
    });
    if (error) throw new Error(error.message);
    const result = data as unknown as {
      workspace: SupabaseDatabase["public"]["Tables"]["project_tracking_workspaces"]["Row"];
      deleted_definition_ids: string[];
      media_paths: string[];
    };
    const settings = trackingWorkspaceFromRow(result.workspace);
    setCloudDomains((current) => {
      const active = current.customTracking;
      if (active.projectId !== projectId || active.organizationId !== companyId)
        return current;
      return {
        ...current,
        customTracking: {
          ...active,
          data: {
            ...active.data,
            trackingWorkspaces: [settings],
            customTrackingDefinitions: (
              active.data.customTrackingDefinitions ?? []
            ).filter((row) => !result.deleted_definition_ids.includes(row.id)),
            customTrackingEntries: (
              active.data.customTrackingEntries ?? []
            ).filter(
              (row) =>
                !result.deleted_definition_ids.includes(row.definitionId),
            ),
          },
        },
      };
    });
    if (
      selectionRef.current.projectId === projectId &&
      selectionRef.current.companyId === companyId
    ) {
      for (const domain of [
        "machinery",
        "workforce",
        "materials",
        "costs",
        "issues",
      ] as const)
        refreshCloudDomain(domain);
      refreshDailyWork();
    }
    try {
      return await removePrivateMedia(supabase, result.media_paths);
    } catch {
      queueMediaCleanup(result.media_paths);
      return false;
    }
  }
  async function saveTrackingMetric(
    definition: CustomTrackingDefinition,
    group: TrackingGroup,
    revision: TrackingMetricRevision,
    workRate?: { unit: string; rate: number },
  ) {
    if (modeRef.current === "demo") {
      if (workRate && (auth.getSnapshot().user?.role !== "super_admin" ||
        definition.projectId !== resolveDemoProjectSelection(repo.getSnapshot(), selectionRef.current)))
        throw new Error("Only the selected site's Super Admin can set work rates.");
      repo.saveTrackingMetric(definition, group, workRate ? { id: newId(), projectId: definition.projectId,
        definitionId: definition.id, ...workRate, effectiveAt: new Date().toISOString() } : undefined);
      return;
    }
    const { companyId, projectId } = selectionRef.current;
    const state = cloudDomains.customTracking;
    if (
      definition.projectId !== projectId ||
      state.projectId !== projectId ||
      state.organizationId !== companyId ||
      state.loading ||
      state.error
    )
      throw new Error(
        "These site records are not ready. Retry the page first.",
      );
    const args = {
      target_project_id: projectId,
      metric_id: definition.id,
      metric_name: definition.name,
      metric_description: definition.description,
      metric_role: definition.metricRole ?? "activity",
      metric_parameters: definition.parameters ?? [],
      sidebar_group: group,
      metric_status: (definition.status === "Active" ? "active" : "inactive") as "active" | "inactive",
      save_mode: revision.mode,
      expected_updated_at: revision.metricUpdatedAt,
      expected_workspace_updated_at: revision.workspaceUpdatedAt,
    };
    const { data, error } = workRate
      ? await supabase.rpc("save_work_item_with_rate", { ...args, metric_role: "activity",
          rate_unit: workRate.unit, rate_amount: workRate.rate })
      : await supabase.rpc("save_tracking_metric_with_role", args);
    if (error) throw new Error(error.message);
    const result = data as unknown as {
      definition: SupabaseDatabase["public"]["Tables"]["custom_tracking_definitions"]["Row"];
      workspace: SupabaseDatabase["public"]["Tables"]["project_tracking_workspaces"]["Row"];
      rate_event?: SupabaseDatabase["public"]["Tables"]["work_item_rate_events"]["Row"];
    };
    const saved = customDefinitionFromRow(result.definition);
    const workspaceSettings = trackingWorkspaceFromRow(result.workspace);
    setCloudDomains((current) => {
      const active = current.customTracking;
      if (active.projectId !== projectId || active.organizationId !== companyId)
        return current;
      return {
        ...current,
        customTracking: {
          ...active,
          data: {
            ...active.data,
            customTrackingDefinitions: [
              saved,
              ...(active.data.customTrackingDefinitions ?? []).filter(
                (row) => row.id !== saved.id,
              ),
            ],
            trackingWorkspaces: [workspaceSettings],
            workItemRateEvents: result.rate_event && workspaceWorkValueAccess(workspaceRef.current, companyId, projectId)
              ? [...(active.data.workItemRateEvents ?? []), workItemRateEventFromRow(result.rate_event)]
              : active.data.workItemRateEvents,
          },
        },
      };
    });
  }
  async function setWorkItemRate(projectId: string, definitionId: string, unit: string, rate: number) {
    if (modeRef.current === "demo") {
      if (auth.getSnapshot().user?.role !== "super_admin" ||
        projectId !== resolveDemoProjectSelection(repo.getSnapshot(), selectionRef.current))
        throw new Error("Only the selected site's Super Admin can set work rates.");
      repo.save("workItemRateEvents", { id: newId(), projectId, definitionId, unit, rate, effectiveAt: new Date().toISOString() });
      return;
    }
    const { companyId, projectId: selectedProjectId } = selectionRef.current;
    if (projectId !== selectedProjectId) throw new Error("Select this site before editing a work rate.");
    const { data, error } = await supabase.rpc("set_work_item_rate", {
      target_project_id: projectId, work_item_id: definitionId, rate_unit: unit, rate_amount: rate,
    });
    if (error) throw new Error(error.message);
    const row = data as unknown as SupabaseDatabase["public"]["Tables"]["work_item_rate_events"]["Row"];
    setCloudDomains(current => {
      const active = current.customTracking;
      if (active.projectId !== projectId || active.organizationId !== companyId) return current;
      if (!workspaceWorkValueAccess(workspaceRef.current, companyId, projectId)) return current;
      return { ...current, customTracking: { ...active, data: { ...active.data,
        workItemRateEvents: [...(active.data.workItemRateEvents ?? []), workItemRateEventFromRow(row)],
      } } };
    });
  }
  async function saveOperationalRecord<K extends Collection>(
    collection: K,
    record: RecordFor<K>,
    newExpense?: "submit" | "retry",
  ) {
    if (modeRef.current === "demo") {
      repo.save(collection, record);
      return;
    }
    if (!(collection in collectionDomain))
      throw new Error(
        "This record type is not available in the cloud workspace.",
      );
    const cloudCollection = collection as CloudCollection;
    const cloudRecord = record as RecordFor<CloudCollection>;
    const organizationId = selectionRef.current.companyId;
    const projectId = selectionRef.current.projectId;
    if (!organizationId || cloudRecord.projectId !== projectId)
      throw new Error("Select an accessible project before saving.");
    const domain = collectionDomain[cloudCollection];
    const domainState = cloudDomains[domain];
    if (
      domainState.organizationId !== organizationId ||
      domainState.projectId !== projectId ||
      domainState.loading ||
      domainState.error
    )
      throw new Error(
        "These site records are not ready. Retry the page first.",
      );

    const rows = (domainState.data[collection] ?? []) as RecordFor<K>[];
    const expenseCreation = cloudCollection === "accounts" ? newExpense : undefined;
    const previous = expenseCreation ? undefined : rows.find((row) => row.id === record.id);
    let nextRecord = cloudRecord;
    let uploaded: string[] = [];
    if (cloudCollection === "defaultTrackingEntries") {
      const entry = cloudRecord as RecordFor<"defaultTrackingEntries">;
      if (entry.metricId === "daily-work-notes") {
        const media = await uploadDiaryMedia(
          supabase, entry.diaryPhotos ?? [], organizationId, projectId, entry.id,
        );
        nextRecord = { ...entry, diaryPhotos: media.photos };
        uploaded = media.uploaded;
      }
      if (entry.metricId === "daily-machinery-usage" && entry.meterPhotos !== undefined) {
        const media = await uploadRecordMedia(supabase, "machinery-usage", { id: entry.id, projectId, ...entry.meterPhotos }, organizationId);
        const { openingPhoto, closingPhoto } = media.record;
        nextRecord = { ...entry, meterPhotos: { openingPhoto, closingPhoto } };
        uploaded = media.uploaded;
      }
      const source = versionedMediaRecord(entry);
      if (source) {
        const media = await uploadRecordMedia(
          supabase,
          "diesel",
          source,
          organizationId,
        );
        const record = media.record as RecordFor<"diesel">;
        nextRecord = {
          ...entry,
          values: {
            ...entry.values,
            ...(entry.definition.parameters.some(
              (p) => p.id === "photo" && p.dataType === "text",
            )
              ? { photo: record.photo }
              : {}),
            ...(entry.definition.parameters.some(
              (p) => p.id === "billPhoto" && p.dataType === "text",
            )
              ? { billPhoto: record.billPhoto }
              : {}),
          },
        };
        uploaded = media.uploaded;
      }
    }
    if (isMediaCollection(cloudCollection)) {
      const media = await uploadRecordMedia(
        supabase,
        cloudCollection,
        record as MediaRecord,
        organizationId,
      );
      nextRecord = media.record as RecordFor<CloudCollection>;
      uploaded = media.uploaded;
    }

    try {
      const saved = expenseCreation
        ? await saveNewCloudExpense(supabase, nextRecord as RecordFor<"accounts">, organizationId, expenseCreation === "retry")
        : await saveCloudRecord(
          supabase,
          cloudCollection,
          nextRecord as RecordFor<typeof cloudCollection>,
          organizationId,
          cloudDomains.customTracking.data.customTrackingDefinitions ?? [],
          !!previous,
        );
      // The first entry marks its definition as having history in a database
      // trigger. That metadata update advances updated_at without changing the
      // form configuration. Adopt only that revision; a concurrent form or role
      // edit must still fail the save_tracking_metric optimistic check.
      let historyRevision: { definitionId: string; updatedAt: string; previousUpdatedAt?: string } | null = null;
      if (cloudCollection === "customTrackingEntries" && !previous) {
        const entry = saved as RecordFor<"customTrackingEntries">;
        const cached = (cloudDomains.customTracking.data.customTrackingDefinitions ?? [])
          .find((definition) => definition.id === entry.definitionId);
        if (cached && !cached.hasRecordedHistory) {
          const { data: latest, error: revisionError } = await supabase
            .from("custom_tracking_definitions")
            .select("id,updated_at,has_recorded_history,configuration_version,metric_role")
            .eq("id", entry.definitionId)
            .eq("organization_id", organizationId)
            .eq("project_id", projectId)
            .single();
          if (!revisionError && latest?.has_recorded_history &&
            latest.configuration_version === (cached.version ?? 1) &&
            latest.metric_role === (cached.metricRole ?? "activity"))
            historyRevision = { definitionId: latest.id, updatedAt: latest.updated_at,
              previousUpdatedAt: cached.serverUpdatedAt };
        }
      }
      setCloudDomains((current) => {
        const currentDomain = current[domain];
        if (
          currentDomain.organizationId !== organizationId ||
          currentDomain.projectId !== projectId
        )
          return current;
        const currentRows = (currentDomain.data[collection] ??
          []) as RecordFor<K>[];
        return {
          ...current,
          [domain]: {
            ...currentDomain,
            data: {
              ...currentDomain.data,
              [collection]: currentRows.some((row) => row.id === saved.id)
                ? currentRows.map((row) => (row.id === saved.id ? saved : row))
                : [saved, ...currentRows],
            },
          },
        };
      });
      if (historyRevision) {
        const revision = historyRevision;
        setCloudDomains((current) => {
          const active = current.customTracking;
          if (active.projectId !== projectId || active.organizationId !== organizationId) return current;
          return { ...current, customTracking: { ...active, data: { ...active.data,
            customTrackingDefinitions: (active.data.customTrackingDefinitions ?? []).map((definition) =>
              definition.id === revision.definitionId && !definition.hasRecordedHistory &&
              definition.serverUpdatedAt === revision.previousUpdatedAt
                ? { ...definition, hasRecordedHistory: true, serverUpdatedAt: revision.updatedAt,
                    updatedAt: new Date(revision.updatedAt).toISOString() }
                : definition),
          } } };
        });
      }
      if (previous && cloudCollection === "defaultTrackingEntries") {
        const beforeDiary = previous as RecordFor<"defaultTrackingEntries">;
        const afterDiary = saved as RecordFor<"defaultTrackingEntries">;
        if (beforeDiary.metricId === "daily-work-notes") {
          const retained = new Set((afterDiary.diaryPhotos ?? []).map(photo => photo.path));
          await removePrivateMedia(supabase, (beforeDiary.diaryPhotos ?? [])
            .map(photo => photo.path).filter(path => !retained.has(path)));
        }
        if (beforeDiary.metricId === "daily-machinery-usage") {
          const retained = new Set(Object.values(afterDiary.meterPhotos ?? {}));
          await removePrivateMedia(supabase, Object.values(beforeDiary.meterPhotos ?? {}).filter(path => !retained.has(path)));
        }
        const before = versionedMediaRecord(
          previous as RecordFor<"defaultTrackingEntries">,
        );
        const after = versionedMediaRecord(
          saved as RecordFor<"defaultTrackingEntries">,
        );
        if (before && after) {
          const retained = new Set(mediaPaths(after));
          await removePrivateMedia(
            supabase,
            mediaPaths(before).filter((path) => !retained.has(path)),
          );
        }
      }
      if (previous && isMediaCollection(cloudCollection)) {
        const oldPaths = mediaPaths(previous as MediaRecord);
        const retained = new Set(mediaPaths(saved as MediaRecord));
        await removePrivateMedia(
          supabase,
          oldPaths.filter((path) => !retained.has(path)),
        );
      }
    } catch (caught) {
      if (caught instanceof UnconfirmedExpenseSave) throw caught;
      await removePrivateMedia(supabase, uploaded);
      throw new Error(operationalErrorMessage(caught));
    }
  }

  async function deleteOperationalRecord(collection: Collection, id: string) {
    if (modeRef.current === "demo") {
      repo.remove(collection, id);
      return;
    }
    if (!(collection in collectionDomain))
      throw new Error(
        "This record type is not available in the cloud workspace.",
      );
    const cloudCollection = collection as CloudCollection;
    const organizationId = selectionRef.current.companyId;
    const projectId = selectionRef.current.projectId;
    const domain = collectionDomain[cloudCollection];
    const domainState = cloudDomains[domain];
    const rows = (domainState.data[collection] ?? []) as Array<{ id: string }>;
    const previous = rows.find((row) => row.id === id);
    try {
      await deleteCloudRecord(
        supabase,
        cloudCollection,
        id,
        organizationId,
        projectId,
        (previous as RecordFor<"defaultTrackingEntries"> | undefined)?.metricId,
      );
      setCloudDomains((current) => ({
        ...current,
        [domain]: {
          ...current[domain],
          data: {
            ...current[domain].data,
            [collection]: (
              (current[domain].data[collection] ?? []) as Array<{
                id: string;
              }>
            ).filter((row) => row.id !== id),
          },
        },
      }));
      if (previous && isMediaCollection(cloudCollection))
        await removePrivateMedia(supabase, mediaPaths(previous as MediaRecord));
      if (previous && cloudCollection === "defaultTrackingEntries") {
        const entry = previous as RecordFor<"defaultTrackingEntries">;
        await removePrivateMedia(supabase, [...(entry.diaryPhotos ?? []).map(photo => photo.path), ...Object.values(entry.meterPhotos ?? {})]);
      }
    } catch (caught) {
      throw new Error(operationalErrorMessage(caught));
    }
  }

  async function refreshAttendanceInPlace(projectId: string, date: string) {
    // On site refreshes its card from the scoped report endpoint after saving.
    if (restrictedDailyData) return;
    const currentSelection = selectionRef.current;
    try {
      const { entries } = await readAttendanceDay(supabase, projectId, date);
      if (selectionRef.current !== currentSelection) return;
      setCloudDomains(current => {
        const workforce = current.workforce;
        if (workforce.projectId !== projectId || workforce.organizationId !== currentSelection.companyId) return current;
        const otherDays = (workforce.data.attendance ?? []).filter(row => row.date !== date);
        return { ...current, workforce: { ...workforce, data: { ...workforce.data, attendance: [...otherDays, ...entries] } } };
      });
    } catch {
      if (selectionRef.current === currentSelection) refreshCloudDomain("workforce");
    }
  }

  async function saveAttendanceDay(
    projectId: string,
    date: string,
    entries: AttendanceMarkInput[],
    submission?: AttendanceSubmission,
    refreshInPlace = false,
  ) {
    if (modeRef.current === "demo") {
      repo.saveAttendance(projectId, date, entries);
      return;
    }
    if (!submission || selectionRef.current.projectId !== projectId)
      throw new Error("Open the attendance day for your selected site before saving.");
    await saveCloudAttendanceDay(supabase, projectId, date, entries, submission);
    if (selectionRef.current.projectId === projectId) {
      if (refreshInPlace) await refreshAttendanceInPlace(projectId, date);
      else refreshCloudDomain("workforce");
    }
  }

  async function clearAttendanceDay(projectId: string, date: string, submission?: AttendanceSubmission, refreshInPlace = false) {
    if (modeRef.current === "demo") {
      repo.clearAttendance(projectId, date);
      return;
    }
    if (!submission || selectionRef.current.projectId !== projectId)
      throw new Error("Open the attendance day for your selected site before clearing it.");
    await clearCloudAttendanceDay(supabase, projectId, date, submission);
    if (selectionRef.current.projectId === projectId) {
      if (refreshInPlace) await refreshAttendanceInPlace(projectId, date);
      else refreshCloudDomain("workforce");
    }
  }

  return (
    <Context.Provider
      value={{
        supabase,
        repo,
        auth,
        purchases,
        ready,
        error,
        authError,
        clearError: () => setError(""),
        mode,
        workspace,
        selection,
        selectWorkspace,
        login,
        startDemo,
        signup,
        logout,
        refreshWorkspace: async () => {
          try {
            await loadWorkspace();
          } catch {
            // The latest request retains its visible error until a retry succeeds.
          }
        },
        confirmReportAccess,
        createOrganization,
        createEmployeeInvitation,
        acceptEmployeeInvitation,
        approveEmployeeMembership,
        setEmployeeSummaryAccess,
        summaryAccess,
        deactivateEmployeeMembership,
        createProject,
        setProjectAccess,
        cloudDailyWork,
        refreshDailyWork,
        refreshSiteData,
        cloudDomains,
        refreshCloudDomain,
        prepareDailyRecording,
        saveOperationalRecord,
        saveTrackingMetric,
        setWorkItemRate,
        previewTrackingDeletion,
        permanentlyDeleteTracking,
        deleteOperationalRecord,
        saveAttendanceDay,
        clearAttendanceDay,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useStore() {
  const ctx = useContext(Context);
  if (!ctx) throw new Error("Store unavailable.");
  const db = useSyncExternalStore(
    ctx.repo.subscribe,
    ctx.repo.getSnapshot,
    ctx.repo.getSnapshot,
  );
  const localAccount = useSyncExternalStore(
    ctx.auth.subscribe,
    ctx.auth.getSnapshot,
    ctx.auth.getSnapshot,
  );
  const purchaseRequests = useSyncExternalStore(
    ctx.purchases.subscribe,
    ctx.purchases.getSnapshot,
    ctx.purchases.getSnapshot,
  );
  const cloudUser = publicUserFromWorkspace(
    ctx.workspace,
    ctx.selection.companyId,
  );
  const account =
    ctx.mode === "demo"
      ? localAccount
      : {
          user: cloudUser,
          users: [],
          memberships: [],
          requests: [],
        };
  const role =
    account.user?.role === "super_admin"
      ? ("Super Admin" as const)
      : ("Employee" as const);
  // A changed grant clears valuation data from the rendered store immediately,
  // even if an earlier site fetch is still held in a cloud-domain snapshot.
  const demoProjectId = resolveDemoProjectSelection(db, ctx.selection);
  const canViewWorkValues = ctx.mode === "demo" ? role === "Super Admin"
    : workspaceWorkValueAccess(ctx.workspace, ctx.selection.companyId, ctx.selection.projectId);
  const scopedCloudWork =
    ctx.cloudDailyWork.organizationId === ctx.selection.companyId &&
    ctx.cloudDailyWork.projectId === ctx.selection.projectId;
  const scopedDomain = (domain: CloudDomain) => {
    const state = ctx.cloudDomains[domain];
    return state.organizationId === ctx.selection.companyId &&
      state.projectId === ctx.selection.projectId
      ? state.data
      : {};
  };
  const machinery = scopedDomain("machinery");
  const workforce = scopedDomain("workforce");
  const customTracking = scopedDomain("customTracking");
  const materials = scopedDomain("materials");
  const costs = scopedDomain("costs");
  const issues = scopedDomain("issues");
  const operationalDb: Database =
    ctx.mode === "supabase"
      ? {
          ...db,
          machines: machinery.machines ?? [],
          employees: workforce.employees ?? [],
          attendance: workforce.attendance ?? [],
          labour: workforce.labour ?? [],
          customTrackingDefinitions:
            customTracking.customTrackingDefinitions ?? [],
          customTrackingEntries: customTracking.customTrackingEntries ?? [],
          workItemRateEvents: canViewWorkValues ? customTracking.workItemRateEvents ?? [] : [],
          trackingWorkspaces: customTracking.trackingWorkspaces ?? [],
          defaultTrackingEntries: customTracking.defaultTrackingEntries ?? [],
          transactions: materials.transactions ?? [],
          storeItems: materials.storeItems ?? [],
          storeUsage: materials.storeUsage ?? [],
          concrete: materials.concrete ?? [],
          diesel: costs.diesel ?? [],
          accountCategories: costs.accountCategories ?? [],
          accounts: costs.accounts ?? [],
          issues: issues.issues ?? [],
          workActivities: scopedCloudWork ? ctx.cloudDailyWork.activities : [],
          workLogs: scopedCloudWork ? ctx.cloudDailyWork.logs : [],
        }
      : canViewWorkValues ? db : { ...db, workItemRateEvents: [] };
  const readOnly = useContext(SiteReadOnlyContext) || ctx.mode === "supabase" && ctx.workspace.projects.some(p => p.id === ctx.selection.projectId && p.status === "completed");
  // Demo login can briefly have an empty saved selection. Match the visible
  // site selector's existing fallback, using only this user's authorized sites.
  const editIds = role !== "Employee" ? null : ctx.mode === "supabase"
    ? employeeMetricIds(ctx.workspace.projectMemberships,ctx.selection.companyId,ctx.selection.projectId,ctx.workspace.authUser?.id ?? "")
    : ctx.auth.getAccess()?.trackingMetricIds?.[demoProjectId] ?? [];
  const viewIds = role !== "Employee" ? null : ctx.mode === "supabase"
    ? employeeViewMetricIds(ctx.workspace.projectMemberships,ctx.selection.companyId,ctx.selection.projectId,ctx.workspace.authUser?.id ?? "")
    : ctx.auth.getAccess()?.trackingViewMetricIds?.[demoProjectId] ?? editIds;
  const projectId = ctx.mode === "demo" ? demoProjectId : ctx.selection.projectId;
  const trackingMetricIds = expandWorkSheetGrant(editIds, operationalDb, projectId, viewIds?.includes(WHOLE_WORK_SHEET) ?? false);
  const trackingViewMetricIds = expandWorkSheetGrant(viewIds, operationalDb, projectId);
  const canViewSummaries = ctx.mode === "demo" ? role === "Super Admin" : workspaceSummaryAccess(ctx.workspace, ctx.selection.companyId);
  return { ...ctx, db: operationalDb, ...account, purchaseRequests, role, readOnly, trackingMetricIds, trackingViewMetricIds, canViewWorkValues, canViewSummaries };
}
