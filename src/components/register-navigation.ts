"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
