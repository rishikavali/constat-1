import { PRIVATE_DIARY_BUCKET } from "./supabase/media";

type DiaryStorage = {
  from: (bucket: string) => {
    list: (prefix: string, options: { limit: number }) => Promise<{
      data: { name: string; id: string | null }[] | null;
      error: { message: string } | null;
    }>;
    remove: (paths: string[]) => Promise<{
      data: { name: string }[] | null;
      error: { message: string } | null;
    }>;
  };
};

// Called only after subscription cancellation, before the existing site purge.
// Listing from the first page repeatedly is deliberate: each removal shrinks it.
export async function removeSiteDiaryPhotos(
  storage: DiaryStorage,
  organizationId: string,
  projectId: string,
) {
  const bucket = storage.from(PRIVATE_DIARY_BUCKET);
  const root = `${organizationId}/${projectId}/diary`;
  for (let pass = 0; pass < 1000; pass++) {
    const folders = await bucket.list(root, { limit: 100 });
    if (folders.error) throw new Error("Could not list Work Diary photos for site deletion.");
    if (!folders.data?.length) return;
    for (const folder of folders.data) {
      if (folder.id !== null || !/^[0-9a-f-]{36}$/i.test(folder.name))
        throw new Error("Unexpected Work Diary photo path; site deletion was stopped.");
      const prefix = `${root}/${folder.name}`;
      for (let page = 0; page < 1000; page++) {
        const files = await bucket.list(prefix, { limit: 100 });
        if (files.error) throw new Error("Could not list a Work Diary photo folder.");
        if (!files.data?.length) break;
        const paths = files.data.map(file => {
          if (file.id === null || !/^photo-[0-9a-f-]{36}\.jpg$/i.test(file.name))
            throw new Error("Unexpected Work Diary photo path; site deletion was stopped.");
          return `${prefix}/${file.name}`;
        });
        const removed = await bucket.remove(paths);
        if (removed.error || removed.data?.length !== paths.length)
          throw new Error("Work Diary photo cleanup is incomplete. Retry site deletion.");
        if (page === 999) throw new Error("Work Diary photo cleanup needs another retry.");
      }
    }
  }
  throw new Error("Work Diary photo cleanup needs another retry.");
}
