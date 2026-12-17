// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as Dialog from "@radix-ui/react-dialog";
import { ConfirmToastHost } from "@/components/ui/confirm-toast";
import { confirmToast, promptToast } from "@/lib/confirm";

afterEach(cleanup);

/** Start a request inside act so the host has rendered the card on return. */
function open<T>(start: () => Promise<T>): Promise<T> {
  let answer!: Promise<T>;
  act(() => {
    answer = start();
  });
  return answer;
}

describe("ConfirmToastHost", () => {
  it("resolves true on confirm and false on cancel, then closes", async () => {
    render(<ConfirmToastHost />);

    const yes = open(() => confirmToast({ message: "Delete it?", confirmLabel: "Delete", danger: true }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await expect(yes).resolves.toBe(true);
    expect(screen.queryByRole("alertdialog")).toBeNull();

    const no = open(() => confirmToast({ message: "Delete it?" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await expect(no).resolves.toBe(false);
  });

  it("returns the typed text from a prompt, and null when escaped", async () => {
    render(<ConfirmToastHost />);

    const typed = open(() => promptToast({ message: "Rename participant", defaultValue: "Old" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    await expect(typed).resolves.toBe("New");

    const escaped = open(() => promptToast({ message: "Rename participant", defaultValue: "Old" }));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    await expect(escaped).resolves.toBeNull();
  });

  it("opens over another dialog and leaves it open after answering", async () => {
    const onOpenChange = vi.fn();
    render(
      <>
        <Dialog.Root open onOpenChange={onOpenChange}>
          <Dialog.Content aria-describedby={undefined}>
            <Dialog.Title>Editor</Dialog.Title>
          </Dialog.Content>
        </Dialog.Root>
        <ConfirmToastHost />
      </>,
    );

    const answer = open(() => confirmToast({ message: "Reset the form?" }));
    const button = screen.getByRole("button", { name: "Confirm" });
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    await expect(answer).resolves.toBe(true);
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
