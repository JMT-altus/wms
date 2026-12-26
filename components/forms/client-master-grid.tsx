"use client";

import * as React from "react";
import type { ClientMasterRow } from "@/lib/queries/client-kyc";
import type { EmployeeOption } from "@/lib/queries/employees";
import {
  CLIENT_GRID_COLUMNS,
  optionsFor,
  splitMulti,
  type ClientBulkOptions,
} from "@/lib/forms/client-bulk-columns";
import { updateClientProducts } from "@/app/(forms-module)/forms/client-kyc/actions";
import { MasterGrid, type GridCol } from "@/components/admin/master/master-grid";
import type { SaveResult } from "@/components/admin/master/inline-edit";
import type { EditValues } from "./kyc/record-edit-dialog";
import { KYC_ACCENT, KYC_ACCENT_SOFT } from "./kyc/tokens";

/**
 * Client Master — Grid View.
 *
 * The shared `MasterGrid` over this master's own columns. How the sheet
 * behaves — pinned columns, the two searches, save-as-you-go — lives there and
 * is the same on every master; what is here is which columns the Client Master
 * has and how a row of them is written back.
 *
 * The columns are `CLIENT_GRID_COLUMNS`, the same catalogue the Bulk Import
 * sheet and the .xlsx template read, so the sheet that creates clients and the
 * sheet that edits them cannot drift apart.
 *
 * The customer's PRIMARY contact and address are here too (marked primary,
 * else the oldest; the oldest address). Every other contact and address, and
 * all bank accounts, stay in their own masters.
 *
 * A row saves only the cells that changed, through the Customer Master's own
 * save (`saveClientChanges`): a field someone else changed meanwhile is
 * refused, not overwritten.
 */

/** The primary contact and address, as grid columns. */
const CONTACT_ADDRESS_COLUMNS: GridCol<ClientMasterRow>[] = [
  { key: "contactFirstName", label: "Contact First Name", width: 160, kind: "text", maxLength: 80, get: (r) => r.contactFirstName ?? "" },
  { key: "contactLastName", label: "Contact Last Name", width: 160, kind: "text", maxLength: 80, get: (r) => r.contactLastName ?? "" },
  { key: "contactNo", label: "Contact No", width: 140, kind: "text", maxLength: 40, get: (r) => r.contactNo ?? "" },
  { key: "contactEmail", label: "Contact Email", width: 200, kind: "text", maxLength: 200, get: (r) => r.contactEmail ?? "" },
  { key: "addressStreet", label: "Street Address", width: 220, kind: "text", maxLength: 200, get: (r) => r.addressStreet ?? "" },
  { key: "addressCity", label: "City", width: 140, kind: "text", maxLength: 120, get: (r) => r.addressCity ?? "" },
  { key: "addressPinCode", label: "Pin Code", width: 110, kind: "text", maxLength: 20, get: (r) => r.addressPinCode ?? "" },
];
const RECORD_KEYS = new Set(["focusedView", "isActive"]);

export type ClientGridCells = Record<string, string>;
type Cells = ClientGridCells;

const yesNo = (v: boolean) => (v ? "Yes" : "No");

/**
 * Every field the grid shows, as the strings the cells work in.
 *
 * Exported because the Credit Limit section edits the same client row through
 * a narrower set of columns: it builds these cells, overrides the two it
 * shows, and sends the result through `clientGridPayload` below. Rebuilding
 * the mapping there would be a second way to write a client that could drift
 * from this one.
 */
