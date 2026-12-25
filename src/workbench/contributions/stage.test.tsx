import { act, render } from "@testing-library/react";
import { create } from "zustand";
import { afterEach, expect, it } from "vitest";
import { registerStageLine, StageLineSlot, useStage } from "./stage";

const useWanted = create<{ on: boolean }>(() => ({ on: false }));
const useIsWanted = () => useWanted((s) => s.on);
const Chat = () => <p>chat</p>;
const Other = () => <p>other</p>;

let disposers: (() => void)[] = [];
afterEach(() => {
  act(() => disposers.forEach((d) => d()));
  disposers = [];
  useWanted.setState({ on: false });
});

it("shows nothing without a line", () => {
  expect(render(<StageLineSlot />).container).toBeEmptyDOMElement();
});

it.each([
  ["registered last", [Chat, Other]],
  ["registered first", [Other, Chat]],
])("shows the line that wants to be first, %s, and the other again after it", (_, order) => {
  disposers = order.map((line) => registerStageLine(line, line === Other ? useIsWanted : undefined));
  const { container } = render(<StageLineSlot />);
  const usual = order[0] === Chat ? "chat" : "other";
  expect(container.textContent).toBe(usual);
  act(() => useWanted.setState({ on: true }));
  expect(container.textContent).toBe("other");
  act(() => useWanted.setState({ on: false }));
  expect(container.textContent).toBe(usual);
});

it("goes on when a line is taken away while it shows", () => {
  disposers = [registerStageLine(Chat)];
  const drop = registerStageLine(Other, useIsWanted);
  useWanted.setState({ on: true });
  const { container } = render(<StageLineSlot />);
  expect(container.textContent).toBe("other");
  act(drop);
  expect(container.textContent).toBe("chat");
  expect(useStage.getState().lines).toHaveLength(1);
});
