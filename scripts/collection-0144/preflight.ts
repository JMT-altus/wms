// READ-ONLY PREFLIGHT for migration 0144 (Collection Done / Payment Done → Collection Logs) in PRODUCTION.
//   npx tsx scripts/collection-0144/preflight.ts --expect-fingerprint=ed679a28f0
// One READ ONLY transaction (it cannot write): production's fingerprint and port 6543 (refused before connecting);
// PostgreSQL 17.6 exactly; the role; the ledger's exact 156 rows — exactly the repository's files before 0144 — with
// 0143 last (by name and as the most recently applied) and nothing from 0144 on; 175 tables, all with RLS;
// collection_closures's WHOLE definition exactly as 0119 left it; every table and column 0144 needs; every existing
// collection_closures row already within 0144's rules; then how long reading every table's data fingerprint and the
// catalogue takes (the apply reads them twice while holding its lock). Writes nothing; never prints the URL.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "preflight");
