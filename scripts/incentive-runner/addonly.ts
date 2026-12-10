import { assertProduction, checkRole, ledgerRows, lit, sha256, tableCount, type Exec } from "../incentive-0136/core";

/**
 * The SAFETY LOGIC shared by the pinned runners of the ADD-ONLY migrations (incentives 0140, 0141, 0142; salary slip
 * templates 0143 — scripts/salary-0143): migrations that
 * add tables, their functions, and triggers on existing tables — and change no existing row, column, constraint or
 * function. Apart from any connection, so it is proven on PGlite (tests/integration/incentive-0140-0142-runners.db.test.ts);
 * PGlite proves the LOGIC, never real-PostgreSQL behaviour (one connection, its own catalogue rendering).
 *
 * Every runner applies EXACTLY ONE migration, in ONE transaction, and refuses anything it doesn't expect — it never
 * guesses or repairs:
 *   before   the server is PostgreSQL 17+ (the runners set transaction_timeout); the ledger has exactly the expected
 *            number of rows, its last file is the expected predecessor (by name AND as the most recently applied),
 *            every file this migration depends on is recorded, and nothing from this migration on is; the expected
 *            number of tables, all with RLS; none of this migration's objects; every table, column and function it
 *            needs present;
 *   during   the tables its triggers watch are locked against writes (reads continue); every table's data and the
 *            catalogue outside the migration's own objects are fingerprinted before and compared after; the migration
 *            text may not end the transaction; its objects must be EXACTLY the pinned listing, with RLS on, no policies
 *            and no REST access; its new tables empty; each safeguard is PROBED (an insert it must refuse, inside the
 *            connection's own savepoint — postgres.js's in production, never written-out statements — always rolled
 *            back: nothing is left behind); the ledger row is written in the SAME transaction (count +1, the migration
 *            last);
 *   rollback refused while any row exists in its new tables (they are history; the rollback SQL refuses too); afterwards
 *            none of its objects remains, data and catalogue are unchanged, the ledger is back to its predecessor.
 * Every function throws on anything unexpected; the caller's transaction then rolls everything back.
 *
 * A migration may instead REPLACE named constraints / column definitions of ONE existing table (Collection 0144 —
 * scripts/collection-0144 — widens three CHECKs of one Collection table and relaxes a NOT NULL): its Spec then has `alters`.
 * That table's WHOLE definition is pinned before (the predecessor's) and after: before it runs it must be EXACTLY as
 * before (anything else is ambiguous — refused), every existing row must already satisfy the new rules, and afterwards
 * it must be exactly as after (and the replaced objects exactly the pinned listing); the catalogue comparison leaves out
 * just the replaced objects, and EVERY table's data — that table's included — must stay unchanged. Its lock can be
 * ACCESS EXCLUSIVE from the start (lockMode), so the DDL never upgrades a lock mid-transaction. A rollback is refused while any row only the migration allows exists,
 * and must bring them back exactly as before. Every `alters` / optional Expect field is absent from the 0140–0143
 * specs, whose behaviour is unchanged.
 */
export { assertProduction, canonicalBytes, fingerprintOf, pinned, sha256, ledgerRows, lit, tableCount, checkRole, PRODUCTION_FINGERPRINT, type Exec } from "../incentive-0136/core";

/** The runners set transaction_timeout, which PostgreSQL 17 introduced. */
export const MIN_SERVER_VERSION_NUM = 170000;

/** A safeguard probe: an insert the migration's own rules must refuse — or, with `accept`, one they must now allow — run
 *  inside a savepoint that is ALWAYS rolled back either way. */
export interface Probe {
  name: string;
  sql: string;
  params?: unknown[];
  /** The refusal expected (required unless `accept`). */
  refusal?: RegExp;
  /** The write must be ACCEPTED (still rolled back): the migration's new rule, proven by behaviour. */
  accept?: boolean;
}

export interface Spec {
  /** "0140" — the ledger prefix nothing may already have, and the approval variable's suffix. */
  id: string;
  files: { migration: string; rollback: string };
  /** sha256 of the CANONICAL (LF) bytes. */
  pins: { migration: string; rollback: string };
  /** The file that must be last in the ledger (by name and as the most recently applied). */
  predecessor: string;
  /** Files that must be recorded (its dependencies and every earlier step of the sequence). */
  requiredFiles: readonly string[];
  newTables: readonly string[];
  newFns: readonly string[];
  /** Triggers the migration adds to tables that existed before it, "table:trigger". */
  newTriggersOnExisting: readonly string[];
  requiredTables: readonly string[];
  /** "table.column" that must exist (the schema baseline its predecessors left). */
  requiredColumns: readonly string[];
  requiredFns: readonly string[];
  /** Taken FIRST in a commit transaction (EXCLUSIVE: writes wait, reads continue). */
  lockTables: readonly string[];
  /** ACCESS EXCLUSIVE instead (reads wait too) — for DDL that needs it anyway (ALTER TABLE … ADD CONSTRAINT): taking it
   *  FIRST, holding nothing else, means no lock is ever upgraded mid-transaction (an upgrade can deadlock with a
   *  session that read the table and now waits to write it). Absent: EXCLUSIVE, as 0140–0143. */
  lockMode?: "ACCESS EXCLUSIVE";
  /** sha256 of listing() of its own objects. */
  canon: string;
  probes: readonly Probe[];
  /** Existing objects it REPLACES (constraint-change migrations, 0144); absent for add-only migrations. */
  alters?: Alters;
}

