// READ-ONLY VERIFICATION of migration 0144 (Collection Done / Payment Done → Collection Logs) in PRODUCTION.
//   npx tsx scripts/collection-0144/verify.ts --expect-fingerprint=ed679a28f0
// One READ ONLY transaction: the role; PostgreSQL 17.6; the ledger's 157 rows with 0144 recorded once and last, every
// other file exactly the pinned set; collection_closures's replaced constraints and its whole definition as pinned;
// 175 tables, all with RLS; whether a rollback is still possible (no Collection Done closure or 'listed_in_upload'
// reopening yet — once people use Collection Done this line FAILS by design: those episodes are history).
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "verify");
