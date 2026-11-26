import PDFDocument from "pdfkit";
import { RUPEE_GLYPH } from "@/lib/salary/rupee-glyph";
import type { SlipModel } from "@/lib/salary/slip-model";
import { decodeLogo } from "@/lib/salary/slip-template";

/**
 * The salary slip as an A4 PDF (pdfkit), drawn from the same model as View slip (lib/salary/slip-model.ts).
 *
 * Laid out in two steps so nothing can overlap: `layoutSalarySlip` measures every block with pdfkit's own font metrics
 * (wrapped heights included) and places each one BELOW the one before; `drawSalarySlip` then paints exactly those boxes.
 * (The old slip placed its title and month relative to `doc.y` after a `lineBreak: false` heading — which pdfkit never
 * advances — so they were drawn inside the company name.) The rupee sign is drawn as an outline (lib/salary/rupee-glyph.ts)
 * and the minus sign as an en dash: Helvetica can encode neither.
 */
export const A4 = { width: 595.28, height: 841.89 } as const;

const COLOR = { ink: "#0A0A0A", muted: "#525252", soft: "#737373", hairline: "#E5E5E5", brand: "#0A6CFF", brandDeep: "#B00500", deduction: "#B42318", addition: "#067647" } as const;
/** Helvetica's ascender (Helvetica and Helvetica-Bold alike), as a fraction of the font size: where pdfkit puts the baseline. */
const HELVETICA_ASCENT = 0.718;
type Font = "Helvetica" | "Helvetica-Bold";
type Align = "left" | "center" | "right";

export type Placed =
  | { kind: "text"; role: string; text: string; x: number; y: number; w: number; h: number; font: Font; size: number; color: string; align: Align; characterSpacing: number }
  | { kind: "money"; role: string; text: string; x: number; y: number; w: number; h: number; font: Font; size: number; color: string; align: Align }
  | { kind: "image"; role: string; bytes: Buffer; x: number; y: number; w: number; h: number }
  | { kind: "rule"; role: string; x: number; y: number; w: number; h: number; color: string }
  | { kind: "rect"; role: string; x: number; y: number; w: number; h: number; color: string };

export interface SlipLayout {
  pages: Placed[][];
  /** Where the header block ends (its last line's bottom), for checks. */
  headerBottom: number;
}

export interface SlipPdfMeta {
  /** Who is downloading it, for the footer. */
  downloadedBy?: string | null;
  downloadedAt?: Date;
  /** Document title (the file's properties). */
  title?: string;
}

/** Text Helvetica can print: the minus sign becomes an en dash, non-breaking spaces plain ones, a stray rupee sign "Rs.". */
export function pdfText(s: string): string {
  return s.replace(/−/g, "–").replace(/[   ]/g, " ").replace(/₹\s?/g, "Rs. ");
}
/** A single-line amount: only the minus sign and spaces change; each rupee sign is drawn as its outline. */
function moneyText(s: string): string {
  return s.replace(/−/g, "–").replace(/[   ]/g, " ");
}

function textHeight(doc: PDFKit.PDFDocument, text: string, font: Font, size: number, width: number, characterSpacing = 0): number {
  doc.font(font).fontSize(size);
  return doc.heightOfString(text, { width, characterSpacing, lineBreak: true });
}
function moneyWidth(doc: PDFKit.PDFDocument, text: string, font: Font, size: number): number {
  doc.font(font).fontSize(size);
  let w = 0;
  for (const part of text.split(/(₹)/)) {
    if (!part) continue;
    w += part === "₹" ? (RUPEE_GLYPH.advance * size) / RUPEE_GLYPH.unitsPerEm : doc.widthOfString(part);
  }
  return w;
}

/**
 * The slip's layout. A slip that would run onto a second page is laid out again with its spacing tightened — the space
 * between sections, inside each salary line and between employee details, in steps down to about a third (never below
 * 4 pt between sections) — so it stays on one page. Only text too long for any spacing continues on a new page, still
 * without overlapping, with the footer at the foot of the last page. Sizes, margins and text never change.
 */
export function layoutSalarySlip(doc: PDFKit.PDFDocument, model: SlipModel, meta: SlipPdfMeta = {}): SlipLayout {
  let best = layoutOnce(doc, model, meta, 1);
  for (const squeeze of [0.75, 0.5, 0.35]) {
    if (best.pages.length === 1) break;
    best = layoutOnce(doc, model, meta, squeeze);
  }
  return best;
}

