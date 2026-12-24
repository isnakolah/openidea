/** The New Project window and its project window, over one bus of events. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import { IpcError, isCancelled } from "@/platform/ipc";
import { installOpenForNewProject, openInParent, resumeInParent } from "./openInParent";

type Handler = (e: { payload: unknown }) => void;
const bus = vi.hoisted(() => ({ on: new Map<string, Set<unknown>>(), closed: false, showError: vi.fn() }));
vi.mock("@tauri-apps/api/webviewWindow", () => ({
  getCurrentWebviewWindow: () => ({
    label: "new-project-main",
    setFocus: async () => {},
    listen: async (event: string, handler: unknown) => {
      const all = bus.on.get(event) ?? new Set();
      bus.on.set(event, all.add(handler));
      return () => all.delete(handler);
    },
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  emitTo: async (_: string, event: string, payload: unknown) =>
    bus.on.get(event)?.forEach((handler) => (handler as Handler)({ payload })),
}));
vi.mock("@tauri-apps/api/window", () => ({
  Window: { getByLabel: async () => (bus.closed ? null : { setFocus: async () => {} }) },
}));
vi.mock("@/workbench/messages", () => ({ showError: bus.showError }));
vi.mock("@/platform/ipc", async (original) => ({
  ...(await original<typeof import("@/platform/ipc")>()),
  isTauri: () => true,
}));

const wish = { idea: "A page that lists open orders", kind: null, root: "/work/orders-page" };
const open = vi.fn<(arg: unknown) => Promise<void>>();
const keep = vi.fn();
const resume = vi.fn(async () => {});
let offs: (() => void)[] = [];
beforeEach(() => {
  bus.on.clear();
  bus.closed = false;
  for (const f of [bus.showError, open, keep, resume]) f.mockReset();
  open.mockResolvedValue(undefined);
  resume.mockResolvedValue(undefined);
  offs = [
    registerActions([{ id: "file.openMadeProject", title: "Open", run: ({ arg }) => open(arg) }]),
    installOpenForNewProject(keep, resume),
  ];
});
afterEach(() => offs.forEach((off) => off()));

it("opens the folder in the project window, which has the sentence by then", async () => {
  open.mockImplementation(async () => expect(keep).toHaveBeenCalledWith(wish));
  await openInParent("main", wish);
  expect(open).toHaveBeenCalledExactlyOnceWith({ path: wish.root, target: null });
});

it("brings back what went wrong, and that the person gave it up", async () => {
  open.mockRejectedValueOnce(new Error("too many open files"));
  await expect(openInParent("main", wish)).rejects.toThrow("too many open files");
  open.mockRejectedValueOnce(new IpcError({ kind: "cancelled", message: "Project opening cancelled" }));
  expect(isCancelled(await openInParent("main", wish).catch((e: unknown) => e))).toBe(true);
});

it("tells it in the project window when the form is gone", async () => {
  bus.closed = true;
  open.mockRejectedValueOnce(new Error("too many open files"));
  void openInParent("main", wish);
  await vi.waitFor(() => expect(bus.showError).toHaveBeenCalledOnce());
  // Not what the host said.
  expect(bus.showError.mock.calls[0]).toEqual([
    "The new project could not be opened",
    "Its folder is /work/orders-page.",
  ]);
});

it("goes on in a project window that has the project open", async () => {
  resumeInParent("main", wish);
  await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce());
  expect(keep).toHaveBeenCalledWith(wish);
  expect(open).not.toHaveBeenCalled();
});
