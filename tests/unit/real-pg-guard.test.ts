import type postgres from "postgres";
import { describe, expect, it } from "vitest";
import { closeGuarded, createTempDatabase, dropTempDatabase, ensureRestRoles, openGuarded, realPgTarget, urlFor, type Guarded } from "../integration/_real-pg";

// The real-PostgreSQL gate (tests/integration/_real-pg.ts) every *.pg.test.ts goes through — proven WITHOUT any
// database: the target checks need no connection, and the server checks run against a FAKE server (a stand-in for
// postgres.js that answers the guard's own queries and records every statement). Nothing here connects anywhere.

const SECRET = "s3cret-pass";
const url = (rest: string) => `postgres://tester:${SECRET}@${rest}`;

/** A fake postgres.js connection: answers the guard's queries, records every statement, notes when it is ended. */
function fakeServer(o: { vn?: number; v?: string; su?: boolean; demo?: number; roles?: string[]; exists?: number } = {}) {
  const statements: string[] = [];
  let ended = false;
  const sql = (async (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    statements.push(q);
    if (/server_version_num/.test(q)) return [{ vn: o.vn ?? 170004, v: o.v ?? "17.4", su: o.su ?? true }];
    if (/wms_demo/.test(q)) return [{ n: o.demo ?? 0 }];
    if (/from pg_roles/.test(q)) return (o.roles ?? ["anon", "authenticated"]).map((rolname) => ({ rolname }));
    if (/from pg_database where datname =/.test(q)) return [{ n: o.exists ?? 0 }];
    throw new Error(`unexpected query: ${q}`);
  }) as unknown as postgres.Sql & { unsafe: (q: string) => Promise<unknown[]>; end: () => Promise<void> };
  (sql as unknown as { unsafe: (q: string) => Promise<unknown[]> }).unsafe = async (q: string) => {
    statements.push(q);
    return [];
  };
  (sql as unknown as { end: () => Promise<void> }).end = async () => {
    ended = true;
  };
  return { sql, statements, ended: () => ended };
}

describe("the target (no connection)", () => {
  it("unset: null — the suite is skipped, never passed", () => {
    expect(realPgTarget({})).toBeNull();
  });
  it("localhost, 127.0.0.1 or ::1 only; host, port and database are read", () => {
    expect(realPgTarget({ TEST_PG_URL: url("localhost:5433/postgres") })).toMatchObject({ host: "localhost", port: "5433", database: "postgres" });
    expect(realPgTarget({ TEST_PG_URL: url("127.0.0.1/throwaway") })).toMatchObject({ host: "127.0.0.1", port: "5432", database: "throwaway" });
    expect(realPgTarget({ TEST_PG_URL: url("[::1]:5432/postgres") })?.port).toBe("5432");
  });
  it("anything else FAILS the run (fail closed), and no message contains the credentials", () => {
    const bad = [
      url("db.example.com:5432/postgres"),
      url("localhost.example.com/postgres"),
      url("10.0.0.5/postgres"),
      url("aws-0-ap-south-1.pooler.supabase.com:6543/postgres"),
      url("localhost/postgres?host=db.example.com"),
      url("localhost/postgres?sslmode=disable"),
      `mysql://tester:${SECRET}@localhost/postgres`,
      url("localhost/wms_demo_main"),
      `postgres://supabase_admin:${SECRET}@localhost/postgres`,
      "not a url at all",
    ];
    for (const b of bad) {
      let message = "";
      try {
        realPgTarget({ TEST_PG_URL: b });
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message, b).not.toBe("");
      expect(message).not.toContain(SECRET);
      expect(message).not.toContain("tester");
    }
  });
});

