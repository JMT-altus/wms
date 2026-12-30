// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const { push, raiseTicket, attachTicketFile } = vi.hoisted(() => ({ push: vi.fn(), raiseTicket: vi.fn(), attachTicketFile: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("@/app/(app)/hr/help-desk/actions", () => ({ raiseTicket, attachTicketFile }));
vi.mock("@/lib/toast", () => ({ fireToast: vi.fn() }));

import { HelpDeskPanel, type TicketRow } from "@/components/hr/help-desk-panel";
import { statusAfterReply, statusLabel } from "@/lib/hr/admin/tickets";

afterEach(cleanup);
beforeEach(() => vi.clearAllMocks());

const ticket = (over: Partial<TicketRow>): TicketRow => ({
  id: "t1", number: 1, subject: "Payslip query", category: "Payroll & Salary", priority: "normal", status: "new",
  requesterId: "other", requester: "Asha", assigneeId: null, assignee: null, createdAt: "2026-12-01T00:00:00Z", ...over,
});

describe("HelpDeskPanel", () => {
  it("shows the title, Raise a Ticket and an empty state", () => {
    render(<HelpDeskPanel tickets={[]} meId="me" isManager={false} />);
    expect(screen.getByRole("heading", { name: "HR Help Desk" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Raise a Ticket/ })).toBeTruthy();
    expect(screen.getByText("No tickets yet")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Assignee" })).toBeNull();
  });

  it("filters by status and, for managers, by assignee", () => {
    const rows = [ticket({}), ticket({ id: "t2", number: 2, subject: "Laptop", status: "resolved" }), ticket({ id: "t3", number: 3, subject: "Mine", assigneeId: "me" })];
    render(<HelpDeskPanel tickets={rows} meId="me" isManager />);
    expect(screen.getByRole("button", { name: "Open (2)" })).toBeTruthy();
    expect(screen.queryByText("#2 Laptop")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mine (1)" }));
    expect(screen.getByText("#3 Mine")).toBeTruthy();
    expect(screen.queryByText("#1 Payslip query")).toBeNull();
    expect(screen.queryByText(/Ask HR/)).toBeNull();
  });

  it("raises a ticket, attaches the files and opens it", async () => {
    raiseTicket.mockResolvedValue({ ok: true, id: "new-id" });
    attachTicketFile.mockResolvedValue({ ok: true });
    render(<HelpDeskPanel tickets={[]} meId="me" isManager={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Raise a Ticket/ }));
    expect(screen.getAllByRole("radio")).toHaveLength(9);
    fireEvent.click(screen.getByRole("radio", { name: "IT & Access" }));
    fireEvent.change(screen.getByLabelText("Subject"), { target: { value: "VPN" } });
    fireEvent.change(screen.getByLabelText("Details"), { target: { value: "Cannot connect" } });
    const files = Array.from({ length: 10 }, (_, i) => new File(["x"], `f${i}.pdf`, { type: "application/pdf" }));
    fireEvent.change(screen.getByLabelText("Attachments"), { target: { files } });
    fireEvent.submit(screen.getByRole("form", { name: "Raise a ticket" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/hr/help-desk/new-id"));
    expect(raiseTicket).toHaveBeenCalledWith({ category: "IT & Access", subject: "VPN", details: "Cannot connect", priority: "normal" });
    expect(attachTicketFile).toHaveBeenCalledTimes(8);
  });
});

describe("ticket status rules", () => {
  it("never shows New to the requester, and hands the ticket back on replies", () => {
    expect(statusLabel("new", false)).toBe("With HR");
    expect(statusLabel("new", true)).toBe("New");
    expect(statusAfterReply("waiting_employee", true)).toBe("with_hr");
    expect(statusAfterReply("resolved", true)).toBe("with_hr");
    expect(statusAfterReply("new", false)).toBe("with_hr");
  });
});
