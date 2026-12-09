/** A new tab with lines typed at its first prompt, not run (Paste into a New Terminal). */
import { afterEach, expect, it, vi } from "vitest";
import { closeAll, getSession, newTabPasting, useTerminals } from "./store";

const ipc = vi.hoisted(() => ({
  call: vi.fn(async (v: unknown) => v),
  commands: {
    fsReadDir: vi.fn(),
    fsEntryKind: vi.fn(),
    findFiles: vi.fn(),
    termSpawn: vi.fn(),
    termKill: vi.fn(),
    termResize: vi.fn(),
    termIsBusy: vi.fn(),
    termWrite: vi.fn(),
  },
}));
vi.mock("@/platform/ipc", () => ({ call: ipc.call, commands: ipc.commands, isTauri: () => true }));
vi.mock("@/workbench/contributions", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  notifications: () => ({ notify: vi.fn() }),
  toolWindowService: () => ({ isVisible: () => false, show: vi.fn(), hide: vi.fn() }),
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Channel: class {
    onmessage: ((chunk: string) => void) | null = null;
  },
}));

afterEach(() => {
  closeAll();
  vi.useRealTimers();
});

it("pastes the lines at the shell's first prompt, under the given name", async () => {
  const tab = newTabPasting("/repo", "git fetch", ["git fetch", "git status"]);
  expect(useTerminals.getState().tabs.find((t) => t.id === tab.id)?.name).toBe("git fetch");
  const session = getSession(tab.session)!;
  const input = vi.spyOn(session, "input").mockImplementation(() => {});
  // The shell turns bracketed paste on with its prompt.
  await new Promise<void>((resolve) => session.term.write("\x1b[?2004h", resolve));
  expect(input).not.toHaveBeenCalled();
  await new Promise<void>((resolve) => session.term.write("$ \x1b]133;B\x07", resolve));
  await vi.waitFor(() => expect(input).toHaveBeenCalledWith("\x1b[200~git fetch\rgit status\x1b[201~"));
});

it("pastes anyway when the shell reports no prompt", async () => {
  vi.useFakeTimers();
  const tab = newTabPasting("/repo", undefined, ["make"]);
  const input = vi.spyOn(getSession(tab.session)!, "input").mockImplementation(() => {});
  await vi.advanceTimersByTimeAsync(5100);
  expect(input).toHaveBeenCalledWith("make");
});