describe("the server (a fake one: nothing connects)", () => {
  const t = realPgTarget({ TEST_PG_URL: url("localhost:5432/postgres") })!;
  it("PostgreSQL below 17 is refused, and the connection closed", async () => {
    const f = fakeServer({ vn: 160004, v: "16.4" });
    await expect(openGuarded(t, () => f.sql)).rejects.toThrow(/PostgreSQL 16.4: 17 or later is required/);
    expect(f.ended()).toBe(true);
  });
  it("a server holding ANY wms_demo% database is refused before anything is created, and the connection closed", async () => {
    const f = fakeServer({ demo: 2 });
    await expect(openGuarded(t, () => f.sql)).rejects.toThrow(/holds 2 database\(s\) matching wms_demo%: refused/);
    expect(f.ended()).toBe(true);
    expect(f.statements.some((s) => /create|drop|alter/i.test(s))).toBe(false);
  });
  it("a PostgreSQL 17 server with no demo database is accepted; it is described without the URL or credentials", async () => {
    const f = fakeServer();
    const g = await openGuarded(t, () => f.sql);
    expect(g.describe).toBe("host localhost · port 5432 · database postgres · PostgreSQL 17.4");
    expect(g.describe).not.toContain(SECRET);
    expect(g.describe).not.toContain("tester");
    expect(f.statements.every((s) => /^select /i.test(s.trim()))).toBe(true);
  });
});

describe("temporary databases: only this run's, and only these are ever dropped", () => {
  const t = realPgTarget({ TEST_PG_URL: url("localhost:5432/postgres") })!;
  const guarded = async (o: Parameters<typeof fakeServer>[0] = {}) => {
    const f = fakeServer(o);
    return { f, g: await openGuarded(t, () => f.sql) };
  };
  it("named <prefix>_<random>; an unsafe prefix or an existing name is refused", async () => {
    const { f, g } = await guarded();
    const name = await createTempDatabase(g, "wms_runners_chain");
    expect(name).toMatch(/^wms_runners_chain_[0-9a-f]{8}$/);
    expect(f.statements).toContain(`create database "${name}"`);
    await expect(createTempDatabase(g, "wms_demo_copy")).rejects.toThrow(/unsafe temporary database prefix/);
    await expect(createTempDatabase(g, "postgres")).rejects.toThrow(/unsafe temporary database prefix/);
    const taken = await guarded({ exists: 1 });
    await expect(createTempDatabase(taken.g, "wms_runners_chain")).rejects.toThrow(/already exists: refused/);
    await dropTempDatabase(g, name);
  });
  it("a database this run didn't create is never dropped or connected to; closing drops exactly what it created", async () => {
    const { f, g } = await guarded();
    await expect(dropTempDatabase(g, "postgres")).rejects.toThrow(/refused to drop postgres: this run didn't create it/);
    await expect(dropTempDatabase(g, "wms_demo_main")).rejects.toThrow(/didn't create it/);
    expect(() => urlFor(t, "postgres")).toThrow(/didn't create it/);
    const a = await createTempDatabase(g, "wms_guard_a");
    const b = await createTempDatabase(g, "wms_guard_b");
    expect(new URL(urlFor(t, a)).pathname).toBe(`/${a}`);
    await closeGuarded(g as Guarded);
    expect(f.statements.filter((s) => /^drop database/.test(s)).sort()).toEqual([`drop database if exists "${a}" with (force)`, `drop database if exists "${b}" with (force)`].sort());
    expect(f.ended()).toBe(true);
  });
});

describe("cluster-wide roles are never created silently", () => {
  const t = realPgTarget({ TEST_PG_URL: url("localhost:5432/postgres") })!;
  it("present: used as they are", async () => {
    const f = fakeServer({ roles: ["anon", "authenticated"] });
    expect(await ensureRestRoles(await openGuarded(t, () => f.sql), {})).toBe("present");
    expect(f.statements.some((s) => /create role/i.test(s))).toBe(false);
  });
  it("missing: the run fails, unless TEST_PG_ALLOW_ROLES=create-missing explicitly permits creating only the missing ones", async () => {
    const f = fakeServer({ roles: ["anon"] });
    const g = await openGuarded(t, () => f.sql);
    await expect(ensureRestRoles(g, {})).rejects.toThrow(/lacks the role\(s\) authenticated/);
    expect(f.statements.some((s) => /create role/i.test(s))).toBe(false);
    expect(await ensureRestRoles(g, { TEST_PG_ALLOW_ROLES: "create-missing" })).toBe("created");
    expect(f.statements.filter((s) => /create role/i.test(s))).toEqual(["create role authenticated nologin"]);
  });
});
