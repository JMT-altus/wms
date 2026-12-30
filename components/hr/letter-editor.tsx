"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Eye, FileText, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { saveLetterTemplate } from "@/app/(app)/hr/letters/actions";
import { LetterFooter, LetterHeader, sheetStyle } from "./letter-sheet";
import { BLUE, BLUE_LINE, BLUE_TEXT, BORDER, BTN, CONTROL, NAVY, SECTION_HEAD, SECTION_TITLE, SLATE, SURFACE } from "@/components/salary/ui";
import { decodeLogo, SLIP_LIMITS } from "@/lib/salary/slip-template";
import { defaultDesign, designProblem, INSERT_FIELDS, LETTER_TOKEN, type LetterDesign } from "@/lib/hr/letters/design";
import type { LetterBlock, LetterTemplate } from "@/lib/hr/letters/types";
import { fmtDate, todayYmd } from "@/lib/dates";
import { fireToast } from "@/lib/toast";

const LABEL = "grid gap-1 text-[12px] font-semibold text-[#576C84]";
const CHECK = "flex items-center gap-2 text-[13px] text-[#012143]";
const AREA = `${CONTROL} h-auto w-full py-1.5`;
const KIND: Record<LetterBlock["t"], string> = { p: "Paragraph", h: "Heading", title: "Title", ul: "Bullet list", table: "Table", sign: "Signature lines" };
const NEW_BLOCKS: LetterBlock[] = [
  { t: "p", text: "" },
  { t: "h", text: "" },
  { t: "ul", items: [""] },
  { t: "table", rows: [["", ""]] },
  { t: "sign", who: "employee" },
];

