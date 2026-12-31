"use client";

import * as React from "react";
import { toast } from "sonner";
import type { ImportSummary } from "@/lib/products/tally-plan";
import { CancelButton } from "@/components/admin/master/drawer";
import { MastersDialog } from "../masters-dialog";
import { PrimaryButton, QuietButton, TD, TH, Table, useQuery } from "./ui";

export interface ImportLine {
  action: "Create" | "Update" | "Conflict" | "Rejected" | "Skipped" | "Kept edit" | "Warning";
  name: string;
  detail: string;
}
interface Preview {
  summary: ImportSummary;
  sheets: { name: string; rows: number; kind: string }[];
  lines: ImportLine[];
  fingerprint?: string;
}

const PER_PAGE = 25;

export function TallyImport() {
  const { refresh } = useQuery();
  const [open, setOpen] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<Preview | null>(null);
  const [done, setDone] = React.useState(false);
  const [busy, setBusy] = React.useState<"preview" | "apply" | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [kind, setKind] = React.useState("");
  const [page, setPage] = React.useState(1);

  function reset() {
    setFile(null);
    setPreview(null);
    setDone(false);
    setError(null);
    setBusy(null);
    setKind("");
    setPage(1);
  }

  async function send(mode: "preview" | "apply", f: File) {
    setBusy(mode);
    setError(null);
    const form = new FormData();
    form.set("file", f);
    form.set("mode", mode);
    if (mode === "apply" && preview?.fingerprint) form.set("fingerprint", preview.fingerprint);
    try {
      const res = await fetch("/api/product-master/tally-import", { method: "POST", body: form });
      const body = await res.json();
      if (!res.ok) return setError(body.error ?? "The import failed.");
      setPreview(body);
      setKind("");
      setPage(1);
      if (mode === "apply") {
        setDone(true);
        toast.success("Tally import finished.");
        refresh();
      }
    } catch {
      setError("The server didn't answer. Nothing is known to have changed; preview the file again.");
    } finally {
      setBusy(null);
    }
  }

  function download() {
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const csv = ["Action,Name,Detail", ...preview!.lines.map((l) => [l.action, l.name, l.detail].map(cell).join(","))].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`﻿${csv}`], { type: "text/csv" }));
    a.download = done ? "tally-import-result.csv" : "tally-import-preview.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  const s = preview?.summary;
  const counts: [string, number][] = s
    ? [["Source items", s.totalItems], [done ? "Created" : "To create", s.created], [done ? "Updated" : "To update", s.updated], ["Unchanged", s.unchanged], ["Skipped", s.skipped], ["Conflicts", s.conflicts], ["Rejected", s.rejected], ["Failed", s.failed], ["SKUs to add", s.skusCreated], ["Stock groups", s.categories.total], ["Stock categories", s.stockCategories.total]]
    : [];
  const lines = preview ? preview.lines.filter((l) => !kind || l.action === kind) : [];
  const pages = Math.max(1, Math.ceil(lines.length / PER_PAGE));
  const nothingToDo = s && !s.created && !s.updated && !s.categories.create && !s.categories.link && !s.categories.update && !s.stockCategories.create && !s.stockCategories.update;

  return (
    <>
      <QuietButton onClick={() => setOpen(true)}>Import from Tally</QuietButton>
      <MastersDialog
        open={open}
        width={900}
        title="Import from Tally"
        subtitle="Upload the Stock Item Master export. Nothing is written until you confirm the preview."
        onClose={() => {
          if (busy) return;
          setOpen(false);
          reset();
        }}
        footer={
          <>
            <CancelButton onClick={() => { if (!busy) { setOpen(false); reset(); } }} />
            {preview && !done && file && (
              <PrimaryButton disabled={!!busy || !!nothingToDo} onClick={() => send("apply", file)}>
                {busy === "apply" ? "Importing…" : nothingToDo ? "Nothing to import" : "Confirm import"}
              </PrimaryButton>
            )}
          </>
        }
      >
        {!done && (
          <input
            type="file"
            accept=".xlsx,.xls"
            aria-label="Tally export file"
            disabled={!!busy}
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              setPreview(null);
              if (f) void send("preview", f);
            }}
          />
        )}
        {busy === "preview" && <p className="mt-3 text-ink-subtle">Reading the file…</p>}
        {error && (
          <p role="alert" className="mt-3 rounded-chip px-3 py-2 text-[14px]" style={{ color: "var(--color-red-deep)", background: "color-mix(in srgb, var(--color-red) 10%, transparent)" }}>
            {error}
          </p>
        )}
        {preview && (
          <>
            <p className="mt-3 text-[13px] text-ink-muted">{preview.sheets.filter((x) => x.kind !== "ignored").map((x) => `${x.name}: ${x.rows} ${x.kind}`).join(" · ")}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {counts.map(([k, v]) => (
                <div key={k} className="rounded-chip border border-hairline px-3 py-2">
                  <dt className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-subtle">{k}</dt>
                  <dd className="text-[18px] font-bold tabular-nums text-ink-strong">{v.toLocaleString("en-IN")}</dd>
                </div>
              ))}
            </dl>
            {preview.lines.length > 0 && (
              <>
                <div className="my-3 flex flex-wrap items-center gap-2">
                  <select aria-label="Show" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1); }} className="h-9 rounded-chip border border-hairline bg-surface-card px-2 text-[13px]">
                    <option value="">All rows ({preview.lines.length})</option>
                    {[...new Set(preview.lines.map((l) => l.action))].map((a) => (
                      <option key={a} value={a}>
                        {a} ({preview.lines.filter((l) => l.action === a).length})
                      </option>
                    ))}
                  </select>
                  <QuietButton onClick={download}>Download list</QuietButton>
                  <span className="ml-auto flex items-center gap-2 text-[13px]">
                    <QuietButton disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</QuietButton>
                    {page} / {pages}
                    <QuietButton disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</QuietButton>
                  </span>
                </div>
                <Table head={<><TH>Action</TH><TH>Item</TH><TH>Detail</TH></>}>
                  {lines.slice((page - 1) * PER_PAGE, page * PER_PAGE).map((l, i) => (
                    <tr key={`${l.action}-${l.name}-${i}`}>
                      <TD className="font-bold">{l.action}</TD>
                      <TD className="whitespace-pre-wrap">{l.name}</TD>
                      <TD>{l.detail}</TD>
                    </tr>
                  ))}
                </Table>
              </>
            )}
          </>
        )}
      </MastersDialog>
    </>
  );
}
