"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowLeft, ArrowUp, Eye, FileText, Loader2, RotateCcw, Save } from "lucide-react";
import { fireToast } from "@/lib/toast";
import { saveSalarySlipTemplate } from "@/app/(app)/salary-slip/template/actions";
import { SlipSheet } from "@/components/salary/slip-sheet";
import { buildSlipModel, sampleSlipRun } from "@/lib/salary/slip-model";
import { SLIP_EMPLOYEE_FIELDS, SLIP_LIMITS, SLIP_PREVIEW_URL, SLIP_ROWS, SLIP_TEMPLATES_NOT_READY, decodeLogo, templateProblem, type Align, type LogoPosition, type SlipTemplate } from "@/lib/salary/slip-template";
import { BLUE, BLUE_LINE, BLUE_TEXT, BORDER, BTN, CONTROL, NAVY, SECTION_HEAD, SECTION_TITLE, SLATE, SURFACE } from "@/components/salary/ui";

/**
 * Employees → Salary Slip → Edit template. A simple form on the left, the slip as it will look on the right (live, with
 * invented sample figures), a PDF preview of the unsaved template, and Save / Cancel. Saving makes a new version; the
 * server checks the permission and every value again (app/(app)/salary-slip/template/actions.ts).
 */
export interface TemplateEditorProps {
  initial: SlipTemplate;
  savedVersionNo: number | null;
  versions: { versionNo: number; createdAt: string; createdByName: string; appliesToEarlier: boolean }[];
  /** Database update 0143 is there: saving is possible. */
  ready: boolean;
  orgCompanyName: string;
  sampleMonth: string;
}

const LABEL = "grid gap-1 text-[12px] font-semibold text-[#5B6B85]";
const CHECK = "flex items-center gap-2 text-[13px] text-[#0B1F44]";

/**
 * Why the PDF preview failed, in words. Never a bare status code: the server's own explanation when it gave one (a
 * template value it refused, a missing permission, a failure with a reference to quote), otherwise what the status means
 * and what to do. A preview never saves anything, so every message can say so.
 */
async function previewFailure(res: Response): Promise<string> {
  // The preview never redirects; only the sign-in check in front of every page does, when the session has ended.
  if (res.type === "opaqueredirect" || res.status === 401 || (res.status >= 300 && res.status < 400)) return "Your session has ended. Sign in again, then preview — nothing was saved.";
  const body = (await Promise.resolve()
    .then(() => res.json())
    .catch(() => null)) as { error?: unknown } | null;
  const said = typeof body?.error === "string" && body.error.trim() ? body.error : null;
  if (res.status === 403) return said ?? "You don't have the permission to preview the salary slip template.";
  if (res.status === 404)
    return "The PDF preview wasn't found on the server (error 404). This usually means the app was updated and the server hasn't been restarted since — ask an administrator to restart it. Nothing was saved; the live preview still shows how the slip will look.";
  return said ?? `The preview couldn't be made (error ${res.status}). Nothing was saved. Please try again.`;
}

