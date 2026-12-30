"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { X } from "lucide-react";
import { saveSkills, setAssetsAllocated } from "@/app/(app)/hr/records/actions";
import { HR_GRADIENT } from "./gradient";
import { badge, badgeTone, btnPrimary, btnSecondary, field } from "../ui";
import { useAction } from "./modal";

export function PersonPicker({ value, people }: { value: string; people: { id: string; name: string }[] }) {
  const router = useRouter();
  return (
    <select aria-label="Person" className={`${field} !mt-0 !py-1.5 !w-auto max-w-full`} value={value} onChange={(e) => router.push(`/hr/records/${e.target.value}` as Route)}>
      {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

export function AssetsAllocatedButton({ employeeId, allocated }: { employeeId: string; allocated: boolean }) {
  const { busy, run } = useAction();
  return (
    <button type="button" className={allocated ? btnSecondary : btnPrimary} style={allocated ? undefined : { background: HR_GRADIENT }} disabled={busy}
      onClick={() => void run(() => setAssetsAllocated(employeeId, !allocated), allocated ? "Marked as pending." : "Assets marked allocated.")}>
      {allocated ? "Undo allocation" : "Mark Assets Allocated"}
    </button>
  );
}

export function SkillsChecklist({ employeeId, skills, options }: { employeeId: string; skills: string[]; options: string[] }) {
  const [picked, setPicked] = React.useState(() => new Set(skills));
  const [list, setList] = React.useState(() => [...new Set([...options, ...skills])]);
  const [draft, setDraft] = React.useState("");
  const { busy, run } = useAction();

  const add = () => {
    const name = draft.trim();
    if (name && !list.some((s) => s.toLowerCase() === name.toLowerCase())) setList([...list, name]);
    setDraft("");
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
      <span className={`${badge} ${badgeTone.grey} justify-self-start`}>{picked.size} selected</span>
      <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((s) => (
          <li key={s} className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 transition-colors ${picked.has(s) ? "border-[#B1C8FF] bg-[#F2F9FF]" : "border-[#E1E6EB] hover:bg-[#F8FCFF]"}`}>
            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-[13.5px] text-ink-strong [overflow-wrap:anywhere]">
              <input type="checkbox" className="h-4 w-4 shrink-0" style={{ accentColor: "#2C4EE2" }} checked={picked.has(s)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(s); else n.delete(s); return n; })} />
              {s}
            </label>
            <button type="button" aria-label={`Remove ${s}`} className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-ink-subtle transition-colors hover:bg-[#E1EEFB] hover:text-[#2A53B2]" onClick={() => { setList(list.filter((x) => x !== s)); setPicked((p) => { const n = new Set(p); n.delete(s); return n; }); }}><X size={13} /></button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <input aria-label="New skill" placeholder="Add a skill" maxLength={60} className={`${field} !mt-0 min-w-0 flex-1 basis-[180px] sm:!w-[220px] sm:flex-none`} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className={btnSecondary} onClick={add}>Add</button>
        <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={busy} onClick={() => void run(() => saveSkills(employeeId, [...picked], list), "Skills saved.")}>Save checklist</button>
      </div>
    </div>
  );
}