function layoutOnce(doc: PDFKit.PDFDocument, model: SlipModel, meta: SlipPdfMeta, squeeze: number): SlipLayout {
  const W = A4.width;
  const H = A4.height;
  const m = model.design.margin;
  const left = m;
  const right = W - m;
  const cw = right - left;
  const body = model.design.fontSize;
  const gap = Math.max(4, model.design.sectionSpacing * squeeze);
  const pages: Placed[][] = [[]];
  let ops = pages[0]!;
  let y = m;

  const text = (role: string, t: string, x: number, at: number, w: number, font: Font, size: number, color: string, align: Align = "left", characterSpacing = 0) => {
    const s = pdfText(t);
    const h = textHeight(doc, s, font, size, w, characterSpacing);
    ops.push({ kind: "text", role, text: s, x, y: at, w, h, font, size, color, align, characterSpacing });
    return h;
  };
  const rule = (role: string, at: number, color: string, weight: number) => ops.push({ kind: "rule", role, x: left, y: at, w: cw, h: weight, color });

  // ── footer: measured first, so the content never runs into it ──
  const footer = model.footer
    ? (() => {
        const metaLine = `${model.footer.source}${meta.downloadedBy ? ` · Downloaded by ${meta.downloadedBy}${meta.downloadedAt ? ` on ${fmtWhen(meta.downloadedAt)}` : ""}` : ""}`;
        const tH = model.footer.text ? textHeight(doc, pdfText(model.footer.text), "Helvetica", 8.5, cw) : 0;
        const mH = textHeight(doc, pdfText(metaLine), "Helvetica", 8, cw);
        return { metaLine, tH, mH, height: tH + (tH ? 3 : 0) + mH };
      })()
    : null;
  const bottom = H - m - (footer ? footer.height + 14 : 0);
  /** Starts a new page when `h` more points won't fit above the footer. */
  const need = (h: number) => {
    if (y + h <= bottom || y === m) return;
    ops = [];
    pages.push(ops);
    y = m;
  };

  if (model.design.showStripe) {
    ops.push({ kind: "rect", role: "stripe", x: 0, y: 0, w: W, h: 4.5, color: COLOR.brand });
    ops.push({ kind: "rect", role: "stripe", x: 0, y: 4.5, w: W, h: 1.2, color: COLOR.brandDeep });
  }

  // ── company header ──
  let headerBottom = y;
  if (model.header) {
    const hd = model.header;
    let logo: { bytes: Buffer; w: number; h: number } | null = null;
    if (hd.logo) {
      const d = decodeLogo(hd.logo.dataUrl);
      if (d.ok) {
        const bytes = Buffer.from(d.bytes);
        // pdfkit's openImage (its size, before drawing) isn't in @types/pdfkit.
        const img = (doc as unknown as { openImage(src: Buffer): { width: number; height: number } }).openImage(bytes);
        let h = hd.logo.height;
        let w = (h * img.width) / Math.max(1, img.height);
        const maxW = cw * (hd.logo.position === "above" ? 0.6 : 0.3);
        if (w > maxW) {
          h = (h * maxW) / w;
          w = maxW;
        }
        logo = { bytes, w, h };
      }
    }
    const lines = [
      { role: "company", text: hd.company, font: "Helvetica-Bold" as Font, size: hd.fontSize, color: COLOR.ink, spacing: /[A-Z]/.test(hd.company) && hd.company === hd.company.toUpperCase() ? hd.fontSize * 0.05 : 0 },
      ...hd.address.map((t) => ({ role: "address", text: t, font: "Helvetica" as Font, size: 9.5, color: COLOR.muted, spacing: 0 })),
      ...(hd.contact ? [{ role: "contact", text: hd.contact, font: "Helvetica" as Font, size: 9.5, color: COLOR.muted, spacing: 0 }] : []),
    ];
    const logoGap = 14;
    const side = logo && hd.logo!.position !== "above";
    const textX = side && hd.logo!.position === "left" ? left + logo!.w + logoGap : left;
    const textW = side ? cw - logo!.w - logoGap : cw;
    const heights = lines.map((l) => textHeight(doc, pdfText(l.text), l.font, l.size, textW, l.spacing));
    const between = (i: number) => (i === 0 ? hd.spacing : Math.max(1.5, hd.spacing / 3));
    const textH = heights.reduce((a, h, i) => a + h + (i < heights.length - 1 ? between(i) : 0), 0);
    if (logo && !side) {
      const lx = hd.align === "center" ? left + (cw - logo.w) / 2 : hd.align === "right" ? right - logo.w : left;
      ops.push({ kind: "image", role: "logo", bytes: logo.bytes, x: lx, y, w: logo.w, h: logo.h });
      y += logo.h + hd.spacing;
    }
    const blockH = side ? Math.max(logo!.h, textH) : textH;
    if (side) ops.push({ kind: "image", role: "logo", bytes: logo!.bytes, x: hd.logo!.position === "left" ? left : right - logo!.w, y: y + (blockH - logo!.h) / 2, w: logo!.w, h: logo!.h });
    let ty = y + (blockH - textH) / 2;
    lines.forEach((l, i) => {
      const h = text(l.role, l.text, textX, ty, textW, l.font, l.size, l.color, hd.align, l.spacing);
      ty += h + (i < lines.length - 1 ? between(i) : 0);
    });
    y += blockH;
    headerBottom = y;
    y += gap;
  }

  // ── title and period ──
  const titleSize = 11.5 + (body - 11) * 0.5;
  y += text("title", model.title.toUpperCase(), left, y, cw, "Helvetica-Bold", titleSize, COLOR.brand, model.align, 1.6);
  if (model.period) {
    y += 3;
    y += text("period", model.period, left, y, cw, "Helvetica", body - 0.5, COLOR.muted, model.align);
  }
  y += gap * 0.75;
  if (model.design.dividers) {
    rule("rule-head", y, COLOR.ink, 0.8);
    y += 0.8;
  }
  y += gap;

  // ── employee ──
  y += text("employee-label", "EMPLOYEE", left, y, cw, "Helvetica-Bold", 7.5, COLOR.soft, "left", 1.2);
  y += 2;
  y += text("employee-name", model.employeeName, left, y, cw, "Helvetica-Bold", body + 4, COLOR.ink);
  if (model.employee.length) {
    y += 6;
    const colGap = 18;
    const colW = (cw - colGap) / 2;
    for (let i = 0; i < model.employee.length; i += 2) {
      const pair = model.employee.slice(i, i + 2);
      const cellH = pair.map((f) => textHeight(doc, pdfText(f.label.toUpperCase()), "Helvetica-Bold", 7.5, colW, 0.8) + 2 + textHeight(doc, pdfText(f.value), "Helvetica", body, colW));
      need(Math.max(...cellH));
      pair.forEach((f, k) => {
        const x = left + k * (colW + colGap);
        const lh = text("employee-field-label", f.label.toUpperCase(), x, y, colW, "Helvetica-Bold", 7.5, COLOR.soft, "left", 0.8);
        text("employee-field", f.value, x, y + lh + 2, colW, "Helvetica", body, COLOR.ink);
      });
      y += Math.max(...cellH) + 6 * squeeze;
    }
    y -= 6 * squeeze;
  }
  y += gap;

  // ── salary lines ──
  if (model.design.dividers) {
    rule("rule-rows", y, COLOR.ink, 0.6);
    y += 0.6;
  }
  const valueW = Math.min(200, cw * 0.4);
  const labelW = cw - valueW - 12;
  const pad = (4 + Math.max(0, body - 9) * 0.5) * Math.max(0.5, squeeze);
  model.rows.forEach((r, i) => {
    const total = r.tone === "total";
    const size = total ? body + 1.5 : body;
    const font: Font = total ? "Helvetica-Bold" : "Helvetica";
    const label = pdfText(r.label);
    const lh = textHeight(doc, label, font, size, labelW);
    const vh = size * 1.16;
    const rowH = Math.max(lh, vh) + pad * 2;
    need(rowH + 1);
    if (total && i > 0 && model.design.dividers) {
      rule("rule-total", y, COLOR.ink, 0.5);
      y += 0.5;
    }
    ops.push({ kind: "text", role: "row-label", text: label, x: left, y: y + pad, w: labelW, h: lh, font, size, color: total ? COLOR.ink : COLOR.muted, align: "left", characterSpacing: 0 });
    const color = r.tone === "deduction" ? COLOR.deduction : r.tone === "addition" ? COLOR.addition : COLOR.ink;
    ops.push({ kind: "money", role: "row-value", text: moneyText(r.value), x: right - valueW, y: y + pad, w: valueW, h: vh, font, size, color, align: "right" });
    y += rowH;
    const next = model.rows[i + 1];
    if (model.design.dividers && next && next.tone !== "total") {
      rule("rule-row", y, COLOR.hairline, 0.5);
      y += 0.5;
    }
  });
  if (model.design.dividers) {
    rule("rule-rows-end", y, COLOR.ink, 0.8);
    y += 0.8;
  }

  // ── notes ──
  if (model.notes.length) {
    y += gap * 0.6;
    for (const n of model.notes) {
      // A note that fits on one line keeps its rupee signs (drawn as outlines); a longer one wraps, with "Rs.".
      const s = moneyText(n);
      const oneLine = moneyWidth(doc, s, "Helvetica", 9) <= cw;
      const h = oneLine ? 9 * 1.16 : textHeight(doc, pdfText(n), "Helvetica", 9, cw);
      need(h);
      if (oneLine) ops.push({ kind: "money", role: "note", text: s, x: left, y, w: cw, h, font: "Helvetica", size: 9, color: COLOR.muted, align: "left" });
      else text("note", n, left, y, cw, "Helvetica", 9, COLOR.muted);
      y += h + 3;
    }
  }

  // ── footer, at the foot of the last page ──
  if (footer && model.footer) {
    if (y + 14 > bottom) {
      ops = [];
      pages.push(ops);
      y = m;
    }
    let fy = H - m - footer.height;
    ops.push({ kind: "rule", role: "rule-footer", x: left, y: fy - 7, w: cw, h: 0.5, color: COLOR.hairline });
    if (model.footer.text) fy += text("footer", model.footer.text, left, fy, cw, "Helvetica", 8.5, COLOR.soft) + 3;
    text("footer-meta", footer.metaLine, left, fy, cw, "Helvetica", 8, COLOR.soft);
  }
  return { pages, headerBottom };
}

