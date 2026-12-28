import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const ipc = vi.hoisted(() => ({ keepAwakeStatus: vi.fn(), keepAwakeSetLid: vi.fn() }));
vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return { ...real, isTauri: () => true, commands: { ...real.commands, ...ipc } };
});

import { CLIENT_SETTINGS_KEYS } from "@/platform/clientSettings";
import { useKeepAwake } from "@/platform/keepAwake";
import { usePlatform } from "@/platform/platformInfo";
import { validateSettings } from "../model/schema";
import { useSettingsDialog } from "../model/staging";
import { BEHAVIOR_PAGES } from "../pages/behavior";

const LABEL = "Keep the computer awake";
const LID = "Also with the lid closed";
const savedPlatform = usePlatform.getState();
const savedDialog = useSettingsDialog.getState();
let lidAllowed = false;
beforeEach(() => {
  lidAllowed = false;
  ipc.keepAwakeSetLid.mockReset();
  ipc.keepAwakeStatus.mockImplementation(async () => ({
    status: "ok",
    data: { reason: null, lidClosed: false, lowBattery: false, lidAllowed },
  }));
});
afterEach(() => {
  usePlatform.setState(savedPlatform);
  useSettingsDialog.setState(savedDialog);
  useKeepAwake.setState({ status: null });
});

const option = BEHAVIOR_PAGES.find((p) => p.id === "general")
  ?.sections?.flatMap((s) => s.options)
  .find((o) => o.label === LABEL);
if (option?.kind !== "custom") throw new Error("option missing");
const KeepAwakeOption = option.component;

function show() {
  usePlatform.setState({ os: "macos" });
  render(<KeepAwakeOption />);
}
function choose(label: string) {
  fireEvent.click(screen.getByRole("button", { name: LABEL }));
  fireEvent.click(within(screen.getByRole("listbox")).getByText(label));
}
const lid = () => screen.getByRole<HTMLInputElement>("checkbox", { name: LID });

it("is never until chosen, also in settings written before it", () => {
  const read = (general: unknown) => validateSettings({ general } as never).general;
  expect(read(undefined).keepAwake).toBe("never");
  expect(read({ confirmExit: false })).toMatchObject({ keepAwake: "never", keepAwakeLidClosed: false });
  expect(read({ keepAwake: true }).keepAwake).toBe("never");
  expect(read({ keepAwake: "whileWorking" }).keepAwake).toBe("whileWorking");
  expect(read({ keepAwake: "always", keepAwakeLidClosed: true }).keepAwakeLidClosed).toBe(true);
});

it("belongs to this computer in a remote window", () => {
  expect(CLIENT_SETTINGS_KEYS).toEqual(expect.arrayContaining(["general.keepAwake", "general.keepAwakeLidClosed"]));
});

it("offers three choices on macOS, says what they do not cover, and stages the choice", () => {
  show();
  expect(screen.getByText(/The display may still turn off\. Closing the lid/)).toBeInTheDocument();
  const button = screen.getByRole("button", { name: LABEL });
  expect(button).toHaveTextContent("Never");
  fireEvent.click(button);
  const list = within(screen.getByRole("listbox"));
  expect(list.getAllByRole("option").map((o) => o.textContent)).toEqual([
    "Never",
    "While agents or tasks are running",
    "Always while OpenIDEA is open",
  ]);
  fireEvent.click(list.getByText("While agents or tasks are running"));
  expect(useSettingsDialog.getState().staged["global|general.keepAwake"]?.value).toBe("whileWorking");
});

it("turns the lid option on at once, when something keeps the computer awake", async () => {
  ipc.keepAwakeSetLid.mockImplementation(async (on: boolean) => {
    lidAllowed = on;
    return { status: "ok", data: { kind: "done" } };
  });
  show();
  expect(lid()).toBeDisabled();
  expect(screen.getByText(/password once.*20%.*bag/)).toBeInTheDocument();
  choose("While agents or tasks are running");
  expect(lid()).toBeEnabled();
  fireEvent.click(lid());
  await waitFor(() => expect(lid()).toBeChecked());
  expect(ipc.keepAwakeSetLid).toHaveBeenLastCalledWith(true);

  // Back to Never it can still be turned off, which removes the rule.
  choose("Never");
  expect(lid()).toBeEnabled();
  fireEvent.click(lid());
  await waitFor(() => expect(lid()).not.toBeChecked());
  expect(ipc.keepAwakeSetLid).toHaveBeenLastCalledWith(false);
  await waitFor(() => expect(lid()).toBeDisabled());
});

it.each([
  [{ kind: "cancelled" }, "Not turned on: the password was not given."],
  [{ kind: "failed", message: "syntax error" }, "Not turned on: syntax error"],
])("stays off and says why: %j", async (answer, words) => {
  ipc.keepAwakeSetLid.mockResolvedValue({ status: "ok", data: answer });
  show();
  choose("Always while OpenIDEA is open");
  fireEvent.click(lid());
  expect(await screen.findByRole("status")).toHaveTextContent(words);
  expect(lid()).not.toBeChecked();
});

it.each(["windows", "linux"])("is not offered on %s", (os) => {
  usePlatform.setState({ os });
  render(<KeepAwakeOption />);
  expect(screen.queryByText(LABEL)).toBeNull();
  expect(screen.queryByText(LID)).toBeNull();
});
