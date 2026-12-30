"use client";

import * as React from "react";
import { Eye, EyeOff, Mail, PenLine, Printer, Save } from "lucide-react";
import type { LetterBlock, LetterTemplate } from "@/lib/hr/letters/types";
import type { LetterRecipient } from "@/lib/hr/letters/data";
import { CTC_COMPONENTS, ctcValues } from "@/lib/hr/letters/ctc";
import { emailLetter, saveLetter } from "@/app/(app)/hr/letters/actions";
import { fmtDate, todayYmd } from "@/lib/dates";
import { fireToast } from "@/lib/toast";
import { btnPrimary, btnSecondary, card, field, label as labelCls } from "./ui";
import { HR_GRADIENT } from "./ui";
import { LetterFooter, LetterHeader, sheetStyle } from "./letter-sheet";
import type { LetterDesign } from "@/lib/hr/letters/design";

export interface LetterStudioProps {
  template: LetterTemplate;
  /** The saved header, wording and page design (or the built-in default). */
  design: LetterDesign;
  entities: string[];
  departments: string[];
  signers: string[];
  employeeNames: string[];
  recipients: LetterRecipient[];
}

const TOKEN = /(\{\{[^}]+\}\}|\*\*[^*]+\*\*)/g;

export function LetterStudio({ template, design, entities, departments, signers, employeeNames, recipients }: LetterStudioProps) {
  const [entity, setEntity] = React.useState(entities[0] ?? "JMT Drive Solutions");
  const [signer, setSigner] = React.useState(signers[0] ?? "HR Team");
  const [picked, setPicked] = React.useState<LetterRecipient | null>(null);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [annual, setAnnual] = React.useState("");
  const [pct, setPct] = React.useState<Record<string, number>>({});
  const [hideBoxes, setHideBoxes] = React.useState(false);
  const [free, setFree] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const paper = React.useRef<HTMLDivElement>(null);

  const today = todayYmd();
  const ctc = template.ctcCalculator ? ctcValues(Number(annual), pct) : {};
  const all: Record<string, string> = { today, entity, place: "Mumbai", ...(picked?.values ?? {}), ...ctc, ...values };
  const set = (k: string, v: string) => setValues((x) => ({ ...x, [k]: v }));
  const total = CTC_COMPONENTS.reduce((s, c) => s + (pct[c.key] ?? c.pct), 0);

  const blank = (raw: string, key: string) => {
    const [name = "", placeholder = name, type = "text"] = raw.slice(2, -2).split("|");
    const value = all[name] ?? "";
    const shown = type === "date" && value ? fmtDate(value) : value;
    const cls = `letter-blank ${hideBoxes ? "border-transparent" : "border-[#A9B7C5] border-dashed"} border-b bg-transparent text-inherit font-[inherit] print:border-transparent focus:outline-none focus:border-[#2C4EE2]`;
    // What prints and what is emailed is this text; the control sits on screen only.
    const out = <span className="hidden print:inline">{shown}</span>;
    const common = { "aria-label": placeholder, value, "data-value": shown };
    if (type === "department" || type === "employee") {
      const options = type === "department" ? departments : employeeNames;
      return (
        <React.Fragment key={key}>
          <select {...common} className={`${cls} print:hidden`} onChange={(e) => set(name, e.target.value)}>
            <option value="">{placeholder}</option>
            {(value && !options.includes(value) ? [value, ...options] : options).map((o) => <option key={o}>{o}</option>)}
          </select>
          {out}
        </React.Fragment>
      );
    }
    if (type === "long") {
      return (
        <React.Fragment key={key}>
          <textarea {...common} rows={3} placeholder={placeholder} className={`${cls} block w-full print:hidden`} onChange={(e) => set(name, e.target.value)} />
          <span className="hidden print:block whitespace-pre-wrap">{shown}</span>
        </React.Fragment>
      );
    }
    return (
      <React.Fragment key={key}>
        <input {...common} type={type === "date" ? "date" : "text"} placeholder={placeholder} className={`${cls} print:hidden`}
          style={type === "date" ? undefined : { width: `${Math.max(6, (value || placeholder).length + 1)}ch`, maxWidth: "100%" }}
          onChange={(e) => set(name, e.target.value)} />
        {out}
      </React.Fragment>
    );
  };

  const rich = (text: string, key: string): React.ReactNode =>
    text.split(TOKEN).map((part, i) => {
      if (part.startsWith("{{")) return blank(part, `${key}-${i}`);
      if (part.startsWith("**")) return <strong key={`${key}-${i}`}>{rich(part.slice(2, -2), `${key}-${i}`)}</strong>;
      return part;
    });

  const block = (b: LetterBlock, i: number) => {
    const k = `b${i}`;
    if (b.t === "title") return <h2 key={k} className="text-center text-[1.15em] font-bold uppercase">{rich(b.text, k)}</h2>;
    if (b.t === "h") return <h3 key={k} className="text-[1em] font-bold">{rich(b.text, k)}</h3>;
    if (b.t === "p") return <p key={k}>{rich(b.text, k)}</p>;
    if (b.t === "ul") return <ul key={k} className="list-disc pl-6 grid gap-1">{b.items.map((t, j) => <li key={j}>{rich(t, `${k}-${j}`)}</li>)}</ul>;
    if (b.t === "table") {
      return (
        <table key={k} className="w-full border-collapse">
          {b.head && <thead><tr>{b.head.map((h, j) => <th key={j} className="border border-[#C2CCD7] px-2 py-1.5 text-left">{h}</th>)}</tr></thead>}
          <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, n) => <td key={n} className="border border-[#C2CCD7] px-2 py-1.5 align-top">{rich(c, `${k}-${j}-${n}`)}</td>)}</tr>)}</tbody>
        </table>
      );
    }
    return (
      <div key={k} className="grid grid-cols-[minmax(0,1fr)] content-start gap-2 pt-2">
        <strong>Signed by the {b.who}</strong>
        <p>Print your name: ______________________</p>
        <p>Date: ______________________</p>
        <p>Attach your signature: ______________________</p>
      </div>
    );
  };

  /** The letter as plain text, with each blank replaced by what was typed. */
  const asText = () => {
    const clone = paper.current!.cloneNode(true) as HTMLElement;
    const live = paper.current!.querySelectorAll<HTMLElement>("[data-value]");
    clone.querySelectorAll<HTMLElement>("[data-value]").forEach((el, i) => el.replaceWith(live[i]!.dataset.value ?? ""));
    clone.querySelectorAll(".hidden").forEach((el) => el.remove());
    clone.querySelectorAll("p,h2,h3,li,tr,div,table,ul").forEach((el) => el.append("\n"));
    clone.querySelectorAll("td,th").forEach((el) => el.append("  "));
    return (clone.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
  };

  const run = async (action: typeof saveLetter, done: string) => {
    if (!picked) return fireToast({ type: "error", message: `Pick ${template.recipients.length > 1 ? "a candidate or employee" : `a ${template.recipients[0]}`} first.` });
    setBusy(true);
    try {
      const res = await action({ templateKey: template.key, title: template.title, recipientKind: picked.kind, recipientId: picked.id, text: asText(), values: { ...values } });
      fireToast(res.ok ? { type: "success", message: done } : { type: "error", message: res.error });
    } finally {
      setBusy(false);
    }
  };

  const pick = (kind: "candidate" | "employee", id: string) => {
    setPicked(recipients.find((r) => r.kind === kind && r.id === id) ?? null);
    setValues({});
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-end gap-2 px-3 py-2 print:hidden`}>
        <label className="block min-w-0 flex-1 basis-[180px] sm:max-w-[300px]"><span className={labelCls}>Paying entity</span>
          <select className={field} value={entity} onChange={(e) => setEntity(e.target.value)}>{entities.map((e) => <option key={e}>{e}</option>)}</select>
        </label>
        {template.recipients.map((kind) => (
          <label key={kind} className="block min-w-0 flex-1 basis-[200px] sm:max-w-[320px]">
            <span className={labelCls}>{kind === "candidate" ? "Candidate" : "Employee recipient"}</span>
            <select className={field} value={picked?.kind === kind ? picked.id : ""} onChange={(e) => pick(kind, e.target.value)}>
              <option value="">- pick {kind === "candidate" ? "a candidate" : "an employee"} -</option>
              {recipients.filter((r) => r.kind === kind).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </label>
        ))}
        <label className="block min-w-0 flex-1 basis-[180px] sm:max-w-[300px]"><span className={labelCls}>Signed by</span>
          <select className={field} value={signer} onChange={(e) => setSigner(e.target.value)}>{signers.map((s) => <option key={s}>{s}</option>)}</select>
        </label>
        <div className="flex w-full flex-wrap gap-2 border-t border-[#E1E6EB] pt-2 sm:justify-end max-sm:[&>*]:flex-1 max-sm:[&>*]:basis-[45%]">
        <button type="button" className={btnSecondary} aria-pressed={hideBoxes} onClick={() => setHideBoxes(!hideBoxes)}>{hideBoxes ? <Eye size={15} /> : <EyeOff size={15} />} {hideBoxes ? "Show boxes" : "Hide boxes"}</button>
        <button type="button" className={btnSecondary} aria-pressed={free} onClick={() => setFree(!free)}><PenLine size={15} /> {free ? "Done editing" : "Edit freely"}</button>
        <button type="button" className={btnSecondary} onClick={() => window.print()} title="Choose “Save as PDF” in the print window to download a PDF"><Printer size={15} /> Print / Save PDF</button>
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void run(saveLetter, "Saved to their record.")}><Save size={15} /> Save to record</button>
        <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={busy} onClick={() => void run(emailLetter, "Letter emailed.")}><Mail size={15} /> Send Email</button>
        </div>
      </div>

      {template.ctcCalculator && (
        <div className={`${card} p-3 print:hidden`}>
          <h2 className="text-[15px] font-bold text-ink-strong">CTC Calculator</h2>
          <p className="text-[13px] text-ink-muted">Enter the annual CTC and each component&apos;s share; the table fills automatically.</p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6 [&>*:first-child]:max-sm:col-span-2">
            <label className="block"><span className={labelCls}>Total CTC (₹ per annum)</span><input className={field} inputMode="numeric" placeholder="e.g. 600000" value={annual} onChange={(e) => setAnnual(e.target.value.replace(/\D/g, ""))} /></label>
            {CTC_COMPONENTS.map((c) => (
              <label key={c.key} className="block"><span className={labelCls}>{c.label} %</span><input className={field} type="number" min={0} max={100} value={pct[c.key] ?? c.pct} onChange={(e) => setPct({ ...pct, [c.key]: Number(e.target.value) })} /></label>
            ))}
          </div>
          <p role="status" className="mt-2 text-[13px] font-semibold" style={{ color: total === 100 ? "#00617E" : "#2A53B2" }}>Total: {total}% {total === 100 ? "- balanced" : "- must be 100%"}</p>
        </div>
      )}

      <div ref={paper} contentEditable={free} suppressContentEditableWarning
        style={sheetStyle(design)}
        className="mx-auto w-full max-w-[794px] bg-white border border-[#E1E6EB] shadow-[0_18px_40px_-24px_rgba(26,55,72,0.45)] print:shadow-none max-md:!p-5 [&_table]:max-md:text-[0.92em] leading-relaxed text-[#1C252F] grid content-start print:border-x-0 print:border-b-0 print:!p-0 print:max-w-none">
        <LetterHeader design={design} entity={entity} />
        {design.blocks.map((x, i) => (x.visible ? block(x.block, i) : null))}
        {design.style.showSignature && (
          <div className="pt-4">
            <p className="font-bold" style={{ color: "#2441BA" }}>For {entity}</p>
            <div className="h-12" />
            <p className="font-bold">{signer}</p>
            <p>{design.style.signatureRole}</p>
            <p>Date: {fmtDate(today)}</p>
            {template.place !== false && <p>Place: {blank("{{place|Place}}", "place")}</p>}
          </div>
        )}
        <LetterFooter design={design} />
      </div>
    </div>
  );
}
