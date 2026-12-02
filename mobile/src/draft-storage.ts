import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync, randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import type { Attachment } from "../shared/contracts";
import { apiUrl, local, type MobileApi } from "./client";
import type { EntryDraft, LocalDraft } from "./draft-model";

const storageError = () => new Error("Couldn’t protect this draft on this device. Keep the form open and try again.");
const draftKey = /^[0-9a-f-]{36}$/;
const debounceMs = 250;
const maxWaitMs = 1000;
type Manifest = Exclude<LocalDraft, EntryDraft> | (Omit<EntryDraft, "attachments"> & {
  attachments?: (Attachment & { localCopy?: true })[];
});

export type DraftSummary = Pick<LocalDraft, "key" | "siteId" | "metric" | "label" | "date" | "kind"> & { updated: string; register?: string };

export class DraftStorage {
  private address: Promise<string>;
  private key?: Promise<AESEncryptionKey>;
  private queue: Promise<unknown> = Promise.resolve();
  private pending = new Map<string, { since: number; timer: ReturnType<typeof setTimeout>; flush: () => void }>();

  constructor(private api: MobileApi, private account: string) {
    this.address = digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([apiUrl, account]));
  }

  private async folder() {
    return new Directory(Paths.document, "constat-drafts-v1", await this.address);
  }

  private secret() {
    return this.key ??= (async () => {
      const name = "constat-field.draft-key." + await this.address;
      const saved = await local.get(name);
      if (saved) return AESEncryptionKey.import(saved, "base64");
      const key = await AESEncryptionKey.generate();
      await local.set(name, await key.encoded("base64"));
      return key;
    })().catch(error => { this.key = undefined; throw error; });
  }

  private serial<T>(work: () => Promise<T>) {
    const result = this.queue.then(work);
    this.queue = result.catch(() => {});
    return result;
  }

  private async authenticatedName(dir: Directory, name: string) {
    return new TextEncoder().encode(await this.address + ":" + dir.name + ":" + name);
  }

  private async write(dir: Directory, name: string, text: string, type: "utf8" | "base64") {
    const aad = await this.authenticatedName(dir, name);
    const plaintext = type === "base64" ? text : new TextEncoder().encode(text);
    const encrypted = await aesEncryptAsync(plaintext, await this.secret(), { additionalData: aad });
    // Publish only complete authenticated files. The previous snapshot remains valid
    // if the process dies while writing the replacement or its attachments.
    const temporary = new File(dir, "partial-" + randomUUID());
    try {
      temporary.create();
      await temporary.write(await encrypted.combined());
      temporary.rename(name);
    } finally {
      if (temporary.name.startsWith("partial-") && temporary.exists) temporary.delete();
    }
  }

  private async open(file: File, dir: Directory, type: "utf8" | "base64") {
    const aad = await this.authenticatedName(dir, file.name);
    const encrypted = AESSealedData.fromCombined(await file.bytes());
    const key = await this.secret();
    return type === "base64" ? aesDecryptAsync(encrypted, key, { output: "base64", additionalData: aad })
      : new TextDecoder().decode(await aesDecryptAsync(encrypted, key, { additionalData: aad }));
  }

  private snapshots(dir: Directory) {
    return dir.list().filter((file): file is File => file instanceof File && /^draft-\d{16}$/.test(file.name))
      .sort((a, b) => b.name.localeCompare(a.name));
  }

  private async manifest(dir: Directory) {
    const file = this.snapshots(dir)[0];
    if (!file) return;
    const data = JSON.parse(await this.open(file, dir, "utf8")) as Manifest;
    if (data.key !== dir.name) throw storageError();
    return { data, updated: file.name.slice(6) };
  }

  list() {
    return this.serial(async () => {
      const parent = await this.folder();
      if (!parent.exists) return { items: [], warning: false };
      const items: DraftSummary[] = [];
      let warning = false;
      for (const dir of parent.list()) {
        if (!(dir instanceof Directory) || !draftKey.test(dir.name)) continue;
        try {
          const found = await this.manifest(dir);
          if (!found) { dir.delete(); continue; }
          const { key, siteId, metric, label, date, kind } = found.data;
          items.push({ key, siteId, metric, label, date, kind, updated: found.updated,
            register: found.data.kind === "records" ? found.data.register : undefined });
        } catch {
          warning = true;
        }
      }
      return { items: items.sort((a, b) => b.updated.localeCompare(a.updated)), warning };
    });
  }

  count() {
    this.flush();
    return this.serial(async () => {
      const parent = await this.folder();
      if (!parent.exists) return 0;
      return parent.list().filter(dir => dir instanceof Directory && draftKey.test(dir.name) && this.snapshots(dir).length > 0).length;
    });
  }

  load(key: string): Promise<LocalDraft | undefined> {
    return this.serial(async () => {
      const dir = new Directory(await this.folder(), key);
      if (!dir.exists) return;
      const found = await this.manifest(dir);
      if (!found) return;
      const { data } = found;
      if (data.kind === "attendance") return data;
      const attachments = data.attachments && await Promise.all(data.attachments.map(async ({ localCopy, ...item }) => localCopy
        ? { ...item, base64: await this.open(new File(dir, "media-" + item.id), dir, "base64") } : item));
      return { ...data, attachments };
    });
  }

  private stop(key: string) {
    const job = this.pending.get(key);
    if (job) clearTimeout(job.timer);
    this.pending.delete(key);
  }

  stage(draft: LocalDraft, feedback: (message: string) => void) {
    const now = Date.now();
    const since = this.pending.get(draft.key)?.since ?? now;
    const delay = Math.max(0, Math.min(debounceMs, maxWaitMs - (now - since)));
    this.stop(draft.key);
    const flush = () => { void this.persist(draft).then(() => feedback(""), () => feedback(storageError().message)); };
    this.pending.set(draft.key, { since, timer: setTimeout(flush, delay), flush });
  }

  flush() {
    for (const job of [...this.pending.values()]) job.flush();
  }

  persist(draft: LocalDraft) {
    this.stop(draft.key);
    return this.serial(async () => {
      await this.api.rememberDraftAccount(this.account);
      const dir = new Directory(await this.folder(), draft.key);
      dir.create({ intermediates: true, idempotent: true });
      let manifest: Manifest = draft;
      const keep = new Set<string>();
      if (draft.kind !== "attendance" && draft.attachments) {
        const attachments: NonNullable<Extract<Manifest, { attachments?: unknown }>["attachments"]> = [];
        for (const { base64, ...item } of draft.attachments) {
          if (base64 !== undefined) {
            const name = "media-" + item.id;
            if (!new File(dir, name).exists) await this.write(dir, name, base64, "base64");
            keep.add(name);
            attachments.push({ ...item, localCopy: true });
          } else attachments.push(item);
        }
        manifest = { ...draft, attachments };
      }
      const previous = Number(this.snapshots(dir)[0]?.name.slice(6) ?? "0");
      const name = "draft-" + String(Math.max(Date.now(), previous + 1)).padStart(16, "0");
      await this.write(dir, name, JSON.stringify(manifest), "utf8");
      keep.add(name);
      for (const file of dir.list()) if (!keep.has(file.name)) {
        try { file.delete(); } catch { /* The next save or discard retries encrypted file cleanup. */ }
      }
    }).catch(() => { throw storageError(); });
  }

  remove(key: string) {
    this.stop(key);
    return this.serial(async () => {
      const dir = new Directory(await this.folder(), key);
      if (dir.exists) dir.delete();
    });
  }

  clear() {
    for (const key of this.pending.keys()) this.stop(key);
    return this.serial(async () => {
      const dir = await this.folder();
      if (dir.exists) dir.delete();
      await local.remove("constat-field.draft-key." + await this.address);
      this.key = undefined;
    });
  }
}
