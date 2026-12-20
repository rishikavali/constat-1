"use client";
import { SmartSelect } from "./smart-select";
import Link from "next/link";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { Fragment, Suspense, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import {
  LayoutDashboard,
  Fuel,
  Truck,
  Gauge,
  Users,
  HardHat,
  Package,
  Layers,
  Database,
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  ChevronRight,
  Building2,
  X,
  ClipboardCheck,
  Warehouse,
  NotebookPen,
  Wallet,
  CircleAlert,
  Weight,
  Boxes,
  SlidersHorizontal,
  Search,
  Settings2,
} from "lucide-react";
import { useStore } from "./store";
import { clearSiteRecordContext, labourRegisterLabel } from "@/lib/register-links";
import { Dashboard, InventoryPage } from "./dashboard";
import { RegisterActivityBackLink } from "./dashboard-register-activity";
import { OnSitePage } from "./on-site-page";
import { DashboardTotalsPage } from "./dashboard-totals-page";
import { RecordsPage } from "./records";
import { MaterialLogPage } from "./material-log";
import { EmployeesPage } from "./employees";
import { AttendancePage } from "./attendance";
import { DataManagement } from "./management";
import { OperationsModule } from "./operations";
import { SiteIssuesPage } from "./site-issues";
import { DailyExpensesPage } from "./daily-expenses";
import { StoresChecklistPage } from "./stores-checklist";
import { AccountMenu } from "./account-menu";
import { ProfilePage } from "./profile";
import { MySites, UserManagement } from "./site-access";
import { PublicBrand } from "./public-brand";
import { Empty } from "./ui";
import { CustomTrackingPage } from "./custom-tracking";
import { MachineryPage } from "./cloud-machinery";
import { WorkActivitiesPage } from "./work-activities";
import { WorkRecordsPage } from "./work-records";
import { DailyMachineryUsagePage } from "./daily-machinery-usage";
import { TrackingGroupPage } from "./tracking-group-page";
import { CloudDomainGate } from "./cloud-domain";
import { CloudBillingGate } from "./cloud-billing-gate";
import { SidebarGroup } from "./sidebar-group";
import { TrackingEntryGate } from "./tracking-access";
import { trackingGroupIdFromPath, sidebarTrackingGroups } from "@/lib/tracking-group-navigation";
import { visibleWorkItems } from "@/lib/work-item-selection";
import { searchSidebarGroups, trackingSearchEmptyMessage } from "@/lib/sidebar-search";
import { siteReportOptions } from "@/lib/site-reports";
import {
  resolveProjectSelection,
  selectableProjects,
} from "@/lib/project-selection";
import { trackingItems } from "@/lib/tracking-workspace";
import { VersionedTrackingPage } from "./versioned-tracking";
import { registerDisplayLabel, TrackingDisplayProvider } from "./tracking-display";
import { LinkedReportingPeriodProvider, ReportingPeriodProvider, ReportingPeriodGate } from "./reporting-period";
import { SidebarUtilities } from "./sidebar-utilities";
import { HelpPage } from "./help-page";
import { interactionDuration, interactionEase, useReducedMotion } from "./interaction-motion";
import { isSummaryRoute, workspaceHome } from "@/lib/workspace-access";

gsap.registerPlugin(useGSAP);
const groupIcons = {
  Machinery: Truck,
  Workforce: Users,
  Materials: Package,
  Accounts: Wallet,
  "Daily Work": NotebookPen,
  "Work Diary": NotebookPen,
  "Site Operations": Warehouse,
  settings: Settings2,
} as const;
const groups = [
  {
    label: "MACHINERY",
    items: [
      { href: "/diesel", label: "Diesel Log", icon: Fuel },
      { href: "/machinery", label: "Machinery", icon: Truck },
      { href: "/daily-machinery-usage", label: "Machinery Usage", icon: Gauge },
    ],
  },
  {
    label: "WORKFORCE",
    items: [
      { href: "/employees", label: "Employees", icon: Users },
      { href: "/attendance", label: "Daily Attendance", icon: ClipboardCheck },
      { href: "/labour", label: labourRegisterLabel, icon: HardHat },
    ],
  },
  {
    label: "MATERIALS",
    items: [
      { href: "/materials", label: "Material Log", icon: Package },
      { href: "/inventory", label: "Inventory", icon: Layers },
      { href: "/steel", label: "Steel", icon: Weight },
      { href: "/cement", label: "Cement", icon: Boxes },
      { href: "/fine-aggregate", label: "Fine Aggregate", icon: Package },
      { href: "/coarse-aggregate", label: "Coarse Aggregate", icon: Package },
    ],
  },
  {
    label: "SITE OPERATIONS",
    items: [
      { href: "/stores", label: "Stores", icon: Warehouse },
      { href: "/accounts", label: "Site Accounts", icon: Wallet },
      { href: "/issues", label: "Site issues", icon: CircleAlert },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/users", label: "User Management", icon: Users },
      {
        href: "/custom-tracking",
        label: "Tracking setup",
        icon: SlidersHorizontal,
      },
      { href: "/my-sites", label: "My Sites", icon: Building2 },
      { href: "/data", label: "Data Management", icon: Database },
    ],
  },
];
export function AppShell() {
  const { db, ready, error, mode, user, selection, selectWorkspace, role, trackingViewMetricIds, trackingMetricIds, canViewSummaries, summaryAccess } =
    useStore();
  const pathname = usePathname();
  const home = workspaceHome(canViewSummaries);
  const homeLabel = canViewSummaries ? "Dashboard" : "On site";
  const employeesPage = pathname === "/employees" || pathname === "/non-technical-employees";
  const { companyId: selectedCompany, projectId: selectedProject } = selection;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const appShellRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const motionReady = useRef(false);
  const previousMobile = useRef<boolean | null>(null);
  const reducedMotion = useReducedMotion();
  const navigationToggle = useRef<HTMLButtonElement>(null);
  const mobileClose = useRef<HTMLButtonElement>(null);
  const mainContent = useRef<HTMLElement>(null);
  const focusDestination = useRef(false);
  const previousPathname = useRef(pathname);
  const navigateWorkspace = (event: MouseEvent<HTMLAnchorElement>, to: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setMobileOpen(false);
    // Dashboard retains its explicit collapse action. Group names and metric
    // links only navigate; their separate chevrons own group expansion.
    if (to === home) setExpansion({ projectId, groupId: null });
    // Every sidebar destination is rendered by this persistent client layout.
    // Next syncs pushState with usePathname and browser Back/Forward, so these
    // routes do not need an empty catch-all page fetched before they can render.
    if (to !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      focusDestination.current = mobileOpen;
      window.history.pushState(null, "", to);
    } else if (mobileOpen) requestAnimationFrame(() => navigationToggle.current?.focus());
  };
  useEffect(() => {
    const query = window.matchMedia("(max-width: 850px)");
    const update = () => {
      setMobileViewport(query.matches);
      if (!query.matches) setMobileOpen(false);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useGSAP(() => {
    const shell = appShellRef.current;
    const sidebar = sidebarRef.current;
    if (!shell || !sidebar) return;
    const isMobile = window.matchMedia("(max-width: 850px)").matches;
    const instant = !motionReady.current || reducedMotion || previousMobile.current !== isMobile;
    motionReady.current = true;
    previousMobile.current = isMobile;
    if (isMobile) {
      gsap.killTweensOf(shell);
      gsap.killTweensOf(sidebar);
      gsap.set(shell, { "--sidebar-space": "0px" });
      gsap.set(sidebar.querySelectorAll(".sidebar-motion-label, .brand .public-brand-copy, .brand .beta"), { opacity: 1, x: 0 });
      if (instant) {
        gsap.set(sidebar, { xPercent: mobileOpen ? 0 : -100, visibility: mobileOpen ? "visible" : "hidden" });
      } else {
        if (mobileOpen) gsap.set(sidebar, { visibility: "visible" });
        gsap.to(sidebar, {
          xPercent: mobileOpen ? 0 : -100,
          duration: interactionDuration,
          ease: interactionEase,
          overwrite: "auto",
          onComplete: () => { if (!sidebar.classList.contains("is-open")) gsap.set(sidebar, { visibility: "hidden" }); },
        });
      }
      return;
    }
    const expandedWidth = getComputedStyle(shell).getPropertyValue("--sidebar-expanded-width").trim();
    const sidebarSpace = sidebarCollapsed ? "62px" : expandedWidth;
    const labels = sidebar.querySelectorAll(".sidebar-motion-label, .brand .public-brand-copy, .brand .beta");
    gsap.killTweensOf(sidebar);
    gsap.set(sidebar, { clearProps: "transform", visibility: "visible" });
    if (instant) {
      gsap.killTweensOf(shell);
      gsap.killTweensOf(labels);
      gsap.set(shell, { "--sidebar-space": sidebarSpace });
      gsap.set(labels, { opacity: sidebarCollapsed ? 0 : 1, x: sidebarCollapsed ? -5 : 0 });
    } else {
      gsap.to(shell, { "--sidebar-space": sidebarSpace, duration: interactionDuration, ease: interactionEase, overwrite: "auto" });
      gsap.to(labels, { opacity: sidebarCollapsed ? 0 : 1, x: sidebarCollapsed ? -5 : 0,
        duration: 0.13, ease: "power1.out", overwrite: "auto" });
    }
  }, { dependencies: [ready, sidebarCollapsed, mobileOpen, mobileViewport, reducedMotion], scope: appShellRef });
  useEffect(() => {
    const updateWidth = () => {
      const shell = appShellRef.current;
      if (!shell || window.matchMedia("(max-width: 850px)").matches) return;
      // The CSS rail changes from 228px to 208px at the laptop breakpoint.
      // Match its live width even when the viewport changes without remounting.
      const expandedWidth = getComputedStyle(shell).getPropertyValue("--sidebar-expanded-width").trim();
      gsap.killTweensOf(shell);
      gsap.set(shell, { "--sidebar-space": sidebarCollapsed ? "62px" : expandedWidth });
    };
    window.addEventListener("resize", updateWidth);
    return () => window.removeEventListener("resize", updateWidth);
  }, [sidebarCollapsed]);
  useEffect(() => {
    if (!mobileOpen || !mobileViewport) return;
    const scrollY = window.scrollY;
    const body = document.body;
    const html = document.documentElement;
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      htmlOverflow: html.style.overflow,
    };
    body.style.overflow = "hidden";
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    html.style.overflow = "hidden";
    mobileClose.current?.focus();
    return () => {
      body.style.overflow = previous.overflow;
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.width = previous.width;
      html.style.overflow = previous.htmlOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [mobileOpen, mobileViewport]);
  useEffect(() => {
    if (!focusDestination.current) return;
    focusDestination.current = false;
    // Keep keyboard focus on the destination without scrolling the mobile
    // company/project context above the viewport after drawer navigation.
    requestAnimationFrame(() => mainContent.current?.focus({ preventScroll: true }));
  }, [pathname]);
  useEffect(() => {
    const navigated = previousPathname.current !== pathname;
    previousPathname.current = pathname;
    // Compact record pages should open at their header even when the previous
    // page was scrolled. Next can otherwise retain the old offset.
    if (navigated && [
      "/accounts", "/diesel", "/machinery", "/employees",
      "/non-technical-employees", "/labour", "/materials", "/steel",
      "/cement", "/fine-aggregate", "/coarse-aggregate",
    ].includes(pathname)) {
      window.scrollTo(0, 0);
    }
  }, [pathname]);
  useEffect(() => {
    document.title = pathname === "/my-sites" ? "My Sites — ConStat"
      : pathname === "/data" ? "Data Management — ConStat"
      : pathname === "/custom-tracking" || pathname.startsWith("/custom-tracking/") ? "Tracking setup — ConStat"
      : pathname === "/work-activities" || pathname.startsWith("/work-activities/") ? "Work Log — ConStat"
      : pathname === "/help" || pathname.startsWith("/help/") ? "Help — ConStat"
      : pathname === "/profile" ? "Profile — ConStat"
      : "ConStat — Construction Operations Tracker";
  }, [pathname]);
  const closeMobileSidebar = () => {
    setMobileOpen(false);
    requestAnimationFrame(() => navigationToggle.current?.focus());
  };
  const onMobileSidebarKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!mobileOpen || !event.currentTarget.contains(event.target as Node)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeMobileSidebar();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.getClientRects().length > 0 && !element.closest('[inert], [hidden]'));
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  const companyId = db.companies.some((c) => c.id === selectedCompany)
    ? selectedCompany
    : (db.companies[0]?.id ?? "");
  const projects = db.projects.filter((p) => p.companyId === companyId);
  const projectOptions = selectableProjects(projects);
  const projectId = resolveProjectSelection(projects, selectedProject);
  const selectedSite = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!ready) return;
    const next = `${companyId}:${projectId}`;
    const changed = selectedSite.current !== null && selectedSite.current !== next;
    selectedSite.current = next;
    if (changed && !canViewSummaries) {
      window.history.replaceState(null, "", home);
      return;
    }
    const clearOldSiteLink = (siteChanged = false) => {
      const url = new URL(window.location.href);
      const before = url.search;
      const checklistSite = url.searchParams.get("siteSetup");
      if (checklistSite && checklistSite !== projectId) url.searchParams.delete("siteSetup");
      const linkedSite = url.searchParams.get("reportSite");
      if (siteChanged || (linkedSite && linkedSite !== projectId)) clearSiteRecordContext(url.searchParams);
      if (url.search !== before) window.history.replaceState(null, "", url);
    };
    clearOldSiteLink(changed);
    const restore = () => clearOldSiteLink();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [companyId, projectId, ready, canViewSummaries, home, pathname]);
  const selectorProjectId = projectOptions.some((p) => p.id === projectId)
    ? projectId
    : "";
  const companyName = db.companies.find((company) => company.id === companyId)?.name ?? "No company";
  const siteLabel = (project: (typeof projectOptions)[number]) => `${project.name} — ${project.location}`;
  const selectedProjectOption = projectOptions.find((project) => project.id === selectorProjectId);
  const projectLabel = selectedProjectOption
    ? siteLabel(selectedProjectOption)
    : projectId ? "Viewing completed site history" : "No project selected";
  const [groupSearch, setGroupSearch] = useState({ projectId, value: "" });
  const groupSearchInput = useRef<HTMLInputElement>(null);
  // Reset before rendering the new site, including switches outside this sidebar.
  if (groupSearch.projectId !== projectId) {
    setGroupSearch({ projectId, value: "" });
  }
  const searchValue =
    groupSearch.projectId === projectId ? groupSearch.value : "";
  const activeGroupId = trackingGroupIdFromPath(pathname);
  const trackingGroups = sidebarTrackingGroups(db, projectId, trackingViewMetricIds ?? trackingMetricIds, role === "Super Admin");
  const navigationGroups = [
    { label: "", id: "dashboard", items: [{ href: home, label: homeLabel, icon: canViewSummaries ? LayoutDashboard : ClipboardCheck }] },
    ...trackingGroups
      .map((group) => ({
        id: group.id,
        label: group.name,
        description: group.description,
        href: canViewSummaries ? group.href : undefined,
        items: group.items.map((item) => ({
            href: item.href,
            label: registerDisplayLabel(item.id, item.label),
            icon:
              groups
                .flatMap((original) => original.items)
                .find((original) => original.href === item.href)?.icon ??
              SlidersHorizontal,
          })),
      })),
    { ...groups[groups.length - 1], id: "settings" },
  ].map((group) => ({
    ...group,
    items: group.items.filter((item) => role === "Super Admin" || !["/users", "/custom-tracking"].includes(item.href)),
  }));
  const current = navigationGroups
    .flatMap((g) => g.items)
    .find((i) => i.href === pathname) ?? navigationGroups.find(
      (group) => group.id === activeGroupId,
    );
  const breadcrumbLabel = employeesPage ? "Employees" : pathname === "/profile"
    ? "Profile"
    : pathname === "/help" || pathname.startsWith("/help/")
      ? "Help"
      : current?.label ?? "ConStat";
  const isTrackingGroup = (id: string) =>
    id !== "dashboard" && id !== "settings";
  const searchedGroups = searchSidebarGroups(navigationGroups, searchValue);
  const query = searchValue.trim().toLocaleLowerCase();
  const reportsMatch = !!query && "reports".includes(query) &&
    siteReportOptions(db, projectId, trackingViewMetricIds ?? trackingMetricIds, canViewSummaries).length > 0;
  const workItemSearchResults = query ? visibleWorkItems(db, projectId, trackingViewMetricIds ?? trackingMetricIds)
    .filter(item => item.label.toLocaleLowerCase().includes(query)) : [];
  const hasMatchingGroups = searchedGroups.some(
    (group) => isTrackingGroup(group.id) && !group.hidden,
  ) || reportsMatch || workItemSearchResults.length > 0;
  const [expansion, setExpansion] = useState<{ projectId: string; groupId: string | null }>({ projectId, groupId: null });
  const expandedGroupId = expansion.projectId === projectId ? expansion.groupId : null;
  if (expansion.projectId !== projectId) {
    setExpansion({ projectId, groupId: null });
  }
  const updateGroupSearch = (value: string) => {
    setGroupSearch({ projectId, value });
  };
  const toggleGroup = (id: string) => {
    setExpansion((previous) => ({
      projectId,
      groupId: previous.projectId === projectId && previous.groupId === id ? null : id,
    }));
  };
  const selectCompany = (id: string) => {
    selectWorkspace(id, "");
  };
  const setProject = (id: string) => {
    selectWorkspace(companyId, id);
  };
  const projectSelect = () => (
    <SmartSelect
      aria-label="Current project"
      title={projectLabel}
      searchable={projectOptions.length > 4}
      displayValue={projectLabel}
      fitContentMenu
      value={selectorProjectId}
      onChange={(event) => setProject(event.target.value)}
    >
      {!selectorProjectId && (
        <option value="" disabled>{projectLabel}</option>
      )}
      {projectOptions.map((project) => (
        <option value={project.id} key={project.id}>
          {siteLabel(project)}
        </option>
      ))}
    </SmartSelect>
  );
  if (!ready)
    return (
      <div className="loading">
        <PublicBrand href={home} ariaLabel={canViewSummaries ? "ConStat dashboard" : "ConStat workspace home"} />
        <p>Opening ConStat…</p>
      </div>
    );
  const props = { projectId, companyId };
  const baseContent =
    pathname === "/users" && role === "Super Admin" ? (
      <UserManagement />
    ) : pathname === "/profile" ? (
      <ProfilePage />
    ) : pathname === "/my-sites" ? (
      <MySites {...props} onSelectCompany={selectCompany} />
    ) : pathname === "/data" ? (
      <DataManagement projectId={projectId} />
    ) : pathname === "/help" || pathname.startsWith("/help/") ? (
      <HelpPage slug={pathname === "/help" ? null : pathname.slice("/help/".length)} />
    ) : pathname === "/on-site" ? (
      projectId ? <OnSitePage key={projectId} projectId={projectId} hasRegisters={trackingGroups.length > 0} /> :
        <Empty title="No tracking access assigned" description="Ask your company Super Admin to assign a site and tracking access." />
    ) : !projectId ? (
      <Empty
        illustration="sites"
        title={
          role === "Employee"
            ? "No construction sites assigned yet"
            : "Create your first project"
        }
        description={
          role === "Employee"
            ? "You can request access to a construction site or contact your administrator."
            : mode === "supabase"
              ? "Create a construction site for your company to start tracking operations."
              : "Add a company and construction site to start tracking operations."
        }
        action={
          <Link
            className="btn btn-primary"
            href="/my-sites"
          >
            {role === "Employee" ? "View Available Sites" : "Set up a project"}
          </Link>
        }
      />
    ) : isSummaryRoute(pathname) && summaryAccess !== "allowed" ? (
      summaryAccess === "checking" ? <p className="hint" role="status">Checking summary access…</p> :
        <Empty title="Summary unavailable" description={summaryAccess === "error"
          ? "Summary access could not be checked. Return to On site and try again."
          : "You don’t have summary access for this site."}
          action={<Link href="/on-site">Go to On site</Link>} />
    ) : pathname === "/dashboard" ? (
      <Dashboard projectId={projectId} />
    ) : pathname === "/dashboard/totals" ? (
      <DashboardTotalsPage key={projectId} projectId={projectId} />
    ) : pathname === "/inventory" ? (
      <CloudDomainGate domains={["materials"]}>
        <InventoryPage projectId={projectId} />
      </CloudDomainGate>
    ) : pathname === "/attendance" ? (
      <CloudDomainGate domains={["workforce"]}>
        <AttendancePage projectId={projectId} />
      </CloudDomainGate>
    ) : pathname === "/work-log" || pathname === "/daily-work-notes" ? (
      <CloudDomainGate domains={["customTracking"]}>
        <WorkRecordsPage key={`${projectId}:${pathname}`} projectId={projectId} kind={pathname === "/work-log" ? "work-log" : "daily-work-notes"} />
      </CloudDomainGate>
    ) : pathname === "/daily-machinery-usage" ? (
      <CloudDomainGate domains={["customTracking"]}>
        <DailyMachineryUsagePage key={projectId} projectId={projectId} />
      </CloudDomainGate>
    ) : pathname === "/custom-tracking" ||
      pathname.startsWith("/custom-tracking/") ? (
      pathname === "/custom-tracking" && role !== "Super Admin" ? <Empty title="Settings unavailable" description="Only a company Super Admin can manage tracking configuration." /> : <CloudDomainGate domains={["customTracking"]}>
        <CustomTrackingPage
          key={`${projectId}:${pathname}`}
          projectId={projectId}
          metricId={
            pathname.startsWith("/custom-tracking/")
              ? decodeURIComponent(pathname.slice(17))
              : ""
          }
        />
      </CloudDomainGate>
    ) : pathname === "/diesel" ? (
      <CloudDomainGate domains={["machinery", "costs"]}>
        <RecordsPage kind="diesel" {...props} />
      </CloudDomainGate>
    ) : pathname === "/machinery" ? (
      <MachineryPage key={projectId} {...props} />
    ) : pathname === "/work-activities" || pathname === "/work-activities/new" ? (
      <CloudDomainGate domains={["customTracking"]}>
        <WorkActivitiesPage key={`${projectId}:${pathname}`} projectId={projectId} />
      </CloudDomainGate>
    ) : pathname.startsWith("/tracking-groups/") ? (
      <CloudDomainGate domains={["customTracking"]}>
        <TrackingGroupPage key={`${projectId}:${activeGroupId}`} projectId={projectId} groupId={activeGroupId} />
      </CloudDomainGate>
    ) : employeesPage ? (
      <CloudDomainGate domains={["workforce", "customTracking"]}>
        <EmployeesPage {...props} legacyNonTechnical={pathname === "/non-technical-employees"} />
      </CloudDomainGate>
    ) : pathname === "/labour" ? (
      <CloudDomainGate domains={["workforce"]}>
        <RecordsPage kind="labour" {...props} />
      </CloudDomainGate>
    ) : ["/steel", "/cement", "/fine-aggregate", "/coarse-aggregate"].includes(
        pathname,
      ) ? (
      <CloudDomainGate domains={["materials"]}>
        <RecordsPage
          key={`${projectId}:${pathname}`}
          kind="transactions"
          materialType={
            pathname === "/steel"
              ? "Steel"
              : pathname === "/cement"
                ? "Cement"
                : pathname === "/fine-aggregate"
                  ? "Fine Aggregate"
                  : "Coarse Aggregate"
          }
          {...props}
        />
      </CloudDomainGate>
    ) : pathname === "/stores" ? (
      <CloudDomainGate domains={["materials", "customTracking"]}>
        <StoresChecklistPage key={projectId} projectId={projectId} />
      </CloudDomainGate>
    ) : [
        "/accounts",
        "/issues",
        "/concrete",
      ].includes(pathname) ? (
      <CloudDomainGate
        domains={
          pathname === "/accounts"
            ? ["costs"]
            : pathname === "/issues"
              ? ["machinery", "materials", "issues"]
              : ["materials"]
        }
      >
        {pathname === "/issues" ? <SiteIssuesPage {...props} />
          : pathname === "/accounts" ? <DailyExpensesPage key={projectId} {...props} />
          : <OperationsModule module="concrete" {...props} />}
      </CloudDomainGate>
    ) : pathname === "/materials" ? (
      <CloudDomainGate domains={["materials", "customTracking"]}>
        <MaterialLogPage key={projectId} {...props} />
      </CloudDomainGate>
    ) : (
      <Empty
        title="Page not found"
        action={<Link href={home}>Go to {homeLabel}</Link>}
      />
    );
  const selectedTemplate = !employeesPage && trackingItems.find(item =>
    item.href === pathname && !("retired" in item) && !("legacyOnly" in item) &&
    !["work-log", "daily-work-notes", "daily-machinery-usage"].includes(item.id));
  const content = selectedTemplate && selectedTemplate.id !== "stores" && projectId ? <CloudDomainGate domains={["customTracking"]}>
    <VersionedTrackingPage key={`${projectId}:${selectedTemplate.id}`} id={selectedTemplate.id as import("@/lib/default-tracking").DefaultMetricId} projectId={projectId} legacy={baseContent}/></CloudDomainGate> : baseContent;
  const trackingPage = pathname.startsWith("/tracking-groups/") ||
    pathname.startsWith("/custom-tracking/") ||
    pathname.startsWith("/work-activities") ||
    [
      "/machinery", "/diesel", "/daily-machinery-usage", "/employees", "/non-technical-employees",
      "/labour", "/materials", "/inventory", "/steel", "/cement",
      "/fine-aggregate", "/coarse-aggregate", "/stores", "/work-log", "/daily-work-notes",
      "/accounts", "/issues", "/concrete",
    ].includes(pathname);
  const reportingPage = !!projectId && (!isSummaryRoute(pathname) || summaryAccess === "allowed") && (pathname === "/dashboard" ||
    pathname.startsWith("/tracking-groups/") ||
    pathname.startsWith("/custom-tracking/") ||
    ["/work-activities", "/work-log", "/attendance", "/daily-work-notes", "/diesel", "/daily-machinery-usage", "/labour", "/materials", "/steel",
      "/cement", "/fine-aggregate", "/coarse-aggregate",
      "/accounts", "/issues", "/concrete", "/stores"].includes(pathname));
  // Overview headers remain available while their period boundary loads. Their
  // summary sections gate themselves so no provisional dates reach statistics.
  const overviewPage = pathname === "/dashboard" || pathname.startsWith("/tracking-groups/");
  // Material setup, like the Stores item list, does not need a reporting period.
  const reportingContent = !overviewPage && pathname !== "/stores" && pathname !== "/materials"
    ? <ReportingPeriodGate>{content}</ReportingPeriodGate> : content;
  const periodContent = reportingPage ? <Suspense fallback={<p className="hint" role="status">Opening records…</p>}>
    <LinkedReportingPeriodProvider>
      {!overviewPage && canViewSummaries && <RegisterActivityBackLink projectId={projectId} />}
      {reportingContent}
    </LinkedReportingPeriodProvider>
  </Suspense> : content;
  // Employees checks both metric grants separately inside its two registers.
  const metricContent = employeesPage ? periodContent : (
    <TrackingEntryGate key={pathname} path={pathname}>
      <TrackingDisplayProvider db={db} projectId={projectId} path={pathname}>{periodContent}</TrackingDisplayProvider>
    </TrackingEntryGate>
  );
  return (
    <ReportingPeriodProvider
      key={`${mode}:${user?.id ?? "none"}`}
      actorId={user?.id ?? ""}
      companyId={companyId}
      projectId={projectId}
      mode={mode}
      active={reportingPage || pathname === "/data"}
    >
    <div
      ref={appShellRef}
      className={`app-shell ${pathname === "/attendance" ? "attendance-shell" : ""} ${trackingPage ? "tracking-shell" : ""} ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}
    >
      <aside
        ref={sidebarRef}
        id="workspace-sidebar"
        className={`sidebar ${mobileOpen ? "is-open" : ""}`}
        role={mobileOpen ? "dialog" : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label={mobileOpen ? "Navigation menu" : undefined}
        aria-hidden={!mobileOpen && mobileViewport}
        inert={!mobileOpen && mobileViewport}
        onKeyDown={onMobileSidebarKeyDown}
      >
        <PublicBrand
          href={home}
          ariaLabel={canViewSummaries ? "ConStat dashboard" : "ConStat workspace home"}
          className="brand"
          showBeta
          onClick={(event) => navigateWorkspace(event, home)}
        />
        <button
          ref={mobileClose}
          type="button"
          className="mobile-close icon-button"
          aria-label="Close navigation"
          title="Close navigation"
          onClick={closeMobileSidebar}
        >
          <X size={20} />
          <span>Close</span>
        </button>
        <nav aria-label="Main navigation">
          {searchedGroups.map((g) => (
            <Fragment key={`${projectId}:${g.id}`}>
              <SidebarGroup
                label={g.label}
                icon={g.id in groupIcons ? groupIcons[g.id as keyof typeof groupIcons] : SlidersHorizontal}
                collapsed={sidebarCollapsed && !mobileViewport}
                description={"description" in g ? g.description : undefined}
                href={"href" in g ? g.href : undefined}
                active={"href" in g && g.href === pathname}
                onNavigate={(event) => {
                  if ("href" in g && g.href) navigateWorkspace(event, g.href);
                }}
                expanded={expandedGroupId === g.id && (!sidebarCollapsed || mobileViewport)}
                onToggle={() => { if (sidebarCollapsed && !mobileViewport) setSidebarCollapsed(false); toggleGroup(g.id); }}
                hidden={g.hidden}
                className={
                  g.id === "settings"
                    ? "site-settings"
                    : !g.label
                      ? "sidebar-dashboard"
                      : undefined
                }
              >
                {g.items.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    onClick={(event) => navigateWorkspace(event, item.href)}
                    className={
                      (employeesPage ? "/employees" : pathname) === item.href ? "nav-link active" : "nav-link"
                    }
                    aria-current={(employeesPage ? "/employees" : pathname) === item.href ? "page" : undefined}
                  >
                    <item.icon size={18} />
                    <span className="sidebar-motion-label">{item.label}</span>
                  </Link>
                ))}
              </SidebarGroup>
              {g.id === "dashboard" && (
                <>
                  <div
                    className="sidebar-group-search"
                    role="search"
                    aria-label="Tracking groups and metrics"
                  >
                    <Search size={12} aria-hidden="true" />
                    <input
                      ref={groupSearchInput}
                      type="search"
                      aria-label="Search tracking groups and metrics"
                      placeholder="Search"
                      value={searchValue}
                      onChange={(event) => updateGroupSearch(event.target.value)}
                    />
                    {searchValue && (
                      <button
                        type="button"
                        aria-label="Clear tracking search"
                        onClick={() => {
                          updateGroupSearch("");
                          groupSearchInput.current?.focus();
                        }}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {reportsMatch && <div className="sidebar-search-results">
                    <Link href="/data#reports" aria-label="Reports" prefetch={false}
                      onNavigate={() => { focusDestination.current = mobileOpen; setMobileOpen(false); }}>
                      Reports<small>Data Management</small>
                    </Link>
                  </div>}
                  {workItemSearchResults.length > 0 && <div className="sidebar-search-results" aria-label="Work Sheet search results">
                    {workItemSearchResults.map(item => <Link key={item.id} href={item.href}
                      onClick={event => navigateWorkspace(event, item.href)}>{item.label}<small>Work Sheet</small></Link>)}
                  </div>}
                  {!hasMatchingGroups && (
                    <p className="sidebar-group-search-empty" role="status">
                      {trackingSearchEmptyMessage(
                        searchValue, role === "Employee" && !!projectId,
                        trackingViewMetricIds ?? trackingMetricIds,
                      )}
                    </p>
                  )}
                </>
              )}
            </Fragment>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <SidebarUtilities companyId={companyId} demo={mode === "demo"} onHelpNavigate={(event) => navigateWorkspace(event, "/help")} />
        </div>
      </aside>
      <div className="main-shell" inert={mobileOpen && mobileViewport} aria-hidden={mobileOpen && mobileViewport}>
        <div className="workspace-header">
          <header className="topbar">
            <div className="topbar-leading">
              <button
                type="button"
                className="icon-button sidebar-header-toggle"
                aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-controls="workspace-sidebar"
                aria-expanded={!sidebarCollapsed}
                onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen size={18} aria-hidden="true" />
                ) : (
                  <PanelLeftClose size={18} aria-hidden="true" />
                )}
              </button>
              <button
                ref={navigationToggle}
                type="button"
                className="icon-button mobile-menu"
                aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
                title={mobileOpen ? "Close navigation" : "Open navigation"}
                aria-controls="workspace-sidebar"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((open) => !open)}
              >
                <Menu size={21} />
              </button>
              <div className="breadcrumb">
                <PublicBrand
                  href={home}
                  className="mobile-header-brand"
                  ariaLabel={canViewSummaries ? "ConStat dashboard" : "ConStat workspace home"}
                />
                <span className="desktop-breadcrumb">Workspace</span>
                <ChevronRight className="desktop-breadcrumb" size={14} />
                <strong className="desktop-breadcrumb" title={breadcrumbLabel}>
                  {breadcrumbLabel}
                </strong>
              </div>
              {mode === "demo" && <span className="workspace-demo-label">Demo</span>}
            </div>
            <div className="topbar-right">
              <div className="desktop-workspace-context">
                <span className="desktop-company-name" title={companyName}>{companyName}</span>
                <span className="header-context-divider" aria-hidden="true" />
                <div className="desktop-project-selector">
                  <span className="desktop-project-value" aria-hidden="true">{projectLabel}</span>
                  {projectSelect()}
                </div>
                <span className="header-context-divider" aria-hidden="true" />
              </div>
              <SidebarUtilities companyId={companyId} demo={mode === "demo"} shortcut />
              <AccountMenu />
            </div>
          </header>
          <div className="project-bar">
            <Building2 size={19} />
            <div className="company-display">
              <span>Company</span>
              <strong>{companyName}</strong>
            </div>
            <span className="project-divider" />
            <label className="project-selector">
              <span>Current project</span>
              <span className="mobile-project-control">
                {projectSelect()}
              </span>
            </label>
          </div>
        </div>
        {/* Keep the site access check across pages in the same site. A site,
            identity, or role change still remounts the whole content tree. */}
        <main
          ref={mainContent}
          key={`${user?.id ?? "none"}:${companyId}:${projectId}:${role}`}
          id="main-content"
          tabIndex={-1}
        >
          {error && (
            <div className="error-message" role="alert">
              {error}
            </div>
          )}
          {mode === "supabase" &&
          projectId &&
          !["/users", "/my-sites", "/profile", "/data", "/help"].includes(pathname) && !pathname.startsWith("/help/") ? (
            <CloudBillingGate key={projectId} projectId={projectId}>
              {metricContent}
            </CloudBillingGate>
          ) : (
            metricContent
          )}
          <footer className="page-footer">
            <span>ConStat · Construction Operations Tracker</span>
            {mode === "demo" && <span>Local demo / V1.0</span>}
          </footer>
        </main>
      </div>
    </div>
    </ReportingPeriodProvider>
  );
}
