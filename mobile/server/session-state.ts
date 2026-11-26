import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupportedStorage } from "@supabase/supabase-js";

export const sessionLifetime = 7 * 24 * 60 * 60 * 1000;
export const sessionCapacity = 250;

export function sessionKey(supabaseUrl: string, mobileToken: string) {
  return createHash("sha256").update(supabaseUrl + "\0" + mobileToken).digest("hex");
}

type MaybePromise<T> = T | Promise<T>;
export interface SessionAccess {
  has(id: string): MaybePromise<boolean>;
  remove(id: string): MaybePromise<void>;
  storage(id: string): SupportedStorage;
}

export interface SessionStore {
  add(id: string, authState: string): MaybePromise<boolean>;
  read(id: string): MaybePromise<string | null>;
  has(id: string): MaybePromise<boolean>;
  withSession<T>(id: string, work: (access: SessionAccess) => Promise<T>): Promise<T>;
}

export function sessionCipher(key: Buffer) {
  if (key.length !== 32) throw new Error("The mobile session encryption key is invalid.");
  const ivBytes = 12;
  const tagBytes = 16;
  return {
    seal(id: string, value: string) {
      const iv = randomBytes(ivBytes);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(Buffer.from(id, "hex"));
      const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
    },
    open(id: string, value: Buffer) {
      const payloadStart = ivBytes + tagBytes;
      const decipher = createDecipheriv("aes-256-gcm", key, value.subarray(0, ivBytes));
      decipher.setAAD(Buffer.from(id, "hex"));
      decipher.setAuthTag(value.subarray(ivBytes, payloadStart));
      return Buffer.concat([decipher.update(value.subarray(payloadStart)), decipher.final()]).toString("utf8");
    },
  };
}
