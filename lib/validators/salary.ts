import { z } from "zod";

const money = z.number().min(0).max(99_999_999);

/** A real calendar month, YYYY-MM. */
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Invalid month");
const currentMonthIST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
/** A month salaries can be generated for: never one that has not started (the pages cap the picker the same way). */
const payrollMonth = month.refine((m) => m <= currentMonthIST(), "Salaries can't be generated for a month that hasn't started.");

export const SalaryProfileSchema = z
  .object({
    employeeId: z.string().uuid(),
    annualCtc: money,
    tdsMonthly: money,
    ptExempt: z.boolean(),
    designationId: z.string().uuid().nullable().optional(),
    payingEntityId: z.string().uuid().nullable().optional(),
    probationEnd: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  })
  .strict();

export const SalaryAdvanceSchema = z
  .object({
    employeeId: z.string().uuid(),
    month,
    amount: z.number().positive().max(99_999_999),
    note: z.string().max(300).optional(),
  })
  .strict();

export const RunEditSchema = z
  .object({
    runId: z.string().uuid(),
    advances: money.optional(),
    pendingBalanceIn: money.optional(),
  })
  .strict();

/** Mark several runs disbursed, each paid in full (admin). */
export const BulkDisburseSchema = z.array(z.string().uuid()).min(1, "Select at least one salary").max(500, "Select 500 salaries or fewer");

export const GenerateSalarySchema = z
  .object({
    month: payrollMonth,
    /**
     * Also recompute runs already marked disbursed. Off by default: a paid
     * month's figures are never rewritten by a routine re-run.
     */
    includeDisbursed: z.boolean().optional(),
  })
  .strict();

/** Regenerate ONE employee's run for a month (admin). */
export const RecalculateRunSchema = z
  .object({
    month: payrollMonth,
    employeeId: z.string().uuid(),
  })
  .strict();

export type SalaryProfileInput = z.infer<typeof SalaryProfileSchema>;
export type SalaryAdvanceInput = z.infer<typeof SalaryAdvanceSchema>;
