import "server-only";
import PDFDocument from "pdfkit";
import type { Line } from "./forms";

/** pdfkit's built-in Helvetica only encodes Latin-1 plus a few marks: the rupee sign is spelt, the rest becomes "?". */
const latin = (s: string) => s.replace(/\u20b9/g, "Rs.").replace(/[^\t\n\r\x20-\x7e\u00a0-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u2026]/g, "?");

export function recordPdf(args: { title: string; subtitle: string; lines: readonly Line[] }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 50 });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.font("Helvetica-Bold").fontSize(16).text(latin(args.title));
    doc.moveDown(0.2).font("Helvetica").fontSize(9).fillColor("#666666").text(latin(args.subtitle));
    doc.fillColor("#111111").moveDown();
    if (!args.lines.length) doc.fontSize(10).text("No answers have been saved.");
    for (const l of args.lines) {
      doc.fontSize(10);
      const indent = 50 + l.depth * 14;
      if (l.label) {
        doc.font("Helvetica-Bold").text(latin(l.value ? `${l.label}: ` : l.label), indent, doc.y, { continued: Boolean(l.value) });
      }
      if (l.value) doc.font("Helvetica").text(latin(l.value), l.label ? undefined : indent);
      doc.moveDown(0.25);
    }
    doc.end();
  });
}
