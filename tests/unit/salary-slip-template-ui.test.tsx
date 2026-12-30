// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// Employees → Salary Slip → Edit template (page and editor) and View slip, with the server actions, session, permission
// and loaders MOCKED. Invented data only; the sample figures in the preview are nobody's salary.
const a = vi.hoisted(() => ({
  me: { id: "emp-a", name: "Alpha One", isAdmin: false, isActive: true, timezone: "Asia/Kolkata" } as Record<string, unknown>,
  capability: false,
  ready: true,
  save: vi.fn(),
  refresh: vi.fn(),
  toast: vi.fn(),
  run: null as null | Record<string, unknown>,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", async (orig) => ({ ...(await orig<typeof import("next/navigation")>()), useRouter: () => ({ refresh: a.refresh, push: vi.fn() }), usePathname: () => "/salary-slip/template" }));
vi.mock("@/lib/toast", () => ({ fireToast: a.toast }));
vi.mock("@/components/layout/header", () => ({ DashboardHeader: () => null }));
vi.mock("@/lib/auth/current", () => ({ requireUser: async () => a.me, getCurrentEmployee: async () => a.me }));
// Salary section access (lib/auth/salary-access.ts) with no grants: admins yes, staff no — opening someone else's statement needs it.
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async () => true }));
vi.mock("@/lib/auth/field-access", () => ({
  getMyFieldAccess: async () => {
    const { getCurrentEmployee } = await import("@/lib/auth/current");
    const me = (await getCurrentEmployee()) as { isAdmin?: boolean } | null;
    return { "hr.salary.access": { allowed: me?.isAdmin === true, source: "default" }, "employee.my_salary.view": { allowed: true, source: "default" }, "employee.salary_slip.view": { allowed: true, source: "default" } };
  },
}));
vi.mock("@/lib/auth/capability", () => ({ getCapability: async () => (a.capability ? { employeeId: "emp-a", capability: "salary.slip.template" } : null) }));
vi.mock("@/lib/format", async (orig) => ({ ...(await orig<typeof import("@/lib/format")>()), localDateString: () => "2026-11-25" }));
vi.mock("@/lib/queries/org-settings", () => ({ getOrgSettings: async () => ({ companyName: "JMT Drive Solutions" }) }));
vi.mock("@/lib/queries/salary", () => ({ getRun: async () => a.run }));
vi.mock("@/lib/queries/salary-slip-templates", async () => {
  const { DEFAULT_SLIP_TEMPLATE } = await import("@/lib/salary/slip-template");
  return {
    slipTemplatesReady: async () => a.ready,
    listTemplateVersions: async () => [{ versionNo: 2, createdAt: new Date("2026-11-20T10:00:00Z"), appliesToEarlier: false, createdByName: "HR Lead" }],
    latestTemplate: async () => ({ template: DEFAULT_SLIP_TEMPLATE, versionNo: 2 }),
    templateForRun: async () => ({ template: DEFAULT_SLIP_TEMPLATE, versionNo: 2 }),
  };
});
vi.mock("@/app/(app)/salary-slip/template/actions", () => ({ saveSalarySlipTemplate: (...x: unknown[]) => a.save(...x) }));

import TemplatePage from "@/app/(app)/salary-slip/template/page";
import StatementPage from "@/app/(app)/my-salary/statement/[runId]/page";
import { SalarySlipTemplateEditor } from "@/components/salary/slip-template-editor";
import { DEFAULT_SLIP_TEMPLATE, SLIP_TEMPLATES_NOT_READY } from "@/lib/salary/slip-template";

