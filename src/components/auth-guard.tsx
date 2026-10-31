"use client";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useStore } from "./store";
import { Button } from "./ui";
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { ready, user, mode, workspace, authError, refreshWorkspace } = useStore();
  const router = useRouter();
  const path = usePathname();
  const hasOrganization = workspace.organizationMemberships.some(
    (membership) =>
      membership.profile_id === workspace.authUser?.id &&
      membership.status === "approved",
  );
  const target = !user
    ? "/login"
    : mode === "demo" && user.status !== "approved"
      ? "/account-status"
      : mode === "supabase" && !hasOrganization && !["/onboarding/company", "/profile"].includes(path)
        ? "/onboarding/company"
        : mode === "supabase" && hasOrganization && path === "/onboarding/company"
          ? user.role === "super_admin" ? "/my-sites" : "/dashboard"
          : mode === "supabase" && path === "/data"
            ? "/help/about-your-data"
          : user.role !== "super_admin" &&
              ["/users", "/data"].includes(path)
            ? "/dashboard"
            : null;
  useEffect(() => {
    if (ready && !authError && target) router.replace(target);
  }, [ready, authError, target, router]);
  if (authError)
    return (
      <main id="main-content" className="loading">
        <p role="alert">{authError}</p>
        <Button type="button" onClick={() => void refreshWorkspace()}>
          Try again
        </Button>
      </main>
    );
  if (!ready || target)
    return (
      <div className="loading" role="status">
        Opening ConStat…
      </div>
    );
  return children;
}
