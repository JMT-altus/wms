import type postgres from "postgres";
import type { Exec, SavepointExec } from "./addonly";
import type { Session } from "./flow";

/**
 * The runners' transaction over a postgres.js connection — shared by the command line (cli.ts, production) and the
 * real-PostgreSQL tests (tests/integration/incentive-0138-0142-runners.pg.test.ts), so both run EXACTLY the same
 * transaction setup: "write" = REPEATABLE READ, "read" = READ ONLY; lock_timeout 5 s, statement_timeout 120 s, and
 * transaction_timeout 90 s (write) / 180 s (read) — transaction_timeout exists from PostgreSQL 17.
 *
 * postgres.js ends a transaction with ROLLBACK — not COMMIT — when ANY query in it failed, even one the code caught. A
 * failure the runner expects (a safeguard probe) must therefore run in postgres.js's own savepoint (`savepoint` below).
 */
export const LIMITS = { lock: "5s", statement: "120s", write: "90s", read: "180s" } as const;

export const execOf = (tx: postgres.TransactionSql): SavepointExec => ({
  query: async <T>(text: string, params: unknown[] = []) => (await tx.unsafe(text, params as never[])) as unknown as T[],
  exec: async (text: string) => {
    await tx.unsafe(text);
  },
  // postgres.js's own savepoint — the only kind the production runner accepts (addonly.ts requireNativeSavepoints): an
  // error inside it is rolled back to it and doesn't fail the transaction around it (inRolledBackSavepoint — the
  // safeguard probes). Queries in it go through ITS connection object.
  savepoints: "postgres.js",
  savepoint: <T>(fn: (x: Exec) => Promise<T>) => tx.savepoint((sp) => fn(execOf(sp))) as Promise<T>,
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
