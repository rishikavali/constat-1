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

  async read(id: string) {
    const [row] = await this.sql<{ auth_state: Buffer }[]>`
      select auth_state from constat_mobile.sessions where id = ${id} and expires_at > clock_timestamp()`;
    return row ? this.cipher.open(id, row.auth_state) : null;
  }

  async has(id: string) {
    return (await this.sql`select 1 from constat_mobile.sessions where id = ${id} and expires_at > clock_timestamp()`).length > 0;
  }

  async withSession<T>(id: string, work: (access: SessionAccess) => Promise<T>): Promise<T> {
    return await this.sql.begin(async tx => {
      const [row] = await tx.unsafe<{ auth_state: Buffer; expires_at: Date }[]>(
        "select auth_state, expires_at from constat_mobile.sessions where id = $1 and expires_at > clock_timestamp() for update", [id],
      );
      return work(this.access(tx, id, row));
    }) as T;
  }

  close() { return this.sql.end(); }

  private access(tx: TransactionSql, id: string, row?: { auth_state: Buffer; expires_at: Date }): SessionAccess {
    let state = row ? this.cipher.open(id, row.auth_state) : null;
    const expiresAt = row?.expires_at.getTime() ?? 0;
    const has = (key: string) => key === id && state !== null && Date.now() < expiresAt;
    const remove = async (key: string) => {
      if (key !== id) return;
      await tx.unsafe("delete from constat_mobile.sessions where id = $1", [id]);
      state = null;
    };
    return {
      has,
      remove,
      storage: key => ({
        getItem: name => name === key && has(name) ? state : null,
        setItem: async (name, value) => {
          if (name !== key || !has(name)) return;
          // A late refresh can only update the existing, unexpired row.
          const saved = await tx.unsafe(
            "update constat_mobile.sessions set auth_state = $2 where id = $1 and expires_at > clock_timestamp() returning id",
            [id, this.cipher.seal(id, value)],
          );
          state = saved.length ? value : null;
        },
        removeItem: async name => { if (name === key) await remove(name); },
      }),
    };
  }
}
