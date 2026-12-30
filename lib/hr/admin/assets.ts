/** Asset types and the code prefix each one gets. */
export const ASSET_TYPES: Record<string, string> = {
  Laptop: "LAP",
  Desktop: "DESK",
  Monitor: "MON",
  "Mobile Phone": "MOB",
  "SIM Card": "SIM",
  Keyboard: "KEY",
  Mouse: "MOU",
  Headset: "HEAD",
  Printer: "PRN",
  Router: "RTR",
  "Software Licence": "LIC",
  "ID Card": "IDC",
  Furniture: "FUR",
  Other: "AST",
};

/** The code after the highest one already used for this prefix: LAP-0001, LAP-0002… */
export function nextAssetCode(assetName: string, existing: readonly string[]): string {
  const prefix = ASSET_TYPES[assetName] ?? "AST";
  const top = existing.reduce((max, code) => {
    const m = code.match(new RegExp(`^${prefix}-(\\d+)$`));
    return m ? Math.max(max, Number(m[1])) : max;
  }, 0);
  return `${prefix}-${String(top + 1).padStart(4, "0")}`;
}
