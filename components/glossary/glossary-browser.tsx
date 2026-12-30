"use client";

import * as React from "react";
import { BookOpen, Search, Sparkles, X } from "lucide-react";
import { GLOSSARY_AREAS, filterGlossary, sortedGlossary, type GlossaryArea } from "@/lib/glossary";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const TERMS = sortedGlossary();

export function GlossaryBrowser() {
  const [query, setQuery] = React.useState("");
  const [area, setArea] = React.useState<GlossaryArea | null>(null);
  const shown = filterGlossary(TERMS, query, area);
  const groups = ALPHABET.map((letter) => ({ letter, items: shown.filter((e) => e.term.toUpperCase().startsWith(letter)) })).filter((g) => g.items.length);
  const has = new Set(groups.map((g) => g.letter));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <section aria-labelledby="glossary-title" className="gloss-hero sparkle-field relative isolate overflow-hidden rounded-2xl px-4 py-3 text-white sm:px-5">
        <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em]">
          <Sparkles size={14} aria-hidden /> Words we use
        </p>
        <h1 id="glossary-title" className="mt-0.5 flex items-center gap-2 text-white !text-[20px] !leading-tight [text-shadow:0_2px_12px_rgba(0,30,70,0.45)]">
          <BookOpen size={20} aria-hidden /> Glossary
        </h1>
        <p className="max-w-xl text-[12.5px] leading-snug max-sm:hidden">
          {TERMS.length} terms from across the system, in plain language. Search, pick an area, or jump to a letter.
        </p>
        <div className="relative mt-2 max-w-xl">
          <Search size={17} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input
            type="search"
            aria-label="Search the glossary"
            placeholder="Search a word or a meaning"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-9 w-full rounded-xl border border-white/70 bg-white pl-11 pr-11 text-[15px] text-ink-strong shadow-[0_14px_30px_-16px_rgba(0,30,70,0.7)] outline-none focus-visible:ring-4 focus-visible:ring-white/60 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-ink-muted hover:bg-surface-track">
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
      </section>

      <div role="group" aria-label="Filter by area" className="flex gap-2 overflow-x-auto pb-1">
        {[null, ...GLOSSARY_AREAS].map((a) => (
          <button
            key={a ?? "all"}
            type="button"
            aria-pressed={area === a}
            onClick={() => setArea(a)}
            className={`shrink-0 rounded-full border px-3 py-1 text-[12.5px] font-semibold transition ${area === a ? "gloss-button border-transparent text-white" : "border-hairline-strong bg-surface-card text-ink-soft hover:-translate-y-0.5"}`}
          >
            {a ?? "All areas"}
          </button>
        ))}
      </div>

      <nav aria-label="Jump to a letter" className="flex flex-wrap gap-1.5 rounded-2xl border border-hairline bg-surface-card p-2 max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:[&>*]:shrink-0">
        {ALPHABET.map((letter) =>
          has.has(letter) ? (
            <a key={letter} href={`#letter-${letter}`} className="gloss-button grid size-8 place-items-center rounded-lg text-[13px] font-bold text-white">
              {letter}
            </a>
          ) : (
            <span key={letter} aria-hidden className="grid size-8 place-items-center rounded-lg bg-surface-track text-[13px] text-ink-subtle opacity-60">
              {letter}
            </span>
          ),
        )}
      </nav>

      <p className="sr-only" role="status">{shown.length} terms shown</p>

      {groups.length === 0 && (
        <p className="rounded-2xl border border-hairline bg-surface-card px-5 py-10 text-center text-[14px] text-ink-muted">No term matches. Try another word or choose All areas.</p>
      )}

      {groups.map((g) => (
        <section key={g.letter} id={`letter-${g.letter}`} aria-labelledby={`heading-${g.letter}`} className="scroll-mt-28">
          <h2 id={`heading-${g.letter}`} className="mb-3 flex items-center gap-3 text-[22px] font-bold text-altus-red-deep">
            {g.letter}
            <span aria-hidden className="h-px flex-1 bg-gradient-to-r from-altus-red/45 to-transparent" />
          </h2>
          <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-3">
            {g.items.map((e) => (
              <div key={e.term} className="gloss-card rounded-2xl border border-hairline bg-surface-card p-3">
                <dt className="text-[15.5px] font-bold text-ink-strong">{e.term}</dt>
                <dd className="mt-1.5 text-[13.5px] leading-relaxed text-ink-muted">{e.meaning}</dd>
                <dd className="mt-1.5 inline-block rounded-full bg-altus-red/10 px-2.5 py-0.5 text-[11px] font-semibold text-altus-red-deep">{e.area}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
