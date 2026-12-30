import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import { pdfText } from "@/lib/salary/slip-pdf";
import { decodeLogo } from "@/lib/salary/slip-template";
import { fmtDate } from "@/lib/dates";
import { LETTER_TOKEN, type LetterDesign } from "./design";

const INK = "#1F2430";

function appLogo(): Buffer | null {
  try {
    return readFileSync(path.join(process.cwd(), "public", "logo.png"));
  } catch {
    return null;
  }
}

/** The template as an A4 PDF with sample values: fields that depend on a person print as [Label]. */
export async function renderLetterPdf(design: LetterDesign, sample: { entity: string; today: string; title: string }): Promise<Buffer> {
  const m = design.style.margin;
  const size = design.style.fontSize;
  const gap = design.style.sectionSpacing;
  const doc = new PDFDocument({ size: "A4", margin: m, info: { Title: sample.title, Author: sample.entity } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  const width = doc.page.width - m * 2;
  const bottom = () => doc.page.height - m;
  const room = (h: number) => {
    if (doc.y + h > bottom()) doc.addPage();
  };

  // Helvetica has no arrows, and a character it cannot draw also throws off the width of the line.
  const fill = (s: string) =>
    pdfText(
      s.replace(/\u2192/g, ">").replace(/\{\{([^}]+)\}\}/g, (_, body: string) => {
        const [name = "", label = name] = body.split("|");
        return name === "entity" ? sample.entity : name === "today" ? fmtDate(sample.today) : `[${label}]`;
      }),
    );
  /** A paragraph with **bold** runs, flowing at the current position. */
  const rich = (text: string, x = m, w = width, bold = false) => {
    const parts = text.split(LETTER_TOKEN).filter(Boolean);
    const runs = parts.map((p) => (p.startsWith("**") ? { s: fill(p.slice(2, -2)), b: true } : { s: fill(p), b: bold }));
    if (!runs.length) return void doc.moveDown(0.5);
    runs.forEach((r, i) => {
      doc.font(r.b ? "Helvetica-Bold" : "Helvetica").fontSize(size).fillColor(INK);
      const opts = { width: w, continued: i < runs.length - 1, lineGap: 2 };
      if (i === 0) doc.text(r.s, x, doc.y, opts);
      else doc.text(r.s, opts);
    });
  };

  if (design.style.stripe) doc.save().rect(0, 0, doc.page.width, 5).fill("#0A6CFF").restore();

  const h = design.header;
  if (h.show) {
    const bytes = h.showLogo ? (h.logo ? (decodeLogo(h.logo).ok ? Buffer.from(h.logo.split(",")[1]!, "base64") : null) : appLogo()) : null;
    let logoW = 0;
    if (bytes) {
      const img = (doc as unknown as { openImage(src: Buffer): { width: number; height: number } }).openImage(bytes);
      logoW = Math.min(width * 0.4, (h.logoHeight * img.width) / Math.max(1, img.height));
    }
    const top = doc.y;
    const above = h.logoPosition === "above";
    if (bytes && above) {
      const x = h.align === "center" ? m + (width - logoW) / 2 : h.align === "right" ? m + width - logoW : m;
      doc.image(bytes, x, top, { fit: [logoW, h.logoHeight] });
      doc.y = top + h.logoHeight + 6;
    } else if (bytes) {
      doc.image(bytes, h.logoPosition === "left" ? m : m + width - logoW, top, { fit: [logoW, h.logoHeight] });
      doc.y = top;
    }
    const side = bytes && !above;
    const x = side && h.logoPosition === "left" ? m + logoW + 12 : m;
    const w = side ? width - logoW - 12 : width;
    const name = h.companyName || sample.entity;
    doc.font("Helvetica-Bold").fontSize(h.fontSize).fillColor(INK).text(pdfText(h.uppercase ? name.toUpperCase() : name), x, doc.y, { width: w, align: h.align });
    for (const line of [...h.address.split("\n"), h.contact].filter(Boolean)) doc.font("Helvetica").fontSize(9.5).fillColor("#525252").text(pdfText(line), x, doc.y, { width: w, align: h.align });
    doc.y = Math.max(doc.y, side ? top + h.logoHeight : 0) + 8;
    doc.save().moveTo(m, doc.y).lineTo(m + width, doc.y).lineWidth(1.5).strokeColor("#0A6CFF").stroke().restore();
    doc.y += gap + 4;
  }
  if (design.heading) {
    doc.font("Helvetica-Bold").fontSize(size + 2).fillColor(INK).text(pdfText(design.heading.toUpperCase()), m, doc.y, { width, align: "center" });
    doc.y += gap;
  }

  const table = (rows: string[][], head?: string[]) => {
    const all = head ? [head, ...rows] : rows;
    const cols = Math.max(1, ...all.map((r) => r.length));
    const cw = width / cols;
    all.forEach((r, n) => {
      const bold = !!head && n === 0;
      const cells = r.map((c) => fill(c).replace(/\*\*/g, ""));
      doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
      const height = Math.max(size + 4, ...cells.map((c) => doc.heightOfString(c || " ", { width: cw - 10 }))) + 8;
      room(height);
      const y = doc.y;
      cells.forEach((c, i) => {
        doc.save().rect(m + i * cw, y, cw, height).lineWidth(0.5).strokeColor("#CFC9D6").stroke().restore();
        doc.fillColor(INK).text(c, m + i * cw + 5, y + 4, { width: cw - 10, height: height - 4 });
      });
      doc.x = m;
      doc.y = y + height;
    });
  };

  for (const { visible, block: b } of design.blocks) {
    if (!visible) continue;
    room(size * 3);
    if (b.t === "title") doc.font("Helvetica-Bold").fontSize(size + 2).fillColor(INK).text(fill(b.text).replace(/\*\*/g, "").toUpperCase(), m, doc.y, { width, align: "center" });
    else if (b.t === "h") rich(b.text, m, width, true);
    else if (b.t === "p") rich(b.text);
    else if (b.t === "ul")
      for (const item of b.items) {
        room(size * 2);
        const y = doc.y;
        doc.font("Helvetica").fontSize(size).fillColor(INK).text("•", m + 6, y, { lineBreak: false });
        doc.y = y;
        rich(item, m + 20, width - 20);
        doc.y += 2;
      }
    else if (b.t === "table") table(b.rows, b.head);
    else {
      room(size * 9);
      rich(`**Signed by the ${b.who}**`);
      for (const l of ["Print your name:", "Date:", "Attach your signature:"]) {
        doc.y += 6;
        rich(`${l} ______________________`);
      }
    }
    doc.x = m;
    doc.y += gap;
  }

  if (design.style.showSignature) {
    room(size * 10);
    doc.y += gap;
    rich(`**For ${sample.entity}**`);
    doc.y += 34;
    rich("**[Signer]**");
    rich(design.style.signatureRole);
    rich(`Date: ${fmtDate(sample.today)}`);
  }
  if (design.style.showFooter && design.style.footerText) {
    room(30);
    doc.y += gap;
    doc.save().moveTo(m, doc.y).lineTo(m + width, doc.y).lineWidth(0.5).strokeColor("#E5E5E5").stroke().restore();
    doc.font("Helvetica").fontSize(8.5).fillColor("#737373").text(pdfText(design.style.footerText), m, doc.y + 6, { width });
  }
  doc.end();
  return done;
}
