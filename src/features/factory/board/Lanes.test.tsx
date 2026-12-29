import { readFileSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Lanes } from "./Lanes";
import { COLUMNS } from "./model";

const names = COLUMNS.filter((state) => state !== "done").map((state, i) => ({ state, title: state, count: i }));
const WIDTH = 220;

/** Columns of 220 px in a window that has room for `room` of them, beside the 40 px of Done. */
function show(room: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(room * WIDTH + 40);
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
    return this.tagName === "SECTION" ? WIDTH : 40;
  });
  vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
    return [...(this.parentElement?.children ?? [])].indexOf(this) * WIDTH;
  });
  const { container } = render(
    <Lanes names={names} when={0} doneOpen={false}>
      {names.map(({ state }) => (
        <section key={state} data-lane={state} tabIndex={-1} aria-label={state}>
          {state === "review" && (
            <div data-card="7">
              <button type="button">Seven</button>
            </div>
          )}
        </section>
      ))}
      <button type="button" data-lane="done">
        Done
      </button>
    </Lanes>,
  );
  return container.querySelector<HTMLElement>("[data-mo-group]")!;
}
const away = () => screen.queryByRole("navigation", { name: "Columns out of view" });
const named = () =>
  away()
    ? within(away()!)
        .getAllByRole("button")
        .map((b) => b.textContent)
    : [];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the columns of the board", () => {
  it("says nothing while all of them fit", () => {
    show(4);
    expect(away()).toBeNull();
  });

  it("names those out of sight on either side, with how many cards they have", () => {
    const scroller = show(2);
    expect(named()).toEqual(["testing2", "review3"]);
    act(() => {
      scroller.scrollLeft = WIDTH;
      fireEvent.scroll(scroller);
    });
    expect(named()).toEqual(["planned0", "review3"]);
  });

  it("brings one into view, and the keyboard goes on in it", () => {
    show(2);
    const into = vi.fn();
    Element.prototype.scrollIntoView = into;
    fireEvent.click(screen.getByRole("button", { name: "Show review" }));
    expect(into).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(screen.getByRole("button", { name: "Seven" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Show testing" }));
    expect(screen.getByRole("region", { name: "testing" })).toHaveFocus();
  });
});

it("shares the width among whole columns, and comes to rest on one", () => {
  const css = readFileSync("src/features/factory/board/board.module.css", "utf8");
  const rule = (at: string) => css.split(`\n${at} {`)[1]!.split("}")[0]!;
  expect(rule(".lane")).toContain("flex: 0 0 calc((100cqi - var(--rail)) / min(var(--shown), var(--columns, 5)))");
  expect(rule(".lane")).toContain("scroll-snap-align: start");
  expect(rule(".lanes")).toContain("scroll-snap-type: x mandatory");
  // No column gets narrower than a card reads.
  const least = (list: string) =>
    [...css.matchAll(/@container lanes \(min-width: (\d+)px\) \{\s*(\.\w+) \{\s*--shown: (\d)/g)]
      .filter(([, , at]) => at === list)
      .map(([, width, , shown]) => [Number(width), Number(shown)] as const);
  expect(least(".lanes").map(([w, n]) => (w - 40) / n)).toEqual([180, 180, 180]);
  expect(least(".withDone").map(([w, n]) => w / n)).toEqual([240, 240, 240, 240]);
});
