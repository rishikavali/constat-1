import type { User } from "@supabase/supabase-js";
import type { PublicUser } from "@/lib/auth-models";
import type { Database } from "./database.types";

export type Profile = Database["public"]["Tables"]["profiles"]["Row"];
export type Organization =
  Database["public"]["Tables"]["organizations"]["Row"];
export type OrganizationMembership =
  Database["public"]["Tables"]["organization_memberships"]["Row"] & {
    profile?: Pick<Profile, "id" | "full_name" | "username"> | null;
  };
export type WorkspaceProject =
  Database["public"]["Tables"]["projects"]["Row"];
export type ProjectMembership =
  Database["public"]["Tables"]["project_memberships"]["Row"];

export type CloudWorkspace = {
  authUser: User | null;
  profile: Profile | null;
  organizations: Organization[];
  organizationMemberships: OrganizationMembership[];
  projects: WorkspaceProject[];
  projectMemberships: ProjectMembership[];
};

export const emptyCloudWorkspace = (): CloudWorkspace => ({
  authUser: null,
  profile: null,
  organizations: [],
  organizationMemberships: [],
  projects: [],
  projectMemberships: [],
});

export function workspaceSummaryAccess(workspace: CloudWorkspace, organizationId: string) {
  return workspace.organizationMemberships.some(membership =>
    membership.profile_id === workspace.authUser?.id && membership.organization_id === organizationId &&
    membership.status === "approved" && (membership.role === "super_admin" || membership.can_view_summaries));
}

export function workspaceWorkValueAccess(workspace: CloudWorkspace, organizationId: string, projectId: string) {
  return profileWorkValueAccess(workspace, organizationId, projectId, workspace.authUser?.id);
}

export function profileWorkValueAccess(workspace: CloudWorkspace, organizationId: string, projectId: string, profileId: string | undefined) {
  if (!profileId) return false;
  const membership = workspace.organizationMemberships.find(row =>
    row.organization_id === organizationId && row.profile_id === profileId && row.status === "approved");
  return membership?.role === "super_admin" || (membership?.role === "employee" && membership.can_view_summaries &&
    workspace.projectMemberships.some(row => row.organization_id === organizationId && row.project_id === projectId &&
      row.profile_id === profileId && row.status === "active" && row.view_work_values));
}

export function publicUserFromWorkspace(
  workspace: CloudWorkspace,
  organizationId: string,
): PublicUser | null {
  if (!workspace.authUser || !workspace.profile) return null;
  const membership = workspace.organizationMemberships.find(
    (row) =>
      row.organization_id === organizationId &&
      row.profile_id === workspace.authUser?.id,
  );
  const stamp = workspace.authUser.created_at;
  return {
    id: workspace.authUser.id,
    fullName: workspace.profile.full_name,
    email: workspace.authUser.email ?? "",
    username: workspace.profile.username,
    role: membership?.role ?? "employee",
    status: membership?.status ?? "approved",
    createdAt: stamp,
    updatedAt: workspace.profile.updated_at,
    approvedAt: membership?.approved_at ?? null,
    approvedBy: membership?.approved_by ?? null,
  };
}
