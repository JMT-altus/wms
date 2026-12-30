import * as React from "react";
import type { LetterDesign } from "@/lib/hr/letters/design";

/** Header, footer and page styling shared by the letter page and the template editor's live preview. */
export function sheetStyle(design: LetterDesign): React.CSSProperties {
  const { style } = design;
  return {
    fontSize: `${style.fontSize}pt`,
    rowGap: `${style.sectionSpacing}pt`,
    padding: `${style.margin}pt`,
    borderTop: style.stripe ? "5px solid #0A6CFF" : undefined,
    printColorAdjust: "exact",
    WebkitPrintColorAdjust: "exact",
  };
}

export function LetterHeader({ design, entity }: { design: LetterDesign; entity: string }) {
  const h = design.header;
  if (!h.show) return design.heading ? <h2 className="text-center text-[1.15em] font-bold uppercase">{design.heading}</h2> : null;
  const above = h.logoPosition === "above";
  const items = { left: "flex-start", center: "center", right: "flex-end" }[h.align];
  return (
    <>
      <div className="flex gap-3 border-b-2 pb-3" style={{ borderColor: "#0A6CFF", flexDirection: above ? "column" : h.logoPosition === "right" ? "row-reverse" : "row", alignItems: above ? items : "center" }}>
        {h.showLogo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={h.logo ?? "/logo.png"} alt="" style={{ height: `${h.logoHeight}pt`, width: "auto" }} />
        )}
        <div className="flex-1 self-stretch" style={{ textAlign: h.align }}>
          <strong className="block leading-tight" style={{ fontSize: `${h.fontSize}pt`, textTransform: h.uppercase ? "uppercase" : "none" }}>{h.companyName || entity}</strong>
          {h.address && <p className="whitespace-pre-line text-[#525252]">{h.address}</p>}
          {h.contact && <p className="text-[#525252]">{h.contact}</p>}
        </div>
      </div>
      {design.heading && <h2 className="text-center text-[1.15em] font-bold uppercase">{design.heading}</h2>}
    </>
  );
}

export function LetterFooter({ design }: { design: LetterDesign }) {
  if (!design.style.showFooter || !design.style.footerText) return null;
  return <p className="border-t border-[#E5E5E5] pt-2 text-[8.5pt] text-[#737373]">{design.style.footerText}</p>;
}
