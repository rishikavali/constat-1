import { randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SupportedStorage } from "@supabase/supabase-js";

import { sessionCapacity, sessionCipher, sessionLifetime, type SessionAccess, type SessionStore } from "./session-state";
export { sessionKey } from "./session-state";

function createPrivateFile(path: string, content: Buffer) {
  try {
    writeFileSync(path, content, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const file = lstatSync(path);
  if (!file.isFile() || file.mode & 0o077) throw new Error("Mobile session files must be private to the API user.");
}

export class MobileSessions implements SessionAccess, SessionStore {
  private readonly cipher: ReturnType<typeof sessionCipher>;
  private readonly pending = new Map<string, Promise<unknown>>();
  private readonly db: DatabaseSync;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    const folder = lstatSync(directory);
    if (!folder.isDirectory() || folder.mode & 0o077) {
      throw new Error("The mobile session directory must be private to the API user.");
    }

    const keyPath = join(directory, "session.key");
    createPrivateFile(keyPath, randomBytes(32));
    this.cipher = sessionCipher(readFileSync(keyPath));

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
    ).run(id, now + sessionLifetime, this.cipher.seal(id, authState), sessionCapacity);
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
        return row ? this.cipher.open(id, Buffer.from(row.auth_state as Uint8Array)) : null;
      },
      setItem: (key, value) => {
        if (key !== id) return;
        // A late refresh must never recreate a session removed by logout.
        this.db.prepare("UPDATE mobile_sessions SET auth_state = ? WHERE id = ? AND expires_at > ?")
          .run(this.cipher.seal(id, value), id, Date.now());
      },
      removeItem: key => {
        if (key === id) this.remove(id);
      },
    };
  }

  close() {
    this.db.close();
  }

  async withSession<T>(id: string, work: (access: SessionAccess) => Promise<T>): Promise<T> {
    const next = (this.pending.get(id) ?? Promise.resolve()).then(() => work(this));
    const settled = next.catch(() => undefined);
    this.pending.set(id, settled);
    try {
      return await next;
    } finally {
      if (this.pending.get(id) === settled) this.pending.delete(id);
    }
  }
}
