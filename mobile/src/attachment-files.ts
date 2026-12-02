import { requireOptionalNativeModule } from "expo";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";

export const pdfPreview = requireOptionalNativeModule<{
  validate: (source: string) => Promise<void>;
  renderPage: (source: string, destination: string, index: number) => Promise<number>;
}>("ConstatPdf");

export function removeLocalCopy(file?: File) {
  try {
    if (file?.uri.startsWith(Paths.cache.uri) && file.exists) file.delete();
  } catch { /* A system cache purge can race deletion. */ }
}

let cacheInitialized = false;
type PreviewExtension = "pdf" | "png" | "jpg" | "webp";
export function previewFile(extension: PreviewExtension) {
  const directory = new Directory(Paths.cache, "constat-attachment-previews");
  // Reap abandoned preview copies on first use after an abrupt termination.
  if (!cacheInitialized) {
    if (directory.exists) directory.delete();
    cacheInitialized = true;
  }
  directory.create({ idempotent: true, intermediates: true });
  return new File(directory, randomUUID() + "." + extension);
}

export async function writePreviewFile(extension: PreviewExtension, base64: string) {
  const file = previewFile(extension);
  try {
    file.create();
    await file.write(base64, { encoding: "base64" });
    return file;
  } catch (error) {
    removeLocalCopy(file);
    throw error;
  }
}
