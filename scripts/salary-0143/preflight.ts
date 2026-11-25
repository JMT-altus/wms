// READ-ONLY PREFLIGHT for migration 0143 (salary slip templates) in PRODUCTION — prepared for review, never run by its author.
//   npx tsx scripts/salary-0143/preflight.ts --expect-fingerprint=ed679a28f0
// One read-only transaction: production's fingerprint; PostgreSQL 17+; the role; the ledger's exact count with
// 0142 last (by name and as the most recently applied) and nothing from 0143 on; every dependency recorded; the exact
// table count, all with RLS; none of 0143's objects; every table and column it needs. Writes nothing; never prints the URL.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "preflight");
