import type { RecordFor } from "@/lib/models";
import { isEmbeddedBillPdf, isPrivateBillPdf, pdfMime, validateBillPdf } from "@/lib/expense-bill";
import { preparePhoto } from "@/lib/images";
import { meterPhotoSlots } from "../../../shared/machinery-meter-photos";
import { createClient } from "./client";
import type { CloudCollection } from "./operations";

export const PRIVATE_MEDIA_BUCKET = "constat-private-media";
export const PRIVATE_DIARY_BUCKET = "constat-work-diary-photos";
const CLEANUP_KEY = "constat.pending-media-cleanup.v1";
const mediaCollections = ["diesel", "accounts", "issues"] as const;
const embeddedPhotoPrefix = /^data:(image\/(?:jpeg|png|webp));base64,/;
const maxEmbeddedBytes = 1024 * 1024;
type MediaCollection = (typeof mediaCollections)[number];
const mediaPathPattern =
  /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/(diesel|accounts|issues|diary|machinery-usage)\/[0-9a-f-]{36}\/[A-Za-z0-9_-]+\.jpg$/i;

type Client = ReturnType<typeof createClient>;
export type MediaRecord =
  RecordFor<"diesel"> | RecordFor<"accounts"> | RecordFor<"issues">;

export function isMediaCollection(
  collection: CloudCollection,
): collection is MediaCollection {
  return (mediaCollections as readonly string[]).includes(collection);
}

export function isEmbeddedPhoto(value: string) {
  return embeddedPhotoPrefix.test(value);
}

export function isPrivateMediaPath(value: string) {
  return mediaPathPattern.test(value) || isPrivateBillPdf(value);
}

export function mediaPathBelongsToRecord(
  path: string,
  organizationId: string,
  projectId: string,
  collection: MediaCollection | "diary" | "machinery-usage",
  recordId: string,
) {
  return (
    isPrivateMediaPath(path) &&
    path.startsWith(`${organizationId}/${projectId}/${collection}/${recordId}/`)
  );
}

export function mediaPaths(record: MediaRecord) {
  return ("billPhoto" in record ? [record.photo, record.billPhoto] : [record.photo]).filter(isPrivateMediaPath);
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

function dataUrlToBlob(value: string, type: string) {
  const separator = value.indexOf(",");
  if (separator < 0) throw new Error("The selected photo is invalid.");
  if (value.length - separator - 1 > 4 * Math.ceil(maxEmbeddedBytes / 3))
    throw new Error("The selected attachment is too large.");
  const bytes = atob(value.slice(separator + 1));
  if (!bytes.length) throw new Error("The selected attachment is empty.");
  if (bytes.length > maxEmbeddedBytes) throw new Error("The selected attachment is too large.");
  const buffer = new Uint8Array(bytes.length);
  for (let index = 0; index < bytes.length; index++)
    buffer[index] = bytes.charCodeAt(index);
  return new Blob([buffer], { type });
}

async function jpegPhotoBlob(value: string) {
  const type = embeddedPhotoPrefix.exec(value)?.[1];
  if (!type) throw new Error("Choose a supported photo.");
  const photo = dataUrlToBlob(value, type);
  const header = new Uint8Array(await photo.slice(0, 12).arrayBuffer());
  const jpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => header[index] === byte);
  const webp = [82, 73, 70, 70].every((byte, index) => header[index] === byte)
    && [87, 69, 66, 80].every((byte, index) => header[index + 8] === byte);
  const matchesType = (type === "image/jpeg" && jpeg)
    || (type === "image/png" && png)
    || (type === "image/webp" && webp);
  if (!matchesType)
    throw new Error("The selected photo format does not match its type.");
  if (type === "image/jpeg") return photo;
  return dataUrlToBlob(await preparePhoto(new File([photo], "photo", { type })), "image/jpeg");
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
  let success = true;
  for (const bucket of [PRIVATE_MEDIA_BUCKET, PRIVATE_DIARY_BUCKET]) {
    const batch = unique.filter(path => bucketForPath(path) === bucket);
    if (!batch.length) continue;
    const result = await supabase.storage.from(bucket).remove(batch);
    // Storage can report no API error while RLS removes zero rows.
    const removed = new Set(result.data?.map(file => file.name) ?? []);
    const pending = batch.filter(path => !removed.has(path));
    clearConfirmedMediaCleanup(batch.filter(path => removed.has(path)));
    queueMediaCleanup(pending);
    if (pending.length) success = false;
  }
  return success;
}

function bucketForPath(path: string) {
  return path.split("/")[2] === "diary" ? PRIVATE_DIARY_BUCKET : PRIVATE_MEDIA_BUCKET;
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
  const removed = new Set<string>();
  for (const bucket of [PRIVATE_MEDIA_BUCKET, PRIVATE_DIARY_BUCKET]) {
    const batch = queued.filter(path => bucketForPath(path) === bucket);
    if (!batch.length) continue;
    const result = await supabase.storage.from(bucket).remove(batch);
    if (!result.error) result.data?.forEach(file => removed.add(file.name));
  }
  writeCleanupQueue(allQueued.filter(path => !removed.has(path)));
}

