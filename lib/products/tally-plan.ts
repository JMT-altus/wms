/**
 * Decides what an import would do, against a snapshot of the current Product
 * Master. Pure — the preview and the import use the same function, so what an
 * admin confirms is what gets written.
 *
 * Rules:
 *  - The Tally GUID identifies a record. A renamed item stays the same product.
 *  - A record that exists without that GUID and has the same name is a
 *    CONFLICT: it was created by hand and is left exactly as it is.
 *  - On re-import a field changes only if it still holds what the last import
 *    wrote (or is blank). A manual edit wins.
 *  - Active/inactive is set when a product is created and never again.
 */
import { extractFromName, REVIEW_TOKENS } from "./extract";
import type { TallyItem, TallyNode, TallyWorkbook } from "./tally-parse";

export interface Snapshot {
  categories: { id: string; name: string; parentId: string | null; tallyGuid: string | null }[];
  stockCategories: { id: string; name: string; parentId: string | null; tallyGuid: string }[];
  products: (Record<FieldKey, unknown> & { id: string; name: string; code: string | null; tallyGuid: string | null })[];
  skus: { id: string; productId: string; skuCode: string; tallyItemName: string | null; uom: string; tallyGuid: string | null }[];
  records: { tallyGuid: string; productId: string | null; applied: Record<string, unknown> }[];
}

/** Product fields an import may write. */
export const IMPORT_FIELDS = [
  "name", "tallyName", "categoryId", "stockCategoryId", "description", "alias", "mailingName",
  "hsnCode", "hsnDescription", "gstApplicable", "gstSupplyType", "brand", "hp", "powerRating", "flangeType", "attributes",
] as const;
export type FieldKey = (typeof IMPORT_FIELDS)[number];
export type Fields = Record<FieldKey, unknown>;

export interface NodeOp { id: string; guid: string; name: string; parentId: string | null; action: "create" | "link" | "update" | "unchanged" }
export interface SkuCreate { id: string; productId: string; skuCode: string; uom: string; tallyItemName: string; tallyGuid: string; isActive: boolean }
export interface ProductCreate extends Fields { id: string; code: string; tallyGuid: string; isActive: boolean }
export interface ProductUpdate { id: string; set: Partial<Fields>; sku?: { id: string; set: { tallyItemName?: string; uom?: string } } }
export interface Note { row: number; name: string; reason: string }

export interface ImportPlan {
  stockCategories: NodeOp[];
  categories: NodeOp[];
  create: ProductCreate[];
  update: ProductUpdate[];
  newSkus: SkuCreate[];
  records: { tallyGuid: string; productId: string; raw: Record<string, unknown>; applied: Record<string, unknown> }[];
  unchanged: number;
  skipped: Note[];
  conflicts: Note[];
  rejected: Note[];
  /** Imported, but worth a look. */
  warnings: Note[];
  /** Manually edited fields an import left alone. */
  keptEdits: Note[];
  brandReview: Record<string, number>;
  total: number;
}

const lower = (s: unknown) => String(s ?? "").trim().toLowerCase();
/** The Sales Order matcher's key: letters and digits only. */
const matchKey = (s: unknown) => lower(s).replace(/[^a-z0-9]/g, "");
const same = (a: unknown, b: unknown) => norm(a) === norm(b);
function norm(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "object") return JSON.stringify(Object.entries(v as object).sort(([a], [b]) => a.localeCompare(b)));
  return String(v);
}
const blank = (v: unknown) => norm(v) === "" || norm(v) === "[]";

