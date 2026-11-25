import type { Exec, SavepointExec } from "@/scripts/incentive-runner/addonly";

/**
 * PGlite's savepoints for the runner tests: SAVEPOINT / ROLLBACK TO SAVEPOINT written out over the same connection, and
 * behaving as postgres.js's own (rolled back to — and the error rethrown — when `fn` throws; left in place otherwise).
 * PGlite keeps no record of a failed query the code caught, so written-out statements are enough THERE. Over postgres.js
 * they are not — the 2026-11-24 failure — so the production runner refuses this kind (scripts/incentive-runner/addonly.ts
 * requireNativeSavepoints), and it exists only here, in the tests.
 */
export function plainStatementSavepoints(x: Exec): SavepointExec {
  let n = 0;
  const self: SavepointExec = {
    query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => x.query<T>(text, params),
    exec: (text: string) => x.exec(text),
    savepoints: "plain-statements",
    savepoint: async <T>(fn: (t: Exec) => Promise<T>): Promise<T> => {
      const name = `runner_probe_${n++}`;
      await x.exec(`SAVEPOINT ${name}`);
      try {
        return await fn(self);
      } catch (err) {
        await x.exec(`ROLLBACK TO SAVEPOINT ${name}`);
        throw err;
      }
    },
  };
  return self;
}