const RUN_ID = "11111111-1111-4111-8111-111111111111";
const run = (employeeId: string) => ({
  id: RUN_ID, employeeId, employeeName: "Alpha One", designationName: "Executive", payingEntityName: null, fy: "FY 26-27", month: "2026-11",
  annualCtc: 372_000, daysInMonth: 30, payableDays: 28, lateMarks: 0, lateDeductionDays: 0, gross: 28_000, pt: 200, tds: 500, advances: 0, pendingBalanceIn: 0,
  netPayable: 27_300, disbursed: false, disbursedAmount: null, source: "generated", createdAt: new Date("2026-11-23T10:00:00Z"),
});
const editor = (over: Partial<React.ComponentProps<typeof SalarySlipTemplateEditor>> = {}) =>
  render(<SalarySlipTemplateEditor initial={DEFAULT_SLIP_TEMPLATE} savedVersionNo={2} versions={[]} ready orgCompanyName="JMT Drive Solutions" sampleMonth="2026-11" {...over} />);
const preview = () => screen.getByTestId("live-preview");
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
/** The reason a control points at with aria-describedby, as read out to someone using a screen reader; null if none. */
const reasonFor = (el: HTMLElement) => {
  const id = el.getAttribute("aria-describedby");
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
};

beforeEach(() => {
  a.me = { id: "emp-a", name: "Alpha One", isAdmin: false, isActive: true, timezone: "Asia/Kolkata" };
  a.capability = false;
  a.ready = true;
  a.save.mockReset();
  a.refresh.mockReset();
  a.toast.mockReset();
  a.run = run("emp-a");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the template page", () => {
  it("without the permission — whatever the person's admin status — says so plainly and shows no editor", async () => {
    a.me = { ...a.me, isAdmin: true };
    render(await TemplatePage());
    expect(screen.getByRole("alert").textContent).toMatch(/You don.t have access to the salary slip template/);
    expect(screen.getByRole("alert").textContent).toMatch(/“Salary slip template — Edit and save” permission/);
    expect(screen.queryByRole("button", { name: /Save template/ })).toBeNull();
  });

  it("with it: the editor, opened on the newest saved version, with its history", async () => {
    a.capability = true;
    render(await TemplatePage());
    expect(screen.getByRole("heading", { name: "Salary slip template" })).toBeTruthy();
    expect(screen.getByText("Showing saved version 2")).toBeTruthy();
    expect(screen.getByText("Version 2")).toBeTruthy();
    expect(within(preview()).getByTestId("slip-employee").textContent).toBe("Sample Employee");
  });
});

describe("View slip", () => {
  it("an employee sees their own slip, laid out by the template — the same figures as the PDF", async () => {
    render(await StatementPage({ params: Promise.resolve({ runId: RUN_ID }), searchParams: Promise.resolve({}) }));
    const sheet = screen.getByTestId("slip-sheet");
    expect(within(sheet).getByTestId("slip-employee").textContent).toBe("Alpha One");
    expect(within(sheet).getByText("₹27,300.00")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Download PDF/ }).getAttribute("href")).toBe(`/salary/payslip/${RUN_ID}`);
  });

  it("another employee's slip is not found — the URL reveals nothing", async () => {
    a.run = run("emp-b");
    await expect(StatementPage({ params: Promise.resolve({ runId: RUN_ID }), searchParams: Promise.resolve({}) })).rejects.toMatchObject({ digest: expect.stringMatching(/NEXT_HTTP_ERROR_FALLBACK;404/) });
  });
});

