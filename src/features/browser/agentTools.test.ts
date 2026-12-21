import { beforeEach, describe, expect, it, vi } from "vitest";
import { setAgentGuide } from "@/platform/agentReveal";
import type { LoadReport } from "./model";

const mocks = vi.hoisted(() => ({
  configs: [] as { id: string; name: string; url: string; running: boolean }[],
  executeAction: vi.fn(),
  probe: vi.fn(),
  navigate: vi.fn(),
  click: vi.fn(),
  askInAgentPanel: vi.fn(),
  views: 0,
}));

vi.mock("@/platform/actions", () => ({ executeAction: mocks.executeAction }));
vi.mock("@/platform/ipc", () => ({
  commands: { runProbeUrl: mocks.probe },
  call: async (result: Promise<{ status: "ok"; data: unknown } | { status: "error"; error: unknown }>) => {
    const r = await result;
    if (r.status === "error") throw new Error("probe failed");
    return r.data;
  },
}));
vi.mock("@/platform/keymap", () => ({ dispatchForwardedKey: vi.fn() }));
vi.mock("@/workbench/contributions", () => ({
  askInAgentPanel: mocks.askInAgentPanel,
  maybeEditorService: () => undefined,
  notifyTabTitlesChanged: () => {},
  useWebRunConfigs: { getState: () => ({ configs: mocks.configs }) },
}));
vi.mock("./native", () => ({
  browserNative: {
    open: async () => ++mocks.views,
    close: async () => {},
    siteAccess: async () => ({ kind: "allowed" }),
    allowSite: async () => {},
    setDriving: async () => {},
    setPinned: async () => {},
    navigate: mocks.navigate,
    click: mocks.click,
  },
}));

const { givenBack, runAgentTool, runOpened, releaseAll } = await import("./agentTools");
const { claudeTabs, openTab, orderedTabs, selectedKey, setPinned, tabOf, updateTab, useBrowser } =
  await import("./store");

const API = { id: "api", name: "VerticalSlice.Api: http", url: "https://localhost:57293/swagger", running: false };
const open = (url = "https://localhost:57293/swagger/index.html") =>
  runAgentTool("browser_navigate", { url }, null) as Promise<string>;
const ok = (data: boolean) => Promise.resolve({ status: "ok", data });

const report = (patch: Partial<LoadReport> = {}): LoadReport => ({
  phase: "ready",
  startedMs: 1,
  durationMs: 800,
  status: 200,
  failed: [],
  waiting: [],
  live: false,
  ...patch,
});

function reset() {
  releaseAll();
  claudeTabs.clear();
  useBrowser.setState({ tabs: {}, order: [], selected: null, recent: [] });
  vi.clearAllMocks();
  mocks.views = 0;
  mocks.configs = [];
  mocks.navigate.mockResolvedValue({ kind: "loaded", report: report() });
  mocks.click.mockResolvedValue({ ok: true, tookOver: false, message: "Clicked.", element: "" });
}

describe("browser_navigate and the project's web apps", () => {
  beforeEach(() => {
    reset();
    mocks.configs = [{ ...API }];
  });

  it("doesn't start the run configuration when something already listens on the port", async () => {
    mocks.probe.mockReturnValue(ok(true));
    const answer = await open();
    expect(mocks.probe).toHaveBeenCalledWith("https://localhost:57293/swagger/index.html");
    expect(mocks.executeAction).not.toHaveBeenCalled();
    expect(answer).not.toContain("Started");
    expect(mocks.navigate).toHaveBeenCalledWith(1, "https://localhost:57293/swagger/index.html", true);
  });

  it("doesn't start a configuration whose IDE run session is live or starting", async () => {
    mocks.configs = [{ ...API, running: true }];
    await open();
    expect(mocks.probe).not.toHaveBeenCalled();
    expect(mocks.executeAction).not.toHaveBeenCalled();
  });

  it("starts the configuration when nothing answers, and only once for concurrent navigations", async () => {
    mocks.probe.mockReturnValue(ok(false));
    const first = open();
    const second = open("https://127.0.0.1:57293/health");
    await vi.waitFor(() => expect(mocks.executeAction).toHaveBeenCalledTimes(1));
    expect(mocks.executeAction).toHaveBeenCalledWith("run.runAndOpen", "api");
    runOpened("api");
    expect(await first).toMatch(/^Started VerticalSlice\.Api: http\. Opened /);
    expect(await second).toMatch(/^Started VerticalSlice\.Api: http\. /);
    expect(mocks.executeAction).toHaveBeenCalledTimes(1);
  });

  it("points at the IDE's run configurations when nothing answers at a local address it can't match", async () => {
    mocks.configs = [];
    mocks.navigate.mockResolvedValue({ kind: "failed", message: "Could not connect to the server." });
    const local = await open("http://127.0.0.1:8765/");
    expect(local).toMatch(/^Could not open http:\/\/127\.0\.0\.1:8765\/: Could not connect to the server\./);
    expect(local).toContain("get_run_configurations");
    expect(local).toContain("execute_run_configuration");
    const remote = await open("https://example.com/");
    expect(remote).not.toContain("run_configuration");
  });

  it("falls back to the IDE's own runs when the port can't be probed", async () => {
    mocks.probe.mockReturnValue(Promise.resolve({ status: "error", error: { kind: "invalid" } }));
    const answer = open();
    await vi.waitFor(() => expect(mocks.executeAction).toHaveBeenCalledTimes(1));
    runOpened("api");
    expect(await answer).toContain("Started VerticalSlice.Api: http.");
  });
});

