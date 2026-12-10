// APPLY migration 0144 (Collection Done / Payment Done → Collection Logs) — and only 0144 — to PRODUCTION, only with
// explicit, separate approval. Prepared for review; NOT run.
//   1. npx tsx scripts/collection-0144/preflight.ts --expect-fingerprint=ed679a28f0                     (read only)
//   2. APPROVE_0144=<sha> npx tsx scripts/collection-0144/apply.ts --commit --expect-fingerprint=ed679a28f0 --expect-sha256-0144=<sha>
//      ONE repeatable-read transaction (lock 5 s, statement 120 s, transaction 90 s): postgres.js's own savepoint
//      required before anything runs; collection_closures locked ACCESS EXCLUSIVE first, holding nothing else (no lock
//      is upgraded later; Collection pages reading it wait — seconds, see the preflight's timing); every precondition again;
//      every table's data (collection_closures's included) and the catalogue outside 0144's three constraints and
//      final_outstanding compared before / after; 0144 and the whole table exactly as pinned; every safeguard probed,
//      and the new rules shown to accept a Collection Done closure (inside postgres.js's own savepoint, always rolled
//      back); the ledger row in the same transaction. Any difference ROLLS BACK. Then a separate READ ONLY verification
//      — its last line ("rollback still possible") FAILS, harmlessly, if someone uses Collection Done in the second
//      after the COMMIT: 0144 is then committed and in use, and only its rollback is no longer possible. If the COMMIT
//      itself fails the outcome is UNKNOWN: do not retry — run preflight.ts (it refuses if 0144 is present) and verify.ts.
//   3. npx tsx scripts/collection-0144/verify.ts --expect-fingerprint=ed679a28f0                        (read only)
// Never runs pnpm db:migrate. Never prints the connection URL.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "apply");