/** Template settings on the left, the letter as it will look on the right, as on the Salary Slip Template page. */
export function LetterEditor({ templateKey, title, initial, fallback, versions, entity, backHref }: {
  templateKey: string;
  title: string;
  initial: LetterDesign;
  fallback: LetterTemplate;
  versions: { versionNo: number; createdAt: string; createdByName: string }[];
  entity: string;
  backHref: string;
}) {
  const router = useRouter();
  const [draft, setDraft] = React.useState(initial);
  /** Block keys stay with their block when reordered, so the cursor doesn't jump between fields. */
  const [ids, setIds] = React.useState(() => initial.blocks.map((_, i) => i));
  const nextId = React.useRef(initial.blocks.length);
  const [saving, setSaving] = React.useState(false);
  const [view, setView] = React.useState<"live" | "pdf">("live");
  const [pdf, setPdf] = React.useState<{ url: string } | { error: string } | "loading">("loading");
  const [logoError, setLogoError] = React.useState<string | null>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(initial);
  const problem = designProblem(draft);
  React.useEffect(() => () => void (typeof pdf === "object" && "url" in pdf && URL.revokeObjectURL(pdf.url)), [pdf]);

  const header = (patch: Partial<LetterDesign["header"]>) => setDraft((d) => ({ ...d, header: { ...d.header, ...patch } }));
  const style = (patch: Partial<LetterDesign["style"]>) => setDraft((d) => ({ ...d, style: { ...d.style, ...patch } }));
  const setBlock = (i: number, block: LetterBlock) => setDraft((d) => ({ ...d, blocks: d.blocks.map((x, k) => (k === i ? { ...x, block } : x)) }));
  const move = (i: number, by: -1 | 1) => {
    const swap = <T,>(a: T[]) => {
      const next = [...a];
      [next[i], next[i + by]] = [next[i + by]!, next[i]!];
      return next;
    };
    setDraft((d) => ({ ...d, blocks: swap(d.blocks) }));
    setIds(swap);
  };
  const remove = (i: number) => {
    setDraft((d) => ({ ...d, blocks: d.blocks.filter((_, k) => k !== i) }));
    setIds((a) => a.filter((_, k) => k !== i));
  };
  const add = (block: LetterBlock) => {
    setDraft((d) => ({ ...d, blocks: [...d.blocks, { visible: true, block: structuredClone(block) }] }));
    setIds((a) => [...a, nextId.current++]);
  };
  const replace = (design: LetterDesign) => {
    setDraft(design);
    setIds(design.blocks.map(() => nextId.current++));
    setLogoError(null);
  };

  async function readLogo(file: File) {
    setLogoError(null);
    if (file.size > SLIP_LIMITS.logoBytes) return setLogoError(`The logo can be up to ${SLIP_LIMITS.logoBytes / 1024} KB.`);
    const url = await new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => resolve("");
      r.readAsDataURL(file);
    });
    const d = decodeLogo(url);
    if (!d.ok) return setLogoError(d.error);
    header({ logo: url, showLogo: true });
  }

  async function previewPdf() {
    setView("pdf");
    setPdf("loading");
    try {
      const res = await fetch("/hr/letters/preview", { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: templateKey, entity, design: draft }) });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        return setPdf({ error: body?.error ?? "The preview couldn't be made. Sign in again if your session has ended." });
      }
      setPdf({ url: URL.createObjectURL(await res.blob()) });
    } catch {
      setPdf({ error: "The preview couldn't reach the server. Nothing was saved." });
    }
  }

  async function save() {
    setSaving(true);
    try {
      const r = await saveLetterTemplate({ key: templateKey, design: draft });
      if (!r.ok) return fireToast({ type: "error", message: r.error });
      fireToast({ type: "success", message: `${title} template saved.` });
      router.refresh();
    } catch {
      fireToast({ type: "error", message: "The template couldn't be saved. Nothing was changed." });
    } finally {
      setSaving(false);
    }
  }

  /** A text box with the "Insert field" list under it. */
  const textBox = (value: string, onChange: (v: string) => void, label: string, rows = 3) => (
    <div className="grid gap-1">
      <textarea className={AREA} rows={rows} value={value} aria-label={label} onChange={(e) => onChange(e.target.value)} />
      <select className={`${CONTROL} justify-self-start text-[12px]`} value="" aria-label={`Insert a field into ${label}`} onChange={(e) => onChange(`${value}${value && !value.endsWith(" ") ? " " : ""}${e.target.value}`)}>
        <option value="">Insert field…</option>
        {INSERT_FIELDS.map(([name, token]) => <option key={token} value={token}>{name}</option>)}
      </select>
    </div>
  );

  const blockEditor = (b: LetterBlock, i: number) => {
    const label = `Part ${i + 1}`;
    if (b.t === "ul") return textBox(b.items.join("\n"), (v) => setBlock(i, { ...b, items: v.split("\n") }), `${label}, one bullet per line`, Math.min(10, b.items.length + 2));
    if (b.t === "sign") return <input className={`${CONTROL} w-full`} value={b.who} aria-label={`${label}, who signs`} onChange={(e) => setBlock(i, { ...b, who: e.target.value })} />;
    if (b.t === "table") {
      const rows = (next: string[][]) => setBlock(i, { ...b, rows: next });
      return (
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-1">
          {b.rows.map((r, j) => (
            <div key={j} className="flex items-center gap-1">
              {r.map((c, n) => (
                <input key={n} className={`${CONTROL} min-w-0 flex-1`} value={c} aria-label={`${label}, row ${j + 1}, column ${n + 1}`} onChange={(e) => rows(b.rows.map((x, k) => (k === j ? x.map((y, m) => (m === n ? e.target.value : y)) : x)))} />
              ))}
              <button type="button" className="p-1.5 text-[#2755C5]" aria-label={`Remove row ${j + 1}`} onClick={() => rows(b.rows.filter((_, k) => k !== j))}><Trash2 size={13} aria-hidden /></button>
            </div>
          ))}
          <button type="button" className={`${BTN} justify-self-start`} style={{ border: `1px solid ${BORDER}`, color: BLUE_TEXT }} onClick={() => rows([...b.rows, Array<string>(b.rows[0]?.length ?? b.head?.length ?? 2).fill("")])}>
            <Plus size={13} aria-hidden /> Add row
          </button>
        </div>
      );
    }
    return textBox(b.text, (v) => setBlock(i, { ...b, text: v }), label, b.t === "p" ? 3 : 1);
  };

  const h = draft.header;
  const s = draft.style;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="grid content-start gap-4">
        <Section title="A · Company header">
          <label className={CHECK}><input type="checkbox" checked={h.show} onChange={(e) => header({ show: e.target.checked })} /> Show the company header</label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>Company name<input className={CONTROL} value={h.companyName} placeholder={`The paying entity (else ${entity})`} onChange={(e) => header({ companyName: e.target.value })} /></label>
            <label className={LABEL}>Contact details (optional)<input className={CONTROL} value={h.contact} placeholder="Phone · email · website" onChange={(e) => header({ contact: e.target.value })} /></label>
          </div>
          <label className={LABEL}>Address (optional)<textarea className={AREA} rows={3} value={h.address} onChange={(e) => header({ address: e.target.value })} /></label>
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <Choice label="Alignment" value={h.align} options={["left", "center", "right"]} onChange={(align) => header({ align })} />
            <NumberBox label="Name size (pt)" value={h.fontSize} onChange={(fontSize) => header({ fontSize })} />
            <label className={CHECK}><input type="checkbox" checked={h.uppercase} onChange={(e) => header({ uppercase: e.target.checked })} /> Name in capitals</label>
          </div>
          <div className="grid gap-2 rounded-lg p-3" style={{ border: `1px dashed ${BORDER}` }}>
            <div className="flex flex-wrap items-center gap-2">
              <label className={CHECK}><input type="checkbox" checked={h.showLogo} onChange={(e) => header({ showLogo: e.target.checked })} /> Show the logo</label>
              <label className={`${BTN} cursor-pointer`} style={{ border: `1px solid ${BORDER}`, color: BLUE_TEXT }}>
                Upload a logo (PNG or JPEG, up to {SLIP_LIMITS.logoBytes / 1024} KB)
                <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => e.target.files?.[0] && void readLogo(e.target.files[0])} />
              </label>
              <button type="button" className={BTN} style={{ border: `1px solid ${BORDER}`, color: BLUE_TEXT }} onClick={() => header({ logo: null, showLogo: true })}>Use the JMT logo</button>
            </div>
            {logoError && <p role="alert" className="text-[12.5px] font-semibold text-[#2755C5]">{logoError}</p>}
            <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
              <NumberBox label="Logo height (pt)" value={h.logoHeight} onChange={(logoHeight) => header({ logoHeight })} />
              <Choice label="Logo position" value={h.logoPosition} options={["left", "right", "above"]} onChange={(logoPosition) => header({ logoPosition })} />
            </div>
          </div>
        </Section>

        <Section title="B · Title">
          <label className={LABEL}>Heading under the company header (optional)<input className={CONTROL} value={draft.heading} onChange={(e) => setDraft((d) => ({ ...d, heading: e.target.value }))} /></label>
        </Section>

        <Section title="C · Letter wording">
          <p className="text-[12px]" style={{ color: SLATE }}>
            Edit, hide, reorder or add parts. Text like {"{{name|Recipient Name}}"} is a blank filled in when the letter is issued; **two stars** make text bold.
          </p>
          <ul className="grid gap-2" aria-label="Letter parts">
            {draft.blocks.map(({ visible, block }, i) => (
              <li key={ids[i]} className="grid gap-1.5 rounded-md p-2" style={{ border: `1px solid ${BORDER}`, opacity: visible ? 1 : 0.6 }}>
                <div className="flex items-center justify-between gap-2">
                  <label className={`${CHECK} font-semibold`}>
                    <input type="checkbox" checked={visible} onChange={(e) => setDraft((d) => ({ ...d, blocks: d.blocks.map((x, k) => (k === i ? { ...x, visible: e.target.checked } : x)) }))} />
                    {i + 1}. {KIND[block.t]}
                  </label>
                  <span className="inline-flex gap-1">
                    <IconButton label={`Move part ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={13} aria-hidden /></IconButton>
                    <IconButton label={`Move part ${i + 1} down`} disabled={i === draft.blocks.length - 1} onClick={() => move(i, 1)}><ArrowDown size={13} aria-hidden /></IconButton>
                    <IconButton label={`Delete part ${i + 1}`} onClick={() => remove(i)}><Trash2 size={13} aria-hidden /></IconButton>
                  </span>
                </div>
                {blockEditor(block, i)}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {NEW_BLOCKS.map((b) => (
              <button key={b.t} type="button" className={BTN} style={{ border: `1px solid ${BORDER}`, color: BLUE_TEXT }} onClick={() => add(b)}><Plus size={13} aria-hidden /> {KIND[b.t]}</button>
            ))}
          </div>
        </Section>

        <Section title="D · Design">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <NumberBox label="Text size (pt)" value={s.fontSize} step={0.5} onChange={(fontSize) => style({ fontSize })} />
            <NumberBox label="Section spacing (pt)" value={s.sectionSpacing} onChange={(sectionSpacing) => style({ sectionSpacing })} />
            <NumberBox label="Page margins (pt)" value={s.margin} onChange={(margin) => style({ margin })} />
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className={CHECK}><input type="checkbox" checked={s.stripe} onChange={(e) => style({ stripe: e.target.checked })} /> Colour band at the top</label>
            <label className={CHECK}><input type="checkbox" checked={s.showSignature} onChange={(e) => style({ showSignature: e.target.checked })} /> Company signature block</label>
            <label className={CHECK}><input type="checkbox" checked={s.showFooter} onChange={(e) => style({ showFooter: e.target.checked })} /> Show the footer</label>
          </div>
          <label className={LABEL}>Title under the signer&apos;s name<input className={CONTROL} value={s.signatureRole} disabled={!s.showSignature} onChange={(e) => style({ signatureRole: e.target.value })} /></label>
          <label className={LABEL}>Footer text<input className={CONTROL} value={s.footerText} disabled={!s.showFooter} onChange={(e) => style({ footerText: e.target.value })} /></label>
        </Section>

        <section className="grid gap-3 p-4" style={SURFACE} aria-label="Save">
          {problem && <p role="alert" className="text-[12.5px] font-semibold text-[#2755C5]">{problem}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void save()} disabled={saving || !changed || !!problem} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50" style={{ background: BLUE }}>
              {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save template
            </button>
            <button type="button" onClick={() => replace(initial)} disabled={!changed || saving} className={BTN} style={{ border: `1px solid ${BORDER}`, color: NAVY }}><RotateCcw size={14} aria-hidden /> Cancel</button>
            <button type="button" onClick={() => replace(defaultDesign(fallback))} disabled={saving} className={BTN} style={{ border: `1px solid ${BORDER}`, color: NAVY }}>Reset to original wording</button>
            <button type="button" onClick={() => void previewPdf()} disabled={!!problem} className={BTN} style={{ border: `1px solid ${BLUE_LINE}`, color: BLUE_TEXT }}><FileText size={14} aria-hidden /> Preview PDF</button>
            <span className="text-[12px]" style={{ color: SLATE }}>{changed ? "Unsaved changes" : versions[0] ? `Showing saved version ${versions[0].versionNo}` : "Showing the original wording"}</span>
          </div>
        </section>

        {versions.length > 0 && (
          <section className="overflow-hidden" style={SURFACE} aria-label="Saved versions">
            <div className={SECTION_HEAD}><h2 className={SECTION_TITLE}>Saved versions</h2></div>
            <ul className="divide-y divide-[#EEF2F6] text-[12.5px]">
              {versions.map((v) => (
                <li key={v.versionNo} className="flex flex-wrap justify-between gap-2 px-4 py-2" style={{ color: NAVY }}>
                  <span className="font-semibold">Version {v.versionNo}</span>
                  <span style={{ color: SLATE }}>{new Date(v.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {v.createdByName}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="grid content-start gap-2 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:overflow-auto">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg p-0.5" style={{ border: `1px solid ${BORDER}`, background: "#F5F8FC" }} role="tablist" aria-label="Preview">
            {(["live", "pdf"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => (v === "pdf" ? void previewPdf() : setView("live"))} className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-semibold" style={view === v ? { background: "#fff", color: NAVY, boxShadow: "0 1px 2px rgba(1,33,67,0.08)" } : { color: SLATE }}>
                {v === "live" ? <Eye size={13} aria-hidden /> : <FileText size={13} aria-hidden />} {v === "live" ? "Live preview" : "PDF preview"}
              </button>
            ))}
          </div>
          <span className="text-[11.5px]" style={{ color: SLATE }}>Blanks show their names</span>
        </div>
        {view === "live" ? (
          <div className="overflow-auto rounded-xl bg-[#EEF2F6] p-3" data-testid="live-preview">
            <LivePreview design={draft} entity={entity} />
          </div>
        ) : pdf === "loading" ? (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-white p-6 text-[13px]" style={{ border: `1px solid ${BORDER}`, color: SLATE }}><Loader2 size={15} className="animate-spin" aria-hidden /> Making the PDF…</p>
        ) : "error" in pdf ? (
          <p role="alert" className="rounded-xl bg-white p-6 text-[13px] font-semibold text-[#2755C5]" style={{ border: `1px solid ${BORDER}` }}>{pdf.error}</p>
        ) : (
          <iframe title="PDF preview" src={pdf.url} className="h-[78vh] w-full rounded-xl bg-white" style={{ border: `1px solid ${BORDER}` }} />
        )}
        <Link href={backHref as Route} className="inline-flex items-center gap-1.5 text-[13px] font-semibold hover:underline" style={{ color: NAVY }}>
          <ArrowLeft size={14} aria-hidden /> Back to {title}
        </Link>
      </div>
    </div>
  );
}

function LivePreview({ design, entity }: { design: LetterDesign; entity: string }) {
  const today = fmtDate(todayYmd());
  const rich = (text: string, key: string): React.ReactNode =>
    text.split(LETTER_TOKEN).map((part, i) => {
      const k = `${key}-${i}`;
      if (part.startsWith("{{")) {
        const [name = "", label = name] = part.slice(2, -2).split("|");
        if (name === "entity") return <React.Fragment key={k}>{entity}</React.Fragment>;
        if (name === "today") return <React.Fragment key={k}>{today}</React.Fragment>;
        return <span key={k} className="border-b border-dashed border-[#A9B7C5] text-[#717377]">{label}</span>;
      }
      if (part.startsWith("**")) return <strong key={k}>{rich(part.slice(2, -2), k)}</strong>;
      return part;
    });
  return (
    <div className="mx-auto grid w-full max-w-[595.28pt] content-start bg-white leading-relaxed text-[#1C252F] shadow-[0_8px_24px_-12px_rgba(1,33,67,0.35)] xl:[zoom:0.8]" style={sheetStyle(design)}>
      <LetterHeader design={design} entity={entity} />
      {design.blocks.map(({ visible, block: b }, i) => {
        if (!visible) return null;
        const k = `b${i}`;
        if (b.t === "title") return <h2 key={k} className="text-center text-[1.15em] font-bold uppercase">{rich(b.text, k)}</h2>;
        if (b.t === "h") return <h3 key={k} className="text-[1em] font-bold">{rich(b.text, k)}</h3>;
        if (b.t === "p") return <p key={k} className="whitespace-pre-wrap">{rich(b.text, k)}</p>;
        if (b.t === "ul") return <ul key={k} className="list-disc pl-6 grid gap-1">{b.items.map((t, j) => <li key={j}>{rich(t, `${k}-${j}`)}</li>)}</ul>;
        if (b.t === "table")
          return (
            <table key={k} className="w-full border-collapse">
              {b.head && <thead><tr>{b.head.map((c, j) => <th key={j} className="border border-[#C2CCD7] px-2 py-1.5 text-left">{c}</th>)}</tr></thead>}
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, n) => <td key={n} className="border border-[#C2CCD7] px-2 py-1.5 align-top">{rich(c, `${k}-${j}-${n}`)}</td>)}</tr>)}</tbody>
            </table>
          );
        return (
          <div key={k} className="grid grid-cols-[minmax(0,1fr)] content-start gap-2 pt-2">
            <strong>Signed by the {b.who}</strong>
            <p>Print your name: ______________________</p>
            <p>Date: ______________________</p>
            <p>Attach your signature: ______________________</p>
          </div>
        );
      })}
      {design.style.showSignature && (
        <div className="pt-4">
          <p className="font-bold">For {entity}</p>
          <div className="h-12" />
          <p className="font-bold">Signer</p>
          <p>{design.style.signatureRole}</p>
          <p>Date: {today}</p>
        </div>
      )}
      <LetterFooter design={design} />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden" style={SURFACE} aria-label={title}>
      <div className={SECTION_HEAD}><h2 className={SECTION_TITLE}>{title}</h2></div>
      <div className="grid gap-3 p-4">{children}</div>
    </section>
  );
}

function NumberBox({ label, value, step = 1, onChange }: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className={LABEL}>
      {label}
      <input type="number" step={step} className={`${CONTROL} w-24 tabular-nums`} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))} />
    </label>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: T[]; onChange: (v: T) => void }) {
  return (
    <div className={LABEL} role="radiogroup" aria-label={label}>
      {label}
      <div className="inline-flex rounded-lg p-0.5" style={{ border: `1px solid ${BORDER}`, background: "#F5F8FC" }}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)} className="h-7 rounded-md px-2.5 text-[12.5px] font-semibold capitalize" style={value === o ? { background: "#fff", color: NAVY, boxShadow: "0 1px 2px rgba(1,33,67,0.08)" } : { color: SLATE }}>{o}</button>
        ))}
      </div>
    </div>
  );
}

function IconButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-label={label} className="grid size-7 place-items-center rounded-md disabled:opacity-30" style={{ border: `1px solid ${BORDER}`, color: NAVY }}>{children}</button>
  );
}
