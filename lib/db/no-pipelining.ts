/**
 * Never hand postgres-js more operations at once than its pool has connections.
 *
 * ── Why this exists ──
 *
 * When every pooled connection is in use, postgres-js does not wait: it
 * PIPELINES the next query onto a connection that is still running a
 * parameterless one (pool `handler` → `go(busy.shift(), query)`), sending it
 * before the earlier query's reply has arrived. That is safe against a plain
 * Postgres server, but this app talks to Supabase's TRANSACTION-mode pooler,
 * which hands the server connection to someone else at the end of every
 * statement. A pipelined query can then be answered with another query's rows,
 * or never answered at all. Both were observed on Incentive Management's
 * Overview, whose fan-out (seven categories at once) overruns the 18
 * connections: its programme list came back as a readiness check's single
 * `true` (so the next query was sent with programme id `true` and failed), and
 * on another visit a query never returned and the page stayed on its loading
 * screen.
 *
 * postgres-js has no switch that turns pipelining off safely: `max_pipeline`
 * 0 or 1 stops `sql.begin()` from ever getting its connection. So the cap is
 * applied here instead: at most `limit` queries and transactions are with
 * postgres-js at any moment. While fewer operations are in flight than it has
 * connections, a new query always finds a free connection, and is never
 * pipelined. Anything beyond waits here, in order, for a slot.
 *
 * ── What it does not change ──
 *
 * The queries, their parameters, their results and their errors are exactly
 * postgres-js's own. A query still runs only when it is awaited (nothing is
 * sent for a query that is built and dropped). Queries INSIDE a transaction
 * use the transaction's own connection, as before, and are not counted again:
 * the transaction holds one slot from BEGIN to COMMIT, as it holds one
 * connection. Below the cap nothing waits.
 */
type AnyFn = (...args: unknown[]) => unknown;

/** A first-come, first-served counter of `limit` slots. */
export function slots(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`slots: limit must be a positive integer, got ${limit}`);
  let active = 0;
  const waiting: (() => void)[] = [];
  const acquire = (): Promise<void> => {
    if (active < limit) {
      active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => waiting.push(resolve));
  };
  // A freed slot passes straight to the longest waiter (the count stays the same), otherwise it is returned.
  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active--;
  };
  return {
    /** Runs `fn` once a slot is free, and frees the slot when what it returns has settled. */
    async run<T>(fn: () => T | PromiseLike<T>): Promise<Awaited<T>> {
      await acquire();
      try {
        return await fn();
      } finally {
        release();
      }
    },
    get active() {
      return active;
    },
    get waiting() {
      return waiting.length;
    },
  };
}

/**
 * `client` with at most `limit` of its top-level queries (`unsafe`, which is how drizzle sends every query) and
 * transactions (`begin`) in flight at once. Everything else is the client's own.
 */
export function withoutPipelining<T extends AnyFn>(client: T, limit: number): T {
  const gate = slots(limit);
  const unsafe = (...args: unknown[]) => {
    const query = (client as unknown as { unsafe: AnyFn }).unsafe(...args) as PromiseLike<unknown> & Record<string, AnyFn>;
    // postgres-js builds a query lazily and sends it when it is first awaited: the same here, once a slot is free.
    let result: Promise<unknown> | null = null;
    const run = () => (result ??= gate.run(() => query));
    const deferred = {
      // The result shapes drizzle asks for, set before the query is sent (exactly as on the query itself).
      values() {
        query.values!();
        return deferred;
      },
      raw() {
        query.raw!();
        return deferred;
      },
      execute() {
        void run();
        return deferred;
      },
      cancel() {
        return query.cancel!();
      },
      then<A = unknown, B = never>(onFulfilled?: ((v: unknown) => A | PromiseLike<A>) | null, onRejected?: ((e: unknown) => B | PromiseLike<B>) | null) {
        return run().then(onFulfilled, onRejected);
      },
      catch<B = never>(onRejected?: ((e: unknown) => B | PromiseLike<B>) | null) {
        return run().catch(onRejected);
      },
      finally(onFinally?: (() => void) | null) {
        return run().finally(onFinally);
      },
    };
    return deferred;
  };
  const begin = (...args: unknown[]) => gate.run(() => (client as unknown as { begin: AnyFn }).begin(...args) as PromiseLike<unknown>);
  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "unsafe") return unsafe;
      if (prop === "begin") return begin;
      return Reflect.get(target, prop, receiver);
    },
  });
}
