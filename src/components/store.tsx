"use client";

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
import { demoAccounts } from "@/lib/auth-seed";
import type { Access } from "@/lib/auth-models";
import { AuthRepository, AUTH_KEY, SESSION_KEY } from "@/lib/auth-repository";
import {
  PURCHASE_KEY,
  PurchaseRequestRepository,
} from "@/lib/purchase-repository";
import { BrowserStorage, Repository, STORAGE_KEY } from "@/lib/repository";
import { createSeed, samplePhoto } from "@/lib/seed";
import { createClient } from "@/lib/supabase/client";
import {
  workActivityFromRow,
  workLogFromRow,
} from "@/lib/supabase/daily-work";
import {
  emptyCloudWorkspace,
  publicUserFromWorkspace,
  type CloudWorkspace,
} from "@/lib/supabase/workspace";
import type { WorkActivity, WorkLog } from "@/lib/operations-models";

export type IdentityMode = "loading" | "demo" | "supabase";

type SignupInput = {
  fullName: string;
  email: string;
  username: string;
  password: string;
};

type ProjectInput = {
  name: string;
  siteName: string;
  location: string;
  description: string;
  startDate: string;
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
  login: (identifier: string, password: string) => Promise<void>;
  signup: (input: SignupInput) => Promise<{ confirmationRequired: boolean }>;
  logout: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  createOrganization: (name: string) => Promise<string>;
  createProject: (input: ProjectInput) => Promise<string>;
  setProjectAccess: (
    profileId: string,
    projectId: string,
    enabled: boolean,
  ) => Promise<void>;
  cloudDailyWork: CloudDailyWorkState;
  refreshDailyWork: () => void;
};

type CloudDailyWorkState = {
  organizationId: string;
  projectId: string;
  activities: WorkActivity[];
  logs: WorkLog[];
  loading: boolean;
  error: string;
};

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

