"use client";

import { SpecForm, type SpecFormFile } from "@/components/hr/spec-form";
import { INTERVIEW_FORM } from "@/lib/hr/candidates/form";
import type { FormValues } from "@/lib/hr/forms/types";
import { postFile } from "./upload-file";

export interface InterviewFormProps {
  initial: FormValues;
  files: SpecFormFile[];
  onSave: (values: FormValues, submit: boolean) => Promise<{ ok: true } | { ok: false; error: string }>;
  uploadUrl: string;
}

export function InterviewForm({ initial, files, onSave, uploadUrl }: InterviewFormProps) {
  return (
    <SpecForm
      spec={INTERVIEW_FORM}
      initial={initial}
      files={files}
      wizard
      submitLabel="Submit"
      onUpload={(data) => postFile<SpecFormFile>(uploadUrl, data)}
      onSave={onSave}
    />
  );
}
