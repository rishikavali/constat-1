import { describe, expect, it } from "vitest";
import { removeSiteDiaryPhotos } from "@/lib/site-diary-media";

describe("site deletion of private Work Diary photos", () => {
  it("removes only the selected site's diary objects before the site purge", async () => {
    const organization = "11111111-1111-4111-8111-111111111111";
    const site = "22222222-2222-4222-8222-222222222222";
    const record = "33333333-3333-4333-8333-333333333333";
    const file = "photo-44444444-4444-4444-8444-444444444444.jpg";
    const target = `${organization}/${site}/diary/${record}/${file}`;
    const other = `${organization}/55555555-5555-4555-8555-555555555555/diary/${record}/${file}`;
    const objects = new Set([target, other]);
    const storage = { from: (bucket: string) => {
      expect(bucket).toBe("constat-work-diary-photos");
      return {
        list: async (prefix: string) => {
          const children = [...new Set([...objects].filter(path => path.startsWith(`${prefix}/`))
            .map(path => path.slice(prefix.length + 1).split("/")[0]))];
          return { data: children.map(name => ({ name, id: prefix.endsWith("/diary") ? null : name })), error: null };
        },
        remove: async (paths: string[]) => {
          paths.forEach(path => objects.delete(path));
          return { data: paths.map(name => ({ name })), error: null };
        },
      };
    } } as unknown as Parameters<typeof removeSiteDiaryPhotos>[0];
    await removeSiteDiaryPhotos(storage, organization, site);
    expect(objects).toEqual(new Set([other]));
  });
});