async function meterPhotoObjectId(ownerId: string, file: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await new Blob([ownerId, file]).arrayBuffer());
  const hex = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join("-");
}

export async function uploadRecordMedia<T extends Pick<MediaRecord, "id" | "projectId"> & {
  photo?: string; billPhoto?: string; openingPhoto?: string; closingPhoto?: string;
}>(
  supabase: Client,
  collection: MediaCollection | "machinery-usage",
  record: T,
  organizationId: string,
) {
  const next = { ...record };
  const uploaded: string[] = [];
  const fields = collection === "machinery-usage" ? meterPhotoSlots : collection === "diesel" ? ["photo", "billPhoto"] : ["photo"];
  try {
    for (const field of fields) {
      const value = String(
        (next as unknown as Record<string, unknown>)[field] ?? "",
      );
      const pdf = collection === "accounts" && isEmbeddedBillPdf(value);
      if (!pdf && !isEmbeddedPhoto(value)) {
        if (value.startsWith("data:")) throw new Error("Choose a supported attachment.");
        continue;
      }
      const extension = pdf ? "pdf" : "jpg";
      const contentType = pdf ? pdfMime : "image/jpeg";
      const file = pdf ? dataUrlToBlob(value, contentType) : await jpegPhotoBlob(value);
      if (pdf) await validateBillPdf(file);
      const ownerId = collection === "machinery-usage" ? (await supabase.auth.getSession()).data.session?.user.id : undefined;
      if (collection === "machinery-usage" && !ownerId) throw new Error("Sign in again to upload a meter photo.");
      const objectId = ownerId ? await meterPhotoObjectId(ownerId, file) : crypto.randomUUID();
      const path = `${organizationId}/${record.projectId}/${collection}/${record.id}/${field}-${objectId}.${extension}`;
      if (
        !mediaPathBelongsToRecord(
          path,
          organizationId,
          record.projectId,
          collection,
          record.id,
        )
      )
        throw new Error("The attachment path could not be scoped to this record.");
      const result = await supabase.storage
        .from(PRIVATE_MEDIA_BUCKET)
        .upload(path, file, {
          contentType,
          cacheControl: "0",
          upsert: false,
        });
      if (result.error) {
        if (!ownerId) throw result.error;
        const existing = await supabase.storage.from(PRIVATE_MEDIA_BUCKET).download(path);
        if (existing.error || await meterPhotoObjectId(ownerId, existing.data) !== objectId) throw result.error;
      } else uploaded.push(path);
      (next as unknown as Record<string, unknown>)[field] = path;
    }
    return { record: next, uploaded };
  } catch (error) {
    await removePrivateMedia(supabase, uploaded);
    throw error;
  }
}

export async function uploadDiaryMedia(
  supabase: Client,
  photos: { id: string; path: string; caption: string }[],
  organizationId: string,
  projectId: string,
  recordId: string,
) {
  const uploaded: string[] = [];
  try {
    const next = [];
    for (let index = 0; index < photos.length; index++) {
      const photo = photos[index];
      if (!isEmbeddedPhoto(photo.path)) {
        if (photo.path.startsWith("data:")) throw new Error("Choose a supported photo.");
        next.push(photo);
        continue;
      }
      const path = `${organizationId}/${projectId}/diary/${recordId}/photo-${crypto.randomUUID()}.jpg`;
      if (!mediaPathBelongsToRecord(path, organizationId, projectId, "diary", recordId))
        throw new Error("The diary photo path is invalid.");
      const result = await supabase.storage.from(PRIVATE_DIARY_BUCKET)
        .upload(path, await jpegPhotoBlob(photo.path), { contentType: "image/jpeg", cacheControl: "0", upsert: false });
      if (result.error) throw new Error(`Photo ${index + 1} could not upload: ${result.error.message}. Retry saving this photo.`);
      uploaded.push(path);
      next.push({ ...photo, path });
    }
    return { photos: next, uploaded };
  } catch (error) {
    await removePrivateMedia(supabase, uploaded);
    throw error;
  }
}

export async function downloadPrivateMedia(supabase: Client, path: string) {
  if (!isPrivateMediaPath(path))
    throw new Error("The private attachment path is invalid.");
  const result = await supabase.storage
    .from(bucketForPath(path))
    .download(path, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
  if (result.error) throw result.error;
  if (!result.data?.size) throw new Error("The private attachment is unavailable.");
  const pdf = isPrivateBillPdf(path);
  if (pdf) await validateBillPdf(result.data);
  // Storage can send an octet-stream. A typed local URL opens the correct viewer.
  return result.data.slice(0, result.data.size, pdf ? pdfMime : "image/jpeg");
}
