import type { CSSProperties } from "react";
import type { SlipModel } from "@/lib/salary/slip-model";

/**
 * A salary slip on screen (View slip, and the template editor's live preview), drawn from the same model as the PDF
 * (lib/salary/slip-model.ts → lib/salary/slip-pdf.ts). Sizes are in points, as in the PDF, so the two look alike and the
 * sheet prints at A4 width. No hooks: usable from server and client components alike.
 */
const COLOR = { ink: "#0A0A0A", muted: "#525252", soft: "#737373", hairline: "#E5E5E5", brand: "#0A6CFF", brandDeep: "#B00500", deduction: "#B42318", addition: "#067647" } as const;
/** The PDF's Helvetica where there is one; Roboto (the app's own @font-face, with ₹) otherwise. No var(): an undefined
 * variable would void the whole list. */
const FONT = '"Helvetica Neue", Helvetica, Arial, Roboto, sans-serif';
const pt = (n: number) => `${n}pt`;

export function SlipSheet({ model, className = "", titleTag: TitleTag = "h1" }: { model: SlipModel; className?: string; /** The page's own heading level for the title (a preview inside another page: "p"). */ titleTag?: "h1" | "h2" | "p" }) {
  const { design: d } = model;
  const body = d.fontSize;
  const gap = d.sectionSpacing;
  // Words break only when one is too long for its line, as in the PDF.
  const wrap: CSSProperties = { overflowWrap: "break-word" };
  const hd = model.header;
  const side = hd?.logo && hd.logo.position !== "above";
  return (
    <div
      // On a phone the page margins would leave little room for the slip: 16px there (desktop, print and PDF keep them).
      className={`relative bg-white max-sm:!p-4 ${className}`}
      style={{ width: "100%", maxWidth: "595.28pt", padding: pt(d.margin), fontFamily: FONT, color: COLOR.ink, lineHeight: 1.156, boxSizing: "border-box" }}
      data-testid="slip-sheet"
    >
      {d.showStripe && (
        <div aria-hidden className="absolute inset-x-0 top-0" style={{ height: pt(5.7), background: `linear-gradient(to bottom, ${COLOR.brand} 0 ${pt(4.5)}, ${COLOR.brandDeep} ${pt(4.5)} 100%)` }} />
      )}

      {hd && (
        <header
          data-testid="slip-header"
          style={{
            display: "flex",
            flexDirection: side ? (hd.logo!.position === "right" ? "row-reverse" : "row") : "column",
            alignItems: side ? "center" : hd.align === "center" ? "center" : hd.align === "right" ? "flex-end" : "flex-start",
            gap: side ? pt(14) : pt(hd.spacing),
            marginBottom: pt(gap),
          }}
        >
          {hd.logo && (
            // eslint-disable-next-line @next/next/no-img-element -- a data URL saved with the template, not a page asset
            <img src={hd.logo.dataUrl} alt="Company logo" style={{ height: pt(hd.logo.height), width: "auto", maxWidth: side ? "30%" : "60%", objectFit: "contain", flexShrink: 0 }} />
          )}
          <div style={{ flex: side ? "1 1 0" : undefined, minWidth: 0, width: side ? undefined : "100%", textAlign: hd.align }}>
            <div data-testid="slip-company" style={{ ...wrap, fontWeight: 700, fontSize: pt(hd.fontSize), letterSpacing: /[A-Z]/.test(hd.company) && hd.company === hd.company.toUpperCase() ? pt(hd.fontSize * 0.05) : undefined }}>
              {hd.company}
            </div>
            {hd.address.map((l, i) => (
              <div key={i} style={{ ...wrap, fontSize: pt(9.5), color: COLOR.muted, marginTop: pt(i === 0 ? hd.spacing : Math.max(1.5, hd.spacing / 3)) }}>
                {l}
              </div>
            ))}
            {hd.contact && (
              <div style={{ ...wrap, fontSize: pt(9.5), color: COLOR.muted, marginTop: pt(hd.address.length ? Math.max(1.5, hd.spacing / 3) : hd.spacing) }}>
                {hd.contact}
              </div>
            )}
          </div>
        </header>
      )}

      <div style={{ textAlign: model.align, paddingBottom: pt(gap * 0.75), borderBottom: d.dividers ? `0.8pt solid ${COLOR.ink}` : undefined, marginBottom: pt(gap) }}>
        <TitleTag data-testid="slip-title" style={{ ...wrap, margin: 0, fontSize: pt(11.5 + (body - 11) * 0.5), fontWeight: 700, color: COLOR.brand, letterSpacing: pt(1.6), textTransform: "uppercase" }}>
          {model.title}
        </TitleTag>
        {model.period && (
          <p data-testid="slip-period" style={{ ...wrap, margin: `${pt(3)} 0 0`, fontSize: pt(body - 0.5), color: COLOR.muted }}>
            {model.period}
          </p>
        )}
      </div>

      <section aria-label="Employee" style={{ marginBottom: pt(gap) }}>
        <p style={{ margin: 0, fontSize: pt(7.5), fontWeight: 700, letterSpacing: pt(1.2), color: COLOR.soft }}>EMPLOYEE</p>
        <p data-testid="slip-employee" style={{ ...wrap, margin: `${pt(2)} 0 0`, fontSize: pt(body + 4), fontWeight: 700 }}>
          {model.employeeName}
        </p>
        {model.employee.length > 0 && (
          <dl style={{ margin: `${pt(6)} 0 0`, display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", columnGap: pt(18), rowGap: pt(6) }}>
            {model.employee.map((f) => (
              <div key={f.label} style={{ minWidth: 0 }}>
                <dt style={{ fontSize: pt(7.5), fontWeight: 700, letterSpacing: pt(0.8), color: COLOR.soft, textTransform: "uppercase" }}>{f.label}</dt>
                <dd style={{ ...wrap, margin: `${pt(2)} 0 0`, fontSize: pt(body) }}>{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <dl aria-label="Salary details" data-testid="slip-rows" style={{ margin: 0, borderTop: d.dividers ? `0.6pt solid ${COLOR.ink}` : undefined, borderBottom: d.dividers ? `0.8pt solid ${COLOR.ink}` : undefined }}>
        {model.rows.map((r, i) => {
          const total = r.tone === "total";
          const next = model.rows[i + 1];
          const pad = 4 + Math.max(0, body - 9) * 0.5;
          return (
            <div
              key={r.key}
              data-row={r.key}
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: pt(12),
                padding: `${pt(pad)} 0`,
                borderTop: total && i > 0 && d.dividers ? `0.5pt solid ${COLOR.ink}` : undefined,
                borderBottom: d.dividers && next && next.tone !== "total" ? `0.5pt solid ${COLOR.hairline}` : undefined,
              }}
            >
              <dt style={{ ...wrap, minWidth: 0, fontSize: pt(total ? body + 1.5 : body), fontWeight: total ? 700 : 400, color: total ? COLOR.ink : COLOR.muted }}>{r.label}</dt>
              <dd
                style={{
                  margin: 0,
                  flexShrink: 0,
                  whiteSpace: "nowrap",
                  fontVariantNumeric: "tabular-nums",
                  textAlign: "right",
                  fontSize: pt(total ? body + 1.5 : body),
                  fontWeight: total ? 700 : 400,
                  color: r.tone === "deduction" ? COLOR.deduction : r.tone === "addition" ? COLOR.addition : COLOR.ink,
                }}
              >
                {r.value}
              </dd>
            </div>
          );
        })}
      </dl>

      {model.notes.length > 0 && (
        <div style={{ marginTop: pt(gap * 0.6) }}>
          {model.notes.map((n) => (
            <p key={n} style={{ ...wrap, margin: `0 0 ${pt(3)}`, fontSize: pt(9), color: COLOR.muted }}>
              {n}
            </p>
          ))}
        </div>
      )}

      {model.footer && (
        <footer data-testid="slip-footer" style={{ marginTop: pt(gap * 2), paddingTop: pt(7), borderTop: `0.5pt solid ${COLOR.hairline}`, fontSize: pt(8.5), color: COLOR.soft }}>
          {model.footer.text && <p style={{ ...wrap, margin: `0 0 ${pt(3)}` }}>{model.footer.text}</p>}
          <p style={{ margin: 0, fontSize: pt(8) }}>{model.footer.source}</p>
        </footer>
      )}
    </div>
  );
}
