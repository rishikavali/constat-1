import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import type { Site, SiteAccess, Startup } from "../shared/contracts";
import { errorMessage, RequestError, type MobileApi } from "./client";

export function useSiteAccess(api: MobileApi, target: Site | undefined, startup: Startup, unavailable: () => void, flushDrafts: () => void) {
  const [checked, setChecked] = useState<{ site: Site; today: string; attempt: number } | undefined>(() =>
    startup.site ? { site: startup.site, today: startup.today, attempt: 0 } : undefined);
  const [failure, setFailure] = useState<{ id: string; attempt: number; message: string }>();
  const [attempt, setAttempt] = useState(0);
  const [backgrounded, setBackgrounded] = useState(false);
  const tabCheck = useRef<AbortController | undefined>(undefined);
  const cancelTabCheck = useCallback(() => {
    tabCheck.current?.abort();
    tabCheck.current = undefined;
  }, []);
  const checkAgain = useCallback(() => {
    cancelTabCheck();
    setAttempt(value => value + 1);
  }, [cancelTabCheck]);
  const retry = useCallback(() => {
    api.updateWorkValueAccess([]);
    checkAgain();
  }, [api, checkAgain]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      if (state === "background") {
        setBackgrounded(true);
        checkAgain();
      } else if (state === "active") setBackgrounded(false);
    });
    return () => subscription.remove();
  }, [checkAgain]);

  const id = target?.id;
  const companyName = target?.companyName;
  useEffect(() => api.subscribeSiteAccess(siteId => {
    if (siteId !== id) return;
    flushDrafts();
    retry();
  }), [api, id, flushDrafts, retry]);
  const verified = checked?.site.id === id ? checked : undefined;
  const error = failure && failure.id === id && failure.attempt === attempt ? failure.message : undefined;
  const ready = !id || verified?.attempt === attempt;
  const verify = useCallback((controller: AbortController, previous?: Site) => {
    if (!id) return Promise.resolve();
    return api.request<SiteAccess>(api.sitePath(id, "access"), { signal: controller.signal }).then(({ site, today }) => {
      if (controller.signal.aborted) return;
      if (previous && previous.accessVersion !== site.accessVersion) flushDrafts();
      api.acceptSiteAccess(site);
      const next = { ...site, companyName };
      setChecked(current => {
        if (current && JSON.stringify(current.site) === JSON.stringify(next)) {
          return current.today === today && current.attempt === attempt ? current : { ...current, today, attempt };
        }
        return { site: next, today, attempt };
      });
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof RequestError && (reason.code === "site_unavailable" || reason.status === 403)) {
        flushDrafts();
        unavailable();
      } else if (!previous) setFailure({ id, attempt, message: errorMessage(reason) });
    });
  }, [api, id, companyName, attempt, flushDrafts, unavailable]);

  useEffect(() => {
    if (!id || ready || backgrounded || error) return;
    const controller = new AbortController();
    void verify(controller);
    return () => controller.abort();
  }, [id, ready, backgrounded, error, verify]);
  useEffect(() => cancelTabCheck, [api, id, cancelTabCheck]);

  const revalidate = useCallback(() => {
    if (!verified || !ready || backgrounded || tabCheck.current) return;
    const controller = new AbortController();
    tabCheck.current = controller;
    void verify(controller, verified.site).finally(() => {
      if (tabCheck.current === controller) tabCheck.current = undefined;
    });
  }, [verified, ready, backgrounded, verify]);

  return { site: verified?.site ?? target, today: verified?.today ?? startup.today, ready, previouslyVerified: !!verified, error, retry, revalidate, revision: verified?.attempt ?? 0 };
}
