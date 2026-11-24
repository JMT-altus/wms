import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { PRODUCTION_FINGERPRINT, fingerprintOf } from "@/scripts/incentive-0136/core";

/**
 * The ONE gate every real-PostgreSQL test (tests/integration/*.pg.test.ts) goes through. Nothing here runs on import:
 * a test calls realPgTarget() (no connection), then openGuarded() — which connects ONLY to the configured server and
 * checks it — before it creates anything. Fail closed throughout:
 *
 *   · TEST_PG_URL unset            → the suite is SKIPPED and reported as skipped — never passed, never run on PGlite.
 *   · TEST_PG_URL set but unsafe   → THROWS (the run fails): it must be postgres://…, its host exactly localhost,
 *                                    127.0.0.1 or ::1, no query parameters (they could redirect the connection), not a
 *                                    Supabase host, not production's fingerprint, not a demo database.
 *   · the server                   → PostgreSQL 17 or later; and NOT ONE database on it may match wms_demo% (checked
 *                                    BEFORE any database is created): a server holding the demo databases is refused.
 *   · temporary databases          → named <prefix>_<random>, refused if the name exists, recorded as created by THIS
 *                                    run; only those are ever dropped. An existing database is never dropped or altered.
 *   · cluster-wide roles           → the Supabase REST roles (anon, authenticated) are never created silently: they must
 *                                    exist on the test server, or TEST_PG_ALLOW_ROLES=create-missing must explicitly
 *                                    permit creating the missing ones (never dropped afterwards — documented).
 *   · reporting                    → host, port, database name and PostgreSQL version only; never the URL or credentials.
 *   · never another target         → one URL, one server; nothing is retried against another database or URL.
 */

export const MIN_SERVER_VERSION_NUM = 170000;
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];

export interface RealPgTarget {
  url: URL;
  host: string;
  port: string;
  database: string;
}

/** The configured test server, or null when TEST_PG_URL isn't set. Throws when it is set but unsafe. No connection. */
export function realPgTarget(env: Readonly<Record<string, string | undefined>> = process.env): RealPgTarget | null {
  const raw = env.TEST_PG_URL ?? "";
  if (!raw) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("TEST_PG_URL can't be read (its value is not shown)");
  }
  if (u.protocol !== "postgres:" && u.protocol !== "postgresql:") throw new Error("TEST_PG_URL must be a postgres:// URL");
  if (!LOCAL_HOSTS.includes(u.hostname)) throw new Error("TEST_PG_URL must name a server on this machine: exactly localhost, 127.0.0.1 or ::1");
  if (u.search) throw new Error("TEST_PG_URL must have no query parameters (they could change where it connects)");
  if (/supabase/i.test(u.hostname) || /supabase/i.test(u.username)) throw new Error("TEST_PG_URL must not be a Supabase target");
  if (fingerprintOf(raw) === PRODUCTION_FINGERPRINT) throw new Error("TEST_PG_URL is production's fingerprint: refused");
  const database = decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres";
  if (/^wms_demo/i.test(database)) throw new Error("TEST_PG_URL names a demo database: refused");
  return { url: u, host: u.hostname, port: u.port || "5432", database };
}

export interface Guarded {
  /** The ONE connection to the configured server (maintenance database), for creating and dropping this run's databases. */
  admin: postgres.Sql;
  version: string;
  versionNum: number;
  superuser: boolean;
  /** "host … · port … · database … · PostgreSQL …" — never the URL or credentials. */
  describe: string;
}

/**
 * Connects to the configured server ONLY, and refuses it (closing the connection) unless it is PostgreSQL 17+ and
 * holds no database matching wms_demo% — before anything is created there.
 */
