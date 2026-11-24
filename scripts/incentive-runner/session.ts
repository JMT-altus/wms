import type postgres from "postgres";
import type { Exec } from "./addonly";
import type { Session } from "./flow";

/**
 * The runners' transaction over a postgres.js connection — shared by the command line (cli.ts, production) and the
 * real-PostgreSQL tests (tests/integration/incentive-0138-0142-runners.pg.test.ts), so both run EXACTLY the same
 * transaction setup: "write" = REPEATABLE READ, "read" = READ ONLY; lock_timeout 5 s, statement_timeout 120 s, and
 * transaction_timeout 90 s (write) / 180 s (read) — transaction_timeout exists from PostgreSQL 17.
 */
export const LIMITS = { lock: "5s", statement: "120s", write: "90s", read: "180s" } as const;

export const execOf = (tx: postgres.TransactionSql): Exec => ({
  query: async <T>(text: string, params: unknown[] = []) => (await tx.unsafe(text, params as never[])) as unknown as T[],
  exec: async (text: string) => {
    await tx.unsafe(text);
  },
});

export function sessionOver(sql: postgres.Sql, opts: { end?: boolean } = { end: true }): Session {
  return {
    begin: <T>(kind: "write" | "read", fn: (x: Exec) => Promise<T>) =>
      sql.begin(kind === "write" ? "isolation level repeatable read" : "read only", async (tx) => {
        await tx.unsafe(`SET LOCAL lock_timeout = '${LIMITS.lock}'; SET LOCAL statement_timeout = '${LIMITS.statement}'; SET LOCAL transaction_timeout = '${kind === "write" ? LIMITS.write : LIMITS.read}'`);
        return fn(execOf(tx));
      }) as Promise<T>,
    end: async () => {
      if (opts.end !== false) await sql.end();
    },
  };
}
