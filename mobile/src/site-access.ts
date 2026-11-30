import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import type { Site, SiteAccess, Startup } from "../shared/contracts";
import { errorMessage, RequestError, type MobileApi } from "./client";

export function useSiteAccess(api: MobileApi, target: Site | undefined, startup: Startup, unavailable: () => void, flushDrafts: () => void) {
  const [checked, setChecked] = useState<{ site: Site; today: string; attempt: number } | undefined>(() =>
    startup.site ? { site: startup.site, today: startup.today, attempt: 0 } : undefined);
  const [failure, setFailure] = useState<{ id: string; attempt: number; message: string }>();
  const [attempt, setAttempt] = useState(0);
  const [backgrounded, setBackgrounded] = useState(false);
  const retry = useCallback(() => {
    api.updateWorkValueAccess([]);
    setAttempt(value => value + 1);
  }, [api]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      if (state === "background") {
        setBackgrounded(true);
        retry();
      } else if (state === "active") setBackgrounded(false);
    });
    return () => subscription.remove();
  }, [retry]);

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
  useEffect(() => {
    if (!id || ready || backgrounded || error) return;
    const controller = new AbortController();
    void api.request<SiteAccess>(api.sitePath(id, "access"), { signal: controller.signal }).then(({ site, today }) => {
      if (controller.signal.aborted) return;
      api.acceptSiteAccess(site);
      setChecked({ site: { ...site, companyName }, today, attempt });
    }).catch(reason => {
      if (controller.signal.aborted) return;
      if (reason instanceof RequestError && reason.code === "site_unavailable") unavailable();
      else setFailure({ id, attempt, message: errorMessage(reason) });
    });
    return () => controller.abort();
  }, [api, id, companyName, attempt, ready, backgrounded, error, unavailable]);

  return { site: verified?.site ?? target, today: verified?.today ?? startup.today, ready, error, retry, revision: verified?.attempt ?? 0 };
}