export async function openGuarded(t: RealPgTarget, connect: (url: string) => postgres.Sql = (url) => postgres(url, { max: 1, onnotice: () => {}, connect_timeout: 10 })): Promise<Guarded> {
  const admin = connect(t.url.toString());
  try {
    const [s] = await admin<{ vn: number; v: string; su: boolean }[]>`select current_setting('server_version_num')::int vn, current_setting('server_version') v, coalesce((select rolsuper from pg_roles where rolname = current_user), false) su`;
    if (!s || s.vn < MIN_SERVER_VERSION_NUM) throw new Error(`the test server is PostgreSQL ${s?.v ?? "?"}: 17 or later is required (the runners set transaction_timeout)`);
    const demo = await admin<{ n: number }[]>`select count(*)::int n from pg_database where datname ilike 'wms_demo%'`;
    if (demo[0]!.n > 0) throw new Error(`the test server holds ${demo[0]!.n} database(s) matching wms_demo%: refused — use a dedicated throwaway PostgreSQL 17 server`);
    return { admin, version: s.v, versionNum: s.vn, superuser: s.su, describe: `host ${t.host} · port ${t.port} · database ${t.database} · PostgreSQL ${s.v}` };
  } catch (e) {
    await admin.end();
    throw e;
  }
}

/** Databases THIS run created: the only ones it may drop. */
const created = new Set<string>();

/** Creates a fresh database named `<prefix>_<random>` (refused if the name exists); returns its name. */
export async function createTempDatabase(g: Guarded, prefix: string): Promise<string> {
  if (!/^wms_[a-z0-9_]{1,40}$/.test(prefix) || /demo/.test(prefix)) throw new Error(`unsafe temporary database prefix: ${prefix}`);
  const name = `${prefix}_${randomBytes(4).toString("hex")}`;
  const [exists] = await g.admin<{ n: number }[]>`select count(*)::int n from pg_database where datname = ${name}`;
  if (exists!.n) throw new Error(`a database named ${name} already exists: refused (it isn't this run's)`);
  await g.admin.unsafe(`create database "${name}"`);
  created.add(name);
  return name;
}

/** Drops a database THIS run created — and nothing else. */
export async function dropTempDatabase(g: Guarded, name: string): Promise<void> {
  if (!created.has(name)) throw new Error(`refused to drop ${name}: this run didn't create it`);
  await g.admin.unsafe(`drop database if exists "${name}" with (force)`);
  created.delete(name);
}

/** The same server and credentials, another database (this run's). */
export function urlFor(t: RealPgTarget, database: string): string {
  if (!created.has(database)) throw new Error(`refused to connect to ${database}: this run didn't create it`);
  const u = new URL(t.url.toString());
  u.pathname = `/${database}`;
  return u.toString();
}

/**
 * The cluster-wide Supabase REST roles the migrations revoke access from. Present → used as they are. Missing →
 * created ONLY with TEST_PG_ALLOW_ROLES=create-missing (an explicit, documented permission for the throwaway server;
 * they are never dropped afterwards); otherwise the run fails closed (the REST-access checks would pass vacuously).
 */
export async function ensureRestRoles(g: Guarded, env: Readonly<Record<string, string | undefined>> = process.env): Promise<"present" | "created"> {
  const have = (await g.admin<{ rolname: string }[]>`select rolname from pg_roles where rolname in ('anon', 'authenticated')`).map((r) => r.rolname);
  const missing = ["anon", "authenticated"].filter((r) => !have.includes(r));
  if (!missing.length) return "present";
  if (env.TEST_PG_ALLOW_ROLES !== "create-missing") throw new Error(`the test server lacks the role(s) ${missing.join(", ")}: create them on the throwaway server, or set TEST_PG_ALLOW_ROLES=create-missing to permit this run to create them (they are never dropped)`);
  for (const r of missing) await g.admin.unsafe(`create role ${r} nologin`);
  return "created";
}

/** Closes this run's connection after dropping every database it created (and only those). */
export async function closeGuarded(g: Guarded | undefined, pools: (postgres.Sql | undefined)[] = []): Promise<void> {
  for (const p of pools) await p?.end();
  if (!g) return;
  for (const name of [...created]) await dropTempDatabase(g, name);
  await g.admin.end();
}
