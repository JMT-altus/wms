/**
 * Tally Stock Item Master → Product Master.
 *
 *   dry run (default, reads only):
 *     tsx --env-file=.env.local scripts/product-master/import-tally.ts
 *   local development database (PGlite in a folder, built from the migrations):
 *     tsx scripts/product-master/import-tally.ts --dev=<folder> [--apply]
 *   real database, after the dry run has been approved:
 *     … import-tally.ts --migrate --apply --confirm-host=<database host>
 *   remove what an import created (same confirmation):
 *     … import-tally.ts --undo --confirm-host=<database host>
 *
 * Options: --file=<xlsx>  --out=<folder for the report and the backup>
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import * as XLSX from "xlsx";
import { parseTallyWorkbook } from "@/lib/products/tally-parse";
import { planImport, summarise, type Snapshot } from "@/lib/products/tally-plan";

const arg = (n: string) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const flag = (n: string) => process.argv.includes(`--${n}`);
const root = resolve(__dirname, "../..");
const file = arg("file") ?? resolve(root, "../Attendance master/Stock Item Master from TallyDB.xlsx");
const out = arg("out") ?? resolve(root, "../Attendance master/import-reports");
const migrationSql = (n: string) => readFileSync(resolve(root, "db/migrations", n), "utf8");

/** Rows of a query, whichever driver is behind it. */
type Run = (text: string) => Promise<Record<string, unknown>[]>;

const BACKUP_TABLES = ["product_categories", "products", "product_skus", "customer_product_map", "import_batches", "tally_group_mappings"];

const camel = (r: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k.replace(/_([a-z])/g, (_, c) => c.toUpperCase()), v]));

/** A snapshot that also works on a database 0149 has not reached (absent columns read as null). */
async function rawSnapshot(run: Run, migrated: boolean): Promise<Snapshot> {
  const rows = async (t: string) => (await run(`select * from ${t}`)).map(camel);
  return {
    categories: (await rows("product_categories")).map((c) => ({ ...c, tallyGuid: c.tallyGuid ?? null })),
    stockCategories: migrated ? await rows("tally_stock_categories") : [],
    products: (await rows("products")).map((p) => ({ ...p, tallyGuid: p.tallyGuid ?? null })),
    skus: (await rows("product_skus")).map((s) => ({ ...s, tallyGuid: s.tallyGuid ?? null })),
    records: migrated ? await rows("product_tally_records") : [],
  } as unknown as Snapshot;
}

