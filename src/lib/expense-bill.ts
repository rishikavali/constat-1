import { z } from "zod";
import { preparePhoto } from "./images";
import { optionalPhoto } from "./schema-fields";

const maximumPdfBytes = 1024 * 1024;
export const pdfMime = "application/pdf";
const pdfDataPrefix = "data:application/pdf;base64,";
const billPdfPath = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/accounts\/[0-9a-f-]{36}\/[A-Za-z0-9_-]+\.pdf$/i;

export const expenseBillSchema = z.union([
  optionalPhoto,
  z.string().regex(billPdfPath, "Upload a valid bill PDF."),
  z.string().max(pdfDataPrefix.length + 4 * Math.ceil(maximumPdfBytes / 3))
    .regex(/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/, "Upload a valid bill PDF."),
]);

export function isPrivateBillPdf(path: string) {
  return billPdfPath.test(path);
}

export function isEmbeddedBillPdf(value: string) {
  return value.startsWith(pdfDataPrefix);
}

export async function validateBillPdf(file: Blob) {
  if (file.size > maximumPdfBytes) throw new Error("Choose a PDF no larger than 1 MB.");
  if (await file.slice(0, 5).text() !== "%PDF-") throw new Error("Choose a valid PDF.");
}

export async function prepareExpenseBill(file: File) {
  if (file.type !== pdfMime && !/\.pdf$/i.test(file.name)) return preparePhoto(file);
  await validateBillPdf(file);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The PDF could not be opened. Choose the file again."));
    reader.readAsDataURL(new Blob([file], { type: pdfMime }));
  });
}
