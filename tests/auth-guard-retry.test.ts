import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ replace: () => undefined }),
}));

vi.mock("../src/components/store", () => ({
  useStore: () => ({
    ready: true,
    user: { role: "super_admin", status: "approved" },
    mode: "supabase",
    workspace: {
      authUser: { id: "test-user" },
      organizationMemberships: [
        { profile_id: "test-user", status: "approved" },
      ],
    },
    authError: "Your workspace could not be loaded.",
    refreshWorkspace: () => Promise.resolve(),
  }),
}));

import { AuthGuard } from "../src/components/auth-guard";

describe("authenticated workspace failure", () => {
  it("shows a recovery action rather than an indefinite blocking message", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGuard, null, createElement("div", null, "Private")),
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("Your workspace could not be loaded.");
    expect(html).toContain("Try again");
    expect(html).not.toContain("Private");
  });
});
