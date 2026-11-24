import { describe, expect, it, vi } from "vitest";
import { drizzle } from "drizzle-orm/postgres-js";
import { eq, sql } from "drizzle-orm";
import { integer, pgTable } from "drizzle-orm/pg-core";
import { slots, withoutPipelining } from "@/lib/db/no-pipelining";
import { withSlowQueryLog } from "@/lib/db/slow-query";

/**
 * lib/db/no-pipelining.ts — at most `limit` queries and transactions are with postgres-js at once, so it never
 * pipelines a query behind another one (which Supabase's transaction-mode pooler answers with the wrong rows, or not at
 * all). No database here: the client is a stand-in that behaves like postgres-js where it matters — a query is a lazy
 * Promise subclass sent only when first awaited, `.values()` / `.raw()` choose the result shape before it is sent, and
 * its connection is free again before the query's promise settles.
 */
type AnyFn = (...args: unknown[]) => unknown;

class FakeQuery extends Promise<unknown> {
  static override get [Symbol.species]() {
    return Promise;
  }
  settle!: { resolve: (v: unknown) => void; reject: (e: unknown) => void };
  mode: "objects" | "values" | "raw" = "objects";
  sends = 0;
  text = "";
  params: unknown[] = [];
  onSend: (q: FakeQuery) => void = () => {};
  constructor() {
    let resolve!: (v: unknown) => void;
    let reject!: (e: unknown) => void;
    super((a, b) => {
      resolve = a;
      reject = b;
    });
    this.settle = { resolve, reject };
  }
  values() {
    this.mode = "values";
    return this;
  }
  raw() {
    this.mode = "raw";
    return this;
  }
  private handle() {
    if (this.sends++ === 0) queueMicrotask(() => this.onSend(this));
  }
  execute() {
    this.handle();
    return this;
  }
  override then<A = unknown, B = never>(f?: ((v: unknown) => A | PromiseLike<A>) | null, r?: ((e: unknown) => B | PromiseLike<B>) | null) {
    this.handle();
    return super.then(f, r);
  }
  override catch<B = never>(r?: ((e: unknown) => B | PromiseLike<B>) | null) {
    this.handle();
    return super.catch(r);
  }
  override finally(f?: (() => void) | null) {
    this.handle();
    return super.finally(f);
  }
}

/** The rows a query answers with: its own first parameter, so a mixed-up answer would show. */
const answer = (q: FakeQuery) => (q.mode === "values" ? [[q.params[0] ?? 42]] : [{ value: q.params[0] ?? 42 }]);

function fakeClient(latencyMs = 2) {
  const s = { inFlight: 0, peak: 0, sent: [] as FakeQuery[], transactions: 0 };
  const hold = () => {
    s.inFlight++;
    s.peak = Math.max(s.peak, s.inFlight);
  };
  const query = (text: string, params: unknown[], counted: boolean) => {
    const q = new FakeQuery();
    q.text = text;
    q.params = params;
    q.onSend = (x) => {
      if (counted) hold();
      s.sent.push(x);
      setTimeout(() => {
        if (counted) s.inFlight--; // the connection is free before the promise settles (as in postgres-js)
        if (x.text.includes("fail")) x.settle.reject(Object.assign(new Error("boom"), { code: "XX000" }));
        else x.settle.resolve(answer(x));
      }, latencyMs);
    };
    return q;
  };
  const client = Object.assign(
    (() => {
      throw new Error("tagged-template queries aren't used through drizzle");
    }) as AnyFn,
    {
      options: { parsers: {} as Record<string, unknown>, serializers: {} as Record<string, unknown> },
      unsafe: (text: string, params: unknown[] = []) => query(text, params, true),
      // A transaction holds one connection from BEGIN to COMMIT; its own queries run on it (not counted again).
      begin: async (fn: (tx: unknown) => unknown) => {
        hold();
        s.transactions++;
        try {
          await new Promise((r) => setTimeout(r, latencyMs));
          return await fn({ unsafe: (text: string, params: unknown[] = []) => query(text, params, false) });
        } finally {
          s.inFlight--;
        }
      },
      end: vi.fn(async () => "ended"),
    },
  );
  return { client, s };
}
type Fake = ReturnType<typeof fakeClient>["client"];
const guarded = (c: Fake, limit: number) => withoutPipelining(c as unknown as AnyFn, limit) as unknown as Fake;

describe("slots", () => {
  it("runs at most `limit` at once, first come first served, and frees a slot whatever happens", async () => {
    const gate = slots(2);
    const order: number[] = [];
    let running = 0;
    let most = 0;
    const job = (i: number, fail = false) =>
      gate.run(async () => {
        running++;
        most = Math.max(most, running);
        await new Promise((r) => setTimeout(r, 3));
        running--;
        order.push(i);
        if (fail) throw new Error(`job ${i} failed`);
        return i;
      });
    const results = await Promise.allSettled([job(1), job(2, true), job(3), job(4), job(5, true), job(6)]);
    expect(most).toBe(2);
    expect(results.map((r) => (r.status === "fulfilled" ? r.value : (r.reason as Error).message))).toEqual([1, "job 2 failed", 3, 4, "job 5 failed", 6]);
    expect(order).toEqual([1, 2, 3, 4, 5, 6]);
    expect(gate.active).toBe(0);
    expect(gate.waiting).toBe(0);
  });
  it("refuses a limit that isn't a positive whole number", () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) expect(() => slots(bad)).toThrow(/positive integer/);
  });
});

