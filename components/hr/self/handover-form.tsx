"use client";

import { saveExitForm } from "@/app/(app)/hr/self-actions/exit";
import { HANDOVER_SPEC } from "@/lib/hr/self/exit-spec";
import type { FormValues } from "@/lib/hr/forms/types";
import { SpecForm } from "../spec-form";

export function HandoverForm({ employeeId, initial }: { employeeId: string; initial: FormValues }) {
  return (
    <SpecForm spec={HANDOVER_SPEC} initial={initial} submitLabel="Submit clearance"
      onSave={(values, submit) => saveExitForm("handover", employeeId, values, submit)} />
  );
}
