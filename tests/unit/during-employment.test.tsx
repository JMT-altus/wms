// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Users } from "lucide-react";
import { MODULES } from "@/lib/nav-modules";
import { RailGroup } from "@/components/layout/rail-group";
import { DURING_EMPLOYMENT_SECTIONS } from "@/lib/hr/during-employment";

afterEach(cleanup);

const ORDER = [
  "Declaration Status",
  "Induction",
  "Employee of the Month",
  "Birthday",
  "Work Anniversary",
  "Resignation Rejection Letter",
  "Resignation Acceptance Letter",
];

const group = () =>
  MODULES.find((m) => m.id === "hr")!.items.find((i) => i.label === "During Employment")!;

describe("HR → During Employment", () => {
  it("lists the seven sections in the requested order, after Post-Appointment", () => {
    expect(group().children!.map((c) => c.label)).toEqual(ORDER);
    expect(DURING_EMPLOYMENT_SECTIONS.map((s) => s.label)).toEqual(ORDER);
    const labels = MODULES.find((m) => m.id === "hr")!.items.map((i) => i.label);
    expect(labels.indexOf("During Employment")).toBe(labels.indexOf("Post-Appointment") + 1);
    expect(group().children!.every((c) => c.href.startsWith("/hr/during-employment/"))).toBe(true);
  });

  it("folds, numbering on from Post-Appointment (9 to 13)", () => {
    render(<RailGroup item={group()} Icon={Users} pathname="/hr/policies" accent="#000" collapsed={false} />);
    fireEvent.click(screen.getByRole("button", { name: /During Employment/ }));
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByText("9.")).toBeTruthy();
    expect(screen.getByText("13.")).toBeTruthy();
  });

  it("keeps a pointer to the training induction that already exists", () => {
    expect(DURING_EMPLOYMENT_SECTIONS.find((s) => s.slug === "induction")!.existingHref).toBe("/training/induction");
  });
});
