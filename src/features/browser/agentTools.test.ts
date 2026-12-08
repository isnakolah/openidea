import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  configs: [] as { id: string; name: string; url: string; running: boolean }[],
  executeAction: vi.fn(),
  probe: vi.fn(),
  navigate: vi.fn(),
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
vi.mock("@/workbench/contributions", () => ({
  askInAgentPanel: vi.fn(),
  useWebRunConfigs: { getState: () => ({ configs: mocks.configs }) },
}));
vi.mock("./native", () => ({
  browserNative: {
    siteAccess: async () => ({ kind: "allowed" }),
    allowSite: async () => {},
    setDriving: async () => {},
    navigate: mocks.navigate,
  },
}));
vi.mock("./store", () => ({
  MAIN_TAB: "browser",
  ensureView: async () => 1,
  showTab: async () => {},
  tabOf: () => ({ view: 1, tookOver: false, url: "", title: "" }),
  updateTab: () => {},
}));

const { runAgentTool, runOpened, release } = await import("./agentTools");

const API = { id: "api", name: "VerticalSlice.Api: http", url: "https://localhost:57293/swagger", running: false };
const open = (url = "https://localhost:57293/swagger/index.html") =>
  runAgentTool("browser_navigate", { url }, null) as Promise<string>;
const ok = (data: boolean) => Promise.resolve({ status: "ok", data });

describe("browser_navigate and the project's web apps", () => {
  beforeEach(async () => {
    await release();
    vi.clearAllMocks();
    mocks.configs = [{ ...API }];
    mocks.navigate.mockResolvedValue({ kind: "loaded" });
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
