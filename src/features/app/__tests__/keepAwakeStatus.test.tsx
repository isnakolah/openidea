import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const execute = vi.hoisted(() => vi.fn());
vi.mock("@/platform/actions", async (original) => ({
  ...(await original<typeof import("@/platform/actions")>()),
  executeAction: execute,
}));

import { useKeepAwake } from "@/platform/keepAwake";
import type { KeepAwakeStatus as Status } from "@/platform/ipc";
import { KeepAwakeStatus } from "../KeepAwakeStatus";

const show = (status: Partial<Status>) => {
  useKeepAwake.setState({
    status: { reason: null, lidClosed: false, lowBattery: false, lidAllowed: false, ...status },
  });
  render(<KeepAwakeStatus />);
};
afterEach(() => useKeepAwake.setState({ status: null }));

it.each<[Partial<Status>, string]>([
  [
    { reason: "working", lidClosed: true },
    "Keeping the computer awake: agents or tasks are running. Stays awake with the lid closed.",
  ],
  [{ reason: "working" }, "Keeping the computer awake: agents or tasks are running. Closing the lid puts it to sleep."],
  [
    { reason: "open", lidClosed: true },
    "Keeping the computer awake: OpenIDEA is open. Stays awake with the lid closed.",
  ],
  [{ reason: "open" }, "Keeping the computer awake: OpenIDEA is open. Closing the lid puts it to sleep."],
  [
    { lowBattery: true },
    "The battery is low, so the computer may go to sleep. It is kept awake again when it has power or is charged above 25%.",
  ],
])("says what holds: %j", (status, words) => {
  show(status);
  fireEvent.click(screen.getByRole("button", { name: words }));
  expect(execute).toHaveBeenLastCalledWith("file.settings", "general");
});

it("is not there while the computer may sleep", () => {
  show({ lidAllowed: true });
  expect(screen.queryByRole("button")).toBeNull();
});
