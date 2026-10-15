import type { Project } from "./models";

export type ProjectInput = Pick<Project, "name" | "location" | "description" | "startDate">;

// The legacy field stays in storage, but is no longer a separate user input.
export function projectEntryPayload<T extends Record<string, unknown>>(
  values: T,
  previous?: Pick<Project, "siteName">,
) {
  return {
    ...values,
    siteName: previous?.siteName ?? String(values.name ?? "").trim(),
  };
}

export function pendingSitePayload(input: ProjectInput, organizationId: string, requestId: string) {
  return {
    request_id: requestId,
    target_organization: organizationId,
    project_name: input.name.trim(),
    site_label: input.name.trim(),
    site_location: input.location.trim(),
    details: input.description.trim(),
    starts: input.startDate,
  };
}
