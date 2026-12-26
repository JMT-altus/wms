"use client";

import * as React from "react";
import { ChevronDown, Download, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { useDismiss } from "@/components/forms/sheet-cell";
import { VENDOR_IMPORT_MAX_ROWS } from "@/lib/vendors/vendor-import-plan";

const BASE = "/master-setup/vendor-master";

/**
 * The Vendor Master's Template menu: the blank import template (the 463 Tally headings), and the vendors on screen —
 * the current search and filters, every page — in that same layout, ready to correct and upload again.
 */
export function VendorTemplateMenu({ ids }: { ids: readonly string[] }) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const boxRef = React.useRef<HTMLDivElement>(null);
  useDismiss(boxRef, open, () => setOpen(false));
  const tooMany = ids.length > VENDOR_IMPORT_MAX_ROWS;

  async function downloadData() {
    if (ids.length === 0 || tooMany) return;
    setBusy(true);
    try {
      const res = await fetch(`${BASE}/vendor-data.xlsx`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) });
      if (!res.ok) return void toast.error((await res.text()) || "Could not build the file.");
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? "vendor-master-data.xlsx";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
      setOpen(false);
    } catch {
      toast.error("Couldn't reach the server. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative shrink-0" ref={boxRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Download the import template, empty or with the vendors on screen"
        className="shrink-0 inline-flex items-center gap-1.5 rounded-chip px-3.5 h-10 text-[14px] font-semibold text-ink-soft bg-surface-card border border-hairline whitespace-nowrap transition-colors hover:border-hairline-strong hover:text-ink-strong"
      >
        <FileSpreadsheet size={15} strokeWidth={2.3} className="shrink-0" />
        Template
        <ChevronDown size={13} strokeWidth={2.6} />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1.5 z-50 rounded-section border border-hairline bg-surface-card shadow-xl overflow-hidden py-1" style={{ width: 330 }}>
          <a href={`${BASE}/vendor-template.xlsx`} onClick={() => setOpen(false)} className="flex items-start gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-surface-soft">
            <Download size={15} strokeWidth={2.3} className="mt-0.5 shrink-0 text-ink-soft" />
            <span>
              <span className="block font-semibold text-ink-strong" style={{ fontSize: 13.5 }}>
                Download template
              </span>
              <span className="block text-ink-muted" style={{ fontSize: 12 }}>
                The 463 Tally headings, empty. Only $Name is required. Up to {VENDOR_IMPORT_MAX_ROWS.toLocaleString("en-IN")} rows.
              </span>
            </span>
          </a>
          <button type="button" onClick={() => void downloadData()} disabled={busy || ids.length === 0 || tooMany} className="w-full text-left flex items-start gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-surface-soft disabled:opacity-50">
            <FileSpreadsheet size={15} strokeWidth={2.3} className="mt-0.5 shrink-0 text-ink-soft" />
            <span>
              <span className="block font-semibold text-ink-strong" style={{ fontSize: 13.5 }}>
                {busy ? "Preparing…" : "Download data in template format"}
              </span>
              <span className="block text-ink-muted" style={{ fontSize: 12 }}>
                {tooMany
                  ? `${ids.length.toLocaleString("en-IN")} vendors on screen — filter to ${VENDOR_IMPORT_MAX_ROWS.toLocaleString("en-IN")} or fewer.`
                  : `The ${ids.length.toLocaleString("en-IN")} vendor${ids.length === 1 ? "" : "s"} on screen, every Tally field included.`}
              </span>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
