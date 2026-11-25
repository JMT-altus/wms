// ROLL BACK migration 0143 (salary slip templates) in PRODUCTION — only with explicit, separate approval. Prepared for
// review, never run by its author.
//   npx tsx scripts/salary-0143/rollback.ts --check --expect-fingerprint=ed679a28f0
//       READ ONLY: 0143 recorded once, last and most recent; exactly as pinned; NOT used (no template version saved).
//   APPROVE_0143_ROLLBACK=<sha> npx tsx scripts/salary-0143/rollback.ts --commit --expect-fingerprint=ed679a28f0 --expect-sha256-rollback=<sha>
//       ONE repeatable-read transaction: every check again; the rollback SQL's own refusal still runs; data and catalogue
//       compared before / after; none of 0143's objects may remain; ledger back to 0142. Any difference ROLLS BACK. Once
//       any version is saved, rollback is refused — the versions are history. The deployed code works without 0143
//       (the built-in template; saving refused in plain words).
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "rollback");