describe("the editor", () => {
  it("the live preview follows every change: the company name, a hidden line, the title", () => {
    editor();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Legacy Creators" } });
    expect(within(preview()).getByTestId("slip-company").textContent).toBe("LEGACY CREATORS");
    expect(within(preview()).getByText("TDS")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox", { name: "Show TDS" }));
    expect(within(preview()).queryByText("TDS")).toBeNull();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Payslip" } });
    expect(within(preview()).getByTestId("slip-title").textContent).toBe("Payslip");
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });

  it("reorders salary lines and renames one", () => {
    editor();
    fireEvent.click(screen.getByRole("button", { name: "Move Net payable up" }));
    fireEvent.change(screen.getByLabelText("Label for Net payable"), { target: { value: "Take-home pay" } });
    const labels = [...within(preview()).getByTestId("slip-rows").querySelectorAll("dt")].map((d) => d.textContent);
    // One step up: from after the pending balance to before it.
    expect(labels.slice(-4)).toEqual(["Advances", "Take-home pay", "Pending balance brought forward", "Payment status"]);
  });

  it("Save sends the template and where it applies, then confirms; Cancel brings the saved template back", async () => {
    a.save.mockResolvedValue({ ok: true, versionNo: 3 });
    editor();
    expect(button(/Save template/).disabled).toBe(true); // nothing changed yet
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Legacy Creators" } });
    fireEvent.click(screen.getByLabelText(/Every salary slip, including those already generated/));
    await act(async () => fireEvent.click(button(/Save template/)));
    expect(a.save).toHaveBeenCalledWith({ template: expect.objectContaining({ header: expect.objectContaining({ companyName: "Legacy Creators" }) }), appliesToEarlier: true });
    expect(screen.getByRole("status").textContent).toBe("Saved as version 3. It applies to every salary slip, including those already generated.");
    expect(a.toast).toHaveBeenCalledWith({ message: "Salary slip template saved (version 3).", type: "success" });
    expect(a.refresh).toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Something else" } });
    fireEvent.click(button(/Cancel/));
    expect((screen.getByLabelText("Company name") as HTMLInputElement).value).toBe("");
    expect(within(preview()).getByTestId("slip-company").textContent).toBe("JMT DRIVE SOLUTIONS");
  });

  it("a refusal from the server is shown; a value out of range is named and stops Save", async () => {
    a.save.mockResolvedValue({ ok: false, error: "The template couldn't be saved. Nothing was changed." });
    editor();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "X" } });
    await act(async () => fireEvent.click(button(/Save template/)));
    expect(screen.getByText("The template couldn't be saved. Nothing was changed.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name size (pt)"), { target: { value: "99" } });
    expect(screen.getByText("The header font size must be from 14 to 30.")).toBeTruthy();
    expect(button(/Save template/).disabled).toBe(true);
  });

  it("before database update 0143: says the update is needed and whom to ask; design and preview still work, Save stays off and says why", () => {
    editor({ ready: false });
    const note = screen.getByTestId("tpl-not-ready");
    expect(note.textContent).toBe(SLIP_TEMPLATES_NOT_READY);
    expect(note.textContent).toMatch(/needs database update 0143 .*Ask an administrator to apply it/);
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Legacy Creators" } });
    expect(within(preview()).getByTestId("slip-company").textContent).toBe("LEGACY CREATORS");
    expect(button(/Save template/).disabled).toBe(true);
    expect(reasonFor(button(/Save template/))).toBe("Save is off because this database doesn't have update 0143 yet — see the note at the top.");
    expect(button(/Preview PDF/).disabled).toBe(false);
  });

  it("Save says why it is off while nothing has changed; choosing “Every salary slip” alone is a change, saved as a new version", async () => {
    a.save.mockResolvedValue({ ok: true, versionNo: 3 });
    editor();
    expect(button(/Save template/).disabled).toBe(true);
    expect(reasonFor(button(/Save template/))).toMatch(/^Nothing to save yet: change the template, or choose “Every salary slip”/);
    expect(button(/Cancel/).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Every salary slip, including those already generated/));
    expect(button(/Save template/).disabled).toBe(false);
    expect(reasonFor(button(/Save template/))).toBeNull();
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
    await act(async () => fireEvent.click(button(/Save template/)));
    expect(a.save).toHaveBeenCalledWith({ template: DEFAULT_SLIP_TEMPLATE, appliesToEarlier: true });
    // That choice belonged to that save: the next one starts from "from now on" again, and there is nothing left to save.
    expect((screen.getByLabelText(/Salary slips generated from now on/) as HTMLInputElement).checked).toBe(true);
    expect(button(/Save template/).disabled).toBe(true);
  });

  it("with no version saved yet it says the built-in template is showing — not an error — and why Save is off", () => {
    editor({ savedVersionNo: null });
    expect(screen.getByText("Showing the built-in template — no version has been saved yet")).toBeTruthy();
    expect(reasonFor(button(/Save template/))).toMatch(/^Nothing to save yet/);
  });

  it("Preview PDF sends the unsaved template and shows the PDF beside the form", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(["%PDF-"], { type: "application/pdf" }) } as Response);
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
    editor();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Legacy Creators" } });
    await act(async () => fireEvent.click(button(/Preview PDF/)));
    expect(fetch).toHaveBeenCalledWith("/salary-slip/template/preview", expect.objectContaining({ method: "POST", redirect: "manual" }));
    expect(JSON.parse((fetch.mock.calls[0]![1] as RequestInit).body as string)).toMatchObject({ month: "2026-11", template: { header: { companyName: "Legacy Creators" } } });
    await waitFor(() => expect(screen.getByTitle("PDF preview").getAttribute("src")).toBe("blob:preview"));
    expect(a.save).not.toHaveBeenCalled();
  });

  it("a PDF made before further changes says so, instead of passing for the template now in the form", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({ ok: true, status: 200, blob: async () => new Blob(["%PDF-"], { type: "application/pdf" }) } as Response);
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
    editor();
    await act(async () => fireEvent.click(button(/Preview PDF/)));
    await waitFor(() => expect(screen.getByTitle("PDF preview")).toBeTruthy());
    expect(screen.queryByText(/changed the template since this PDF was made/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Company name"), { target: { value: "Legacy Creators" } });
    expect(screen.getByText(/changed the template since this PDF was made/)).toBeTruthy();
  });
});