export function clientGridCells(r: ClientMasterRow): Cells {
  return {
    code: r.code ?? "",
    name: r.name,
    gstin: r.gstin ?? "",
    reference: r.reference ?? "",
    salesRep: r.salesRepName ?? "",
    grade: r.grade ?? "",
    tags: r.tags.join(", "),
    customerTypes: r.customerTypes.join(", "),
    industryTypes: r.industryTypes.join(", "),
    products: r.products.join(", "),
    panNo: r.panNo ?? "",
    msmeUdyamNo: r.msmeUdyamNo ?? "",
    gstRegistrationType: r.gstRegistrationType ?? "",
    state: r.state ?? "",
    tinNumber: r.tinNumber ?? "",
    testCertificateNeeded: yesNo(r.testCertificateNeeded),
    website: r.website ?? "",
    tcsApplicable: yesNo(r.tcsApplicable),
    paymentTerms: r.paymentTerms ?? "",
    freightCharges: r.freightCharges ?? "",
    creditDays: r.creditDays === null ? "" : String(r.creditDays),
    creditLimit: r.creditLimit ?? "",
    transporter: r.transporter ?? "",
    quantityDeviation: r.quantityDeviation ?? "",
    otherReferences: r.otherReferences ?? "",
    notes: r.notes ?? "",
    exportClient: r.exportClient ?? "",
    iecNumber: r.iecNumber ?? "",
    currency: r.currency ?? "",
    country: r.country ?? "",
    focusedView: yesNo(r.focusedView),
    isActive: r.isActive ? "Active" : "Inactive",
    contactFirstName: r.contactFirstName ?? "",
    contactLastName: r.contactLastName ?? "",
    contactNo: r.contactNo ?? "",
    contactEmail: r.contactEmail ?? "",
    addressStreet: r.addressStreet ?? "",
    addressCity: r.addressCity ?? "",
    addressPinCode: r.addressPinCode ?? "",
  };
}

/**
 * The cells of a sheet row that differ from the saved row, as the Customer
 * Master's save takes them. Client Number and Product Types are not among
 * them: one is never edited, the other has its own action.
 */
export function clientGridChanges(
  row: ClientMasterRow,
  cells: Cells,
  salesIdByName: Map<string, string>,
): { ok: true; changes: EditValues } | { ok: false; error: string } {
  const before = clientGridCells(row);
  const changes: EditValues = {};
  for (const [k, v] of Object.entries(cells)) {
    if (k === "code" || k === "products" || (before[k] ?? "") === v) continue;
    if (k === "salesRep") {
      const id = v.trim() ? salesIdByName.get(v.trim()) : "";
      if (id === undefined) return { ok: false, error: `${v} is not on the sales roster.` };
      changes.salesRepId = id;
    } else {
      changes[k] = v;
    }
  }
  return { ok: true, changes };
}

/**
 * The sheet row as `ClientMasterEditSchema` wants it.
 *
 * `city` is deliberately absent, not blank: the schema leaves the column alone
 * when the field is missing, which is what keeps a grid edit from wiping the
 * billing city the Address Book owns.
 */
export function clientGridPayload(c: Cells, salesIdByName: Map<string, string>) {
  // `Cells` is an open record, so every read is `string | undefined` — one
  // accessor rather than thirty `?? ""` tails.
  const g = (k: string) => c[k] ?? "";
  const num = (k: string) => g(k).replace(/,/g, "").trim();
  return {
    name: g("name"),
    gstin: g("gstin"),
    reference: g("reference"),
    salesRepId: g("salesRep") ? (salesIdByName.get(g("salesRep")) ?? null) : null,
    grade: g("grade") === "" ? null : g("grade"),
    customerTypes: splitMulti(g("customerTypes")),
    industryTypes: splitMulti(g("industryTypes")),
    tags: splitMulti(g("tags")),
    panNo: g("panNo"),
    msmeUdyamNo: g("msmeUdyamNo"),
    gstRegistrationType: g("gstRegistrationType"),
    state: g("state"),
    tinNumber: g("tinNumber"),
    testCertificateNeeded: g("testCertificateNeeded") === "Yes",
    website: g("website"),
    tcsApplicable: g("tcsApplicable") === "Yes",
    paymentTerms: g("paymentTerms"),
    freightCharges: g("freightCharges"),
    creditDays: num("creditDays"),
    creditLimit: num("creditLimit"),
    transporter: g("transporter"),
    quantityDeviation: g("quantityDeviation"),
    otherReferences: g("otherReferences"),
    notes: g("notes"),
    exportClient: g("exportClient"),
    iecNumber: g("iecNumber"),
    currency: g("currency"),
    country: g("country"),
    focusedView: g("focusedView") === "Yes",
    isActive: g("isActive") === "Active",
  };
}