export function SalarySlipTemplateEditor({ initial, savedVersionNo, versions, ready, orgCompanyName, sampleMonth }: TemplateEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<SlipTemplate>(initial);
  const [appliesToEarlier, setAppliesToEarlier] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [notice, setNotice] = React.useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [view, setView] = React.useState<"live" | "pdf">("live");
  /** The PDF of the template as it was when Preview PDF was pressed (`of`), or why it couldn't be made. */
  const [pdf, setPdf] = React.useState<{ url: string; of: string } | { error: string } | "loading" | null>(null);
  const [logoError, setLogoError] = React.useState<string | null>(null);
  const previewSeq = React.useRef(0);

  const draftJson = React.useMemo(() => JSON.stringify(draft), [draft]);
  const initialJson = React.useMemo(() => JSON.stringify(initial), [initial]);
  const dirty = draftJson !== initialJson;
  // Choosing "every salary slip" for the template already shown is a change worth saving too: it is how earlier slips
  // take on the current look.
  const changed = dirty || appliesToEarlier;
  const problem = templateProblem(draft);
  const saveBlocked = saving
    ? null
    : !ready
      ? "Save is off because this database doesn't have update 0143 yet — see the note at the top."
      : problem
        ? "Save is off until the problem above is fixed."
        : !changed
          ? "Nothing to save yet: change the template, or choose “Every salary slip” to apply it to slips already generated."
          : null;
  const pdfStale = pdf !== null && typeof pdf === "object" && "url" in pdf && pdf.of !== draftJson;
  const model = React.useMemo(() => buildSlipModel(sampleSlipRun(sampleMonth), draft, { orgCompanyName }), [draft, sampleMonth, orgCompanyName]);
  React.useEffect(() => () => void (pdf && typeof pdf === "object" && "url" in pdf && URL.revokeObjectURL(pdf.url)), [pdf]);

  const set = <K extends keyof SlipTemplate>(part: K, patch: Partial<SlipTemplate[K]>) => {
    setDraft((t) => ({ ...t, [part]: { ...t[part], ...patch } }));
    setNotice(null);
  };
  const moveRow = (i: number, by: -1 | 1) =>
    setDraft((t) => {
      const rows = [...t.rows];
      const j = i + by;
      if (j < 0 || j >= rows.length) return t;
      [rows[i], rows[j]] = [rows[j]!, rows[i]!];
      return { ...t, rows };
    });
  const moveField = (i: number, by: -1 | 1) =>
    setDraft((t) => {
      const fields = [...t.employee.fields];
      const j = i + by;
      if (j < 0 || j >= fields.length) return t;
      [fields[i], fields[j]] = [fields[j]!, fields[i]!];
      return { ...t, employee: { fields } };
    });

  async function readLogo(file: File | Blob) {
    setLogoError(null);
    if (file.size > SLIP_LIMITS.logoBytes) return setLogoError(`The logo can be up to ${SLIP_LIMITS.logoBytes / 1024} KB.`);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    }).catch(() => null);
    if (!dataUrl) return setLogoError("That file couldn't be read.");
    const d = decodeLogo(dataUrl);
    if (!d.ok) return setLogoError(d.error);
    set("header", { logo: dataUrl, showLogo: true });
  }
  async function takeAppLogo() {
    const res = await fetch("/logo.png").catch(() => null);
    if (!res?.ok) return setLogoError("The app's logo couldn't be loaded.");
    await readLogo(await res.blob());
  }

  /** The unsaved template, drawn as a PDF by the server with the same sample figures as the live preview. Saves nothing. */
  async function previewPdf() {
    const seq = ++previewSeq.current;
    const of = draftJson;
    const show = (next: { url: string; of: string } | { error: string }) => {
      if (seq === previewSeq.current) setPdf(next); // an older, slower answer never replaces a newer one
      else if ("url" in next) URL.revokeObjectURL(next.url);
    };
    setView("pdf");
    setPdf("loading");
    let res: Response;
    try {
      // "manual": an ended session's redirect to the sign-in page is told as that, instead of being followed.
      res = await fetch(SLIP_PREVIEW_URL, { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify({ template: draft, month: sampleMonth }) });
    } catch {
      return show({ error: "The preview couldn't reach the server. Check the connection and try again — nothing was saved." });
    }
    if (!res.ok) return show({ error: await previewFailure(res) });
    const blob = await Promise.resolve()
      .then(() => res.blob())
      .catch(() => null);
    if (!blob || !blob.type.startsWith("application/pdf")) return show({ error: "The server's answer wasn't a PDF, so there is nothing to show. Nothing was saved. Please try again." });
    show({ url: URL.createObjectURL(blob), of });
  }

  async function save() {
    if (problem || !ready || !changed) return;
    setSaving(true);
    setNotice(null);
    try {
      const r = await saveSalarySlipTemplate({ template: draft, appliesToEarlier });
      if (!r.ok) return setNotice({ tone: "bad", text: r.error });
      const scope = appliesToEarlier ? "every salary slip, including those already generated" : "salary slips generated from now on";
      setNotice({ tone: "ok", text: `Saved as version ${r.versionNo}. It applies to ${scope}.` });
      fireToast({ message: `Salary slip template saved (version ${r.versionNo}).`, type: "success" });
      setAppliesToEarlier(false); // the choice belongs to that save; the next one starts from "from now on" again
      router.refresh();
    } catch {
      setNotice({ tone: "bad", text: "The template couldn't be saved. Nothing was changed. Please try again." });
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    setDraft(initial);
    setAppliesToEarlier(false);
    setLogoError(null);
    setNotice({ tone: "ok", text: "Changes discarded: the form shows the saved template again." });
  }

  const h = draft.header;
  const d = draft.design;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="grid content-start gap-4">
        {!ready && (
          <p role="status" data-testid="tpl-not-ready" className="rounded-lg px-4 py-3 text-[13px]" style={{ background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E" }}>
            {SLIP_TEMPLATES_NOT_READY}
          </p>
        )}

        <Section title="A · Company header">
          <label className={CHECK}>
            <input type="checkbox" checked={d.showHeader} onChange={(e) => set("design", { showHeader: e.target.checked })} /> Show the company header
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className={LABEL}>
              Company name
              <input className={CONTROL} value={h.companyName} maxLength={SLIP_LIMITS.companyName} placeholder={`The employee's paying entity (else ${orgCompanyName})`} onChange={(e) => set("header", { companyName: e.target.value })} aria-label="Company name" />
            </label>
            <label className={LABEL}>
              Contact details (optional)
              <input className={CONTROL} value={h.contact} maxLength={SLIP_LIMITS.contact} placeholder="Phone · email · website" onChange={(e) => set("header", { contact: e.target.value })} aria-label="Contact details" />
            </label>
          </div>
          <label className={LABEL}>
            Address (optional, up to {SLIP_LIMITS.addressLines} lines)
            <textarea className={`${CONTROL} h-auto py-1.5`} rows={3} value={h.address} maxLength={SLIP_LIMITS.address} onChange={(e) => set("header", { address: e.target.value })} aria-label="Address" />
          </label>
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <Choice label="Alignment" value={h.align} options={["left", "center", "right"] as Align[]} onChange={(v) => set("header", { align: v })} />
            <NumberBox label="Name size (pt)" value={h.fontSize} range={SLIP_LIMITS.headerFontSize} onChange={(v) => set("header", { fontSize: v })} />
            <NumberBox label="Line spacing (pt)" value={h.spacing} range={SLIP_LIMITS.headerSpacing} onChange={(v) => set("header", { spacing: v })} />
            <label className={CHECK}>
              <input type="checkbox" checked={h.uppercase} onChange={(e) => set("header", { uppercase: e.target.checked })} /> Name in capitals
            </label>
          </div>
          <div className="grid gap-2 rounded-lg p-3" style={{ border: `1px dashed ${BORDER}` }}>
            <div className="flex flex-wrap items-center gap-2">
              <label className={CHECK}>
                <input type="checkbox" checked={h.showLogo} disabled={!h.logo} onChange={(e) => set("header", { showLogo: e.target.checked })} /> Show the logo
              </label>
              <label className={`${BTN} cursor-pointer`} style={{ border: `1px solid ${BORDER}`, color: BLUE_TEXT }}>
                Upload a logo (PNG or JPEG, up to {SLIP_LIMITS.logoBytes / 1024} KB)
                <input type="file" accept="image/png,image/jpeg" className="sr-only" aria-label="Upload a logo" onChange={(e) => e.target.files?.[0] && void readLogo(e.target.files[0])} />
              </label>
              <button type="button" className={BTN} style={{ border: `1px solid ${BORDER}`, color: BLUE_TEXT }} onClick={() => void takeAppLogo()}>
                Use the JMT logo
              </button>
              {h.logo && (
                <button type="button" className={BTN} style={{ border: `1px solid ${BORDER}`, color: "#B42318" }} onClick={() => set("header", { logo: null, showLogo: false })}>
                  Remove the logo
                </button>
              )}
            </div>
            {logoError && (
              <p role="alert" className="text-[12.5px] font-semibold text-[#B42318]">
                {logoError}
              </p>
            )}
            <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
              <NumberBox label="Logo height (pt)" value={h.logoHeight} range={SLIP_LIMITS.logoHeight} onChange={(v) => set("header", { logoHeight: v })} />
              <Choice label="Logo position" value={h.logoPosition} options={["left", "right", "above"] as LogoPosition[]} onChange={(v) => set("header", { logoPosition: v })} />
            </div>
          </div>
        </Section>

        <Section title="B · Title and employee details">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <label className={LABEL}>
              Title (shown in capitals)
              <input className={CONTROL} value={draft.title.text} maxLength={SLIP_LIMITS.title} onChange={(e) => set("title", { text: e.target.value })} aria-label="Title" />
            </label>
            <label className={CHECK}>
              <input type="checkbox" checked={draft.title.showPeriod} onChange={(e) => set("title", { showPeriod: e.target.checked })} /> Show the salary month and year
            </label>
          </div>
          <p className="text-[12px]" style={{ color: SLATE }}>
            The employee&apos;s name is always shown. Below it, in this order (the system records no employee ID):
          </p>
          <ul className="grid gap-1" aria-label="Employee details">
            {draft.employee.fields.map((f, i) => (
              <li key={f.key} className="flex items-center justify-between gap-2 rounded-md px-2 py-1" style={{ border: `1px solid ${BORDER}` }}>
                <label className={CHECK}>
                  <input type="checkbox" checked={f.visible} onChange={(e) => setDraft((t) => ({ ...t, employee: { fields: t.employee.fields.map((x, k) => (k === i ? { ...x, visible: e.target.checked } : x)) } }))} />
                  {SLIP_EMPLOYEE_FIELDS[f.key]}
                </label>
                <Mover label={SLIP_EMPLOYEE_FIELDS[f.key]} first={i === 0} last={i === draft.employee.fields.length - 1} onMove={(by) => moveField(i, by)} />
              </li>
            ))}
          </ul>
        </Section>

        <Section title="C · Salary details">
          <p className="text-[12px]" style={{ color: SLATE }}>
            Choose which lines show, in what order, and what they are called. The figures are always the salary run&apos;s own; nothing here changes them.
          </p>
          <label className={CHECK}>
            <input type="checkbox" checked={d.hideZeroRows} onChange={(e) => set("design", { hideZeroRows: e.target.checked })} /> Hide deduction lines that are zero
          </label>
          <ul className="grid gap-1" aria-label="Salary lines">
            {draft.rows.map((r, i) => (
              <li key={r.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md px-2 py-1" style={{ border: `1px solid ${BORDER}` }}>
                <input type="checkbox" checked={r.visible} aria-label={`Show ${SLIP_ROWS[r.key].label}`} onChange={(e) => setDraft((t) => ({ ...t, rows: t.rows.map((x, k) => (k === i ? { ...x, visible: e.target.checked } : x)) }))} />
                <input
                  className={`${CONTROL} w-full`}
                  value={r.label}
                  maxLength={SLIP_LIMITS.rowLabel}
                  placeholder={SLIP_ROWS[r.key].label}
                  title={SLIP_ROWS[r.key].hint}
                  aria-label={`Label for ${SLIP_ROWS[r.key].label}`}
                  onChange={(e) => setDraft((t) => ({ ...t, rows: t.rows.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)) }))}
                />
                <Mover label={SLIP_ROWS[r.key].label} first={i === 0} last={i === draft.rows.length - 1} onMove={(by) => moveRow(i, by)} />
              </li>
            ))}
          </ul>
        </Section>

        <Section title="D · Design">
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <NumberBox label="Text size (pt)" value={d.fontSize} range={SLIP_LIMITS.bodyFontSize} step={0.5} onChange={(v) => set("design", { fontSize: v })} />
            <NumberBox label="Section spacing (pt)" value={d.sectionSpacing} range={SLIP_LIMITS.sectionSpacing} onChange={(v) => set("design", { sectionSpacing: v })} />
            <NumberBox label="Page margins (pt)" value={d.margin} range={SLIP_LIMITS.margin} onChange={(v) => set("design", { margin: v })} />
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className={CHECK}>
              <input type="checkbox" checked={d.dividers} onChange={(e) => set("design", { dividers: e.target.checked })} /> Divider lines
            </label>
            <label className={CHECK}>
              <input type="checkbox" checked={d.showStripe} onChange={(e) => set("design", { showStripe: e.target.checked })} /> Colour band at the top
            </label>
            <label className={CHECK}>
              <input type="checkbox" checked={d.showFooter} onChange={(e) => set("design", { showFooter: e.target.checked })} /> Show the footer
            </label>
          </div>
          <label className={LABEL}>
            Footer text
            <input className={CONTROL} value={d.footerText} maxLength={SLIP_LIMITS.footerText} disabled={!d.showFooter} onChange={(e) => set("design", { footerText: e.target.value })} aria-label="Footer text" />
          </label>
        </Section>

        <section className="grid gap-3 p-4" style={SURFACE} aria-label="Save">
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-[12px] font-semibold" style={{ color: SLATE }}>
              Apply the saved template to
            </legend>
            <label className={CHECK}>
              <input type="radio" name="applies" checked={!appliesToEarlier} onChange={() => setAppliesToEarlier(false)} /> Salary slips generated from now on — slips already generated keep their look
            </label>
            <label className={CHECK}>
              <input type="radio" name="applies" checked={appliesToEarlier} onChange={() => setAppliesToEarlier(true)} /> Every salary slip, including those already generated
            </label>
          </fieldset>
          {problem && (
            <p role="alert" className="text-[12.5px] font-semibold text-[#B42318]">
              {problem}
            </p>
          )}
          {notice && (
            <p role={notice.tone === "bad" ? "alert" : "status"} className="text-[13px] font-semibold" style={{ color: notice.tone === "bad" ? "#B42318" : "#067647" }}>
              {notice.text}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saveBlocked !== null || saving}
              aria-describedby={saveBlocked ? "tpl-save-blocked" : undefined}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
              style={{ background: BLUE }}
            >
              {saving ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Save size={14} aria-hidden />} Save template
            </button>
            <button type="button" onClick={cancel} disabled={!changed || saving} className={BTN} style={{ border: `1px solid ${BORDER}`, color: NAVY }}>
              <RotateCcw size={14} aria-hidden /> Cancel
            </button>
            <button type="button" onClick={() => void previewPdf()} disabled={!!problem} className={BTN} style={{ border: `1px solid ${BLUE_LINE}`, color: BLUE_TEXT }}>
              <FileText size={14} aria-hidden /> Preview PDF
            </button>
            <span className="text-[12px]" style={{ color: SLATE }}>
              {changed ? "Unsaved changes" : savedVersionNo ? `Showing saved version ${savedVersionNo}` : "Showing the built-in template — no version has been saved yet"}
            </span>
          </div>
          {saveBlocked && (
            <p id="tpl-save-blocked" className="text-[12px]" style={{ color: SLATE }}>
              {saveBlocked}
            </p>
          )}
        </section>

        {versions.length > 0 && (
          <section className="overflow-hidden" style={SURFACE} aria-labelledby="tpl-versions">
            <div className={SECTION_HEAD}>
              <h2 id="tpl-versions" className={SECTION_TITLE}>
                Saved versions
              </h2>
            </div>
            <ul className="divide-y divide-[#EEF2F7] text-[12.5px]">
              {versions.map((v) => (
                <li key={v.versionNo} className="flex flex-wrap justify-between gap-2 px-4 py-2" style={{ color: NAVY }}>
                  <span className="font-semibold">Version {v.versionNo}</span>
                  <span style={{ color: SLATE }}>
                    {new Date(v.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {v.createdByName} · {v.appliesToEarlier ? "all slips" : "slips from then on"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="grid content-start gap-2 xl:sticky xl:top-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg p-0.5" style={{ border: `1px solid ${BORDER}`, background: "#F5F7FB" }} role="tablist" aria-label="Preview">
            {(["live", "pdf"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => (v === "pdf" ? void previewPdf() : setView("live"))}
                className="inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[12.5px] font-semibold"
                style={view === v ? { background: "#fff", color: NAVY, boxShadow: "0 1px 2px rgba(11,31,68,0.08)" } : { color: SLATE }}
              >
                {v === "live" ? <Eye size={13} aria-hidden /> : <FileText size={13} aria-hidden />} {v === "live" ? "Live preview" : "PDF preview"}
              </button>
            ))}
          </div>
          <span className="text-[11.5px]" style={{ color: SLATE }}>
            Sample figures — nobody&apos;s salary
          </span>
        </div>
        {view === "live" ? (
          <div className="overflow-auto rounded-xl bg-[#EEF2F7] p-3" data-testid="live-preview">
            {/* A4 width scaled to the column on wide screens; on a phone the sheet simply takes the width there is. */}
            <div className="mx-auto w-full max-w-[595.28pt] shadow-[0_8px_24px_-12px_rgba(11,31,68,0.35)] xl:[zoom:0.72]">
              <SlipSheet model={model} titleTag="p" />
            </div>
          </div>
        ) : pdf === "loading" || pdf === null ? (
          <p role="status" className="flex items-center gap-2 rounded-xl bg-white p-6 text-[13px]" style={{ border: `1px solid ${BORDER}`, color: SLATE }}>
            <Loader2 size={15} className="animate-spin" aria-hidden /> Making the PDF…
          </p>
        ) : "error" in pdf ? (
          <p role="alert" className="rounded-xl bg-white p-6 text-[13px] font-semibold text-[#B42318]" style={{ border: `1px solid ${BORDER}` }}>
            {pdf.error}
          </p>
        ) : (
          <>
            {pdfStale && (
              <p role="status" className="rounded-lg px-3 py-2 text-[12.5px]" style={{ background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E" }}>
                You&apos;ve changed the template since this PDF was made. Press Preview PDF again to see the changes, or switch to Live preview.
              </p>
            )}
            <iframe title="PDF preview" src={pdf.url} className="h-[78vh] w-full rounded-xl bg-white" style={{ border: `1px solid ${BORDER}` }} />
          </>
        )}
        <Link href={"/salary-slip" as Route} className="inline-flex items-center gap-1.5 text-[13px] font-semibold hover:underline" style={{ color: NAVY }}>
          <ArrowLeft size={14} aria-hidden /> Back to Salary Slip
        </Link>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden" style={SURFACE} aria-label={title}>
      <div className={SECTION_HEAD}>
        <h2 className={SECTION_TITLE}>{title}</h2>
      </div>
      <div className="grid gap-3 p-4">{children}</div>
    </section>
  );
}

function NumberBox({ label, value, range, step = 1, onChange }: { label: string; value: number; range: readonly [number, number]; step?: number; onChange: (v: number) => void }) {
  return (
    <label className={LABEL}>
      {label}
      <input
        type="number"
        className={`${CONTROL} w-24 tabular-nums`}
        min={range[0]}
        max={range[1]}
        step={step}
        value={Number.isFinite(value) ? value : ""}
        aria-label={label}
        onChange={(e) => onChange(e.target.value === "" ? Number.NaN : Number(e.target.value))}
      />
    </label>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: T[]; onChange: (v: T) => void }) {
  return (
    <div className={LABEL} role="radiogroup" aria-label={label}>
      {label}
      <div className="inline-flex rounded-lg p-0.5" style={{ border: `1px solid ${BORDER}`, background: "#F5F7FB" }}>
        {options.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)} className="h-7 rounded-md px-2.5 text-[12.5px] font-semibold capitalize" style={value === o ? { background: "#fff", color: NAVY, boxShadow: "0 1px 2px rgba(11,31,68,0.08)" } : { color: SLATE }}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

function Mover({ label, first, last, onMove }: { label: string; first: boolean; last: boolean; onMove: (by: -1 | 1) => void }) {
  return (
    <span className="inline-flex gap-1">
      <button type="button" disabled={first} onClick={() => onMove(-1)} aria-label={`Move ${label} up`} className="grid size-7 place-items-center rounded-md disabled:opacity-30" style={{ border: `1px solid ${BORDER}`, color: NAVY }}>
        <ArrowUp size={13} aria-hidden />
      </button>
      <button type="button" disabled={last} onClick={() => onMove(1)} aria-label={`Move ${label} down`} className="grid size-7 place-items-center rounded-md disabled:opacity-30" style={{ border: `1px solid ${BORDER}`, color: NAVY }}>
        <ArrowDown size={13} aria-hidden />
      </button>
    </span>
  );
}
