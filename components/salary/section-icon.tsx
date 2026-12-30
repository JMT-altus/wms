import type { LucideIcon } from "lucide-react";

const TONE = {
  blue: { background: "#E5F1FE", color: "#0055A1" },
  amber: { background: "#E4F4FF", color: "#006693" },
  teal: { background: "#E5F1FF", color: "#25698A" },
  violet: { background: "#DDECFD", color: "#2644BA" },
  coral: { background: "#E1EFFD", color: "#385EB5" },
} as const;

/** The tinted square beside a salary card's title. Decorative: the title says what the card is. */
export function SectionIcon({ icon: Icon, tone = "blue" }: { icon: LucideIcon; tone?: keyof typeof TONE }) {
  return (
    <span aria-hidden className="grid size-7 shrink-0 place-items-center rounded-lg" style={TONE[tone]}>
      <Icon size={15} aria-hidden />
    </span>
  );
}