/** Parents before children. A node whose parent is missing or cyclic is attached to the top. */
export function orderNodes(nodes: TallyNode[], warn: (name: string, reason: string) => void): TallyNode[] {
  const byName = new Map(nodes.map((n) => [lower(n.name), n]));
  const done = new Set<string>();
  const open = new Set<string>();
  const out: TallyNode[] = [];
  const visit = (n: TallyNode) => {
    const k = lower(n.name);
    if (done.has(k)) return;
    open.add(k);
    let parent = n.parent ? byName.get(lower(n.parent)) : undefined;
    if (n.parent && !parent) warn(n.name, `Parent "${n.parent}" is not in the file; placed at the top level.`);
    if (parent && open.has(lower(parent.name))) {
      warn(n.name, `Parent "${n.parent}" makes a loop; placed at the top level.`);
      parent = undefined;
    }
    if (parent) visit(parent);
    open.delete(k);
    done.add(k);
    out.push({ ...n, parent: parent?.name ?? null });
  };
  nodes.forEach(visit);
  return out;
}

function planNodes(
  nodes: TallyNode[],
  existing: { id: string; name: string; parentId: string | null; tallyGuid: string | null }[],
  newId: () => string,
  plan: ImportPlan,
  what: string,
): { ops: NodeOp[]; idByName: Map<string, string> } {
  const ops: NodeOp[] = [];
  const idByName = new Map<string, string>();
  const byGuid = new Map(existing.filter((c) => c.tallyGuid).map((c) => [c.tallyGuid!, c]));
  const claimed = new Set<string>();
  const note = (name: string, reason: string) => plan.warnings.push({ row: 0, name, reason: `${what}: ${reason}` });
  const valid = nodes.filter((n) => {
    if (n.guid && n.name) return true;
    note(n.name || "(no name)", "has no name or GUID; not imported.");
    return false;
  });
  for (const n of orderNodes(valid, note)) {
    const parentId = n.parent ? (idByName.get(lower(n.parent)) ?? null) : null;
    let hit = byGuid.get(n.guid);
    let action: NodeOp["action"];
    if (hit) action = hit.name === n.name && hit.parentId === parentId ? "unchanged" : "update";
    else {
      // A hand-made category of the same name under the same parent is this group: adopt it, keep its details.
      hit = existing.find((c) => !c.tallyGuid && !claimed.has(c.id) && lower(c.name) === lower(n.name) && c.parentId === parentId);
      action = hit ? "link" : "create";
    }
    const id = hit?.id ?? newId();
    claimed.add(id);
    idByName.set(lower(n.name), id);
    ops.push({ id, guid: n.guid, name: n.name, parentId, action });
  }
  return { ops, idByName };
}

function itemFields(it: TallyItem, categoryId: string | null, stockCategoryId: string | null): Fields {
  const x = extractFromName(it.name, it.group);
  return {
    name: it.name,
    tallyName: it.name,
    categoryId,
    stockCategoryId,
    description: it.description,
    alias: it.alias,
    mailingName: it.mailingName,
    hsnCode: it.hsnCode,
    hsnDescription: it.hsnDescription,
    gstApplicable: it.gstApplicable,
    gstSupplyType: it.gstSupplyType,
    brand: x.brand,
    hp: x.hp === null ? null : Number(x.hp).toFixed(2),
    powerRating: x.powerRating,
    flangeType: x.flangeType,
    attributes: x.attributes,
  };
}

const uomOf = (it: TallyItem) => it.uom ?? "Nos";