export function ClientMasterGrid({
  clients,
  salesPeople,
  options,
  toolbar,
  saveChanges,
  canSetActive = true,
}: {
  clients: ClientMasterRow[];
  salesPeople: EmployeeOption[];
  /** The same option lists the Bulk Import sheet and the KYC form read. */
  options: ClientBulkOptions;
  /** The view switch, rendered in the sheet's header bar. */
  toolbar?: React.ReactNode;
  /** The Customer Master's save: these changed fields of this customer. */
  saveChanges: (row: ClientMasterRow, changes: EditValues) => Promise<SaveResult>;
  /** False: the Active column is shown but cannot be edited — only admins activate or deactivate. */
  canSetActive?: boolean;
}) {
  const salesIdByName = React.useMemo(
    () => new Map(salesPeople.map((e) => [e.name, e.id])),
    [salesPeople],
  );

  const columns = React.useMemo<GridCol<ClientMasterRow>[]>(() => {
    // Sales Co-ordinator is a roster, not a lookup list, so it is the one
    // column the bulk loader can't fill for this screen. Same names the
    // dialog's picker offers.
    const bag: ClientBulkOptions = { ...options, salesPeople: salesPeople.map((e) => e.name) };
    const own = CLIENT_GRID_COLUMNS.filter((c) => c.key !== "name").map(
      (c): GridCol<ClientMasterRow> => ({
        key: c.key,
        label: c.label,
        width: c.width,
        kind: c.kind,
        freeText: c.freeText,
        maxLength: c.maxLength,
        options: c.optionKey ? optionsFor(c, bag) : undefined,
        get: (r) => clientGridCells(r)[c.key] ?? "",
        ...(c.key === "isActive" && !canSetActive && { readOnly: true }),
      }),
    );

    return [
      // Company leads and stays pinned: a sheet this wide is unusable if
      // scrolling right loses the name of the row you're in. The Client
      // Number pins beside it and is never edited — it is issued once, and
      // every other screen refers to it.
      {
        key: "name",
        label: "Company",
        width: 220,
        kind: "text",
        maxLength: 200,
        frozen: true,
        get: (r) => clientGridCells(r).name ?? "",
      },
      {
        key: "code",
        label: "Client Number",
        width: 130,
        kind: "text",
        frozen: true,
        readOnly: true,
        mono: true,
        get: (r) => clientGridCells(r).code ?? "",
      },
      ...own.filter((c) => !RECORD_KEYS.has(c.key)),
      ...CONTACT_ADDRESS_COLUMNS,
      ...own.filter((c) => RECORD_KEYS.has(c.key)),
    ];
  }, [options, salesPeople, canSetActive]);

  /**
   * Write one row: the cells that changed, and only those.
   *
   * Two actions, because Product Types are `customer_product_map` rows rather
   * than a column on the client — and only when they actually changed, so a
   * credit-limit edit stays one write. They are independent, not one
   * transaction, so the row is reported saved only when both come back clean.
   * The sheet never claims more than the server took. The sheet refreshes
   * the page itself after a clean save.
   */
  const save = React.useCallback(
    async (row: ClientMasterRow, cells: Cells): Promise<SaveResult> => {
      const diff = clientGridChanges(row, cells, salesIdByName);
      if (!diff.ok) return diff;
      const nextProducts = splitMulti(cells.products ?? "");
      const productsChanged =
        nextProducts.length !== row.products.length ||
        nextProducts.some((p, i) => p !== row.products[i]);

      const results = await Promise.all([
        ...(Object.keys(diff.changes).length > 0 ? [saveChanges(row, diff.changes)] : []),
        ...(productsChanged ? [updateClientProducts(row.id, nextProducts)] : []),
      ]);
      const bad = results.find((r) => !r.ok);
      if (bad && !bad.ok) return { ok: false, error: bad.error };
      return { ok: true };
    },
    [saveChanges, salesIdByName],
  );

  return (
    <MasterGrid
      rows={clients}
      columns={columns}
      title="Client Master"
      primaryKey="name"
      primarySearchLabel="Search company"
      accent={KYC_ACCENT}
      accentSoft={KYC_ACCENT_SOFT}
      toolbar={toolbar}
      save={save}
      noun="clients"
      pageSize={100}
    />
  );
}
