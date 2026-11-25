// READ-ONLY POST-MIGRATION VERIFIER for 0143 (salary slip templates) in PRODUCTION — prepared for review, never run by its author.
//   npx tsx scripts/salary-0143/verify.ts --expect-fingerprint=ed679a28f0
// One read-only transaction: PostgreSQL 17+; the ledger's exact count with 0143 recorded once and last; 0143's objects
// exactly as pinned, with RLS and no REST access; the exact table count; whether a rollback is still possible. Writes
// nothing; never prints the URL.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "verify");
