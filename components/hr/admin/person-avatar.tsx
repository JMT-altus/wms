/** Initials grounds: each person keeps one colour everywhere, picked from their name. */
const GROUNDS = [
  "linear-gradient(135deg, #5982FF, #2C4EE2)",
  "linear-gradient(135deg, #70C8FF, #5D8DF8)",
  "linear-gradient(135deg, #4AB9F1, #2D83AC)",
  "linear-gradient(135deg, #509DF3, #0068C2)",
  "linear-gradient(135deg, #638AF6, #2E4FCE)",
  "linear-gradient(135deg, #73A0FF, #3B6CDE)",
  "linear-gradient(135deg, #2BBCEE, #0081A6)",
];

const SIZE = { sm: "w-8 h-8 text-[12px]", md: "w-11 h-11 text-[14px]", lg: "w-16 h-16 text-[20px] max-sm:w-14 max-sm:h-14 max-sm:text-[17px]" } as const;

/** A photo, or the person's initials on a colour of their own. */
export function EmployeeAvatar({ name, url, size = "md" }: { name: string; url: string | null; size?: keyof typeof SIZE }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  const ring = "ring-2 ring-white shadow-[0_4px_10px_-4px_rgba(26,55,72,0.45)]";
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element -- avatar URLs come from several hosts
    <img src={url} alt="" className={`${SIZE[size]} ${ring} rounded-full object-cover shrink-0`} />
  ) : (
    <span aria-hidden className={`${SIZE[size]} ${ring} grid shrink-0 place-items-center rounded-full font-bold text-white`} style={{ background: GROUNDS[hash % GROUNDS.length] }}>{initials || "?"}</span>
  );
}
