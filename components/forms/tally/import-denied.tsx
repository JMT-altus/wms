import Link from "next/link";
import { FORMS_ROUTES } from "@/lib/tally/sections";
import { CARD_STYLE, FORMS_ROSE, SectionHead } from "./ui";

/**
 * Shown instead of a Tally import screen (Tally Data Import, Sales Orders →
 * Import, an import batch) to someone the gate refuses
 * (lib/auth/tally-import-access.ts). Rendered by the page itself rather than
 * thrown: a production build drops a thrown error's message, so a refusal would
 * otherwise read as "This page could not be loaded". Nothing is read or changed.
 */
export function TallyImportDenied({ eyebrow, title, deniedForPerson }: { eyebrow: string; title: string; deniedForPerson: boolean }) {
  return (
    <div>
      <SectionHead eyebrow={eyebrow} title={title} lede="Importing Tally data into the WMS." />
      <section role="alert" className="rounded-section bg-surface-card w-full max-w-[640px] p-10 max-md:p-6" style={CARD_STYLE}>
        <p className="text-ink-subtle" style={{ fontSize: 12, fontWeight: 700, letterSpacing: "0.10em", textTransform: "uppercase" }}>
          Access denied
        </p>
        <h2 className="text-ink-strong mt-2" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.25 }}>
          You don&apos;t have access to Tally Data Import.
        </h2>
        <p className="text-ink-muted mt-3" style={{ fontSize: 14.5, lineHeight: 1.6 }}>
          {deniedForPerson
            ? "The “Tally Data Import — Upload and import” permission is set to Deny for you in Field Permissions."
            : "It needs the “Tally Data Import — Upload and import” permission, which a super-admin grants to a person in Admin & Master Setup → Field Permissions."}{" "}
          Nothing has been changed.
        </p>
        <Link href={FORMS_ROUTES.overview} className="mt-6 inline-block rounded-pill px-4 py-2 text-[13px] font-bold text-white" style={{ background: `linear-gradient(135deg, #FB7185 0%, ${FORMS_ROSE} 100%)` }}>
          Forms overview →
        </Link>
      </section>
    </div>
  );
}
