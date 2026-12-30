"use client";

import { useRouter } from "next/navigation";
import type { Route } from "next";
import { field, label as labelCls } from "../ui";

/** A select that reloads the page with the chosen value in the query string. */
export function ParamSelect({
  path,
  params,
  name,
  label,
  value,
  options,
  placeholder,
}: {
  path: string;
  /** Query values to keep. */
  params?: Record<string, string>;
  name: string;
  label: string;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  placeholder?: string;
}) {
  const router = useRouter();
  return (
    <label className="block min-w-0 flex-1 basis-[150px] sm:max-w-[320px]">
      <span className={labelCls}>{label}</span>
      <select
        className={field}
        value={value}
        onChange={(e) => {
          const q = new URLSearchParams(params);
          if (e.target.value) q.set(name, e.target.value);
          else q.delete(name);
          router.push(`${path}?${q.toString()}` as Route);
        }}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
