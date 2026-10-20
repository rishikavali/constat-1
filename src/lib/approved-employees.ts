type ApprovedEmployee = {
  profile_id: string;
  profile?: { full_name: string; username: string } | null;
};

export function filterApprovedEmployees<T extends ApprovedEmployee>(
  employees: T[],
  projectMemberships: { organization_id: string; project_id: string; profile_id: string; status: string }[],
  organizationId: string,
  siteId: string,
  query: string,
  emails: Record<string, string>,
): T[] {
  const term = query.trim().toLocaleLowerCase();
  const assigned = siteId === "all" ? null : new Set(
    projectMemberships
      .filter((membership) =>
        membership.organization_id === organizationId &&
        membership.project_id === siteId &&
        membership.status === "active",
      )
      .map((membership) => membership.profile_id),
  );

  return employees.filter((employee) =>
    (!assigned || assigned.has(employee.profile_id)) &&
    (!term || [employee.profile?.full_name, emails[employee.profile_id]]
      .some((value) => value?.toLocaleLowerCase().includes(term))),
  );
}