/** A count query (`select count(*)::int n …`, constants only) and what it counts, in words. */
export interface Counted {
  sql: string;
  what: string;
}

/** Named constraints and column definitions of ONE existing table that a migration replaces (see the header). */
export interface Alters {
  table: string;
  /** conname of every constraint it drops and adds again. */
  constraints: readonly string[];
  /** Columns whose definition it changes (nullability, default, type). */
  columns: readonly string[];
  /** sha256 of tableListing() — the WHOLE table's definition — BEFORE the migration (the predecessor's state), and
   *  again after a rollback. */
  before: string;
  /** sha256 of tableListing() after the migration. */
  after: string;
  /** Rows only the migration allows: while any exists a rollback is refused (they are history). */
  usage: Counted;
  /** `select count(*)::int total, count(*) filter (where <breaks the new rules>)::int n …`: n must be 0 before it runs. */
  violations: Counted;
}

/** What the target must look like. Production's is pinned in each runner's core; a test passes its fixture's. */
export interface Expect {
  /** `names`, when given: sha256 of the ledger's file names BEFORE the migration (ledgerNames) — any missing or
   *  unexpected migration is refused, not just a different count. */
  ledger: { before: number; after: number; names?: string };
  tables: { before: number; after: number };
  /** Check the connecting role (production: true). */
  role: boolean;
  /** The exact server_version_num, when pinned (17.6 = 170006); otherwise PostgreSQL 17+ is enough. */
  serverVersionNum?: number;
  /** The connection URL's port, when pinned — refused before any connection is opened (assertTarget). */
  port?: string;
}

const isNew = (s: Spec, name: string) => s.newTables.some((t) => name === t || name.startsWith(`${t}_`));
/** A query over a list of names — or none at all when the list is empty (`in ()` isn't SQL). */
const overList = async <T>(x: Exec, names: readonly string[], sql: (list: string) => string): Promise<T[]> => (names.length ? x.query<T>(sql(lit(names))) : []);
const sortJs = <T>(rows: T[], key: (r: T) => string) => rows.map((r) => [key(r), r] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([, r]) => r);
/** Is `name` (a constraint or column of `table`) one the spec's migration replaces? */
const isAltered = (s: Spec, kind: "constraints" | "columns", table: string, name: string) => !!s.alters && s.alters.table === table && s.alters[kind].includes(name);

/** sha256 of a ledger's file names, sorted by code unit, one per line — what Expect.ledger.names pins. */
export const ledgerNames = (files: readonly string[]) => sha256([...files].sort().join("\n"));
/** Why the ledger's names (without `without`) aren't exactly the pinned set, or null (also when none is pinned). */
function namesProblem(files: readonly string[], e: Expect, without?: string): string | null {
  if (!e.ledger.names) return null;
  const got = ledgerNames(files.filter((f) => f !== without));
  return got === e.ledger.names ? null : `the ledger's ${files.filter((f) => f !== without).length} file names${without ? ` (besides ${without})` : ""} are not exactly the pinned set (sha256 ${got}; pinned ${e.ledger.names}): a migration is missing or unexpected`;
}

/** Why a target's port isn't the pinned one, or null (also when none is pinned). */
export const portProblem = (port: string, e: Expect): string | null => (e.port !== undefined && port !== e.port ? `target port ${port || "(none)"} is not the pinned ${e.port}` : null);
/** Production's exact fingerprint on a Supabase host and, when pinned, its port — refused before any connection. (The
 *  fingerprint covers the port too; the pin says it in plain words.) */
export function assertTarget(url: string, e: Expect): { fingerprint: string; port: string } {
  const target = assertProduction(url);
  const p = portProblem(target.port, e);
  if (p) throw new Error(p);
  return target;
}
const isNewTrigger = (s: Spec, table: string, name: string) => s.newTriggersOnExisting.includes(`${table}:${name}`);
const trigNames = (s: Spec) => s.newTriggersOnExisting.map((t) => t.split(":")[1]!);

/* ── reads ── */