describe("Preview PDF failures are explained in words — and a preview never saves", () => {
  const html404 = { ok: false, status: 404, type: "basic", json: async () => JSON.parse("<!DOCTYPE html><html>404</html>") };
  const jsonError = (status: number, error: string) => ({ ok: false, status, type: "basic", json: async () => ({ error }) });
  const cases: [string, object | Error, RegExp][] = [
    ["not found (404): the server hasn't the preview — restart, nothing saved", html404, /^The PDF preview wasn't found on the server \(error 404\)\. .*restarted.*Nothing was saved/],
    ["the server's own reason for a template it refuses", jsonError(400, "The page margin must be from 24 to 72."), /^The page margin must be from 24 to 72\.$/],
    ["no permission, in the server's words", jsonError(403, "You don't have the permission to preview the salary slip template."), /^You don't have the permission to preview the salary slip template\.$/],
    ["a failure with a reference to quote", jsonError(500, "The preview couldn't be made. Nothing was saved. If it keeps failing, give an administrator the reference 0a1b2c3d."), /reference 0a1b2c3d\.$/],
    ["a failure with no explanation: the status, and that nothing was saved", { ok: false, status: 502, type: "basic", json: async () => null }, /^The preview couldn't be made \(error 502\)\. Nothing was saved\./],
    ["an ended session (the sign-in redirect, not followed)", { ok: false, status: 0, type: "opaqueredirect" }, /^Your session has ended\. Sign in again/],
    ["no connection", new TypeError("Failed to fetch"), /^The preview couldn't reach the server\./],
    ["an answer that isn't a PDF", { ok: true, status: 200, type: "basic", blob: async () => new Blob(["<html></html>"], { type: "text/html" }) }, /^The server's answer wasn't a PDF/],
  ];
  it.each(cases)("%s", async (_, res, message) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      if (res instanceof Error) throw res;
      return res as Response;
    });
    URL.createObjectURL = vi.fn(() => "blob:preview");
    URL.revokeObjectURL = vi.fn();
    editor();
    await act(async () => fireEvent.click(button(/Preview PDF/)));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(message));
    expect(screen.queryByTitle("PDF preview")).toBeNull();
    expect(a.save).not.toHaveBeenCalled();
  });
});
