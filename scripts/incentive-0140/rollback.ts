// ROLL BACK migration 0140 in PRODUCTION — only with explicit, separate approval. Prepared for review, never run by its author.
//   npx tsx scripts/incentive-0140/rollback.ts --check --expect-fingerprint=ed679a28f0
//       READ ONLY: 0140 recorded once, last and most recent; exactly as pinned; NOT used (no row in its tables).
//   APPROVE_0140_ROLLBACK=<sha> npx tsx scripts/incentive-0140/rollback.ts --commit --expect-fingerprint=ed679a28f0 --expect-sha256-rollback=<sha>
//       ONE repeatable-read transaction: every check again; the rollback SQL's own refusal still runs; data and catalogue
//       compared before / after; none of 0140's objects may remain; ledger back to its predecessor. Any difference ROLLS
//       BACK. Roll back in reverse order only (what follows 0140 first). The deployed code fails closed without 0140.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "rollback");
