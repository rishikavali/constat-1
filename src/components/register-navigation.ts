"use client";

import type { LinkProps } from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { dailyRecordHref, dashboardReportHref } from "@/lib/daily-report-navigation";
import { useStore } from "./store";

type RegisterSnapshot = {
  scope: string;
  search?: string;
  page?: { filters: string; index: number };
  scroll?: { top: number; tableLeft: number };
};

type RegisterHistory = {
  constatRegister?: RegisterSnapshot;
  constatDetail?: { scope: string; param: string };
};

const tableScroll = () => document.querySelector<HTMLElement>("#main-content .record-table-frame .table-scroll");

function snapshot(scope: string) {
  if (typeof window === "undefined") return;
  const saved = (window.history.state as RegisterHistory | null)?.constatRegister;
  return saved?.scope === scope ? saved : undefined;
}

// List state belongs to its browser entry and stays out of the URL.
function remember(scope: string, change: Omit<Partial<RegisterSnapshot>, "scope">) {
  window.history.replaceState({
    ...window.history.state,
    constatRegister: { ...snapshot(scope), ...change, scope },
  }, "");
}

export function registerPage(scope: string, filters: string) {
  const page = snapshot(scope)?.page;
  return page?.filters === filters ? page.index : 0;
}

export function rememberRegisterPage(scope: string, filters: string, index: number) {
  remember(scope, { page: { filters, index } });
}

export function replaceRegisterLocation(url: string | URL) {
  const { constatRegister, constatDetail } = (window.history.state ?? {}) as RegisterHistory;
  window.history.replaceState({ constatRegister, constatDetail }, "", url);
}

export function replaceRegisterQuery(update: (params: URLSearchParams) => void) {
  const url = new URL(window.location.href);
  update(url.searchParams);
  replaceRegisterLocation(url);
}

function useDashboardAttendanceScope(projectId: string, date: string) {
  const { mode, user } = useStore();
  return `${mode}:${user?.id ?? ""}:${projectId}:/dashboard:${date}`;
}

export function useAttendanceDayLink(projectId: string, date: string, dashboard: boolean) {
  const scope = useDashboardAttendanceScope(projectId, date);
  useLayoutEffect(() => {
    const scroll = dashboard && snapshot(scope)?.scroll;
    if (scroll) window.scrollTo({ top: scroll.top, behavior: "instant" });
  }, [dashboard, scope]);

  return (status?: "Present" | "Absent"): Pick<LinkProps, "href" | "onNavigate"> => {
    const href = dailyRecordHref("/attendance", projectId, date, {
      viewDate: date,
      ...(status && { attendanceStatus: status }),
      ...(dashboard && { reportReturn: "dashboard" }),
    });
    if (!dashboard) return { href };
    return {
      href,
      onNavigate(event) {
        event.preventDefault();
        remember(scope, { scroll: { top: window.scrollY, tableLeft: 0 } });
        window.history.pushState({ constatDetail: { scope, param: "viewDate" } }, "", href);
      },
    };
  };
}

export function useAttendanceDashboardReturn(projectId: string, date: string | null) {
  const scope = useDashboardAttendanceScope(projectId, date ?? "");
  const returning = useRef(false);
  if (!date) return;
  return () => {
    // Only go back when this tab opened the day from the matching Dashboard.
    const origin = (window.history.state as RegisterHistory | null)?.constatDetail;
    if (origin?.scope === scope && origin.param === "viewDate") {
      if (returning.current) return;
      returning.current = true;
      window.history.back();
    } else {
      window.history.replaceState(null, "", dashboardReportHref(projectId, date));
    }
  };
}

export function useRegisterNavigation(projectId: string, detailParam = "entry", related: readonly string[] = []) {
  const pathname = usePathname();
  const params = useSearchParams();
  const { mode, user } = useStore();
  const scope = `${mode}:${user?.id ?? ""}:${projectId}:${pathname}`;
  const [search, setSearchValue] = useState(() => snapshot(scope)?.search ?? "");
  const detailId = params.get(detailParam);
  const returning = useRef(false);

  useEffect(() => {
    const restoreSearch = () => {
      returning.current = false;
      if (window.location.pathname === pathname) setSearchValue(snapshot(scope)?.search ?? "");
    };
    window.addEventListener("popstate", restoreSearch);
    return () => window.removeEventListener("popstate", restoreSearch);
  }, [pathname, scope]);

  useLayoutEffect(() => {
    if (detailId) return;
    const scroll = snapshot(scope)?.scroll;
    if (!scroll) return;
    window.scrollTo({ top: scroll.top, behavior: "instant" });
    const table = tableScroll();
    if (table) table.scrollLeft = scroll.tableLeft;
  }, [detailId, scope]);

  function setSearch(value: string) {
    setSearchValue(value);
    remember(scope, { search: value, page: undefined, scroll: undefined });
  }

  function openDetail(id: string, context?: Record<string, string>) {
    const url = new URL(window.location.href);
    if (url.searchParams.get(detailParam) === id) return;
    remember(scope, { scroll: { top: window.scrollY, tableLeft: tableScroll()?.scrollLeft ?? 0 } });
    url.searchParams.set(detailParam, id);
    for (const [name, value] of Object.entries(context ?? {})) url.searchParams.set(name, value);
    url.searchParams.set("reportSite", projectId);
    window.history.pushState({ constatRegister: snapshot(scope), constatDetail: { scope, param: detailParam } }, "", url);
  }

  function closeDetail() {
    // A direct summary link has no register entry underneath it.
    const origin = (window.history.state as RegisterHistory | null)?.constatDetail;
    if (origin?.scope === scope && origin.param === detailParam) {
      if (returning.current) return;
      returning.current = true;
      window.history.back();
    } else {
      replaceRegisterQuery(params => [detailParam, ...related].forEach(name => params.delete(name)));
    }
  }

  return { search, setSearch, detailId, openDetail, closeDetail, scope };
}
