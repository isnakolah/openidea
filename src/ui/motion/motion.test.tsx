import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CountText, Dots, Fold, mo, MotionGroup, useLeave } from ".";

interface Played {
  el: Element;
  frames: Keyframe[];
  duration: number;
  finish: () => void;
}
let played: Played[] = [];

function List({ items, page, off }: { items: string[]; page?: string; off?: boolean }) {
  return (
    <MotionGroup when={items.join()} page={page} off={off} as="ul">
      {items.map((item, i) => (
        <li key={item} data-top={i * 30} {...mo(item, "row")}>
          <button>{item}</button>
        </li>
      ))}
    </MotionGroup>
  );
}

function Leaving({ open }: { open: boolean }) {
  const { shown, leaving } = useLeave(open, 80);
  return shown ? <p data-leaving={leaving}>Panel</p> : null;
}

describe("without Web Animations", () => {
  it("everything is simply there, and gone when it is gone", () => {
    const { rerender } = render(<List items={["one", "two"]} />);
    rerender(<List items={["two", "three"]} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["two", "three"]);
    expect(document.querySelector("[data-mo-layer] > *")).toBeNull();
  });

  it("a fold opens and closes at once", () => {
    const { rerender, container } = render(<Fold open={false}>Reasons</Fold>);
    expect(container).toBeEmptyDOMElement();
    rerender(<Fold open>Reasons</Fold>);
    expect(screen.getByText("Reasons")).toBeVisible();
    rerender(<Fold open={false}>Reasons</Fold>);
    expect(container).toBeEmptyDOMElement();
  });

  it("nothing is kept for leaving", () => {
    const { rerender, container } = render(<Leaving open />);
    rerender(<Leaving open={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("with Web Animations", () => {
  beforeEach(() => {
    played = [];
    Element.prototype.animate = function (this: Element, frames, options) {
      const anim = { cancel: vi.fn(), onfinish: null as (() => void) | null, currentTime: 0 };
      played.push({
        el: this,
        frames: frames as Keyframe[],
        duration: Number((options as KeyframeAnimationOptions).duration),
        finish: () => act(() => anim.onfinish?.()),
      });
      return anim as unknown as Animation;
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const top = (this as HTMLElement).dataset.top;
      return new DOMRect(0, Number(top ?? 0), 200, 24);
    });
  });
  afterEach(() => {
    for (const p of [...played]) p.finish();
    delete document.documentElement.dataset.reduceMotion;
    Reflect.deleteProperty(Element.prototype, "animate");
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("nothing moves on the first render", () => {
    render(
      <>
        <List items={["one", "two"]} page="a" />
        <Fold open>Reasons</Fold>
        <CountText value={3} />
        <Dots />
      </>,
    );
    expect(played).toEqual([]);
  });

  it("what left is gone from the accessibility tree at once", () => {
    const { rerender } = render(<List items={["one", "two"]} />);
    rerender(<List items={["two"]} />);
    expect(screen.queryByRole("button", { name: "one" })).toBeNull();
    // Its picture is still on its way out.
    expect(document.querySelector("[data-mo-layer]")).toHaveTextContent("one");
  });

  it("focus stays on a thing that moves", () => {
    const { rerender } = render(<List items={["one", "two"]} />);
    const two = screen.getByRole("button", { name: "two" });
    two.focus();
    rerender(<List items={["new", "one", "two"]} />);
    expect(played.some((p) => p.el === two.parentElement && p.frames[0]!.transform)).toBe(true);
    expect(two).toHaveFocus();
  });

  it("another page fades as a whole, and nothing in it moves by itself", () => {
    const { rerender, container } = render(<List items={["one", "two"]} page="a" />);
    rerender(<List items={["two", "three"]} page="b" />);
    expect(played.map((p) => p.el)).toEqual([container.firstElementChild]);
    expect(played[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it("only a change of `when` is played, and nothing when it is off", () => {
    const { rerender } = render(<List items={["one"]} />);
    rerender(<List items={["one"]} />);
    rerender(<List items={["one", "two"]} off />);
    // It was off a moment ago: what changed then is not made up for.
    rerender(<List items={["one", "two", "three"]} />);
    expect(played).toEqual([]);
  });

  it("nothing moves while the person types, and Enter ends that", () => {
    const view = (items: string[]) => (
      <>
        <input aria-label="Search" />
        <List items={items} />
      </>
    );
    const { rerender } = render(view(["one", "two"]));
    const box = screen.getByRole<HTMLInputElement>("textbox", { name: "Search" });
    box.value = "o";
    box.dispatchEvent(new Event("input", { bubbles: true }));
    rerender(view(["one"]));
    expect(played).toEqual([]);
    box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    rerender(view(["one", "two"]));
    expect(played.length).toBeGreaterThan(0);
  });

  it("under reduced motion nothing moves, and what is new fades in at most 80 ms", () => {
    document.documentElement.dataset.reduceMotion = "";
    const { rerender } = render(<List items={["one", "two"]} />);
    rerender(<List items={["new", "two"]} />);
    expect(played).toHaveLength(1);
    expect(played[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(played[0]!.duration).toBeLessThanOrEqual(80);
  });

  it("nested groups that change together are played once", () => {
    const view = (items: string[]) => (
      <MotionGroup when={items.length}>
        <List items={items} />
      </MotionGroup>
    );
    const { rerender } = render(view(["one", "two"]));
    rerender(view(["new", "one", "two"]));
    const two = screen.getByRole("button", { name: "two" }).parentElement;
    expect(played.filter((p) => p.el === two)).toHaveLength(1);
  });

  it("a fold keeps its content out of reach while it closes, then takes it away", () => {
    const { rerender, container } = render(<Fold open>Reasons</Fold>);
    rerender(<Fold open={false}>Reasons</Fold>);
    expect(played[0]!.frames).toEqual([{ height: "24px" }, { height: "0px" }]);
    expect(screen.getByText("Reasons").closest("[aria-hidden=true]")).not.toBeNull();
    played[0]!.finish();
    expect(container).toBeEmptyDOMElement();
  });

  it("a count has only its new value in the page; more comes from below, less from above", () => {
    const { rerender, container } = render(<CountText value={3} />);
    rerender(<CountText value={4} />);
    expect(container).toHaveTextContent(/^4$/);
    expect(played.at(-1)!.frames[0]).toMatchObject({ transform: "translateY(8px)" });
    rerender(<CountText value={2} />);
    expect(container).toHaveTextContent(/^2$/);
    expect(played.at(-1)!.frames[0]).toMatchObject({ transform: "translateY(-8px)" });
  });

  it("a thing that leaves by its own styles stays for that long", () => {
    vi.useFakeTimers();
    const { rerender, container } = render(<Leaving open />);
    rerender(<Leaving open={false} />);
    expect(screen.getByText("Panel")).toHaveAttribute("data-leaving", "true");
    act(() => vi.advanceTimersByTime(80));
    expect(container).toBeEmptyDOMElement();
  });
});
