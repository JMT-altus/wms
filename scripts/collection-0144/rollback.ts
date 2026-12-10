// ROLL BACK migration 0144 (Collection Done / Payment Done → Collection Logs) in PRODUCTION — only with explicit,
// separate approval. Prepared for review; NOT run.
//   npx tsx scripts/collection-0144/rollback.ts --check --expect-fingerprint=ed679a28f0
//       READ ONLY: 0144 recorded once, last and most recent; exactly as pinned; NOT used (no Collection Done / Payment
//       Done closure, no 'listed_in_upload' reopening).
//   APPROVE_0144_ROLLBACK=<sha> npx tsx scripts/collection-0144/rollback.ts --commit --expect-fingerprint=ed679a28f0 --expect-sha256-rollback=<sha>
//       ONE repeatable-read transaction: every check again; the rollback SQL's own refusal still runs; data and catalogue
//       compared before / after; collection_closures's constraints and final_outstanding exactly as 0119 left them;
//       ledger back to 0143. Any difference ROLLS BACK. Once any Collection Done closure exists, rollback is refused —
//       the episodes are history. The deployed code works without 0144 (Collection Done / Payment Done refused with a
//       "0144 pending" message; uploads keep moving companies by the zero / non-zero rule).
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "rollback");
