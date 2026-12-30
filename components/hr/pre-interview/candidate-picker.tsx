"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { Select, type SelectOption } from "@/components/ui/select";
import { PersonDialog } from "./person-dialog";
import { card, label } from "../ui";

export function CandidatePicker({ options, value, basePath, allowNew, hint }: { options: SelectOption[]; value: string; basePath: string; allowNew?: boolean; hint?: string }) {
  const router = useRouter();
  const [adding, setAdding] = React.useState(false);
  const open = (id: string) => router.push(`${basePath}?id=${id}` as never);
  return (
    <div className={`${card} flex flex-wrap items-end gap-3 p-4 print:hidden`}>
      <div className="w-full sm:max-w-[360px]">
        <span className={label}>Candidate</span>
        <Select options={options} value={value} onValueChange={open} searchable placeholder="- Select candidate -" searchPlaceholder="Search candidate…" ariaLabel="Candidate" />
      </div>
      {allowNew && (
        <button type="button" onClick={() => setAdding(true)} className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#9BB7F9] bg-[#F2F9FF] px-4 text-[14px] font-semibold text-[#2441BA] transition-colors hover:bg-[#E3F1FF] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 max-sm:w-full">
          <UserPlus size={15} aria-hidden /> New candidate
        </button>
      )}
      {hint && !value && <span className="text-[13px] text-ink-muted pb-3">{hint}</span>}
      {allowNew && <PersonDialog mode="create" open={adding} onClose={() => setAdding(false)} onCreated={open} />}
    </div>
  );
}
