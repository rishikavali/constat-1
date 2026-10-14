import type { RecordFor } from "@/lib/models";
import { createClient } from "./client";
import type { CloudCollection } from "./operations";

export const PRIVATE_MEDIA_BUCKET = "constat-private-media";
const CLEANUP_KEY = "constat.pending-media-cleanup.v1";
const mediaCollections = ["diesel", "accounts", "issues"] as const;
type MediaCollection = (typeof mediaCollections)[number];
const mediaPathPattern =
  /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/(diesel|accounts|issues)\/[0-9a-f-]{36}\/[A-Za-z0-9_-]+\.jpg$/i;

type Client = ReturnType<typeof createClient>;
export type MediaRecord =
  RecordFor<"diesel"> | RecordFor<"accounts"> | RecordFor<"issues">;

export function isMediaCollection(
  collection: CloudCollection,
): collection is MediaCollection {
  return (mediaCollections as readonly string[]).includes(collection);
}

export function isEmbeddedPhoto(value: string) {
  return value.startsWith("data:image/");
}

export function isPrivateMediaPath(value: string) {
  return mediaPathPattern.test(value);
}

export function mediaPathBelongsToRecord(
  path: string,
  organizationId: string,
  projectId: string,
  collection: MediaCollection,
  recordId: string,
) {
  return (
    isPrivateMediaPath(path) &&
    path.startsWith(`${organizationId}/${projectId}/${collection}/${recordId}/`)
  );
}

export function mediaPaths(record: MediaRecord) {
  if ("billPhoto" in record)
    return [record.photo, record.billPhoto].filter(
      (value) => value && !isEmbeddedPhoto(value),
    );
  return record.photo && !isEmbeddedPhoto(record.photo) ? [record.photo] : [];
}

export function versionedMediaRecord(
  entry: RecordFor<"defaultTrackingEntries">,
): MediaRecord | null {
  if (entry.metricId !== "diesel") return null;
  const value = (id: string) =>
    entry.definition.parameters.some(
      (p) => p.id === id && p.dataType === "text",
    )
      ? (entry.values[id] ?? "")
      : "";
  return {
    id: entry.id,
    projectId: entry.projectId,
    photo: value("photo"),
    billPhoto: value("billPhoto"),
  } as MediaRecord;
}

function dataUrlToBlob(value: string) {
  const separator = value.indexOf(",");
  if (separator < 0) throw new Error("The selected photo is invalid.");
  const bytes = atob(value.slice(separator + 1));
  const buffer = new Uint8Array(bytes.length);
  for (let index = 0; index < bytes.length; index++)
    buffer[index] = bytes.charCodeAt(index);
  return new Blob([buffer], { type: "image/jpeg" });
}

function readCleanupQueue(organizationId?: string, projectId?: string) {
  try {
    const parsed = JSON.parse(localStorage.getItem(CLEANUP_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter(
          (value): value is string =>
            typeof value === "string" &&
            isPrivateMediaPath(value) &&
            (!organizationId ||
              !projectId ||
              value.startsWith(`${organizationId}/${projectId}/`)),
        )
      : [];
  } catch {
    return [];
  }
}

function writeCleanupQueue(paths: string[]) {
  try {
    const unique = [...new Set(paths)];
    if (unique.length)
      localStorage.setItem(CLEANUP_KEY, JSON.stringify(unique));
    else localStorage.removeItem(CLEANUP_KEY);
  } catch {
    // Cleanup remains best-effort if browser storage is unavailable.
  }
}

export function queueMediaCleanup(paths: string[]) {
  if (typeof window === "undefined" || !paths.length) return;
  writeCleanupQueue([
    ...readCleanupQueue(),
    ...paths.filter(isPrivateMediaPath),
  ]);
}

function clearConfirmedMediaCleanup(paths: string[]) {
  if (typeof window === "undefined" || !paths.length) return;
  const removed = new Set(paths);
  writeCleanupQueue(readCleanupQueue().filter((path) => !removed.has(path)));
}

export async function removePrivateMedia(supabase: Client, paths: string[]) {
  const unique = [...new Set(paths.filter(isPrivateMediaPath))];
  if (!unique.length) return true;
  const result = await supabase.storage
    .from(PRIVATE_MEDIA_BUCKET)
    .remove(unique);
  // Storage may report no API error while RLS silently removes zero rows.
  const removed = new Set(result.data?.map((file) => file.name) ?? []);
  const pending = unique.filter((path) => !removed.has(path));
  clearConfirmedMediaCleanup(unique.filter((path) => removed.has(path)));
  queueMediaCleanup(pending);
  return pending.length === 0;
}

export async function retryPendingMediaCleanup(
  supabase: Client,
  organizationId: string,
  projectId: string,
) {
  if (typeof window === "undefined") return;
  const allQueued = readCleanupQueue();
  const queued = readCleanupQueue(organizationId, projectId);
  if (!queued.length) return;
  const result = await supabase.storage
    .from(PRIVATE_MEDIA_BUCKET)
    .remove(queued);
  if (!result.error) {
    const removed = new Set(result.data?.map((file) => file.name) ?? []);
    writeCleanupQueue(allQueued.filter((path) => !removed.has(path)));
  }
}

export async function uploadRecordMedia(
  supabase: Client,
  collection: MediaCollection,
  record: MediaRecord,
  organizationId: string,
) {
  const next = { ...record } as MediaRecord;
  const uploaded: string[] = [];
  const fields = collection === "diesel" ? ["photo", "billPhoto"] : ["photo"];
  try {
    for (const field of fields) {
      const value = String(
        (next as unknown as Record<string, unknown>)[field] ?? "",
      );
      if (!value || !isEmbeddedPhoto(value)) continue;
      const path = `${organizationId}/${record.projectId}/${collection}/${record.id}/${field}-${crypto.randomUUID()}.jpg`;
      if (
        !mediaPathBelongsToRecord(
          path,
          organizationId,
          record.projectId,
          collection,
          record.id,
        )
      )
        throw new Error("The photo path could not be scoped to this record.");
      const result = await supabase.storage
        .from(PRIVATE_MEDIA_BUCKET)
        .upload(path, dataUrlToBlob(value), {
          contentType: "image/jpeg",
          cacheControl: "0",
          upsert: false,
        });
      if (result.error) throw result.error;
      uploaded.push(path);
      (next as unknown as Record<string, unknown>)[field] = path;
    }
    return { record: next, uploaded };
  } catch (error) {
    await removePrivateMedia(supabase, uploaded);
    throw error;
  }
}

export async function downloadPrivateMedia(supabase: Client, path: string) {
  if (!isPrivateMediaPath(path))
    throw new Error("The private photo path is invalid.");
  const result = await supabase.storage
    .from(PRIVATE_MEDIA_BUCKET)
    .download(path, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
  if (result.error) throw result.error;
  if (!result.data) throw new Error("The private photo is unavailable.");
  return result.data;
}
