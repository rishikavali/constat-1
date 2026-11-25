import postgres, { type TransactionSql } from "postgres";
import { sessionCapacity, sessionCipher, sessionLifetime, type SessionAccess, type SessionStore } from "./session-state";

export class PostgresMobileSessions implements SessionStore {
  private readonly sql: ReturnType<typeof postgres>;
  private readonly cipher: ReturnType<typeof sessionCipher>;

  constructor(databaseUrl: string, keyHex: string) {
    if (!/^[a-f0-9]{64}$/i.test(keyHex)) throw new Error("MOBILE_SESSION_KEY must contain 32 hex-encoded bytes.");
    this.cipher = sessionCipher(Buffer.from(keyHex, "hex"));
    this.sql = postgres(databaseUrl, { max: 3, prepare: false, connect_timeout: 6, idle_timeout: 15, onnotice: () => {} });
  }

  async add(id: string, authState: string) {
    return this.sql.begin(async tx => {
      // Serialize admission so concurrent successful logins still respect the session cap.
      await tx.unsafe("select pg_advisory_xact_lock(14325031, 1)");
      await tx.unsafe("delete from constat_mobile.sessions where expires_at <= now()");
      const saved = await tx.unsafe(`
        insert into constat_mobile.sessions (id, expires_at, auth_state)
        select $1, now() + $2::bigint * interval '1 millisecond', $3
        where (select count(*) from constat_mobile.sessions) < $4
        returning id
      `, [id, sessionLifetime, this.cipher.seal(id, authState), sessionCapacity]);
      return saved.length === 1;
    });
  }

  async withSession<T>(id: string, work: (access: SessionAccess) => Promise<T>): Promise<T> {
    return await this.sql.begin(async tx => {
      // A second worker must see the latest refresh token, or the deletion from sign-out.
      await tx.unsafe("select id from constat_mobile.sessions where id = $1 and expires_at > now() for update", [id]);
      return work(this.access(tx));
    }) as T;
  }

  close() { return this.sql.end(); }

  private access(tx: TransactionSql): SessionAccess {
    const has = async (id: string) => !!(await tx.unsafe(
      "select 1 from constat_mobile.sessions where id = $1 and expires_at > now()", [id],
    )).length;
    const remove = async (id: string) => { await tx.unsafe("delete from constat_mobile.sessions where id = $1", [id]); };
    return {
      has,
      remove,
      storage: id => ({
        getItem: async key => {
          if (key !== id) return null;
          const [row] = await tx.unsafe<{ auth_state: Buffer }[]>(
            "select auth_state from constat_mobile.sessions where id = $1 and expires_at > now()", [id],
          );
          return row ? this.cipher.open(id, row.auth_state) : null;
        },
        setItem: async (key, value) => {
          if (key !== id) return;
          // Updating only the locked, existing session prevents a late refresh from reviving it.
          await tx.unsafe(
            "update constat_mobile.sessions set auth_state = $2 where id = $1 and expires_at > now()",
            [id, this.cipher.seal(id, value)],
          );
        },
        removeItem: async key => { if (key === id) await remove(id); },
      }),
    };
  }
}
