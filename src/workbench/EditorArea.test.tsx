import { afterEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { beginCheckoutSwitch, useCheckoutSwitch } from "@/platform/checkoutSwitch";
import { useProject } from "@/platform/project";
import { EditorArea, EmptyEditor } from "./EditorArea";

describe("the editor area while the window switches checkouts", () => {
  afterEach(() => {
    useCheckoutSwitch.setState({ target: null });
    useProject.setState({ project: null });
  });

  it("dims what it shows and marks itself busy until the switch ends", () => {
    const end = beginCheckoutSwitch("agent/hybridcache-roadmap");
    render(<EditorArea />);
    const area = document.querySelector("[data-editor-area]")!;
    expect(area).toHaveAttribute("aria-busy", "true");
    end();
    expect(useCheckoutSwitch.getState().target).toBeNull();
  });

  it("shows no hints between the two checkouts' tabs", () => {
    useProject.setState({ project: { root: "/p" } as never });
    beginCheckoutSwitch("main");
    render(<EmptyEditor />);
    expect(screen.queryByText("Search Everywhere")).toBeNull();
  });

  it("only the latest switch ends the dimming", () => {
    const first = beginCheckoutSwitch("agent/a");
    const second = beginCheckoutSwitch("agent/b");
    first();
    expect(useCheckoutSwitch.getState().target).toBe("agent/b");
    second();
    expect(useCheckoutSwitch.getState().target).toBeNull();
  });
});
