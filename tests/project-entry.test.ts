import { describe, expect, it } from "vitest";
import { fields } from "@/components/form-fields";
import { projectEntryPayload, pendingSitePayload } from "@/lib/project-entry";
import { projectSchema } from "@/lib/models";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";

const original = createSeed("data:image/png;base64,test").projects[0];
const { siteName: legacyName, ...visible } = original;

describe("one identifying project name", () => {
  it("offers Site name and Site location, keeping the other project fields", () => {
    expect(fields.projects?.map(({ key, label }) => [key, label])).toEqual([
      ["name", "Site name"], ["location", "Site location"],
      ["status", "Status"], ["description", "Description"],
    ]);
  });

  it("creates a valid record without a separate site name and ignores stale input", () => {
    expect(projectSchema.parse(projectEntryPayload(visible))).toMatchObject({
      name: original.name, siteName: original.name, location: original.location,
    });
    expect(projectEntryPayload({ ...visible, name: " New project ", siteName: "stale" }).siteName).toBe("New project");
    for (const key of ["name", "location"])
      expect(projectSchema.safeParse(projectEntryPayload({ ...visible, [key]: "" })).success).toBe(false);
  });

  it("keeps a new demo site's supplied sample start date and never changes an existing site's date", () => {
    expect(projectEntryPayload({ name: "Sample site", startDate: "2026-11-13" }).startDate).toBe("2026-11-13");
    expect(projectEntryPayload({ name: "Renamed site", startDate: "2026-11-13" }, original).startDate).toBe(original.startDate);
  });

  it("maps the existing paid-site RPC payload without a user-supplied legacy name", () => {
    expect(pendingSitePayload({ name: " New site ", location: " Pune ", description: " Notes " }, "company", "request-id")).toEqual({
      request_id: "request-id", target_organization: "company", project_name: "New site",
      site_label: "New site", site_location: "Pune", details: "Notes",
    });
  });

  it("preserves the legacy name and all relationships when editing and reloading", () => {
    let saved: string | null = null;
    const repo = new Repository({ read: () => saved, write: value => { saved = value; } });
    repo.setAccessProvider(() => ({ userId: "owner", role: "Super Admin", projectIds: [original.id] }));
    repo.hydrate(() => createSeed("data:image/png;base64,test"));
    const before = structuredClone(repo.getSnapshot());
    const edited = projectSchema.parse(projectEntryPayload({ ...visible, name: "Renamed project", location: "Updated location" }, original));
    repo.save("projects", edited);
    repo.reload();
    const after = repo.getSnapshot();
    expect(after.projects[0]).toEqual({ ...original, name: "Renamed project", location: "Updated location" });
    expect(after.projects[0].siteName).toBe(legacyName);
    expect({ ...after, projects: before.projects }).toEqual(before);
    expect(repo.getSiteDirectory()[0]).toEqual({ id: original.id, name: "Renamed project" });
  });
});