/** Which of the migration's own objects exist — and, for a spec with `alters`, whether those are still exactly as before. */
export interface Present {
  tables: string[];
  fns: string[];
  triggers: string[];
  /** Only for a spec with `alters`: its table's whole definition exactly as before the migration, exactly as after it,
   *  or neither (changed by hand, or the migration in part). */
  altered?: "as before" | "as after" | "other";
}
export async function present(s: Spec, x: Exec): Promise<Present> {
  // A migration that adds no table, function or trigger on an existing table (0143: no such trigger; 0144: none of
  // them) has none to look for — and `in ()` isn't SQL.
  const tables = (await overList<{ t: string }>(x, s.newTables, (l) => `select relname t from pg_class where relnamespace = 'public'::regnamespace and relname in (${l}) order by 1`)).map((r) => r.t);
  const fns = (await overList<{ f: string }>(x, s.newFns, (l) => `select proname f from pg_proc where pronamespace = 'public'::regnamespace and proname in (${l}) order by 1`)).map((r) => r.f);
  const triggers = (await overList<{ t: string; n: string }>(x, trigNames(s), (l) => `select tgrelid::regclass::text t, tgname n from pg_trigger where not tgisinternal and tgname in (${l}) order by 1, 2`)).map((r) => `${r.t}:${r.n}`);
  if (!s.alters) return { tables, fns, triggers };
  const h = sha256(await tableListing(s.alters, x));
  return { tables, fns, triggers, altered: h === s.alters.before ? "as before" : h === s.alters.after ? "as after" : "other" };
}
const none = (p: Present) => !p.tables.length && !p.fns.length && !p.triggers.length && (p.altered ?? "as before") === "as before";
/** Why `p` isn't "none of the migration's objects", in words (alters: the listing as found, for the operator). */
async function presentProblem(s: Spec, x: Exec, p: Present, what: string): Promise<string> {
  if (!s.alters || p.altered === "as before" || p.tables.length || p.fns.length || p.triggers.length) return `${what}: ${JSON.stringify(p)}`;
  const found = await tableListing(s.alters, x);
  const as = p.altered === "as after" ? `it is exactly as after ${s.id}` : "it is neither — changed by hand, or the migration in part";
  return `${what}: ${s.alters.table} is not exactly as before ${s.id} (${as}; sha256 ${sha256(found)}, pinned before ${s.alters.before}) — found ${found}`;
}

/** Columns of `table` (all, or those named), in attnum order: exact type with its modifier, NOT NULL, default. */
const columnsOf = (x: Exec, table: string, names?: readonly string[]) =>
  x.query<{ c: string }>(`select a.attname c, format_type(a.atttypid, a.atttypmod) type, a.attnotnull nn, coalesce(pg_get_expr(d.adbin, d.adrelid), '') d from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where a.attrelid = to_regclass(${lit([`public.${table}`])}) and a.attnum > 0 and not a.attisdropped${names ? ` and a.attname in (${lit(names)})` : ""} order by a.attnum`);
/** Constraints of `table` (all, or those named), by name. */
const constraintsOf = async (x: Exec, table: string, names?: readonly string[]) =>
  sortJs(await x.query<{ conname: string }>(`select conname, contype::text, pg_get_constraintdef(oid) def, convalidated v, condeferrable df, condeferred dd from pg_constraint where conrelid = to_regclass(${lit([`public.${table}`])})${names ? ` and conname in (${lit(names)})` : ""}`), (r) => r.conname);

/** The replaced objects of `a.table` (alters), collation-free: those columns' and those constraints' exact definitions. */
export async function alteredListing(a: Alters, x: Exec): Promise<string> {
  const cols = a.columns.length ? await columnsOf(x, a.table, a.columns) : [];
  const cons = a.constraints.length ? await constraintsOf(x, a.table, a.constraints) : [];
  return JSON.stringify({ table: a.table, cols, cons });
}

/** `a.table`'s WHOLE definition, collation-free: every column, constraint, index and trigger; RLS; policies; REST access. */
export async function tableListing(a: Alters, x: Exec): Promise<string> {
  const t = lit([a.table]);
  const reg = `to_regclass(${lit([`public.${a.table}`])})`;
  const cols = await columnsOf(x, a.table);
  const cons = await constraintsOf(x, a.table);
  const idx = sortJs(await x.query<{ indexname: string }>(`select indexname, indexdef from pg_indexes where schemaname = 'public' and tablename = ${t}`), (r) => r.indexname);
  const trig = sortJs(await x.query<{ tgname: string }>(`select tgname, tgenabled::text e, pg_get_triggerdef(oid) def from pg_trigger where tgrelid = ${reg} and not tgisinternal`), (r) => r.tgname);
  const sec = await x.query(`select c.relkind::text k, c.relrowsecurity rls, c.relforcerowsecurity f, (select count(*)::int from pg_policy p where p.polrelid = c.oid) pol, coalesce((select bool_or(has_table_privilege(r.rolname, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) from pg_roles r where r.rolname in ('anon', 'authenticated')), false) rest from pg_class c where c.oid = ${reg}`);
  return JSON.stringify({ table: a.table, cols, cons, idx, trig, sec });
}

