import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { preparePhoto } from "@/lib/images";
import { validateBillPdf } from "@/lib/expense-bill";
import { uploadDiaryMedia, uploadRecordMedia } from "@/lib/supabase/media";

const organizationId = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
const recordId = "33333333-3333-4333-8333-333333333333";
const png = readFileSync(new URL("./fixtures/attachment-valid.png", import.meta.url));
const jpeg = readFileSync(new URL("./fixtures/attachment-valid.jpg", import.meta.url));
const webp = readFileSync(new URL("./fixtures/attachment-valid.webp", import.meta.url));
function validPdf() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 10 10] >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = body.length;
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 4\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "ascii");
}
const pdf = validPdf();
const embedded = (mime: string, bytes: Uint8Array) => `data:${mime};base64,${Buffer.from(bytes).toString("base64")}`;

function browserCanvas() {
  vi.stubGlobal("Image", class {
    width = 1; height = 1;
    onload: (() => void) | null = null;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  });
  vi.stubGlobal("document", { createElement: () => ({
    getContext: () => ({ fillStyle: "", fillRect() {}, drawImage() {} }),
    toDataURL: () => embedded("image/jpeg", jpeg),
  }) });
}

function storageClient() {
  const upload = vi.fn(async (...args: [string, Blob]) => {
    void args;
    return { data: { path: "saved" }, error: null };
  });
  const client = ({ storage: { from: () => ({ upload, remove: async () => ({ data: [], error: null }) }) } }) as unknown as Parameters<typeof uploadRecordMedia>[0];
  return { client, upload };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Website attachment validation", () => {
  it("accepts a supported photo and rejects empty, unsupported and over-25 MB image inputs", async () => {
    browserCanvas();
    const prepared = await preparePhoto(new File([png], "site.png", { type: "image/png" }));
    expect(prepared).toBe(embedded("image/jpeg", jpeg));
    await expect(preparePhoto(new File([], "empty.png", { type: "image/png" }))).rejects.toThrow(/empty|opened/i);
    await expect(preparePhoto(new File(["<svg/>",], "vector.svg", { type: "image/svg+xml" }))).rejects.toThrow(/JPG|PNG|WebP/);
    await expect(preparePhoto(new File([new Uint8Array(25 * 1024 * 1024 + 1)], "large.png", { type: "image/png" })))
      .rejects.toThrow(/smaller than 25 MB/);
  });

  it("accepts a supported PDF and rejects empty, wrong-header and over-1 MB PDFs", async () => {
    await expect(validateBillPdf(new File([pdf], "bill.pdf", { type: "application/pdf" }))).resolves.toBeUndefined();
    await expect(validateBillPdf(new File([], "empty.pdf", { type: "application/pdf" }))).rejects.toThrow(/valid PDF/);
    await expect(validateBillPdf(new File(["<html>"], "fake.pdf", { type: "application/pdf" }))).rejects.toThrow(/valid PDF/);
    await expect(validateBillPdf(new File([new Uint8Array(1024 * 1024 + 1)], "large.pdf", { type: "application/pdf" })))
      .rejects.toThrow(/no larger than 1 MB/);
  });

  it("uploads supported PNG and WebP record and diary photos as actual JPEG bytes", async () => {
    browserCanvas();
    const { client, upload } = storageClient();
    for (const [mime, bytes] of [["image/png", png], ["image/webp", webp]] as const) {
      await uploadRecordMedia(client, "issues", { id: recordId, projectId, photo: embedded(mime, bytes) }, organizationId);
      await uploadDiaryMedia(client, [{ id: recordId, path: embedded(mime, bytes), caption: "Work" }], organizationId, projectId, recordId);
    }
    for (const [, blob] of upload.mock.calls) {
      expect(blob.type).toBe("image/jpeg");
      expect(Buffer.from(await blob.arrayBuffer())).toEqual(jpeg);
    }
  });

  it("keeps valid JPEG bytes unchanged and rejects a PNG labelled JPEG", async () => {
    const { client, upload } = storageClient();
    await uploadRecordMedia(client, "issues", { id: recordId, projectId, photo: embedded("image/jpeg", jpeg) }, organizationId);
    expect(Buffer.from(await upload.mock.calls[0][1].arrayBuffer())).toEqual(jpeg);
    const mismatched = embedded("image/jpeg", png);
    await expect(uploadRecordMedia(client, "issues", { id: recordId, projectId, photo: mismatched }, organizationId))
      .rejects.toThrow(/format does not match/);
    await expect(uploadDiaryMedia(client, [{ id: recordId, path: mismatched, caption: "" }], organizationId, projectId, recordId))
      .rejects.toThrow(/format does not match/);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("uploads a supported PDF bill with its bytes and declared type", async () => {
    const { client, upload } = storageClient();
    const result = await uploadRecordMedia(client, "accounts", { id: recordId, projectId, photo: embedded("application/pdf", pdf) }, organizationId);
    expect(result.record.photo).toMatch(/\/accounts\/.*\.pdf$/);
    const blob = upload.mock.calls[0][1] as Blob;
    expect(blob.type).toBe("application/pdf");
    expect(Buffer.from(await blob.arrayBuffer())).toEqual(pdf);
  });

  it("rejects empty, unsupported and over-1 MB embedded uploads before Storage", async () => {
    const { client, upload } = storageClient();
    for (const photo of [
      "data:image/jpeg;base64,",
      embedded("image/svg+xml", Buffer.from("<svg/>")),
      embedded("image/jpeg", new Uint8Array(1024 * 1024 + 1)),
    ]) {
      await expect(uploadRecordMedia(client, "issues", { id: recordId, projectId, photo }, organizationId)).rejects.toThrow();
      await expect(uploadDiaryMedia(client, [{ id: recordId, path: photo, caption: "" }], organizationId, projectId, recordId)).rejects.toThrow();
    }
    expect(upload).not.toHaveBeenCalled();
  });

  it("rejects oversized encoded data before decoding", async () => {
    const { client, upload } = storageClient();
    const decode = vi.spyOn(globalThis, "atob");
    const oversized = `data:image/jpeg;base64,${"A".repeat(4 * Math.ceil(1024 * 1024 / 3) + 4)}`;
    await expect(uploadRecordMedia(client, "issues", { id: recordId, projectId, photo: oversized }, organizationId))
      .rejects.toThrow(/too large/);
    expect(decode).not.toHaveBeenCalled();
    await expect(uploadRecordMedia(client, "issues", {
      id: recordId, projectId, photo: embedded("image/jpeg", new Uint8Array(1024 * 1024 + 1)),
    }, organizationId)).rejects.toThrow(/too large/);
    expect(decode).toHaveBeenCalledOnce();
    expect(upload).not.toHaveBeenCalled();
  });
});