describe("Claude and the browser's tabs", () => {
  const CHAT = { taskId: "task-1", title: "Harden login", provider: "claude", branch: null };
  beforeEach(reset);

  it("opens a tab of its own and leaves the user's where it is", async () => {
    const mine = openTab({ url: "http://localhost:3001/orders" });
    const answer = (await runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT)) as string;
    const claudes = orderedTabs().find((t) => t.claudes)!;
    expect(claudes.key).not.toBe(mine);
    expect(answer).toContain(`in a new tab (${claudes.key})`);
    expect(tabOf(mine).agent).toBeNull();
    expect(claudes.agent?.taskId).toBe("task-1");
    // The next page loads in the same tab.
    await runAgentTool("browser_navigate", { url: "http://localhost:3001/audit" }, CHAT);
    expect(orderedTabs().filter((t) => t.claudes)).toHaveLength(1);
  });

  it("shows its progress through the steps on its tab", async () => {
    await runAgentTool("browser_navigate", { url: "http://localhost:3001/login", step: "3/6" }, CHAT);
    expect(orderedTabs()[0]!.agent?.step).toBe("3/6");
  });

  it("reads the user's tab but doesn't click in it, and never in a pinned one", async () => {
    const mine = openTab({ url: "http://localhost:3001/orders" });
    const click = (await runAgentTool("browser_click", { ref: "e1", tab: mine }, CHAT)) as string;
    expect(click).toContain("is the user's");
    expect(click).toContain("browser_tab_request");
    setPinned(mine, true);
    expect(await runAgentTool("browser_click", { ref: "e1", tab: mine }, CHAT)).toContain("is pinned");
    expect(await runAgentTool("browser_tab_request", { tab: mine, reason: "To submit the form" }, CHAT)).toContain(
      "is pinned",
    );
    expect(mocks.click).not.toHaveBeenCalled();
  });

  it("goes on in a new tab when the user pins the one it was using", async () => {
    await runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT);
    const first = orderedTabs()[0]!.key;
    setPinned(first, true);
    expect(tabOf(first)).toMatchObject({ pinned: true, claudes: false, agent: null, stoppedByPin: true });
    const next = claudeTabs.get("task-1")!;
    expect(next).not.toBe(first);
    expect(tabOf(next)).toMatchObject({ claudes: true, pinned: false });
    const answer = (await runAgentTool("browser_click", { ref: "e1" }, CHAT)) as string;
    expect(answer).toMatch(/^Stopped: you pinned my tab\. Opening a new one/);
    expect(mocks.click).toHaveBeenCalledTimes(1);
    expect(tabOf(first).stoppedByPin).toBe(false);
  });

  it("asks for one of the user's tabs and drives it only once they hand it over", async () => {
    const mine = openTab({ url: "http://localhost:3001/orders" });
    mocks.askInAgentPanel.mockReturnValue(() => {});
    const asked = runAgentTool("browser_tab_request", { tab: mine, reason: "The form you filled is in it" }, CHAT);
    await vi.waitFor(() => expect(tabOf(mine).request).not.toBeNull());
    expect(tabOf(mine).claudes).toBe(false);
    tabOf(mine).request!.answer("hand");
    expect(await asked).toContain(`handed you tab ${mine}`);
    expect(tabOf(mine)).toMatchObject({ claudes: true, handed: true, request: null });
    expect(await runAgentTool("browser_click", { ref: "e1" }, CHAT)).toBe("Clicked.");
  });

  it("keeps to its own tabs when the user declines, with their reason", async () => {
    const mine = openTab({ url: "http://localhost:3001/orders" });
    mocks.askInAgentPanel.mockReturnValue(() => {});
    const asked = runAgentTool("browser_tab_request", { tab: mine, reason: "To submit it" }, CHAT);
    await vi.waitFor(() => expect(tabOf(mine).request).not.toBeNull());
    tabOf(mine).request!.answer("decline", "I'm still editing it");
    expect(await asked).toBe(`The user didn't hand over tab ${mine}: I'm still editing it`);
    expect(tabOf(mine).claudes).toBe(false);
  });

  it("says how the page loaded, what failed and what it still waits for", async () => {
    const go = () => runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT) as Promise<string>;
    expect(await go()).toContain("ready in 0.8 s, status 200, no failed requests, no console errors.");
    const request = {
      method: "GET",
      url: "http://localhost:3001/api/me",
      status: 500,
      error: null,
      startedMs: 1,
    };
    mocks.navigate.mockResolvedValue({
      kind: "slow",
      report: report({
        phase: "slow",
        failed: [request],
        waiting: [{ ...request, status: null }],
        live: true,
      }),
    });
    const slow = await go();
    expect(slow).toContain("still waiting");
    expect(slow).toContain("1 failed request,");
    expect(slow).toContain("Failed: GET http://localhost:3001/api/me → 500");
    expect(slow).toMatch(/Waiting: GET http:\/\/localhost:3001\/api\/me \(/);
    expect(slow).toContain("Live:");
    mocks.navigate.mockResolvedValue({ kind: "stopped", byUser: true });
    expect(await go()).toContain("the user stopped");
  });

  it("answers a click that opens a page once that page is ready", async () => {
    await runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT);
    const key = claudeTabs.get("task-1")!;
    mocks.click.mockImplementation(async () => {
      updateTab(key, {
        load: report({ phase: "loading", startedMs: 9, durationMs: null }),
      });
      setTimeout(
        () =>
          updateTab(key, {
            url: "http://localhost:3001/home",
            load: report({ startedMs: 9 }),
          }),
        250,
      );
      return { ok: true, tookOver: false, message: "Clicked.", element: "" };
    });
    const answer = await runAgentTool("browser_click", { ref: "e1" }, CHAT);
    expect(answer).toMatch(/^Clicked\.\nIt opened http:\/\/localhost:3001\/home: ready in 0\.8 s/);
  });

  it("leaves what is on screen alone while Follow guides the window", async () => {
    const mine = openTab({ url: "" });
    setAgentGuide(() => true);
    try {
      await runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT);
    } finally {
      setAgentGuide(null);
    }
    expect(selectedKey()).toBe(mine);
    expect(claudeTabs.get("task-1")).not.toBe(mine);
  });

  it("waits for a tab the user took, and is told to go on only if it was told to wait", async () => {
    await runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT);
    const key = claudeTabs.get("task-1")!;
    updateTab(key, { tookOver: true });
    updateTab(key, { tookOver: false });
    expect(givenBack(key)).toBe(false);
    updateTab(key, { tookOver: true });
    expect(await runAgentTool("browser_click", { ref: "e1" }, CHAT)).toContain("took over");
    expect(await runAgentTool("browser_tab_close", {}, CHAT)).toContain("took over");
    expect(givenBack(key)).toBe(true);
    expect(givenBack(key)).toBe(false);
  });

  it("lists the tabs with whose they are", async () => {
    const mine = openTab({ url: "http://localhost:3001/orders" });
    await runAgentTool("browser_navigate", { url: "http://localhost:3001/login" }, CHAT);
    const list = (await runAgentTool("browser_tabs", {}, CHAT)) as string;
    expect(list).toContain(`${mine} · `);
    expect(list).toContain("the user's (read only for you)");
    expect(list).toMatch(/\(current\) · .* · yours/);
  });
});