/** A position-numbered, collation-free listing of the migration's own objects (and, with `alters`, the replaced ones). */
export async function listing(s: Spec, x: Exec): Promise<string> {
  const cols = await overList<{ t: string; p: number }>(x, s.newTables, (l) => `select table_name t, column_name c, data_type, is_nullable, coalesce(column_default, '') d, ordinal_position::int p from information_schema.columns where table_schema = 'public' and table_name in (${l})`);
  const cons = await overList<{ conname: string }>(x, s.newTables, (l) => `select conrelid::regclass::text t, conname, contype::text, pg_get_constraintdef(oid) def from pg_constraint where conrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname in (${l}))`);
  const idx = await overList<{ indexname: string }>(x, s.newTables, (l) => `select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' and tablename in (${l})`);
  const trig = (await x.query<{ t: string; tgname: string }>(`select tgrelid::regclass::text t, tgname, tgenabled::text e, pg_get_triggerdef(oid) def from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)`)).filter((r) => isNew(s, r.t) || isNewTrigger(s, r.t, r.tgname));
  const fns = await overList<{ proname: string }>(x, s.newFns, (l) => `select proname, pg_get_function_identity_arguments(oid) args, md5(prosrc) src, prosecdef secdef from pg_proc where pronamespace = 'public'::regnamespace and proname in (${l})`);
  const sec = await overList<{ relname: string }>(x, s.newTables, (l) => `select c.relname, c.relrowsecurity rls, c.relforcerowsecurity f, (select count(*)::int from pg_policy p where p.polrelid = c.oid) pol from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in (${l})`);
  return JSON.stringify({
    cols: sortJs(cols, (r) => `${r.t}|${String(r.p).padStart(3, "0")}`),
    cons: sortJs(cons, (r) => r.conname),
    idx: sortJs(idx, (r) => r.indexname),
    trig: sortJs(trig, (r) => `${r.t}|${r.tgname}`),
    fns: sortJs(fns, (r) => r.proname),
    sec: sortJs(sec, (r) => r.relname),
    ...(s.alters ? { alt: JSON.parse(await alteredListing(s.alters, x)) as unknown } : {}),
  });
}

