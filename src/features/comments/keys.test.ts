import { afterEach, describe, expect, it, vi } from "vitest";
import { registerAction } from "@/platform/actions";
import { clearContext, setContext } from "@/platform/context";
import { installKeyboardDispatcher, useKeymap } from "@/platform/keymap";
import { RENDERED_VIEW_FOCUS } from "./index";

describe("comment shortcuts", () => {
  const disposers: (() => void)[] = [];
  afterEach(() => {
    for (const d of disposers.splice(0)) d();
    clearContext(RENDERED_VIEW_FOCUS);
    useKeymap.setState({ preset: useKeymap.getInitialState().preset, overrides: {} });
  });

  it("⌥⌘M comments in a rendered view and stays Extract Method elsewhere", async () => {
    const extract = vi.fn();
    const comment = vi.fn();
    disposers.push(
      registerAction({ id: "refactor.extractMethod", title: "Extract Method", run: extract }),
      registerAction({ id: "comments.add", title: "Comment…", keyWhen: RENDERED_VIEW_FOCUS, run: comment }),
      installKeyboardDispatcher(window),
    );
    useKeymap.setState({ preset: "intellij-macos", overrides: {} });
    const press = () =>
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          code: "KeyM",
          key: "µ",
          metaKey: true,
          altKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );

    press();
    await Promise.resolve();
    expect(extract).toHaveBeenCalledOnce();
    expect(comment).not.toHaveBeenCalled();

    setContext(RENDERED_VIEW_FOCUS, true);
    press();
    await Promise.resolve();
    expect(comment).toHaveBeenCalledOnce();
    expect(extract).toHaveBeenCalledOnce();
  });
});
