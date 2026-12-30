import type { FieldSpec, FormSpec, FormValues } from "@/lib/hr/forms/types";
import { missingIn } from "@/lib/hr/forms/validate";

const t = (key: string, label: string, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: "text", required: true, ...extra });
const phone = (key: string, label: string): FieldSpec => t(key, label, { type: "phone" });
const file = (key: string, label: string, extra: Partial<FieldSpec> = {}): FieldSpec => ({ key, label, type: "file", required: true, ...extra });
const opt = { required: false } as const;

const ADDRESS = [
  ["line1", "Line 1 (House / Building / Society)"],
  ["line2", "Line 2 (Road / Nagar)"],
  ["line3", "Line 3 (Area / Suburb)"],
  ["city", "City"],
  ["state", "State"],
  ["pincode", "Pincode"],
  ["landmark", "Landmark"],
] as const;

export const ONBOARDING_SPEC: FormSpec = {
  sections: [
    {
      id: "personal",
      title: "Personal Details",
      fields: [
        t("first_name", "First Name"),
        t("middle_name", "Middle Name", { hint: "NA if none" }),
        t("last_name", "Last Name"),
        phone("phone", "Phone No"),
        file("selfie", "Selfie (face cut, plain background)"),
        file("cv", "CV", { ...opt, hint: "Optional. PDF or Word." }),
      ],
    },
    {
      id: "previous",
      title: "Previous Employment",
      hint: "Optional. Leave blank if this is your first job.",
      fields: [
        t("last_ctc", "Last Drawn CTC (Rs./yr)", { ...opt, hint: "NA if first job" }),
        t("last_designation", "Designation", opt),
        t("last_company", "Last Company Name", opt),
        t("last_company_address", "Last Company Address", { ...opt, type: "textarea" }),
        file("salary_certificate", "Last Salary Certificate", opt),
        file("salary_bank_proof", "Last Salary - bank proof", opt),
      ],
    },
    {
      id: "background",
      title: "Background Verification",
      hint: "Family and two references outside the family (friends or neighbours). Type NA where not applicable.",
      fields: [
        ...(
          [
            ["father", "Father's"],
            ["mother", "Mother's"],
            ["brother", "Brother's"],
            ["sister", "Sister's"],
            ["ref1", "Reference 1"],
            ["ref2", "Reference 2"],
          ] as const
        ).flatMap(([k, l]) => [
          t(`${k}_name`, `${l} Name`, k === "brother" || k === "sister" ? { hint: "NA if none" } : {}),
          // Plain text, so that "NA" can be typed.
          t(`${k}_phone`, `${l} Phone`, k === "brother" || k === "sister" ? { hint: "NA if none" } : {}),
        ]),
      ],
    },
    {
      id: "emergency",
      title: "Emergency Contacts",
      hint: "At least TWO direct family members we can reach in an emergency, each with name, relation and mobile number.",
      repeat: { key: "emergency", itemLabel: "Contact", addLabel: "Add Emergency Contact", min: 2, max: 6 },
      fields: [t("name", "Name"), t("relation", "Relation"), phone("mobile", "Mobile Number")],
    },
    {
      id: "permanent",
      title: "Permanent Address",
      fields: ADDRESS.map(([k, l]) => t(`perm_${k}`, l)),
    },
    {
      id: "current",
      title: "Current Address",
      hint: "Choose Yes if it is the same as your permanent address - the fields fill automatically.",
      fields: [
        { key: "same_as_permanent", label: "Same as Permanent?", type: "yesno", required: true, wide: true },
        ...ADDRESS.map(([k, l]) => t(`cur_${k}`, l, { showIf: { key: "same_as_permanent", equals: "No" } })),
        // Read-only mirror shown while "Yes"; the server copies the permanent answers into cur_* on save.
        ...ADDRESS.map(([k, l]) =>
          t(`same_${k}`, l, { ...opt, showIf: { key: "same_as_permanent", equals: "Yes" }, compute: (v) => v[`perm_${k}`] ?? "" }),
        ),
      ],
    },
    {
      id: "native",
      title: "Native Place (if applicable)",
      hint: "Your home town, if different from the addresses above. Optional.",
      fields: [
        t("native_address", "Native Place Address (Village / Town / Area)", { ...opt, wide: true }),
        t("native_city", "District / City", opt),
        t("native_state", "State", opt),
        t("native_pincode", "Pincode", opt),
      ],
    },
    {
      id: "identity",
      title: "Identification Details",
      fields: [
        file("latest_selfie", "Latest Selfie"),
        file("signature_photo", "Photo of your Signature", { hint: "Sign on plain white paper and upload a clear photo." }),
        t("aadhaar_no", "Aadhaar Card No"),
        file("aadhaar_card", "Aadhaar Card", { hint: "Clear scan or photo of your Aadhaar card." }),
        t("pan_no", "PAN Card No"),
        file("pan_card", "PAN Card", { hint: "Clear scan or photo of your PAN card." }),
        { key: "address_proof", label: "Address Proof", type: "pills", required: true, options: ["Aadhaar Card", "Electric Bill", "Other"] },
        t("address_proof_other", "Which address proof?", { showIf: { key: "address_proof", equals: "Other" } }),
        file("address_proof_file", "Address Proof Attachment"),
        { key: "passport", label: "Passport", type: "pills", required: true, options: ["Have", "Don't have"] },
        { key: "driving_licence", label: "Driving Licence", type: "pills", required: true, options: ["Have", "Don't have"] },
      ],
    },
    {
      id: "bank",
      title: "Bank Details",
      hint: "Salary will be credited to this account.",
      fields: [
        t("account_name", "Account Name"),
        t("account_no", "Account No"),
        t("ifsc", "IFSC"),
        t("micr", "MICR"),
        t("branch_address", "Branch Address"),
        t("branch_city", "Branch City"),
        t("branch_pincode", "Branch Pincode"),
        file("bank_proof", "Cancelled Cheque / Passbook / Online Banking Screenshot", {
          hint: "Any one showing your name and account number.",
          wide: true,
        }),
        file("upi_qr", "UPI / Bank QR Code", { ...opt, hint: "Optional. Image of your payment QR to speed up payouts." }),
      ],
    },
  ],
};

export const ONBOARDING_FILE_KEYS: readonly string[] = ONBOARDING_SPEC.sections.flatMap((s) =>
  s.fields.filter((f) => f.type === "file").map((f) => f.key),
);

export function copyPermanentAddress(values: FormValues): FormValues {
  if (values.same_as_permanent !== "Yes") return values;
  const out = { ...values };
  for (const [k] of ADDRESS) out[`cur_${k}`] = values[`perm_${k}`] ?? "";
  return out;
}

export function onboardingMissing(values: FormValues): string[] {
  return ONBOARDING_SPEC.sections.flatMap((s) => missingIn(s, values).map((m) => `${s.title}: ${m}`));
}