function workspacePreferenceKey(userId: string) {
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
  const [selection, setSelection] = useState({ companyId: "", projectId: "" });
  const [mode, setMode] = useState<IdentityMode>("loading");
  const [workspace, setWorkspace] = useState<CloudWorkspace>(
    emptyCloudWorkspace,
  );
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [authError, setAuthError] = useState("");
  const [cloudDailyWork, setCloudDailyWork] = useState<CloudDailyWorkState>(
    emptyCloudDailyWork,
  );
  const [dailyWorkReloadToken, setDailyWorkReloadToken] = useState(0);
  const modeRef = useRef<IdentityMode>("loading");
  const workspaceRef = useRef(workspace);
  const selectionRef = useRef(selection);
  const repositoryKeyRef = useRef(STORAGE_KEY);
  const explicitAuthOperationRef = useRef(false);
  const dailyWorkRequestRef = useRef(0);

  const switchRepositoryStorage = useCallback(
    (key: string, seed?: () => ReturnType<typeof createSeed>) => {
      if (repositoryKeyRef.current === key) return;
      repositoryKeyRef.current = key;
      repo.useStorage(new BrowserStorage(key), seed);
    },
    [repo],
  );

  const updateMode = useCallback((next: IdentityMode) => {
    modeRef.current = next;
    setMode(next);
  }, []);

  const updateSelection = useCallback((next: { companyId: string; projectId: string }) => {
    selectionRef.current = next;
    setSelection(next);
  }, []);

  const refreshDailyWork = useCallback(() => {
    setCloudDailyWork((current) =>
      current.organizationId === selectionRef.current.companyId &&
      current.projectId === selectionRef.current.projectId
        ? { ...current, loading: true, error: "" }
        : current,
    );
    setDailyWorkReloadToken((token) => token + 1);
  }, []);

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
        .filter((project) => project.organization_id === membership.organization_id)
        .map((project) => project.id),
      allProjects: false,
      organizationId: membership.organization_id,
    };
  }, []);

  function selectWorkspace(companyId: string, projectId: string) {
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

  const loadWorkspace = useCallback(async (
    authUserOverride?: CloudWorkspace["authUser"],
  ) => {
    setAuthError("");
    const authUser =
      authUserOverride === undefined
        ? (await supabase.auth.getUser()).data.user
        : authUserOverride;
    if (!authUser) {
      switchRepositoryStorage(STORAGE_KEY, () =>
        createSeed(samplePhoto(), samplePhoto("bill")),
      );
      const empty = emptyCloudWorkspace();
      workspaceRef.current = empty;
      setWorkspace(empty);
      updateSelection({ companyId: "", projectId: "" });
      updateMode("supabase");
      repo.refreshAccess();
      return;
    }

    switchRepositoryStorage(operationalStorageKey(authUser.id));

    const profileResult = await supabase.rpc("ensure_my_profile");
    if (profileResult.error) throw profileResult.error;

    const [profile, organizations, memberships, projects, projectMemberships] =
      await Promise.all([
        supabase.from("profiles").select("*").eq("id", authUser.id).single(),
        supabase
          .from("organizations")
          .select("*")
          .eq("status", "active")
          .order("name"),
        supabase
          .from("organization_memberships")
          .select("*")
          .order("created_at"),
        supabase.from("projects").select("*").order("name"),
        supabase
          .from("project_memberships")
          .select("*")
          .order("created_at"),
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
    const profileIds = [...new Set(memberRows.map((row) => row.profile_id))];
    const memberProfiles = profileIds.length
      ? await supabase
          .from("profiles")
          .select("id, full_name, username")
          .in("id", profileIds)
      : { data: [], error: null };
    if (memberProfiles.error) throw memberProfiles.error;
    const profileById = new Map(
      (memberProfiles.data ?? []).map((row) => [row.id, row]),
    );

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
    workspaceRef.current = next;
    setWorkspace(next);
    updateMode("supabase");

    const ownOrganizationIds = new Set(
      next.organizationMemberships
        .filter(
          (row) => row.profile_id === authUser.id && row.status === "approved",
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
      : next.organizations.find((row) => ownOrganizationIds.has(row.id))?.id ??
        "";
    const allowedProjects = next.projects.filter(
      (project) => project.organization_id === companyId,
    );
    const projectId = allowedProjects.some(
      (project) => project.id === saved.projectId,
    )
      ? saved.projectId
      : allowedProjects[0]?.id ?? "";
    updateSelection({ companyId, projectId });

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
        startDate: project.start_date,
        status: statusLabel(project.status),
        createdAt: isoTimestamp(project.created_at),
        updatedAt: isoTimestamp(project.updated_at),
      })),
    );
    repo.refreshAccess();
  }, [
    repo,
    supabase,
    switchRepositoryStorage,
    updateMode,
    updateSelection,
  ]);

  async function login(identifier: string, password: string) {
    setAuthError("");
    const normalized = identifier.trim().toLowerCase();
    const demo = demoAccounts.some(
      (account) =>
        account.email === normalized || account.username === normalized,
    );
    if (demo) {
      switchRepositoryStorage(STORAGE_KEY, () =>
        createSeed(samplePhoto(), samplePhoto("bill")),
      );
      await auth.hydrate(repo.initialDemoProjectId());
      await auth.login(identifier, password);
      const response = await fetch("/auth/demo", { method: "POST" });
      if (!response.ok) throw new Error("Could not start the local demo.");
      const localProject = repo.getSnapshot().projects[0];
      updateMode("demo");
      updateSelection({
        companyId: localProject?.companyId ?? "",
        projectId: localProject?.id ?? "",
      });
      repo.refreshAccess();
      return;
    }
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
      await loadWorkspace(result.data.user);
    } finally {
      explicitAuthOperationRef.current = false;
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
      if (result.data.session && result.data.user)
        await loadWorkspace(result.data.user);
      return { confirmationRequired: !result.data.session };
    } finally {
      explicitAuthOperationRef.current = false;
    }
  }

  async function logout() {
    const previousMode = modeRef.current;
    const demoResponse = await fetch("/auth/demo", { method: "DELETE" });
    if (!demoResponse.ok) throw new Error("Could not clear the demo session.");
    if (previousMode === "demo") auth.logout();
    else {
      explicitAuthOperationRef.current = true;
      try {
        const result = await supabase.auth.signOut();
        if (result.error) throw new Error(result.error.message);
      } finally {
        explicitAuthOperationRef.current = false;
      }
    }
    const empty = emptyCloudWorkspace();
    workspaceRef.current = empty;
    setWorkspace(empty);
    updateMode("supabase");
    updateSelection({ companyId: "", projectId: "" });
    switchRepositoryStorage(STORAGE_KEY, () =>
      createSeed(samplePhoto(), samplePhoto("bill")),
    );
    repo.refreshAccess();
  }

  async function createOrganization(name: string) {
    const result = await supabase.rpc("create_organization_with_owner", {
      organization_name: name,
    });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
    return result.data;
  }

  async function createProject(input: ProjectInput) {
    const organizationId = selectionRef.current.companyId;
    if (!organizationId) throw new Error("Create or select a company first.");
    const projectId = crypto.randomUUID();
    const result = await supabase
      .from("projects")
      .insert({
        id: projectId,
        organization_id: organizationId,
        name: input.name.trim(),
        site_name: input.siteName.trim(),
        location: input.location.trim(),
        description: input.description.trim() || null,
        start_date: input.startDate,
      });
    if (result.error) throw new Error(result.error.message);
    await loadWorkspace(workspaceRef.current.authUser);
    selectWorkspace(organizationId, projectId);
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
    const status = enabled ? "active" : "revoked";
    const result = existing
      ? await supabase
          .from("project_memberships")
          .update({ status, granted_at: new Date().toISOString() })
          .eq("id", existing.id)
      : await supabase.from("project_memberships").insert({
          organization_id: organizationId,
          project_id: projectId,
          profile_id: profileId,
          status,
          granted_by: workspaceRef.current.authUser?.id ?? null,
        });
    if (result.error) throw new Error(result.error.message);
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
        repo.hydrate(() => createSeed(samplePhoto(), samplePhoto("bill")));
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
          await auth.hydrate(repo.initialDemoProjectId());
          const account = auth.getSnapshot().user;
          if (account) {
            updateMode("demo");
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
            `Could not open your account. ${caught instanceof Error ? caught.message : "Please try again."}`,
          );
      } finally {
        if (active) setReady(true);
      }
    };
    void initialize();

    const authSubscription = supabase.auth.onAuthStateChange((_event, session) => {
      if (
        !active ||
        modeRef.current === "demo" ||
        explicitAuthOperationRef.current
      )
        return;
      window.setTimeout(() => {
        void loadWorkspace(session?.user ?? null).catch((caught) => {
          if (active)
            setAuthError(
              caught instanceof Error
                ? caught.message
                : "The session could not be refreshed.",
            );
        });
      }, 0);
    });
    const storageHandler = (event: StorageEvent) => {
      try {
        if (event.key === repositoryKeyRef.current || event.key === null)
          repo.reload();
        if (
          modeRef.current === "demo" &&
          (event.key === AUTH_KEY || event.key === SESSION_KEY || event.key === null)
        )
          auth.reload();
        if (event.key === PURCHASE_KEY || event.key === null)
          purchases.hydrate();
      } catch {
        toast.error("Saved data changed in another tab but could not be loaded.");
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
    updateMode,
    updateSelection,
  ]);

  useEffect(() => {
    const organizationId = selection.companyId;
    const projectId = selection.projectId;
    const requestId = ++dailyWorkRequestRef.current;

    if (mode !== "supabase" || !organizationId || !projectId) {
      return;
    }

    const load = async () => {
      const [activitiesResult, logsResult] = await Promise.all([
        supabase
          .from("work_activities")
          .select("*")
          .eq("organization_id", organizationId)
          .eq("project_id", projectId)
          .order("name"),
        supabase
          .from("work_logs")
          .select("*")
          .eq("organization_id", organizationId)
          .eq("project_id", projectId)
          .order("record_date", { ascending: false })
          .order("created_at", { ascending: false }),
      ]);
      if (
        requestId !== dailyWorkRequestRef.current ||
        selectionRef.current.companyId !== organizationId ||
        selectionRef.current.projectId !== projectId
      )
        return;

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
    };
    void load();
  }, [dailyWorkReloadToken, mode, selection, supabase]);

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
        signup,
        logout,
        refreshWorkspace: () => loadWorkspace(workspaceRef.current.authUser),
        createOrganization,
        createProject,
        setProjectAccess,
        cloudDailyWork,
        refreshDailyWork,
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
  const scopedCloudWork =
    ctx.cloudDailyWork.organizationId === ctx.selection.companyId &&
    ctx.cloudDailyWork.projectId === ctx.selection.projectId;
  const operationalDb =
    ctx.mode === "supabase"
      ? {
          ...db,
          workActivities: scopedCloudWork
            ? ctx.cloudDailyWork.activities
            : [],
          workLogs: scopedCloudWork ? ctx.cloudDailyWork.logs : [],
        }
      : db;
  return { ...ctx, db: operationalDb, ...account, purchaseRequests, role };
}
