import type { Exec } from "../incentive-0136/core";
import type { Check } from "./addonly";

/**
 * What a runner does around ONE migration's transaction — the approvals it demands and what it says and does when
 * anything goes wrong — apart from any connection, so every path is proven with a fake session
 * (tests/integration/incentive-0140-0142-runners.db.test.ts). The command line (cli.ts) only wires a real connection in.
 *
 * Never silent about an uncertain outcome: when the COMMIT itself fails, the outcome is UNKNOWN — the runner says so,
 * exits 1, runs nothing more, and tells the operator to run the read-only preflight (which refuses if the migration is
 * present) and verify before anything else. It never retries on its own.
 */

export interface Session {
  /** Runs `fn` in ONE transaction ("write": repeatable read; "read": read only) and commits; rejects if anything fails. */
  begin<T>(kind: "write" | "read", fn: (x: Exec) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}
export interface Log {
  out(line: string): void;
  err(line: string): void;
}
export type Args = Record<string, string | true>;

/** Why the command line isn't approved for `mode`, or null. Apply and rollback each need the hash TYPED TWICE. */
export function approvalProblem(a: Args, env: Readonly<Record<string, string | undefined>>, o: { id: string; fingerprint: string; pins: { migration: string; rollback: string }; mode: "preflight" | "apply" | "verify" | "rollback" }): string | null {
  if (a["expect-fingerprint"] !== o.fingerprint) return `--expect-fingerprint must be ${o.fingerprint}`;
  if (o.mode === "apply") {
    if (a.commit !== true) return "this runner only commits; run preflight.ts first (read only), then --commit with the approvals";
    if (a[`expect-sha256-${o.id}`] !== o.pins.migration || env[`APPROVE_${o.id}`] !== o.pins.migration) return `--expect-sha256-${o.id} and APPROVE_${o.id} must both equal the pinned migration sha256`;
  }
  if (o.mode === "rollback") {
    if (a.commit !== true && a.check !== true) return "choose --check (read only) or --commit";
    if (a.commit === true && (a["expect-sha256-rollback"] !== o.pins.rollback || env[`APPROVE_${o.id}_ROLLBACK`] !== o.pins.rollback)) return `--expect-sha256-rollback and APPROVE_${o.id}_ROLLBACK must both equal the pinned rollback sha256`;
  }
  return null;
}

export type Outcome = "ok" | "aborted" | "unknown" | "committed-unverified" | "verify-failed" | "failed";
const msg = (e: unknown) => (e as Error)?.message ?? String(e);

/** Read-only work (preflight, verify, rollback --check): one read-only transaction. */
export async function readFlow(s: Session, what: string, fn: (x: Exec) => Promise<string | Check[]>, log: Log): Promise<{ outcome: Outcome; exitCode: number }> {
  try {
    const r = await s.begin("read", fn);
    if (typeof r === "string") {
      log.out(r);
      return { outcome: "ok", exitCode: 0 };
    }
    for (const k of r) log.out(`${k.ok ? "OK  " : "FAIL"} ${k.check}`);
    return r.some((k) => !k.ok) ? { outcome: "verify-failed", exitCode: 1 } : { outcome: "ok", exitCode: 0 };
  } catch (e) {
    log.err(`${what} FAILED: ${msg(e)}`);
    return { outcome: "failed", exitCode: 1 };
  } finally {
    await s.end();
  }
}

/**
 * The one writing transaction (apply or rollback), then a SEPARATE read-only verification. `body` returns its summary
 * line. Stages: nothing committed (aborted) · the body finished but the COMMIT failed (UNKNOWN) · committed.
 */
export async function writeFlow(s: Session, o: { id: string; action: "apply" | "rollback" }, body: (x: Exec) => Promise<string>, verify: (x: Exec) => Promise<Check[]>, log: Log): Promise<{ outcome: Outcome; exitCode: number }> {
  const what = o.action === "apply" ? o.id : `the rollback of ${o.id}`;
  let stage = "start" as "start" | "body" | "committed";
  try {
    await s.begin("write", async (x) => {
      log.out(`in-transaction checks OK: ${await body(x)}`);
      stage = "body";
    });
    stage = "committed";
    log.out("COMMITTED");
    const checks = await s.begin("read", verify);
    for (const k of checks) log.out(`${k.ok ? "OK  " : "FAIL"} ${k.check}`);
    if (checks.some((k) => !k.ok)) {
      log.err(`POST-COMMIT VERIFICATION FAILED — ${what} is committed; investigate before anything else.`);
      return { outcome: "verify-failed", exitCode: 1 };
    }
    return { outcome: "ok", exitCode: 0 };
  } catch (e) {
    if (stage === "committed") {
      log.err(`${what.toUpperCase()} IS COMMITTED, but the read-only verification failed to run: ${msg(e)} — run verify.ts and investigate.`);
      return { outcome: "committed-unverified", exitCode: 1 };
    }
    if (stage === "body") {
      log.err(`OUTCOME UNKNOWN — the COMMIT itself failed (${msg(e)}). Do not retry: run preflight.ts (it refuses if ${o.id} is present) and verify.ts to learn what happened.`);
      return { outcome: "unknown", exitCode: 1 };
    }
    log.err(`ABORTED (nothing committed): ${msg(e)}`);
    return { outcome: "aborted", exitCode: 1 };
  } finally {
    await s.end();
  }
}
