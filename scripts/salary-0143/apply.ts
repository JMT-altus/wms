// APPLY migration 0143 (salary slip templates) — and only 0143 — to PRODUCTION, only with explicit, separate approval.
// Prepared for review, never run by its author.
//   1. npx tsx scripts/salary-0143/preflight.ts --expect-fingerprint=ed679a28f0                     (read only)
//   2. APPROVE_0143=<sha> npx tsx scripts/salary-0143/apply.ts --commit --expect-fingerprint=ed679a28f0 --expect-sha256-0143=<sha>
//      ONE repeatable-read transaction (lock 5 s, statement 120 s, transaction 90 s): postgres.js's own savepoint
//      required before anything runs; every precondition again; every table's data and the catalogue outside 0143
//      compared before / after; 0143 exactly as pinned; every safeguard probed (inside postgres.js's own savepoint,
//      always rolled back); the ledger row in the same transaction. Any difference ROLLS BACK. Then a separate READ ONLY
//      verification. If the COMMIT itself fails the outcome is UNKNOWN: do not retry — run preflight.ts (it refuses if
//      0143 is present) and verify.ts.
//   3. npx tsx scripts/salary-0143/verify.ts --expect-fingerprint=ed679a28f0                        (read only)
// Never runs pnpm db:migrate. Never prints the connection URL.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "apply");