/** Every table's data (count and content hash), except the migration's own tables and the ledger. */
export async function dataFingerprints(s: Spec, x: Exec): Promise<Record<string, string>> {
  const tables = (await x.query<{ relname: string }>(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') order by relname`)).map((r) => r.relname).filter((t) => !isNew(s, t) && t !== "__schema_applied");
  const out: Record<string, string> = {};
  for (const t of tables) {
    const [r] = await x.query<{ n: string; h: string }>(`select count(*)::text n, coalesce(md5(string_agg(md5(t::text), '' order by md5(t::text))), '') h from public."${t.replace(/"/g, '""')}" t`);
    out[t] = `${r!.n}:${r!.h}`;
  }
  return out;
}

/** The catalogue except the migration's own objects (tables, functions, the triggers it adds to existing tables, and —
 *  with `alters` — exactly the constraints and column definitions it replaces). */
export async function catalogue(s: Spec, x: Exec): Promise<string> {
  const rels = (await x.query<{ relname: string }>(`select c.relname, c.relkind::text k, c.relrowsecurity rls, c.relforcerowsecurity force, coalesce(c.relacl::text, '') acl from pg_class c where c.relnamespace = 'public'::regnamespace order by c.relname`)).filter((r) => !isNew(s, r.relname));
  const cols = (await x.query<{ table_name: string; column_name: string }>(`select table_name, column_name, data_type, is_nullable, coalesce(column_default, '') d from information_schema.columns where table_schema = 'public' order by 1, 2`)).filter((r) => !isNew(s, r.table_name) && !isAltered(s, "columns", r.table_name, r.column_name));
  // A constraint trigger the migration adds to an existing table is listed here too (contype t): it is its own.
  const cons = (await x.query<{ t: string; conname: string; contype: string }>(`select conrelid::regclass::text t, conname, contype::text, pg_get_constraintdef(oid) def from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`)).filter((r) => !isNew(s, r.t) && !(r.contype === "t" && isNewTrigger(s, r.t, r.conname)) && !isAltered(s, "constraints", r.t, r.conname));
  const idx = (await x.query<{ tablename: string }>(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`)).filter((r) => !isNew(s, r.tablename));
  const trig = (await x.query<{ t: string; tgname: string }>(`select tgrelid::regclass::text t, tgname, tgenabled::text e, pg_get_triggerdef(oid) def from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace) order by 1, 2`)).filter((r) => !isNew(s, r.t) && !isNewTrigger(s, r.t, r.tgname));
  const fns = (await x.query<{ proname: string }>(`select proname, pg_get_function_identity_arguments(oid) args, md5(prosrc) src, prosecdef secdef, coalesce(proacl::text, '') acl from pg_proc where pronamespace = 'public'::regnamespace order by 1, 2`)).filter((r) => !s.newFns.includes(r.proname));
  const pol = await x.query(`select tablename, policyname, cmd, roles::text, coalesce(qual, '') q, coalesce(with_check, '') w from pg_policies where schemaname = 'public' order by 1, 2`);
  return JSON.stringify({ rels, cols, cons, idx, trig, fns, pol });
}

async function security(s: Spec, x: Exec) {
  for (const table of s.newTables) {
    const [r] = await x.query<{ rls: boolean; f: boolean; pol: number; rest: boolean | null }>(
      `select c.relrowsecurity rls, c.relforcerowsecurity f, (select count(*)::int from pg_policy p where p.polrelid = c.oid) pol,
         (select bool_or(has_table_privilege(r.rolname, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) from pg_roles r where r.rolname in ('anon', 'authenticated')) rest
       from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = $1`,
      [table],
    );
    if (!r || !r.rls || r.f || r.pol !== 0 || r.rest) throw new Error(`security unexpected on ${table}: ${JSON.stringify(r ?? null)}`);
  }
}

/** Rows only this migration allows — why a rollback must refuse (null when there are none). */
export async function data(s: Spec, x: Exec): Promise<string | null> {
  const out: string[] = [];
  for (const t of (await present(s, x)).tables) {
    const [r] = await x.query<{ n: number }>(`select count(*)::int n from public."${t}"`);
    if (r!.n) out.push(`${r!.n} row(s) in ${t}`);
  }
  if (s.alters) {
    const [r] = await x.query<{ n: number }>(s.alters.usage.sql);
    if (!r || typeof r.n !== "number") throw new Error(`${s.id}'s usage count returned no number`);
    if (r.n) out.push(`${r.n} ${s.alters.usage.what}`);
  }
  return out.length ? out.join(", ") : null;
}

/** PostgreSQL 17 or later (the runners' transaction_timeout) — and exactly `exact` when pinned; why not, or null. */
export async function serverProblem(x: Exec, exact?: number): Promise<string | null> {
  const [r] = await x.query<{ vn: number; v: string }>(`select current_setting('server_version_num')::int vn, current_setting('server_version') v`);
  if (!r || r.vn < MIN_SERVER_VERSION_NUM) return `PostgreSQL ${r?.v ?? "?"}: version 17 or later is needed (the runners set transaction_timeout)`;
  if (exact !== undefined && r.vn !== exact) return `PostgreSQL ${r.v} (server_version_num ${r.vn}): this runner is pinned to server_version_num ${exact}`;
  return null;
}

/** The ledger as recorded: its files (sorted by name) and the most recently applied file. */
export async function ledger(x: Exec): Promise<{ files: string[]; latest: string | null }> {
  const files = await ledgerRows(x);
  const [l] = await x.query<{ f: string }>(`select filename f from public.__schema_applied order by applied_at desc, filename desc limit 1`);
  return { files, latest: l?.f ?? null };
}

/** Every object exactly as pinned, with security, constraints validated; the new tables empty when `empty` is asked. */
export async function assertApplied(s: Spec, x: Exec, opts: { empty: boolean } = { empty: false }) {
  const p = await present(s, x);
  if (p.tables.length !== s.newTables.length || p.fns.length !== s.newFns.length || p.triggers.length !== s.newTriggersOnExisting.length) throw new Error(`${s.id}'s objects incomplete: ${JSON.stringify(p)}`);
  for (const t of s.newTriggersOnExisting) if (!p.triggers.includes(t)) throw new Error(`${s.id}'s trigger ${t} is missing or on another table`);
  const canon = sha256(await listing(s, x));
  if (canon !== s.canon) throw new Error(`${s.id}'s objects differ from the pinned listing (sha256 ${canon})`);
  if (s.alters && p.altered !== "as after") throw new Error(`${s.alters.table} is not exactly as after ${s.id} (sha256 ${sha256(await tableListing(s.alters, x))}; pinned after ${s.alters.after})`);
  await security(s, x);
  // (A replaced constraint's validation is part of the pinned listing — alteredListing's `v`.)
  const unvalidated = await overList<{ conname: string }>(x, s.newTables, (l) => `select conname from pg_constraint where conrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace and relname in (${l})) and not convalidated`);
  if (unvalidated.length) throw new Error(`not validated: ${unvalidated.map((r) => r.conname).join(", ")}`);
  if (opts.empty) {
    const why = await data(s, x);
    if (why) throw new Error(`right after ${s.id}: ${why}`);
  }
}

/**
 * The savepoint a connection runs part of a transaction in — the safeguard probes run in one that is ALWAYS rolled back.
 *   "postgres.js"       the client's own (`tx.savepoint`, wired in session.ts): an error inside it belongs to that savepoint
 *                       alone. The ONLY kind the production runner accepts (requireNativeSavepoints, cli.ts).
 *   "plain-statements"  SAVEPOINT / ROLLBACK TO SAVEPOINT written out — PGlite's, in the tests only
 *                       (tests/integration/_plain-savepoints.ts). NOT enough over postgres.js: it records every failed query
 *                       of a transaction, caught or not, and then ends the transaction with ROLLBACK instead of COMMIT —
 *                       what undid the 2026-11-24 production apply of 0140 after every check had passed.
 * A connection that declares neither is refused before anything runs: there is no fallback.
 */
export type SavepointKind = "postgres.js" | "plain-statements";
export interface SavepointExec extends Exec {
  readonly savepoints: SavepointKind;
  /** Runs `fn` in a savepoint: when `fn` throws, the savepoint is rolled back to and the error rethrown. */
  savepoint<T>(fn: (x: Exec) => Promise<T>): Promise<T>;
}

/** The savepoint `x` declares — both halves, the kind and the function — or null. */
export function savepointKind(x: Exec): SavepointKind | null {
  const s = x as Partial<SavepointExec>;
  if (typeof s.savepoint !== "function") return null;
  return s.savepoints === "postgres.js" || s.savepoints === "plain-statements" ? s.savepoints : null;
}

/** Refuses a connection that declares no savepoint for the safeguard probes (applyIn: before anything runs). */
export function requireSavepoints(x: Exec): SavepointExec {
  if (!savepointKind(x)) throw new Error("the connection has no savepoint of its own to probe the safeguards in (postgres.js's tx.savepoint, session.ts) — refused: there is no fallback to written-out SAVEPOINT statements");
  return x as SavepointExec;
}

/** The production runner (cli.ts): postgres.js's own savepoint and nothing else — refused before the migration runs. */
export function requireNativeSavepoints(x: Exec): SavepointExec {
  const kind = savepointKind(x);
  if (kind !== "postgres.js") throw new Error(`the production runner probes the safeguards only in postgres.js's own savepoint (session.ts); this connection offers ${kind ? `"${kind}"` : "none"} — refused before the migration ran`);
  return x as SavepointExec;
}

/** Thrown inside a probe's savepoint so that it is rolled back even when the probe was accepted. */
const ROLL_BACK_ACCEPTED = new Error("runner probe accepted: its savepoint is rolled back");

/**
 * Runs `fn` inside the connection's own savepoint (requireSavepoints — no fallback), ALWAYS rolled back, and says how it
 * ended: accepted, or refused with its error. The transaction around it stays usable and nothing `fn` did is left
 * behind. Fails closed: a savepoint that itself fails comes back as that error (not a safeguard's refusal), and one that
 * doesn't throw as accepted — probe() fails on either.
 */
export async function inRolledBackSavepoint(x: Exec, fn: (t: Exec) => Promise<unknown>): Promise<{ ok: true } | { ok: false; error: unknown }> {
  const sx = requireSavepoints(x);
  try {
    await sx.savepoint(async (t) => {
      await fn(t);
      throw ROLL_BACK_ACCEPTED;
    });
  } catch (err) {
    return err === ROLL_BACK_ACCEPTED ? { ok: true } : { ok: false, error: err };
  }
  return { ok: true }; // never reached: the savepoint always throws (were it reached, "accepted" fails the probe)
}

/**
 * Each safeguard refuses what it must: the probe's insert is run inside a savepoint that is ALWAYS rolled back
 * (inRolledBackSavepoint), so nothing is left behind whatever happens and the transaction can still commit. Throws when a
 * probe is accepted or refused for another reason.
 */
export async function probe(s: Spec, x: Exec) {
  for (const p of s.probes) {
    const r = await inRolledBackSavepoint(x, (t) => t.query(p.sql, p.params ?? []));
    if (p.accept) {
      if (!r.ok) throw new Error(`${s.id} rule "${p.name}" refused what it must accept: ${(r.error as Error)?.message ?? String(r.error)}`);
      continue;
    }
    if (r.ok) throw new Error(`${s.id} safeguard "${p.name}" did NOT refuse what it must`);
    const m = (r.error as Error)?.message ?? String(r.error);
    if (!p.refusal || !p.refusal.test(m)) throw new Error(`${s.id} safeguard "${p.name}" refused for another reason: ${m}`);
  }
}

/** Taken FIRST in a commit transaction — EXCLUSIVE, or ACCESS EXCLUSIVE when the spec says so (lockMode). */
export async function lockFor(s: Spec, x: Exec) {
  await x.exec(`LOCK TABLE ${s.lockTables.map((t) => `public."${t}"`).join(", ")} IN ${s.lockMode ?? "EXCLUSIVE"} MODE`);
}
const xid = async (x: Exec) => (await x.query<{ id: string }>(`select txid_current()::text id`))[0]!.id;

/* ── preflight / apply ── */

/** Every precondition (read only). Throws on the first that doesn't hold. */
export async function preApply(s: Spec, x: Exec, e: Expect) {
  if (e.role) await checkRole(x);
  const server = await serverProblem(x, e.serverVersionNum);
  if (server) throw new Error(server);
  const l = await ledger(x);
  if (new Set(l.files).size !== l.files.length) throw new Error("the ledger has duplicate rows");
  if (l.files.some((f) => f >= s.id)) throw new Error(`${s.id} (or a later file) is already recorded in the ledger`);
  if (l.files.length !== e.ledger.before) throw new Error(`the ledger has ${l.files.length} rows; expected ${e.ledger.before}`);
  if (l.files.at(-1) !== s.predecessor) throw new Error(`the ledger's last file is ${l.files.at(-1)}; ${s.predecessor} must be last`);
  if (l.latest !== s.predecessor) throw new Error(`the most recently applied file is ${l.latest}; ${s.predecessor} must be the one applied just before ${s.id}`);
  const missing = s.requiredFiles.filter((f) => !l.files.includes(f));
  if (missing.length) throw new Error(`${s.id} needs ${missing.join(", ")} recorded first`);
  const names = namesProblem(l.files, e);
  if (names) throw new Error(names);
  const t = await tableCount(x);
  if (t.n !== e.tables.before) throw new Error(`expected ${e.tables.before} public tables, found ${t.n}`);
  if (t.rls !== t.n) throw new Error(`${t.n - t.rls} public table(s) without RLS`);
  const p = await present(s, x);
  if (!none(p)) throw new Error(await presentProblem(s, x, p, `${s.id}'s objects already (partly) exist — the state is ambiguous`));
  for (const need of s.requiredTables) {
    const [r] = await x.query<{ ok: boolean }>(`select to_regclass($1) is not null ok`, [`public.${need}`]);
    if (!r?.ok) throw new Error(`${need} is missing`);
  }
  for (const tc of s.requiredColumns) {
    const [table, column] = tc.split(".") as [string, string];
    const [r] = await x.query<{ ok: boolean }>(`select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2) ok`, [table, column]);
    if (!r?.ok) throw new Error(`${tc} is missing`);
  }
  for (const fn of s.requiredFns) {
    const [r] = await x.query<{ ok: boolean }>(`select exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = $1) ok`, [fn]);
    if (!r?.ok) throw new Error(`function ${fn} is missing`);
  }
  // A constraint-change migration: every existing row must already satisfy its new rules — never repaired here.
  const notes: string[] = [];
  if (s.alters) {
    const a = s.alters;
    const [v] = await x.query<{ total: number; n: number }>(a.violations.sql);
    if (!v || typeof v.total !== "number" || typeof v.n !== "number") throw new Error(`${s.id}'s existing-row check returned no counts`);
    if (v.n) throw new Error(`${v.n} of ${v.total} existing ${a.table} row(s) break ${s.id}'s rules (${a.violations.what}) — refused; nothing is repaired`);
    notes.push(`${a.table}'s whole definition exactly as before ${s.id}`, `${v.total} existing ${a.table} rows all within ${s.id}'s rules (${a.violations.what})`);
  }
  return { ledger: l.files, tables: t, notes };
}

/** Applies the migration (its pinned text) and checks everything; throws (the caller rolls back) on any difference. */
export async function applyIn(s: Spec, x: Exec, migration: string, e: Expect) {
  requireSavepoints(x); // the safeguard probes need the connection's own savepoint: refused BEFORE anything runs
  if (e.tables.after !== e.tables.before + s.newTables.length || e.ledger.after !== e.ledger.before + 1) throw new Error("the expected counts after the migration don't follow from those before it");
  await lockFor(s, x);
  await preApply(s, x, e);
  const dataBefore = await dataFingerprints(s, x);
  const catBefore = await catalogue(s, x);
  const id = await xid(x);
  await x.exec(migration);
  if ((await xid(x)) !== id) throw new Error("the migration text ended the transaction (COMMIT / ROLLBACK inside it)");
  await x.query(`insert into public.__schema_applied (filename) values ($1)`, [s.files.migration]);
  const dataAfter = await dataFingerprints(s, x);
  const changed = Object.keys({ ...dataBefore, ...dataAfter }).filter((k) => dataBefore[k] !== dataAfter[k]);
  if (changed.length) throw new Error(`existing data changed in: ${changed.join(", ")}`);
  if ((await catalogue(s, x)) !== catBefore) throw new Error(`an object outside ${s.id} changed`);
  await assertApplied(s, x, { empty: true });
  await probe(s, x);
  const l = await ledger(x);
  if (l.files.length !== e.ledger.after || l.files.at(-1) !== s.files.migration || l.files.filter((f) => f === s.files.migration).length !== 1) throw new Error(`ledger change unexpected: ${l.files.length} rows, last ${l.files.at(-1)}`);
  const t = await tableCount(x);
  if (t.n !== e.tables.after || t.rls !== t.n) throw new Error(`expected ${e.tables.after} tables all with RLS, found ${t.n} (${t.rls})`);
  return { tablesFingerprinted: Object.keys(dataBefore).length, tables: t.n, ledger: l.files.length };
}

/* ── rollback ── */

/** Every precondition of a rollback (read only): the migration last, exactly as pinned, and NOT used. */
export async function preRollback(s: Spec, x: Exec, e: Expect) {
  if (e.role) await checkRole(x);
  const server = await serverProblem(x, e.serverVersionNum);
  if (server) throw new Error(server);
  const l = await ledger(x);
  if (l.files.filter((f) => f === s.files.migration).length !== 1) throw new Error(`${s.id} isn't recorded (exactly once) in the ledger`);
  if (l.files.length !== e.ledger.after || l.files.at(-1) !== s.files.migration || l.latest !== s.files.migration) throw new Error(`the ledger must end with ${s.id} (${e.ledger.after} rows); it has ${l.files.length}, last ${l.files.at(-1)}: roll back what follows it first`);
  const names = namesProblem(l.files, e, s.files.migration);
  if (names) throw new Error(names);
  const t = await tableCount(x);
  if (t.n !== e.tables.after) throw new Error(`expected ${e.tables.after} public tables, found ${t.n}`);
  await assertApplied(s, x);
  const why = await data(s, x);
  if (why) throw new Error(`rollback refused: ${why} (they are history)`);
  return { ledger: l.files };
}

export async function rollbackIn(s: Spec, x: Exec, rollback: string, e: Expect) {
  await lockFor(s, x);
  await preRollback(s, x, e);
  const dataBefore = await dataFingerprints(s, x);
  const catBefore = await catalogue(s, x);
  const id = await xid(x);
  await x.exec(rollback);
  if ((await xid(x)) !== id) throw new Error("the rollback text ended the transaction (COMMIT / ROLLBACK inside it)");
  await x.query(`delete from public.__schema_applied where filename = $1`, [s.files.migration]);
  const p = await present(s, x);
  if (!none(p)) throw new Error(await presentProblem(s, x, p, `${s.id}'s objects remain`));
  const dataAfter = await dataFingerprints(s, x);
  const changed = Object.keys({ ...dataBefore, ...dataAfter }).filter((k) => dataBefore[k] !== dataAfter[k]);
  if (changed.length) throw new Error(`existing data changed in: ${changed.join(", ")}`);
  if ((await catalogue(s, x)) !== catBefore) throw new Error(`an object outside ${s.id} changed during the rollback`);
  const t = await tableCount(x);
  if (t.n !== e.tables.before) throw new Error(`expected ${e.tables.before} tables after the rollback, found ${t.n}`);
  const l = await ledger(x);
  if (l.files.length !== e.ledger.before || l.files.at(-1) !== s.predecessor) throw new Error(`ledger unexpected after the rollback: ${l.files.length} rows, last ${l.files.at(-1)}`);
  return { tables: t.n };
}

/* ── verification (read only) ── */

export interface Check {
  check: string;
  ok: boolean;
}
async function checks(list: [string, () => Promise<unknown>][]): Promise<Check[]> {
  const out: Check[] = [];
  for (const [check, fn] of list) {
    try {
      await fn();
      out.push({ check, ok: true });
    } catch (err) {
      out.push({ check: `${check}: ${(err as Error).message}`, ok: false });
    }
  }
  return out;
}

export async function verifyApplied(s: Spec, x: Exec, e: Expect): Promise<Check[]> {
  return checks([
    ...(e.role ? ([["role", () => checkRole(x)]] as [string, () => Promise<unknown>][]) : []),
    [e.serverVersionNum === undefined ? "PostgreSQL 17+" : `PostgreSQL 17+, server_version_num ${e.serverVersionNum} as pinned`, async () => {
      const p = await serverProblem(x, e.serverVersionNum);
      if (p) throw new Error(p);
    }],
    [`ledger: ${e.ledger.after} rows, ${s.id} recorded once and last${e.ledger.names ? ", every other file exactly the pinned set" : ""}`, async () => {
      const l = await ledger(x);
      if (l.files.length !== e.ledger.after || l.files.at(-1) !== s.files.migration || l.files.filter((f) => f === s.files.migration).length !== 1) throw new Error(`${l.files.length} rows, last ${l.files.at(-1)}`);
      const names = namesProblem(l.files, e, s.files.migration);
      if (names) throw new Error(names);
    }],
    [`${s.id}'s objects exactly as pinned, with RLS and no REST access`, () => assertApplied(s, x)],
    [`${e.tables.after} public tables, all with RLS`, async () => {
      const t = await tableCount(x);
      if (t.n !== e.tables.after || t.rls !== t.n) throw new Error(`${t.n} tables, ${t.rls} with RLS`);
    }],
    [s.alters ? `rollback still possible (no ${s.alters.usage.what})` : `rollback still possible (no row in ${s.newTables.join(", ")})`, async () => {
      const why = await data(s, x);
      if (why) throw new Error(why);
    }],
  ]);
}

export async function verifyRolledBack(s: Spec, x: Exec, e: Expect): Promise<Check[]> {
  return checks([
    [s.alters ? `none of ${s.id}'s objects remains; ${s.alters.table} exactly as before ${s.id}` : `none of ${s.id}'s objects remains`, async () => {
      const p = await present(s, x);
      if (!none(p)) throw new Error(JSON.stringify(p));
    }],
    [`ledger: ${e.ledger.before} rows, ${s.predecessor} last, ${s.id} absent`, async () => {
      const l = await ledger(x);
      if (l.files.length !== e.ledger.before || l.files.includes(s.files.migration) || l.files.at(-1) !== s.predecessor) throw new Error(`${l.files.length} rows, last ${l.files.at(-1)}`);
      const names = namesProblem(l.files, e);
      if (names) throw new Error(names);
    }],
    [`${e.tables.before} public tables`, async () => {
      const t = await tableCount(x);
      if (t.n !== e.tables.before) throw new Error(`${t.n} tables`);
    }],
  ]);
}
