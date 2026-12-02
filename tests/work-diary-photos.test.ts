import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { uploadDiaryMedia } from "@/lib/supabase/media";

const organizationId = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
const recordId = "33333333-3333-4333-8333-333333333333";
const validPhoto = `data:image/jpeg;base64,${readFileSync(new URL("./fixtures/attachment-valid.jpg", import.meta.url)).toString("base64")}`;
const photo = (id: string) => ({ id, path: validPhoto, caption: id });

describe("Work Diary private photo uploads", () => {
  it("keeps photo identities and captions while scoping each path to the diary entry", async () => {
    const uploaded: string[] = [];
    const client = { storage: { from: () => ({
      upload: async (path: string) => { uploaded.push(path); return { error: null }; },
      remove: async () => ({ data: [], error: null }),
    }) } } as unknown as Parameters<typeof uploadDiaryMedia>[0];
    const result = await uploadDiaryMedia(client, [photo(organizationId), photo(projectId)], organizationId, projectId, recordId);
    expect(result.photos.map(item => item.id)).toEqual([organizationId, projectId]);
    expect(result.photos.map(item => item.caption)).toEqual([organizationId, projectId]);
    expect(uploaded).toHaveLength(2);
    expect(uploaded.every(path => path.startsWith(`${organizationId}/${projectId}/diary/${recordId}/photo-`))).toBe(true);
  });

  it("identifies a failed photo and cleans uploaded files without changing the draft", async () => {
    let attempts = 0;
    const removed: string[][] = [];
    const client = { storage: { from: () => ({
      upload: async () => ({ error: ++attempts === 2 ? { message: "network interrupted" } : null }),
      remove: async (paths: string[]) => { removed.push(paths); return { data: paths.map(path => ({ name: path })), error: null }; },
    }) } } as unknown as Parameters<typeof uploadDiaryMedia>[0];
    const draft = [photo(organizationId), photo(projectId)];
    await expect(uploadDiaryMedia(client, draft, organizationId, projectId, recordId))
      .rejects.toThrow("Photo 2 could not upload");
    expect(draft.every(item => item.path.startsWith("data:image/"))).toBe(true);
    expect(removed[0]).toHaveLength(1);
  });
});