describe("withoutPipelining", () => {
  it("never has more than `limit` queries with the client, and every query gets its own answer", async () => {
    const unguarded = fakeClient();
    await Promise.all(Array.from({ length: 50 }, (_, i) => unguarded.client.unsafe("select $1", [i])));
    expect(unguarded.s.peak).toBe(50); // what the pool would be handed without the cap

    const { client, s } = fakeClient();
    const c = guarded(client, 18);
    const out = await Promise.all(Array.from({ length: 50 }, (_, i) => c.unsafe("select $1", [i])));
    expect(s.peak).toBe(18);
    expect(out).toEqual(Array.from({ length: 50 }, (_, i) => [{ value: i }]));
    expect(s.sent.every((q) => q.sends >= 1)).toBe(true);
    expect(s.sent).toHaveLength(50);
  });

  it("below the cap nothing waits: every query is sent at once", async () => {
    const { client, s } = fakeClient();
    const c = guarded(client, 18);
    await Promise.all(Array.from({ length: 10 }, (_, i) => c.unsafe("select $1", [i])));
    expect(s.peak).toBe(10);
  });

  it("a query that is built but never awaited is never sent and takes no slot", async () => {
    const { client, s } = fakeClient();
    const c = guarded(client, 1);
    c.unsafe("select $1", ["dropped"]);
    expect(await c.unsafe("select $1", ["kept"])).toEqual([{ value: "kept" }]);
    expect(s.sent.map((q) => q.params[0])).toEqual(["kept"]);
  });

  it("the result shape (.values()) is set before the query is sent, and a query awaited twice is sent once", async () => {
    const { client, s } = fakeClient();
    const c = guarded(client, 1);
    const q = c.unsafe("select $1", [7]).values() as unknown as PromiseLike<unknown>;
    const [a, b] = await Promise.all([q, q]);
    expect(a).toEqual([[7]]);
    expect(b).toBe(a);
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0]!.mode).toBe("values");
  });

  it("a failing query rejects with the client's own error and frees its slot", async () => {
    const { client } = fakeClient();
    const c = guarded(client, 1);
    await expect(c.unsafe("select fail")).rejects.toMatchObject({ message: "boom", code: "XX000" });
    expect(await c.unsafe("select $1", ["after"])).toEqual([{ value: "after" }]);
    // catch / finally route through the same single send
    let finished = false;
    await c.unsafe("select fail").catch(() => "caught").finally(() => (finished = true));
    expect(finished).toBe(true);
  });

  it("a transaction holds one slot until it settles; its own queries don't wait for slots (no deadlock at a cap of 1)", async () => {
    const { client, s } = fakeClient();
    const c = guarded(client, 1);
    const events: string[] = [];
    const tx = c.begin(async (t) => {
      const inner = await (t as Fake).unsafe("select $1", ["inside"]);
      events.push("transaction done");
      return inner;
    });
    const outside = (async () => {
      const r = await c.unsafe("select $1", ["outside"]);
      events.push("top-level query done");
      return r;
    })();
    expect(await tx).toEqual([{ value: "inside" }]);
    expect(await outside).toEqual([{ value: "outside" }]);
    expect(events).toEqual(["transaction done", "top-level query done"]); // waited for the transaction's slot
    expect(s.peak).toBe(1);
  });

  it("everything else is the client's own (options, end)", async () => {
    const { client } = fakeClient();
    const c = guarded(client, 3);
    expect(c.options).toBe(client.options);
    expect(await c.end()).toBe("ended");
  });

  it("drizzle through the cap (and through the slow-query log, as lib/db/index.ts wires it): same rows, same transactions", async () => {
    const t = pgTable("t", { id: integer("id") });
    const { client, s } = fakeClient();
    const db = drizzle(withSlowQueryLog(guarded(client, 2) as unknown as AnyFn, 1e9) as never);
    // Selects use .values() (array rows mapped by drizzle); execute() uses plain rows.
    const rows = await Promise.all(Array.from({ length: 9 }, (_, i) => db.select({ id: t.id }).from(t).where(eq(t.id, i))));
    expect(rows).toEqual(Array.from({ length: 9 }, (_, i) => [{ id: i }]));
    expect(s.peak).toBe(2);
    expect(s.sent.every((q) => q.mode === "values" && q.sends >= 1)).toBe(true);
    const executed = await db.execute(sql`select ${"x"}::text as value`);
    expect([...executed]).toEqual([{ value: "x" }]);
    const inTx = await db.transaction(async (tx) => tx.select({ id: t.id }).from(t).where(eq(t.id, 5)));
    expect(inTx).toEqual([{ id: 5 }]);
    expect(s.transactions).toBe(1);
    // drizzle's own date/json parsers were installed on the client's real options
    expect(Object.keys(client.options.parsers)).toContain("1184");
  });
});
