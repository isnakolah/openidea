import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DesignBook, DesignOption } from "@/platform/ipc";
import type { DesignWindowProps } from "../design/canvasApi";
import { useDesign } from "../design/state";
import { tableDesign } from "../sample/design";
import { say } from "../sample/task-parts";
import { useFactory } from "../store";
import { DesignPeek } from "./DesignPeek";
import { MessageView } from "./Message";

const world = vi.hoisted(() => ({ choose: vi.fn(async () => true) }));
vi.mock("../design/state", async (load) => ({ ...(await load<object>()), wantBook: () => {}, choose: world.choose }));
vi.mock("../design/canvasApi", async (load) => ({
  ...(await load<object>()),
  usePlacement: () => null,
  DesignWindow: ({ start, label, still, bar }: DesignWindowProps) => (
    <div role="region" tabIndex={-1} aria-label={label} data-start={JSON.stringify(start)} data-still={still}>
      {bar}
    </div>
  ),
}));

const OPTIONS: DesignOption[] = [
  { letter: "A", title: "In the footer", tradeoff: "Covers the card fields", pick: false },
  { letter: "B", title: "Under the summary", tradeoff: "One more scroll", pick: true },
];
const book = (state: "open" | "chosen"): DesignBook => {
  const all = tableDesign();
  return {
    ...all,
    pages: all.pages.map((p) =>
      p.id === "pay-place" ? { ...p, choice: { ...p.choice!, state, options: OPTIONS } } : p,
    ),
  };
};

beforeEach(() => useDesign.setState({ book: book("open") }));
afterEach(() => {
  cleanup();
  world.choose.mockClear();
  useDesign.setState({ book: undefined });
  useFactory.setState(useFactory.getInitialState(), true);
});

it("offers the recommended option while the choice is open, and gives the keyboard to the window afterwards", async () => {
  render(<DesignPeek of="message:m" spot="pay-place/checkout-b/usual" />);
  const canvas = screen.getByRole("region", { name: "Design canvas, Where Pay goes" });
  expect(canvas).toHaveAttribute("data-still", "true");
  const step = screen.getByRole("button", { name: "Choose B" });
  expect(step).toHaveAttribute("data-tooltip", "Choose B\nOne more scroll");
  await act(async () => fireEvent.click(step));
  expect(world.choose).toHaveBeenCalledWith("pay-place", "B");
  expect(canvas).toHaveFocus();
});

it("has no step once it is chosen", () => {
  useDesign.setState({ book: book("chosen") });
  render(<DesignPeek of="message:m" spot="pay-place/checkout-b/usual" />);
  expect(screen.queryByRole("button")).toBeNull();
});

it("stands under a message that has a design, and under no other", () => {
  const plain = say("m1", "Lead", "10:00", "Pay sits under the summary now.");
  const { rerender } = render(<MessageView message={plain} members={[]} />);
  expect(screen.queryByRole("region")).toBeNull();
  // It comes when the turn ends, under a message that is there already.
  rerender(
    <MessageView message={{ ...plain, design: { spot: "pay-place/checkout-b/usual", shelf: "next" } }} members={[]} />,
  );
  expect(screen.getAllByRole("region", { name: "Design canvas, Where Pay goes" })).toHaveLength(1);
});
