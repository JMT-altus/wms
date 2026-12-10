import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import postgres from "postgres";
import { PRODUCTION_FINGERPRINT, applyIn, assertTarget, catalogue, dataFingerprints, pinned, preApply, preRollback, requireNativeSavepoints, rollbackIn, verifyApplied, verifyRolledBack, type Exec, type Expect, type Spec } from "./addonly";
import { approvalProblem, readFlow, writeFlow, type Args, type Log, type Session } from "./flow";
import { sessionOver } from "./session";

/**
 * The command line of the pinned runners on the shared engine (incentives 0140–0142, salary 0143, Collection 0144) —
 * the only part that reads a file from disk or opens a connection. The pinned files are refused unless their canonical
 * LF bytes are exactly the pinned ones; the connection is refused unless it is production's exact fingerprint on a
 * Supabase host (and, when the runner pins one, its port) — before it is opened; the URL is never printed.
 * Each invocation runs ONE migration's step. PREPARED FOR REVIEW — never run without a separate approval.
 *
 *   preflight  READ ONLY: every precondition, and how long the data fingerprints and the catalogue take.
 *   apply      --commit, the hash typed twice (--expect-sha256-<id> and APPROVE_<id>): ONE repeatable-read transaction,
 *              then a separate READ ONLY verification.
 *   verify     READ ONLY.
 *   rollback   --check (READ ONLY) or --commit with the rollback hash typed twice (--expect-sha256-rollback and
 *              APPROVE_<id>_ROLLBACK).
 */
const REPO = resolve(dirname(process.argv[1] ?? "."), "../..");

export function args(argv: readonly string[] = process.argv.slice(2)): Args {
  return Object.fromEntries(
    argv.map((a) => {
      const [k, v] = a.replace(/^--/, "").split("=");
      return [k!, v ?? true];
    }),
  );
}
/** The migration and rollback texts, each refused unless its canonical bytes are exactly the pinned ones. */
export function files(s: Spec) {
  const migration = pinned(s.files.migration, readFileSync(resolve(REPO, "db/migrations", s.files.migration)), s.pins.migration);
  const rollback = pinned(s.files.rollback, readFileSync(resolve(REPO, "db/rollback", s.files.rollback)), s.pins.rollback);
  return { migration, rollback };
}
function connect(production: Expect): { session: Session; target: { fingerprint: string; port: string } } {
  // Only the connection the operator supplies for this session — never read from .env.local or any file.
  const url = (process.env.INCENTIVE_PRODUCTION_DATABASE_URL ?? "").trim();
  if (!url) throw new Error("INCENTIVE_PRODUCTION_DATABASE_URL isn't set: supply the production connection for this session (it is never read from a file)");
  const target = assertTarget(url, production);
  const sql = postgres(url, { max: 1, prepare: false, idle_timeout: 5, onnotice: () => {} });
  // The same transaction setup the real-PostgreSQL tests use (session.ts).
  const session = sessionOver(sql);
  return { session, target };
}

const log: Log = { out: (l) => console.log(l), err: (l) => console.error(l) };

/**
 * The apply transaction's body. The safeguard probes run ONLY in postgres.js's own savepoint (session.ts) — never in
 * written-out SAVEPOINT statements, the 2026-11-24 failure — so any other connection is refused before the migration runs.
 */
export async function applyStep(s: Spec, x: Exec, migration: string, production: Expect): Promise<string> {
  const out = await applyIn(s, requireNativeSavepoints(x), migration, production);
  return `${out.tablesFingerprinted} tables' data unchanged · catalogue outside ${s.id} unchanged · ${s.id} exactly as pinned · every safeguard refused its probe · ${out.tables} tables · ledger ${out.ledger}`;
}

export function main(s: Spec, production: Expect, mode: "preflight" | "apply" | "verify" | "rollback") {
  const run = async () => {
    const a = args();
    const refused = approvalProblem(a, process.env, { id: s.id, fingerprint: PRODUCTION_FINGERPRINT, pins: s.pins, mode });
    if (refused) {
      console.error(`REFUSED: ${refused}`);
      process.exitCode = 1;
      return;
    }
    let f: ReturnType<typeof files>;
    let c: ReturnType<typeof connect>;
    try {
      f = files(s);
      c = connect(production);
    } catch (e) {
      console.error(`REFUSED: ${(e as Error).message}`);
      process.exitCode = 1;
      return;
    }
    console.log(`${s.id} ${mode} · migration sha256 ${s.pins.migration} (pinned) · target fingerprint ${c.target.fingerprint} · port ${c.target.port}`);
    let r: { exitCode: number };
    if (mode === "preflight") r = await readFlow(c.session, "PREFLIGHT", async (x) => {
      const pre = await preApply(s, x, production);
      // How long the apply's before / after comparison takes (it reads both twice, holding its lock) — read only here.
      const t0 = Date.now();
      const fingerprinted = Object.keys(await dataFingerprints(s, x)).length;
      await catalogue(s, x);
      return `PREFLIGHT OK: ledger ${pre.ledger.length}, last ${pre.ledger.at(-1)} · ${pre.tables.n} tables · ${s.id} absent · every dependency present${pre.notes.map((n) => ` · ${n}`).join("")} · ${fingerprinted} tables' data fingerprints + the catalogue read in ${Date.now() - t0} ms (the apply reads them twice while holding its lock)`;
    }, log);
    else if (mode === "verify") r = await readFlow(c.session, "VERIFICATION", (x) => verifyApplied(s, x, production), log);
    else if (mode === "apply") r = await writeFlow(c.session, { id: s.id, action: "apply" }, (x) => applyStep(s, x, f.migration, production), (x) => verifyApplied(s, x, production), log);
    else if (args().check === true) r = await readFlow(c.session, "ROLLBACK CHECK", async (x) => {
      const pre = await preRollback(s, x, production);
      return `ROLLBACK CHECK OK (read only): ledger ${pre.ledger.length} · ${s.id} exactly as pinned and unused`;
    }, log);
    else r = await writeFlow(c.session, { id: s.id, action: "rollback" }, async (x) => {
      const out = await rollbackIn(s, x, f.rollback, production);
      return `${s.id} removed · data and catalogue unchanged · ${out.tables} tables`;
    }, (x) => verifyRolledBack(s, x, production), log);
    process.exitCode = r.exitCode;
  };
  run().catch((e: unknown) => {
    console.error(`FAILED: ${(e as Error)?.message ?? String(e)}`);
    process.exitCode = 1;
  });
}
