"use client";

import * as React from "react";
import { Eye, EyeOff, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { deleteAsset, revealAssetPassword, saveAsset } from "@/app/(app)/hr/assets/actions";
import { ASSET_TYPES } from "@/lib/hr/admin/assets";
import { fmtDate } from "@/lib/dates";
import { confirmToast } from "@/lib/confirm";
import { fireToast } from "@/lib/toast";
import { HR_GRADIENT } from "./gradient";
import { badge, badgeTone, btnIcon, btnPrimary, card, field, label, td, th } from "../ui";
import { FormModal, useAction } from "./modal";

export interface Asset {
  id: string;
  code: string;
  assetName: string;
  make: string;
  model: string;
  serialNo: string;
  location: string;
  description: string;
  specifications: string;
  warrantyTill: string;
  underAmc: boolean;
  vendorName: string;
  issuedToId: string;
  issuedTo: string;
  notes: string;
  username: string;
  hasPassword: boolean;
  files: { field: string; name: string; url: string | null }[];
}

export function AssetRegister({ assets, people }: { assets: Asset[]; people: { id: string; name: string }[] }) {
  const [query, setQuery] = React.useState("");
  const [type, setType] = React.useState("");
  const [to, setTo] = React.useState("");
  const [editing, setEditing] = React.useState<Asset | "new" | null>(null);
  const { busy, run } = useAction();
  const q = query.trim().toLowerCase();
  const rows = assets.filter(
    (a) =>
      (!type || a.assetName === type) &&
      (!to || (to === "none" ? !a.issuedToId : a.issuedToId === to)) &&
      (!q || [a.code, a.make, a.model, a.serialNo, a.issuedTo, a.assetName].some((v) => v.toLowerCase().includes(q))),
  );
  const holders = [...new Map(assets.filter((a) => a.issuedToId).map((a) => [a.issuedToId, a.issuedTo])).entries()];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([
          ["Total assets", assets.length, "#3B64FF"],
          ["Issued", assets.filter((a) => a.issuedToId).length, "#369ACA"],
          ["Not issued", assets.filter((a) => !a.issuedToId).length, "#0CB0FB"],
          ["Under AMC", assets.filter((a) => a.underAmc).length, "#107FE4"],
        ] as const).map(([name, value, colour]) => (
          <li key={name} className={`${card} relative overflow-hidden px-4 py-3`}>
            <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: colour }} />
            <span className="block text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-subtle">{name}</span>
            <span className="mt-0.5 block text-[24px] font-bold leading-tight tabular-nums text-ink-strong">{value}</span>
          </li>
        ))}
      </ul>

      <div className={`${card} flex flex-wrap items-center gap-2 p-3`}>
        <span className="relative min-w-0 flex-1 basis-[220px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search code, make, serial, person" placeholder="Search code, make, serial, person..." value={query} onChange={(e) => setQuery(e.target.value)} className={`${field} !mt-0 !py-2 pl-9`} />
        </span>
        <select aria-label="Asset type" className={`${field} !mt-0 !py-2 !w-auto max-w-full max-sm:min-w-0 max-sm:flex-1 max-sm:basis-[140px]`} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">All assets</option>
          {Object.keys(ASSET_TYPES).map((t) => <option key={t}>{t}</option>)}
        </select>
        <select aria-label="Issued to" className={`${field} !mt-0 !py-2 !w-auto max-w-full max-sm:min-w-0 max-sm:flex-1 max-sm:basis-[140px]`} value={to} onChange={(e) => setTo(e.target.value)}>
          <option value="">Issued to: anyone</option>
          <option value="none">Not issued</option>
          {holders.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <button type="button" className={`${btnPrimary} max-sm:w-full`} style={{ background: HR_GRADIENT }} onClick={() => setEditing("new")}><Plus size={15} aria-hidden /> Add asset</button>
      </div>

      <div className={`${card} table-scroll overflow-x-auto`}>
        <table className="w-full min-w-[900px]">
          <thead>
            <tr>{["S. No.", "Asset Code", "Asset Name", "Make / Model", "Serial No", "Location", "Issued To", "Warranty", "AMC", "Actions"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((a, i) => (
              <tr key={a.id} className="transition-colors hover:bg-[#F8FCFF]">
                <td className={`${td} tabular-nums !text-ink-subtle`}>{i + 1}</td>
                <td className={`${td} whitespace-nowrap font-semibold`}>{a.code}</td>
                <td className={td}>{a.assetName}</td>
                <td className={td}>{[a.make, a.model].filter(Boolean).join(" ") || "-"}</td>
                <td className={`${td} whitespace-nowrap`}>{a.serialNo || "-"}</td>
                <td className={td}>{a.location || "-"}</td>
                <td className={td}>{a.issuedTo ? a.issuedTo : <span className={`${badge} ${badgeTone.amber}`}>Not Issued</span>}</td>
                <td className={`${td} whitespace-nowrap`}>{a.warrantyTill ? fmtDate(a.warrantyTill) : "-"}</td>
                <td className={td}><span className={`${badge} ${a.underAmc ? badgeTone.green : badgeTone.grey}`}>{a.underAmc ? "Yes" : "No"}</span></td>
                <td className={td}>
                  <span className="flex gap-1">
                    <button type="button" className={btnIcon} aria-label={`Edit ${a.code}`} onClick={() => setEditing(a)}><Pencil size={14} /></button>
                    <button type="button" className={`${btnIcon} hover:!border-[#BDD0F3] hover:!bg-[#E1EEFB] hover:!text-[#2A53B2]`} disabled={busy} aria-label={`Delete ${a.code}`} onClick={async () => {
                      if (await confirmToast({ message: `Delete ${a.code}?\n\nIts photo and invoice are removed too.`, confirmLabel: "Delete", danger: true })) await run(() => deleteAsset(a.id), "Asset deleted.");
                    }}><Trash2 size={14} /></button>
                  </span>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className={`${td} !py-10 text-center !text-ink-muted`} colSpan={10}>{assets.length ? "No assets match these filters." : "No assets registered yet."}</td></tr>}
          </tbody>
        </table>
      </div>

      {editing && <AssetModal asset={editing === "new" ? null : editing} people={people} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AssetModal({ asset, people, onClose }: { asset: Asset | null; people: { id: string; name: string }[]; onClose: () => void }) {
  const { busy, run } = useAction();
  const [shown, setShown] = React.useState<string | null>(null);
  const file = (name: string) => asset?.files.find((f) => f.field === name);
  const reveal = async () => {
    if (shown !== null) return setShown(null);
    const res = await revealAssetPassword(asset!.id);
    if (res.ok) setShown(res.password);
    else fireToast({ type: "error", message: res.error });
  };
  const text = (name: string, title: string, value = "", placeholder?: string) => (
    <label className={label}>{title}<input name={name} className={field} maxLength={200} defaultValue={value} placeholder={placeholder} /></label>
  );
  const area = (name: string, title: string, value = "", placeholder?: string) => (
    <label className={`${label} sm:col-span-2`}>{title}<textarea name={name} rows={2} className={field} maxLength={3000} defaultValue={value} placeholder={placeholder} /></label>
  );
  const upload = (name: string, title: string) => (
    <label className={label}>
      {title}
      <input type="file" name={name} className={field} />
      {file(name)?.url && <a href={file(name)!.url!} target="_blank" rel="noreferrer" className="block mt-1 text-[12.5px] underline">{file(name)!.name}</a>}
    </label>
  );

  return (
    <FormModal
      open
      title={asset ? `Edit ${asset.code}` : "Add asset"}
      busy={busy}
      onClose={onClose}
      onSubmit={async (data) => {
        data.set("id", asset?.id ?? "");
        if (await run(() => saveAsset(data), "Asset saved.")) onClose();
      }}
    >
      <label className={label}>
        Asset name *
        <select name="assetName" required className={field} defaultValue={asset?.assetName ?? ""}>
          <option value="">Choose...</option>
          {Object.keys(ASSET_TYPES).map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <label className={label}>Asset code<input className={field} disabled value={asset?.code ?? "Generated on save"} readOnly /></label>
      {text("make", "Make", asset?.make, "Dell, HP, Apple...")}
      {text("model", "Model", asset?.model)}
      <label className={label}>
        Serial no
        <input className={field} disabled readOnly value={asset?.serialNo ?? "Generated on save"} />
      </label>
      {text("location", "Location", asset?.location)}
      {area("description", "Description", asset?.description)}
      {area("specifications", "Specifications", asset?.specifications, "e.g. i5 / 16 GB RAM / 512 GB SSD")}
      <label className={label}>Warranty till<input type="date" name="warrantyTill" className={field} defaultValue={asset?.warrantyTill} /></label>
      <label className={label}>Under AMC<select name="underAmc" className={field} defaultValue={asset?.underAmc ? "yes" : "no"}><option value="no">No</option><option value="yes">Yes</option></select></label>
      {text("vendorName", "Vendor name", asset?.vendorName)}
      <label className={label}>
        Issued to
        <select name="issuedToId" className={field} defaultValue={asset?.issuedToId ?? ""}>
          <option value="">Not Issued</option>
          {asset?.issuedToId && !people.some((p) => p.id === asset.issuedToId) && <option value={asset.issuedToId}>{asset.issuedTo}</option>}
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {upload("photo", "Photo")}
      {upload("invoice", "Original invoice")}
      {area("notes", "Notes", asset?.notes)}
      {text("username", "Username", asset?.username)}
      <div>
        <label className={label}>
          Password
          <input type="password" name="password" autoComplete="new-password" className={field} maxLength={500} placeholder={asset?.hasPassword ? "Leave blank to keep" : "Stored encrypted"} />
        </label>
        {asset?.hasPassword && (
          <div className="mt-1.5 grid gap-1 text-[12.5px] text-ink-strong">
            <button type="button" className="inline-flex items-center gap-1 underline justify-self-start" onClick={() => void reveal()}>
              {shown === null ? <Eye size={13} aria-hidden /> : <EyeOff size={13} aria-hidden />} {shown === null ? "Reveal stored password" : "Hide"}
            </button>
            {shown !== null && <code className="break-all">{shown}</code>}
            <label className="flex items-center gap-1.5"><input type="checkbox" name="clearPassword" /> Remove stored password</label>
          </div>
        )}
      </div>
    </FormModal>
  );
}
