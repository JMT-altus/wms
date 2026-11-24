// READ-ONLY PREFLIGHT for migration 0140 in PRODUCTION — prepared for review, never run by its author.
//   npx tsx scripts/incentive-0140/preflight.ts --expect-fingerprint=ed679a28f0
// One read-only transaction: production's fingerprint; PostgreSQL 17+; the role; the ledger's exact count with
// 0139 last (by name and as the most recently applied) and nothing from 0140 on; every dependency recorded; the exact
// table count, all with RLS; none of 0140's objects; every table, column and function it needs. Writes nothing; never
// prints the URL.
import { PRODUCTION, SPEC } from "./core";
import { main } from "../incentive-runner/cli";

main(SPEC, PRODUCTION, "preflight");
