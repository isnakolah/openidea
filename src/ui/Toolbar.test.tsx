import { describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toolbar } from "./Toolbar";

function Bar({ busy = false, extra = false }: { busy?: boolean; extra?: boolean }) {
  return (
    <>
      <button>Before</button>
      <Toolbar aria-label="Actions">
        <button>Run</button>
        <button disabled={busy}>Stop</button>
        {extra && <button>Pin</button>}
        <button tabIndex={-1}>Hidden</button>
        <input type="checkbox" aria-label="Wrap" />
      </Toolbar>
      <button>After</button>
    </>
  );
}

const tabStops = () => [...document.querySelectorAll('[role="toolbar"] [tabindex="0"]')].map((e) => e.textContent);

describe("Toolbar", () => {
  it("is one Tab stop that remembers the control used last", async () => {
    const user = userEvent.setup();
    render(<Bar />);
    screen.getByRole("button", { name: "Before" }).focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Run" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Stop" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "After" })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Stop" })).toHaveFocus();
  });

  it("moves with the arrows, Home and End, wrapping, past controls that opt out", async () => {
    const user = userEvent.setup();
    render(<Bar />);
    act(() => screen.getByRole("button", { name: "Run" }).focus());
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("checkbox", { name: "Wrap" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("button", { name: "Run" })).toHaveFocus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(screen.getByRole("checkbox", { name: "Wrap" })).toHaveFocus();
    act(() => screen.getByRole("button", { name: "Stop" }).focus());
    await user.keyboard("{End}");
    expect(screen.getByRole("checkbox", { name: "Wrap" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("button", { name: "Run" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Hidden" })).toHaveAttribute("tabindex", "-1");
  });

  it("gives a text field its own Tab stop, and the arrows pass over it", async () => {
    const user = userEvent.setup();
    render(
      <>
        <Toolbar aria-label="Browser">
          <button>Reload</button>
          <input aria-label="Address" defaultValue="localhost" />
          <button>Device</button>
          <input aria-label="Left out" tabIndex={-1} />
        </Toolbar>
        <button>After</button>
      </>,
    );
    const at = (name: string) => screen.getByRole(/Address|Left/.test(name) ? "textbox" : "button", { name });
    await user.tab();
    expect(at("Reload")).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(at("Device")).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(at("Reload")).toHaveFocus();
    await user.keyboard("{End}");
    expect(at("Device")).toHaveFocus();
    await user.tab({ shift: true });
    expect(at("Address")).toHaveFocus();
    // The caret keys stay the field's, and the toolbar remembers the control used last.
    await user.keyboard("{Home}{ArrowRight}{End}");
    expect(at("Address")).toHaveFocus();
    await user.tab();
    expect(at("Device")).toHaveFocus();
    await user.tab();
    expect(at("After")).toHaveFocus();
    expect(at("Left out")).toHaveAttribute("tabindex", "-1");
  });

  it("keeps one stop when controls are added or the remembered one is disabled", async () => {
    const { rerender } = render(<Bar />);
    act(() => screen.getByRole("button", { name: "Stop" }).focus());
    expect(tabStops()).toEqual(["Stop"]);
    rerender(<Bar extra />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Pin" })).toHaveAttribute("tabindex", "-1"));
    expect(tabStops()).toEqual(["Stop"]);
    rerender(<Bar extra busy />);
    await waitFor(() => expect(tabStops()).toEqual(["Run"]));
    fireEvent.keyDown(screen.getByRole("button", { name: "Run" }), { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: "Pin" })).toHaveFocus();
  });
});
