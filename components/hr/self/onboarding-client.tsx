"use client";

import { saveOnboarding } from "@/app/(app)/hr/self-actions/onboarding";
import { ONBOARDING_SPEC } from "@/lib/hr/self/onboarding-spec";
import type { FormValues } from "@/lib/hr/forms/types";
import { SpecForm, type SpecFormFile } from "../spec-form";
import { uploadSelfFile } from "./upload";

export function OnboardingClient({ employeeId, initial, files }: { employeeId: string; initial: FormValues; files: SpecFormFile[] }) {
  return (
    <SpecForm
      spec={ONBOARDING_SPEC}
      initial={initial}
      files={files}
      submitLabel="Submit Onboarding"
      onSave={(values, submit) => saveOnboarding(employeeId, values, submit)}
      onUpload={(data) => {
        data.set("purpose", "onboarding");
        data.set("employeeId", employeeId);
        return uploadSelfFile(data);
      }}
    />
  );
}
