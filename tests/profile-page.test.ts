import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({
  mode: "supabase", user: { fullName: "Fixture user", email: "fixture@example.test" }, selection: { companyId: "company-a" },
  workspace: { authUser: { id: "user-a", email: "fixture@example.test" }, organizations: [{ id: "company-a", name: "Fixture company" }], organizationMemberships: [{ organization_id: "company-a", profile_id: "user-a", status: "approved", role: "super_admin" }] },
}));
vi.mock("@/components/store", () => ({ useStore: () => state }));
import { ProfilePage } from "@/components/profile";
beforeEach(() => { state.mode = "supabase"; state.workspace.organizationMemberships[0] = { organization_id: "company-a", profile_id: "user-a", status: "approved", role: "super_admin" }; });
const render = () => renderToStaticMarkup(createElement(ProfilePage));
describe("Profile controls", () => {
  it("shows the current company and own password controls to the approved owner", () => {
    const html = render();
    expect(html).toContain("Fixture company"); expect(html).toContain("Edit company name");
    expect(html).toContain("Change password"); expect(html).toContain("Send password-reset email");
  });
  it.each([{ role: "employee" }, { status: "inactive" }, { organization_id: "other-company" }, { profile_id: "other-user" }])("does not expose company editing without matching approved ownership: %j", patch => {
    Object.assign(state.workspace.organizationMemberships[0], patch);
    expect(render()).not.toContain("Edit company name"); expect(render()).toContain("Change password");
  });
  it("does not expose shared demo password mutation", () => {
    state.mode = "demo"; expect(render()).not.toContain("Send password-reset email"); expect(render()).not.toContain("Edit company name");
  });
});