export function planImport(wb: TallyWorkbook, snap: Snapshot, newId: () => string = () => crypto.randomUUID()): ImportPlan {
  const plan: ImportPlan = {
    stockCategories: [], categories: [], create: [], update: [], newSkus: [], records: [],
    unchanged: 0, skipped: [], conflicts: [], rejected: [], warnings: [], keptEdits: [], brandReview: {}, total: wb.items.length,
  };
  const groups = planNodes(wb.groups, snap.categories, newId, plan, "Stock group");
  const cats = planNodes(wb.categories, snap.stockCategories, newId, plan, "Stock category");
  plan.categories = groups.ops;
  plan.stockCategories = cats.ops;

  const productByGuid = new Map(snap.products.filter((p) => p.tallyGuid).map((p) => [p.tallyGuid!, p]));
  const recordByGuid = new Map(snap.records.map((r) => [r.tallyGuid, r]));
  const skuByGuid = new Map(snap.skus.filter((s) => s.tallyGuid).map((s) => [s.tallyGuid!, s]));
  /** Names already held by rows that did not come from this GUID. */
  const takenNames = new Map<string, string>();
  for (const p of snap.products) for (const v of [p.name, p.tallyName]) if (matchKey(v)) takenNames.set(matchKey(v), p.tallyGuid ?? "manual");
  for (const s of snap.skus) if (matchKey(s.tallyItemName)) takenNames.set(matchKey(s.tallyItemName), s.tallyGuid ?? "manual");
  const manualNames = new Set<string>();
  for (const p of snap.products) if (!p.tallyGuid) for (const v of [p.name, p.tallyName]) if (lower(v)) manualNames.add(lower(v));
  for (const s of snap.skus) if (!s.tallyGuid && lower(s.tallyItemName)) manualNames.add(lower(s.tallyItemName));

  const codes = new Set([...snap.products.map((p) => lower(p.code)), ...snap.skus.map((s) => lower(s.skuCode))].filter(Boolean));
  const codeFor = (guid: string) => {
    let code = `TLY-${guid.slice(-8).toUpperCase()}`;
    if (codes.has(lower(code))) code = `TLY-${guid.toUpperCase()}`;
    codes.add(lower(code));
    return code;
  };

  const seenGuid = new Set<string>();
  const seenName = new Set<string>();
  const seenKey = new Map<string, string>();

  for (const it of wb.items) {
    const note = (reason: string): Note => ({ row: it.row, name: it.name, reason });
    if (!it.name.trim() || !it.guid) { plan.rejected.push(note("Missing item name or GUID.")); continue; }
    if (it.name.length > 200) { plan.rejected.push(note("Item name is longer than 200 characters.")); continue; }
    if (seenGuid.has(it.guid)) { plan.skipped.push(note("The same GUID appears earlier in the file.")); continue; }
    if (seenName.has(lower(it.name))) { plan.rejected.push(note("The same item name appears earlier in the file under another GUID.")); continue; }
    seenGuid.add(it.guid);
    seenName.add(lower(it.name));

    const categoryId = it.group ? (groups.idByName.get(lower(it.group)) ?? null) : null;
    const stockCategoryId = it.category ? (cats.idByName.get(lower(it.category)) ?? null) : null;
    const fields = itemFields(it, categoryId, stockCategoryId);
    const existing = productByGuid.get(it.guid);

    if (!existing) {
      if (manualNames.has(lower(it.name))) {
        plan.conflicts.push(note("A product or SKU created by hand already has this name. It was not changed, and the Tally item was not imported."));
        continue;
      }
    }

    const twin = seenKey.get(matchKey(it.name)) ?? (() => {
      const owner = takenNames.get(matchKey(it.name));
      return owner && owner !== it.guid ? "an existing record" : undefined;
    })();
    if (twin) plan.warnings.push(note(`Sales Order matching cannot tell this from ${twin === "an existing record" ? twin : `"${twin}"`} (same letters and digits); such a line will be held as ambiguous.`));
    seenKey.set(matchKey(it.name), it.name);

    if (it.group && !categoryId) plan.warnings.push(note(`Stock group "${it.group}" is not in the file; imported without a category.`));
    if (!it.group) plan.warnings.push(note("Sits directly under Primary; imported without a category."));
    if (it.category && !stockCategoryId) plan.warnings.push(note(`Stock category "${it.category}" is not in the file.`));
    if (!it.uom) plan.warnings.push(note('No unit in Tally; the SKU uses the default "Nos".'));
    if (it.hsnCode && !/^\d+$/.test(it.hsnCode)) plan.warnings.push(note(`HSN code "${it.hsnCode}" has non-digit characters; stored as given.`));
    for (const t of REVIEW_TOKENS) if (new RegExp(`\\b${t}\\b`, "i").test(it.name) && !fields.brand) plan.brandReview[t] = (plan.brandReview[t] ?? 0) + 1;

    if (!existing) {
      // Items Tally itself files under a "Cancelled" group arrive switched off.
      const isActive = !/cancel+ed/i.test(it.group ?? "");
      if (!isActive) plan.warnings.push(note(`In the group "${it.group}"; imported as inactive.`));
      const id = newId();
      const code = codeFor(it.guid);
      plan.create.push({ ...fields, id, code, tallyGuid: it.guid, isActive });
      plan.newSkus.push({ id: newId(), productId: id, skuCode: code, uom: uomOf(it), tallyItemName: it.name, tallyGuid: it.guid, isActive });
      plan.records.push({ tallyGuid: it.guid, productId: id, raw: it.raw, applied: { ...fields, uom: uomOf(it) } });
      continue;
    }

    const last = recordByGuid.get(it.guid)?.applied ?? {};
    const set: Partial<Fields> = {};
    const applied: Record<string, unknown> = { ...last };
    const kept: string[] = [];
    for (const k of IMPORT_FIELDS) {
      const now = existing[k];
      const next = fields[k];
      // A blank in the export never wipes what is there.
      if (blank(next)) continue;
      applied[k] = next;
      if (same(now, next)) continue;
      if (blank(now) && blank(last[k])) set[k] = next;
      else if (same(now, last[k])) set[k] = next;
      else if (!same(next, last[k])) kept.push(k);
    }
    const sku = skuByGuid.get(it.guid);
    const skuSet: { tallyItemName?: string; uom?: string } = {};
    if (sku) {
      if (sku.tallyItemName !== it.name && same(sku.tallyItemName, last.tallyName)) skuSet.tallyItemName = it.name;
      if (it.uom && sku.uom !== it.uom && same(sku.uom, last.uom)) skuSet.uom = it.uom;
      applied.uom = uomOf(it);
    } else {
      plan.newSkus.push({ id: newId(), productId: existing.id, skuCode: codeFor(it.guid), uom: uomOf(it), tallyItemName: it.name, tallyGuid: it.guid, isActive: true });
    }
    if (kept.length) plan.keptEdits.push(note(`Kept the manual value of: ${kept.join(", ")}.`));
    const skuChanged = Object.keys(skuSet).length > 0;
    if (Object.keys(set).length || skuChanged || !sku) plan.update.push({ id: existing.id, set, ...(sku && skuChanged ? { sku: { id: sku.id, set: skuSet } } : {}) });
    else plan.unchanged++;
    plan.records.push({ tallyGuid: it.guid, productId: existing.id, raw: it.raw, applied });
  }
  return plan;
}

/** The counts an admin sees. Every source item is in exactly one of them. */
export function summarise(plan: ImportPlan) {
  const nodes = (ops: NodeOp[]) => ({
    total: ops.length,
    create: ops.filter((o) => o.action === "create").length,
    link: ops.filter((o) => o.action === "link").length,
    update: ops.filter((o) => o.action === "update").length,
    unchanged: ops.filter((o) => o.action === "unchanged").length,
  });
  return {
    totalItems: plan.total,
    created: plan.create.length,
    updated: plan.update.length,
    unchanged: plan.unchanged,
    skipped: plan.skipped.length,
    conflicts: plan.conflicts.length,
    rejected: plan.rejected.length,
    failed: 0,
    skusCreated: plan.newSkus.length,
    categories: nodes(plan.categories),
    stockCategories: nodes(plan.stockCategories),
    warnings: plan.warnings.length,
    keptEdits: plan.keptEdits.length,
    brandReview: plan.brandReview,
  };
}
export type ImportSummary = ReturnType<typeof summarise>;
