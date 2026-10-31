import { describe, expect, it } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";

describe("expense categories for new sites", () => {
  it("leaves a new site empty while keeping existing categories and account history", () => {
    let stored: string | null = null;
    const repo = new Repository({
      read: () => stored,
      write: (value) => { stored = value; },
    });
    repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    const seed = createSeed("data:image/png;base64,test");
    repo.replace(seed);
    const oldCategories = structuredClone(repo.getSnapshot().accountCategories);
    const oldAccounts = structuredClone(repo.getSnapshot().accounts);
    repo.save("projects", { ...seed.projects[0], id: "fresh-expense-site", name: "Fresh expense site" });

    expect(repo.getSnapshot().accountCategories.filter((row) => row.projectId === "fresh-expense-site")).toEqual([]);
    expect(repo.getSnapshot().accountCategories).toEqual(oldCategories);
    expect(repo.getSnapshot().accounts).toEqual(oldAccounts);

    const reopened = new Repository({ read: () => stored, write: () => {} });
    reopened.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
    reopened.hydrate();
    expect(reopened.getSnapshot().accountCategories.filter((row) => row.projectId === "fresh-expense-site")).toEqual([]);
    expect(reopened.getSnapshot().accountCategories.filter((row) => row.projectId === seed.projects[0].id)).toEqual(oldCategories);
    expect(reopened.getSnapshot().accounts).toEqual(oldAccounts);
  });
});
