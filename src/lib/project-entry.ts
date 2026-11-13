import { projectSchema, type Project } from "./models";

export type ProjectInput = Pick<Project, "name" | "location" | "description">;

export const siteDetailsSchema = projectSchema.pick({ name: true, location: true, description: true });

export function siteUpdatePayload(input: ProjectInput) {
  const details = siteDetailsSchema.parse(input);
  return {
    name: details.name,
    location: details.location,
    description: details.description || null,
  };
}

// The legacy field stays in storage, but is no longer a separate user input.
export function projectEntryPayload<T extends Record<string, unknown>>(
  values: T,
  previous?: Pick<Project, "siteName" | "startDate">,
) {
  return {
    ...values,
    siteName: previous?.siteName ?? String(values.name ?? "").trim(),
    startDate: previous?.startDate ?? String(values.startDate ?? ""),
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
  };
}
