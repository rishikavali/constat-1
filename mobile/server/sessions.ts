import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SupportedStorage } from "@supabase/supabase-js";

const lifetime = 7 * 24 * 60 * 60 * 1000;
const capacity = 250;
const ivBytes = 12;
const tagBytes = 16;

export function sessionKey(supabaseUrl: string, mobileToken: string) {
  return createHash("sha256").update(supabaseUrl + "\0" + mobileToken).digest("hex");
}

function createPrivateFile(path: string, content: Buffer) {
  try {
    writeFileSync(path, content, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const file = lstatSync(path);
  if (!file.isFile() || file.mode & 0o077) throw new Error("Mobile session files must be private to the API user.");
}

export class MobileSessions {
  private readonly key: Buffer;
  private readonly db: DatabaseSync;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const folder = lstatSync(directory);
    if (!folder.isDirectory() || folder.mode & 0o077) {
      throw new Error("The mobile session directory must be private to the API user.");
    }

    const keyPath = join(directory, "session.key");
    createPrivateFile(keyPath, randomBytes(32));
    this.key = readFileSync(keyPath);
    if (this.key.length !== 32) throw new Error("The mobile session encryption key is invalid.");

    const databasePath = join(directory, "sessions.sqlite");
    createPrivateFile(databasePath, Buffer.alloc(0));
    this.db = new DatabaseSync(databasePath);
    this.db.exec(
      "PRAGMA busy_timeout = 5000;" +
      "CREATE TABLE IF NOT EXISTS mobile_sessions (id TEXT PRIMARY KEY, expires_at INTEGER NOT NULL, auth_state BLOB NOT NULL);",
    );
  }

  add(id: string, authState: string) {
    const now = Date.now();
    this.db.prepare("DELETE FROM mobile_sessions WHERE expires_at <= ?").run(now);
    const result = this.db.prepare(
      "INSERT INTO mobile_sessions (id, expires_at, auth_state) SELECT ?, ?, ? " +
      "WHERE (SELECT count(*) FROM mobile_sessions) < ?",
    ).run(id, now + lifetime, this.seal(id, authState), capacity);
    return result.changes === 1;
  }

  has(id: string) {
    return !!this.db.prepare("SELECT 1 FROM mobile_sessions WHERE id = ? AND expires_at > ?").get(id, Date.now());
  }

  remove(id: string) {
    this.db.prepare("DELETE FROM mobile_sessions WHERE id = ?").run(id);
  }

  storage(id: string): SupportedStorage {
    // The email/password flow only uses the main session key. Supabase writes
    // rotated credentials through this adapter before using the new session.
    return {
      getItem: key => {
        if (key !== id) return null;
        const row = this.db.prepare("SELECT auth_state FROM mobile_sessions WHERE id = ? AND expires_at > ?")
          .get(id, Date.now());
        return row ? this.open(id, Buffer.from(row.auth_state as Uint8Array)) : null;
      },
      setItem: (key, value) => {
        if (key !== id) return;
        // A late refresh must never recreate a session removed by logout.
        this.db.prepare("UPDATE mobile_sessions SET auth_state = ? WHERE id = ? AND expires_at > ?")
          .run(this.seal(id, value), id, Date.now());
      },
      removeItem: key => {
        if (key === id) this.remove(id);
      },
    };
  }

  close() {
    this.db.close();
  }

  private seal(id: string, value: string) {
    const iv = randomBytes(ivBytes);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv);
    cipher.setAAD(Buffer.from(id, "hex"));
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]);
  }

  private open(id: string, value: Buffer) {
    const payloadStart = ivBytes + tagBytes;
    const decipher = createDecipheriv("aes-256-gcm", this.key, value.subarray(0, ivBytes));
    decipher.setAAD(Buffer.from(id, "hex"));
    decipher.setAuthTag(value.subarray(ivBytes, payloadStart));
    return Buffer.concat([decipher.update(value.subarray(payloadStart)), decipher.final()]).toString("utf8");
  }
}
