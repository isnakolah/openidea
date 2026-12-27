import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setWelcome = vi.fn(async (_welcome: boolean) => ({ status: "ok", data: null }));

vi.mock("@/platform/ipc", async (orig) => {
  const real = await orig<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    commands: { ...real.commands, windowSetWelcome: (welcome: boolean) => setWelcome(welcome) },
  };
});

const { useProject } = await import("@/platform/project");
const { useStandaloneEditor } = await import("@/workbench/contributions");
const { SHRINK_DELAY_MS, showsWelcome, syncWelcomeWindowSize } = await import("./windowSize");

const project = { root: "/p", name: "p" } as never;
const flush = () => vi.advanceTimersByTimeAsync(0);

describe("Welcome window size", () => {
  let dispose: (() => void) | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    setWelcome.mockClear();
    useProject.setState({ project: null, lightEdit: false, openingPath: null });
    useStandaloneEditor.setState({ title: null });
  });

  afterEach(() => {
    dispose?.();
    dispose = undefined;
    vi.useRealTimers();
  });

  it("knows when the workbench shows the Welcome screen", () => {
    const none = { project: null, lightEdit: false, openingPath: null };
    expect(showsWelcome(none, null)).toBe(true);
    expect(showsWelcome({ ...none, project }, null)).toBe(false);
    expect(showsWelcome({ ...none, lightEdit: true }, null)).toBe(false);
    expect(showsWelcome({ ...none, openingPath: "/p" }, null)).toBe(false);
    expect(showsWelcome(none, "External Git Log")).toBe(false);
  });

  it("shrinks only once startup has settled and the Welcome screen stayed", async () => {
    let settle!: () => void;
    dispose = syncWelcomeWindowSize(new Promise<void>((resolve) => (settle = resolve)));
    await vi.advanceTimersByTimeAsync(SHRINK_DELAY_MS * 2);
    expect(setWelcome).not.toHaveBeenCalled();
    settle();
    await flush();
    await vi.advanceTimersByTimeAsync(SHRINK_DELAY_MS - 1);
    expect(setWelcome).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(setWelcome.mock.calls).toEqual([[true]]);
  });

  it("grows at once when a project starts opening and shrinks after it closes", async () => {
    dispose = syncWelcomeWindowSize(Promise.resolve());
    await flush();
    await vi.advanceTimersByTimeAsync(SHRINK_DELAY_MS);
    useProject.setState({ openingPath: "/p" });
    expect(setWelcome.mock.calls).toEqual([[true], [false]]);
    useProject.setState({ project, openingPath: null });
    useProject.setState({ project: null });
    await vi.advanceTimersByTimeAsync(SHRINK_DELAY_MS);
    expect(setWelcome.mock.calls).toEqual([[true], [false], [true]]);
  });

  it("does not shrink a window that leaves Welcome again within the delay", async () => {
    useProject.setState({ project });
    dispose = syncWelcomeWindowSize(Promise.resolve());
    await flush();
    expect(setWelcome.mock.calls).toEqual([[false]]);
    useProject.setState({ project: null });
    await vi.advanceTimersByTimeAsync(SHRINK_DELAY_MS / 2);
    useProject.setState({ lightEdit: true });
    await vi.advanceTimersByTimeAsync(SHRINK_DELAY_MS * 2);
    expect(setWelcome.mock.calls).toEqual([[false]]);
  });
});
