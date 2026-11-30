import { createHash } from "node:crypto";
import { z } from "zod";
import { isEmbeddedBillPdf, isPrivateBillPdf, validateBillPdf } from "@/lib/expense-bill";
import { isEmbeddedPhoto, mediaPathBelongsToRecord, PRIVATE_DIARY_BUCKET, PRIVATE_MEDIA_BUCKET } from "@/lib/supabase/media";
import type { Attachment, AttachmentDraft } from "../shared/contracts";
import { ApiError } from "./errors";
import type { Stored } from "./recording-data";
import type { Client, SiteContext } from "./workspace";

const maxFileBytes = 1024 * 1024;
const supportedMime = z.enum(["image/jpeg", "application/pdf"]);
export const maxEntryBody = 8 * (4 * Math.ceil(maxFileBytes / 3) + 500) + 512 * 1024;
export const attachmentInput = z.object({
  id: z.uuid(),
  caption: z.string().trim().max(160),
  mime: supportedMime,
  base64: z.string().max(4 * Math.ceil(maxFileBytes / 3)).optional(),
}).strict();

export type PrivateAttachment = Attachment & { path: string };
type Scope = "accounts" | "diary" | "diesel" | "issues";
type Upload = { path: string; body: Buffer<ArrayBuffer>; mime: Attachment["mime"] };

export function savedAttachments(record?: Stored): PrivateAttachment[] {
  if (!record) return [];
  if (record.kind === "account" && record.row.photo) {
    const path = record.row.photo;
    return [{ id: record.row.id, path, caption: "Expense bill",
      mime: isPrivateBillPdf(path) || isEmbeddedBillPdf(path) ? "application/pdf" : "image/jpeg" }];
  }
  if (record.kind === "issue" && record.row.photo) {
    return [{ id: record.row.id, path: record.row.photo, caption: "Issue attachment", mime: "image/jpeg" }];
  }
  if (record.kind === "versioned" && record.row.metricId === "daily-work-notes") {
    return (record.row.diaryPhotos ?? []).map(photo => ({ ...photo, mime: "image/jpeg" }));
  }
  return [];
}

export function attachmentMetadata(attachments: PrivateAttachment[]): Attachment[] {
  return attachments.map(({ path: _path, ...metadata }) => metadata);
}

export async function prepareAttachments(context: SiteContext, recordId: string, mode: Scope | undefined,
  prior: PrivateAttachment[], submitted: AttachmentDraft[] | undefined, actorId: string) {
  const uploads: Upload[] = [];
  if (!submitted) return { attachments: prior, uploads };
  if (!mode || submitted.length > (mode === "diary" ? 8 : 1) || new Set(submitted.map(item => item.id)).size !== submitted.length)
    throw new ApiError(400, "Review the selected attachments.", "attachments");
  const attachments: PrivateAttachment[] = [];
  for (const { id, caption, mime, base64, slot } of submitted) {
    const old = prior.find(item => item.id === id && item.mime === mime);
    if (base64 === undefined && old) {
      attachments.push({ ...old, caption: mode === "accounts" ? old.caption : caption });
      continue;
    }
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || (mode !== "accounts" && mime !== "image/jpeg"))
      throw new ApiError(400, "Choose a valid photo or bill.", "attachments");
    const body = Buffer.from(base64, "base64");
    if (!body.length || body.length > maxFileBytes) throw new ApiError(400, "Choose a file no larger than 1 MB.", "attachments");
    if (mime === "application/pdf") {
      try { await validateBillPdf(new Blob([body])); }
      catch (error) { throw new ApiError(400, error instanceof Error ? error.message : "Choose a valid PDF.", "attachments"); }
    } else if (body.length < 4 || body[0] !== 0xff || body[1] !== 0xd8 || body[2] !== 0xff ||
      body[body.length - 2] !== 0xff || body[body.length - 1] !== 0xd9) {
      throw new ApiError(400, "Choose a valid JPEG photo.", "attachments");
    }
    // A retry can reuse the exact object. Different bytes or editors get
    // different paths and cannot replace an object owned by another editor.
    const digest = createHash("sha256").update(actorId).update(id).update(body).digest("hex").slice(0, 32);
    const fileId = [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16), digest.slice(16, 20), digest.slice(20)].join("-");
    const name = mode === "accounts" ? `photo-${fileId}.${mime === "application/pdf" ? "pdf" : "jpg"}` : `photo-${fileId}.jpg`;
    const path = `${context.companyId}/${context.site.id}/${mode}/${recordId}/${name}`;
    if (!mediaPathBelongsToRecord(path, context.companyId, context.site.id, mode, recordId))
      throw new ApiError(400, "The attachment could not be assigned to this record.", "attachments");
    attachments.push({ id, caption: mode === "accounts" ? "Expense bill" : caption, mime, path, slot });
    uploads.push({ path, mime, body });
  }
  if (mode === "accounts" && prior.length && !attachments.length)
    throw new ApiError(400, "Replace the saved bill with a photo or PDF.", "attachments");
  return { attachments, uploads };
}

function bucket(client: Client, mode: Scope) {
  return client.storage.from(mode === "diary" ? PRIVATE_DIARY_BUCKET : PRIVATE_MEDIA_BUCKET);
}

export async function uploadAttachments(client: Client, mode: Scope, uploads: Upload[], uploaded: string[]) {
  const storage = bucket(client, mode);
  for (const item of uploads) {
    const result = await storage.upload(item.path, new Uint8Array(item.body), {
      contentType: item.mime, cacheControl: "0", upsert: false,
    });
    if (!result.error) { uploaded.push(item.path); continue; }
    const existing = await storage.download(item.path);
    if (existing.error || !item.body.equals(Buffer.from(await existing.data.arrayBuffer())))
      throw new ApiError(503, "Could not upload the attachment. Retry the same draft.", "attachments");
  }
}

export async function deleteUnreferencedAttachments(client: Client, mode: Scope, paths: string[]) {
  // Storage policies authorize cleanup and protect objects still linked to a record.
  if (paths.length) await bucket(client, mode).remove(paths).catch(() => {});
}

export async function readAttachment(client: Client, context: SiteContext, record: Stored, id: string | null) {
  const attachment = savedAttachments(record).find(item => item.id === id);
  if (!attachment) throw new ApiError(404, "This attachment is unavailable.");
  const mode = record.kind === "account" ? "accounts" : record.kind === "issue" ? "issues" : "diary";
  return readPrivateAttachment(client, context, mode, record.row.id, attachment);
}

export async function readPrivateAttachment(client: Client, context: SiteContext, mode: Scope, recordId: string, attachment: PrivateAttachment) {
  const { path, mime } = attachment;
  if (isEmbeddedPhoto(path) || isEmbeddedBillPdf(path)) {
    const actualMime = path.slice(5, path.indexOf(";"));
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(actualMime)) throw new ApiError(404, "This attachment is unavailable.");
    return { mime: actualMime, base64: path.slice(path.indexOf(",") + 1) };
  }
  if (!mediaPathBelongsToRecord(path, context.companyId, context.site.id, mode, recordId))
    throw new ApiError(404, "This attachment is unavailable.");
  const { data, error } = await bucket(client, mode).download(path, { cacheNonce: crypto.randomUUID() }, { cache: "no-store" });
  if (error || !data.size) throw new ApiError(404, "This attachment could not be opened. Try again.");
  if (mime === "application/pdf") await validateBillPdf(data);
  return { mime, base64: Buffer.from(await data.arrayBuffer()).toString("base64") };
}
