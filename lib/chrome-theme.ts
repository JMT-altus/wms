/**
 * The sidebar and header theme. Every module uses the white-and-blue panel (the Employees look). The eight modules
 * with a sidebar of their own apply the same classes themselves (`rail-light rail-module`, app/globals.css).
 * Presentation only — nothing else keys off this.
 */
export function isLightChrome(pathname: string | null | undefined): boolean {
  return Boolean(pathname);
}