async function main() {
  const dev = arg("dev");
  const apply = flag("apply");
  const undo = flag("undo");

  const wb = parseTallyWorkbook(XLSX, readFileSync(file));
  console.log("File:", file);
  console.table(wb.sheets);
  if (wb.errors.length) throw new Error(wb.errors.join(" "));

  let run: Run;
  let exec: (text: string) => Promise<unknown>;
  let db: unknown;
  let close: () => Promise<void>;
  let host: string;

  if (dev) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { pg_trgm } = await import("@electric-sql/pglite/contrib/pg_trgm");
    const { drizzle } = await import("drizzle-orm/pglite");
    const fresh = !existsSync(resolve(dev, "PG_VERSION"));
    mkdirSync(dev, { recursive: true });
    const pg = new PGlite({ dataDir: dev, extensions: { pg_trgm } });
    run = async (t) => (await pg.query<Record<string, unknown>>(t)).rows;
    exec = (t) => pg.exec(t);
    db = drizzle(pg);
    close = () => pg.close();
    host = "local-pglite";
    if (fresh) {
      await pg.exec("create table employees (id uuid primary key default gen_random_uuid(), name text)");
      await pg.exec(migrationSql("0081_master_data.sql"));
      await pg.exec(migrationSql("0083_masters_module.sql"));
    }
  } else {
    const postgres = (await import("postgres")).default;
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set.");
    host = new URL(url).hostname;
    const client = postgres(url, { prepare: false, max: 1 });
    run = async (t) => [...(await client.unsafe(t))];
    exec = (t) => client.unsafe(t);
    db = drizzle(client);
    close = () => client.end();
    if ((apply || undo || flag("migrate")) && arg("confirm-host") !== host) {
      await close();
      throw new Error(`Refusing to write. Re-run with --confirm-host=${host} once you have approved the dry run.`);
    }
    // Without --apply/--undo/--migrate the whole session cannot write.
    if (!apply && !undo && !flag("migrate")) await client.unsafe("set session characteristics as transaction read only");
  }

  try {
    console.log("Target:", host, apply ? "(APPLY)" : undo ? "(UNDO)" : "(dry run, nothing is written)");
    const isMigrated = async () => (await run("select to_regclass('public.product_tally_records')::text t"))[0]!.t !== null;
    mkdirSync(out, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");

    if (apply || undo || flag("migrate")) {
      const backup: Record<string, unknown[]> = {};
      for (const t of BACKUP_TABLES) backup[t] = await run(`select * from ${t}`);
      const path = resolve(out, `backup-${host}-${stamp}.json`);
      writeFileSync(path, JSON.stringify(backup, null, 1));
      console.log("Backup:", path, Object.fromEntries(Object.entries(backup).map(([k, v]) => [k, v.length])));
    }

    if (undo) {
      const referenced = await run(`
        select count(*)::int n from customer_product_map m join products p on p.id = m.product_id where p.tally_guid is not null`);
      if (Number(referenced[0]!.n) > 0) throw new Error("Imported products are linked to customers; deactivate them instead.");
      if ((await run("select to_regclass('public.tally_documents')::text t"))[0]!.t !== null) {
        const used = await run(`
          select count(*)::int n from tally_documents d, jsonb_array_elements(d.lines) l
          join products p on p.id::text = l->>'productId' where p.tally_guid is not null`);
        if (Number(used[0]!.n) > 0) throw new Error("Imported products are on Sales Orders or documents; deactivate them instead.");
      }
      await exec(`begin;
        delete from product_skus where tally_guid is not null;
        delete from product_tally_records;
        delete from products where tally_guid is not null;
        delete from product_categories c where c.tally_guid is not null
          and c.created_at >= (select min(created_at) from import_batches where source = 'tally' and target = 'products' and status = 'applied');
        delete from tally_stock_categories;
        commit;`);
      console.log("Imported rows removed.");
      return;
    }

    if (flag("migrate") || (dev && !(await isMigrated()))) {
      await exec(`begin;\n${migrationSql("0149_product_master_tally.sql")}\ncommit;`);
      console.log("Migration 0149 applied.");
    }

    const migrated = await isMigrated();
    const plan = planImport(wb, await rawSnapshot(run, migrated));
    const summary = summarise(plan);
    console.log("Migration 0149:", migrated ? "applied" : "NOT applied on this database");
    console.log(JSON.stringify(summary, null, 2));

    let applied: typeof summary | null = null;
    if (apply) {
      if (!migrated) throw new Error("Apply migration 0149 first (--migrate).");
      const { applyImport } = await import("@/lib/products/tally-apply");
      const res = await applyImport(db as never, wb, { actorId: null, fileName: "Stock Item Master from TallyDB.xlsx" });
      applied = res.summary;
      console.log("Applied:", JSON.stringify(applied));
    }

    const report = resolve(out, `${apply ? "import" : "dry-run"}-${host}-${stamp}.json`);
    writeFileSync(report, JSON.stringify({ host, applied: apply, summary: applied ?? summary, conflicts: plan.conflicts, rejected: plan.rejected, skipped: plan.skipped, keptEdits: plan.keptEdits, warnings: plan.warnings }, null, 1));
    console.log("Report:", report);

    if (migrated) {
      const [counts] = await run(`select
        (select count(*)::int from products where tally_guid is not null) tally_products,
        (select count(*)::int from products) products,
        (select count(*)::int from product_skus where tally_guid is not null) tally_skus,
        (select count(*)::int from product_categories where tally_guid is not null) tally_groups,
        (select count(*)::int from tally_stock_categories) stock_categories,
        (select count(*)::int from product_tally_records) records`);
      console.log("In the database now:", counts);
      // Reconcile: every source GUID against what is stored, name by name.
      const stored = new Map((await run("select p.tally_guid g, p.tally_name n, c.name cat, s.tally_item_name sn from products p left join product_categories c on c.id = p.category_id left join product_skus s on s.tally_guid = p.tally_guid where p.tally_guid is not null")).map((r) => [r.g as string, r]));
      let matched = 0;
      const bad: string[] = [];
      for (const it of wb.items) {
        const r = stored.get(it.guid);
        if (r && r.n === it.name && r.sn === it.name && (r.cat ?? null) === it.group) matched++;
        else bad.push(it.name);
      }
      console.log(`Reconciliation: ${matched} of ${wb.items.length} source items match name, SKU and group exactly; ${bad.length} do not.`, bad.slice(0, 5));
    }
  } finally {
    await close();
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