export function drawSalarySlip(doc: PDFKit.PDFDocument, layout: SlipLayout) {
  layout.pages.forEach((ops, i) => {
    if (i > 0) doc.addPage({ size: "A4", margin: 0 });
    for (const op of ops) {
      if (op.kind === "rect") doc.save().rect(op.x, op.y, op.w, op.h).fill(op.color).restore();
      else if (op.kind === "rule") doc.save().strokeColor(op.color).lineWidth(op.h).moveTo(op.x, op.y + op.h / 2).lineTo(op.x + op.w, op.y + op.h / 2).stroke().restore();
      else if (op.kind === "image") doc.image(op.bytes, op.x, op.y, { width: op.w, height: op.h });
      else if (op.kind === "text") doc.font(op.font).fontSize(op.size).fillColor(op.color).text(op.text, op.x, op.y, { width: op.w, align: op.align, characterSpacing: op.characterSpacing, lineBreak: true });
      else drawMoney(doc, op);
    }
  });
}

/** One line with rupee signs drawn as outlines, aligned within its box. */
function drawMoney(doc: PDFKit.PDFDocument, op: Extract<Placed, { kind: "money" }>) {
  const total = moneyWidth(doc, op.text, op.font, op.size);
  let x = op.align === "right" ? op.x + op.w - total : op.align === "center" ? op.x + (op.w - total) / 2 : op.x;
  const s = op.size / RUPEE_GLYPH.unitsPerEm;
  for (const part of op.text.split(/(₹)/)) {
    if (!part) continue;
    if (part === "₹") {
      doc.save().translate(x, op.y + HELVETICA_ASCENT * op.size).scale(s, -s).path(RUPEE_GLYPH.path);
      // Bold amounts: the outline is Roboto Regular, so it is thickened to sit beside Helvetica-Bold.
      if (op.font === "Helvetica-Bold") doc.lineWidth(60).fillAndStroke(op.color, op.color);
      else doc.fill(op.color);
      doc.restore();
      x += RUPEE_GLYPH.advance * s;
    } else {
      doc.font(op.font).fontSize(op.size).fillColor(op.color).text(part, x, op.y, { lineBreak: false });
      x += doc.widthOfString(part);
    }
  }
}

export function newSlipDocument(meta: SlipPdfMeta = {}): PDFKit.PDFDocument {
  // margin 0: the layout keeps its own margins, so pdfkit never adds a page of its own.
  return new PDFDocument({ size: "A4", layout: "portrait", margin: 0, info: { Title: meta.title ?? "Salary Slip", Author: "JMT Drive Solutions", Subject: "Salary Slip" } });
}

export async function renderSalarySlipPdf(model: SlipModel, meta: SlipPdfMeta = {}): Promise<Buffer> {
  const doc = newSlipDocument(meta);
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  drawSalarySlip(doc, layoutSalarySlip(doc, model, meta));
  doc.end();
  return done;
}

function fmtWhen(d: Date): string {
  return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
