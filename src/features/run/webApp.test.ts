import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunConfig } from "@/platform/ipc";
import { useWebRunConfigs } from "@/workbench/contributions";
import { opensInField } from "./opensIn";
import { resetRuns, useRun, type RunSession } from "./store";
import {
  appUrlOf,
  declaredAppUrl,
  launchProfileUrl,
  logEntries,
  opensIn,
  publishWebRunConfigs,
  reloadsWith,
  requestNotOpened,
  trackWebApps,
  type WebAppHooks,
  urlFromOutput,
  useWebApps,
  withOpensIn,
} from "./webApp";

const dotnet = (params: Record<string, string> = {}): RunConfig => ({
  id: "dotnet:Api/Api.csproj:run:https",
  name: "Api: https",
  kind: "dotnet",
  command: "dotnet",
  args: [],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: "netcoredbg",
  params: {
    project: "Api/Api.csproj",
    launchProfile: "https",
    profiles: JSON.stringify({
      https: { applicationUrl: "https://localhost:57293;http://localhost:5000", launchUrl: "swagger" },
      bare: {},
    }),
    ...params,
  },
});

const npmDev: RunConfig = {
  id: "npm:dev",
  name: "dev",
  kind: "npm",
  command: "npm",
  args: ["run", "dev"],
  cwd: null,
  env: {},
  detected: true,
  isTest: false,
  debugAdapter: null,
};

const session = (config: RunConfig, patch: Partial<RunSession> = {}): RunSession => ({
  id: `s-${config.id}`,
  config,
  runId: 1,
  status: "running",
  exitCode: null,
  startedAt: 1,
  endedAt: null,
  stdinClosed: false,
  ...patch,
});

describe("the Opens in setting", () => {
  it("opens configurations saved before it existed in the OpenIDEA browser", () => {
    expect(opensIn({ params: undefined })).toBe("ide");
    expect(opensIn(dotnet())).toBe("ide");
    expect(opensInField().value!({})).toBe("ide");
    expect(opensIn({ params: { opensIn: "bogus" } })).toBe("ide");
  });

  it("stores only a non-default choice, as a param of the IDE's configuration", () => {
    const system = withOpensIn(dotnet(), "system");
    expect(system.params?.opensIn).toBe("system");
    expect(opensIn(system)).toBe("system");
    expect(withOpensIn(system, "ide").params).not.toHaveProperty("opensIn");
    expect(opensInField().set!("none", { a: "1" })).toEqual({ a: "1", opensIn: "none" });
    expect(opensInField().set!("ide", { opensIn: "none" })).toEqual({});
  });
});

describe("application URLs", () => {
  it("joins a launch profile's first application URL with its launch URL", () => {
    expect(launchProfileUrl("https://localhost:57293", "swagger")).toBe("https://localhost:57293/swagger");
    expect(launchProfileUrl("https://localhost:57293/;http://localhost:5000", "")).toBe("https://localhost:57293/");
    expect(launchProfileUrl("http://*:8080", "/api")).toBe("http://localhost:8080/api");
    expect(launchProfileUrl("http://0.0.0.0:8080", undefined)).toBe("http://localhost:8080/");
    expect(launchProfileUrl("", "http://localhost:9000/docs")).toBe("http://localhost:9000/docs");
    expect(launchProfileUrl(undefined, "swagger")).toBeNull();
  });

  it("reads a .NET configuration's URL from its selected launch profile", () => {
    expect(declaredAppUrl(dotnet())).toBe("https://localhost:57293/swagger");
    expect(declaredAppUrl(dotnet({ launchProfile: "bare" }))).toBeNull();
    expect(declaredAppUrl(dotnet({ launchProfile: "" }))).toBeNull();
    expect(declaredAppUrl({ ...dotnet(), isTest: true })).toBeNull();
    expect(declaredAppUrl(npmDev)).toBeNull();
  });

  it("finds the address a dev server prints, never a Network one", () => {
    expect(urlFromOutput("      Now listening on: https://localhost:57293")).toBe("https://localhost:57293");
    expect(urlFromOutput("  ➜  Local:   http://localhost:5173/")).toBe("http://localhost:5173/");
    expect(urlFromOutput("  ➜  Network: http://192.168.1.4:5173/")).toBeNull();
    expect(urlFromOutput("   - Local:        http://localhost:3000")).toBe("http://localhost:3000");
    expect(urlFromOutput(" * Running on http://127.0.0.1:5000")).toBe("http://127.0.0.1:5000");
    expect(urlFromOutput("Serving HTTP on 127.0.0.1 port 8765 (http://127.0.0.1:8765/) ...")).toBe(
      "http://127.0.0.1:8765/",
    );
    expect(urlFromOutput("Starting development server at http://127.0.0.1:8000/")).toBe("http://127.0.0.1:8000/");
    expect(urlFromOutput("INFO:     Uvicorn running on http://0.0.0.0:8000 (Press CTRL+C to quit)")).toBe(
      "http://localhost:8000",
    );
    expect(urlFromOutput("GET http://localhost:3000/api 200")).toBeNull();
  });
});

describe("running an app with a URL", () => {
  let hooks: {
    probe: ReturnType<typeof vi.fn<WebAppHooks["probe"]>>;
    open: ReturnType<typeof vi.fn<WebAppHooks["open"]>>;
    stopped: ReturnType<typeof vi.fn<WebAppHooks["stopped"]>>;
  };
  let answers: boolean[];
  let dispose: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    resetRuns(false);
    answers = [];
    hooks = {
      probe: vi.fn<WebAppHooks["probe"]>(async () => answers.shift() ?? false),
      open: vi.fn<WebAppHooks["open"]>(),
      stopped: vi.fn<WebAppHooks["stopped"]>(),
    };
    dispose = trackWebApps(hooks);
  });
  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  it("opens the URL once the app answers, and reports the stop", async () => {
    const config = dotnet();
    answers = [false, false, true];
    useRun.setState({ configs: [config], sessions: [session(config)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(hooks.open).not.toHaveBeenCalled();
    expect(useWebApps.getState().apps["s-" + config.id]).toMatchObject({ answered: false });
    await vi.advanceTimersByTimeAsync(2000);
    expect(hooks.probe).toHaveBeenCalledTimes(3);
    expect(hooks.open).toHaveBeenCalledWith("https://localhost:57293/swagger", "ide", config);
    expect(useWebApps.getState().apps["s-" + config.id]).toMatchObject({ answered: true });

    useRun.setState({ sessions: [session(config, { status: "finished", endedAt: 2 })] });
    expect(hooks.stopped).toHaveBeenCalledWith("https://localhost:57293");
    expect(useWebApps.getState().apps).toEqual({});
  });

  it("follows the configuration's setting, and a rerun opens (and reloads) again", async () => {
    const config = withOpensIn(dotnet(), "none");
    answers = [true, true];
    useRun.setState({ configs: [config], sessions: [session(config)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(hooks.open).toHaveBeenLastCalledWith("https://localhost:57293/swagger", "none", config);
    useRun.setState({ sessions: [session(config, { startedAt: 5 })] });
    await vi.advanceTimersByTimeAsync(0);
    expect(hooks.stopped).toHaveBeenCalledTimes(1);
    expect(hooks.open).toHaveBeenCalledTimes(2);
  });

  it("stays closed once when it was started for something else", async () => {
    const config = dotnet();
    answers = [true, true];
    requestNotOpened(config.id);
    useRun.setState({ configs: [config], sessions: [session(config)] });
    await vi.advanceTimersByTimeAsync(0);
    expect(hooks.open).toHaveBeenLastCalledWith("https://localhost:57293/swagger", "none", config);
    useRun.setState({ sessions: [session(config, { startedAt: 5 })] });
    await vi.advanceTimersByTimeAsync(0);
    expect(hooks.open).toHaveBeenLastCalledWith("https://localhost:57293/swagger", "ide", config);
  });

  it("ignores tests and commit checks", async () => {
    const tests = { ...dotnet(), id: "t", isTest: true };
    const check = { ...dotnet(), id: "c" };
    useRun.setState({ sessions: [session(tests), session(check, { backgroundCheck: true })] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(hooks.probe).not.toHaveBeenCalled();
  });

  it("uses the port a server reported, and remembers it for the configuration's globe", async () => {
    answers = [true];
    useRun.setState({ configs: [npmDev], sessions: [session(npmDev, { httpPort: 8080 })] });
    await vi.advanceTimersByTimeAsync(0);
    expect(hooks.open).toHaveBeenCalledWith("http://localhost:8080/", "ide", npmDev);
    expect(appUrlOf(npmDev)).toBe("http://localhost:8080/");
  });
});

describe("the browser's Run and open list", () => {
  it("lists configurations with a URL, with whether they run", () => {
    resetRuns(false);
    const dispose = publishWebRunConfigs();
    const plain = { ...npmDev, id: "npm:lint", name: "lint" };
    useRun.setState({ configs: [dotnet(), plain], sessions: [session(dotnet())] });
    expect(useWebRunConfigs.getState().configs).toEqual([
      { id: dotnet().id, name: "Api: https", url: "https://localhost:57293/swagger", running: true, kind: "dotnet" },
    ]);
    dispose();
    expect(useWebRunConfigs.getState().configs).toEqual([]);
  });
});

describe("what restarts an app when its code changes", () => {
  const uses = (kind: string, command: string, args: string[] = [], params = {}) =>
    reloadsWith({ kind, command, args, params });

  it("names the reloader of each stack", () => {
    expect(uses("dotnet", "dotnet", ["watch", "run"])).toBe("dotnet watch");
    expect(uses("dotnet", "dotnet", ["run"], { watch: "true" })).toBe("dotnet watch");
    expect(uses("shell", "uvicorn", ["app:app", "--reload"])).toBe("uvicorn --reload");
    expect(uses("python", "python", ["manage.py", "runserver"])).toBe("runserver");
    expect(uses("npm", "nest", ["start", "--watch"])).toBe("nest --watch");
    expect(uses("npm", "node", ["--watch", "server.js"])).toBe("--watch");
  });

  it("says nothing for an app that has to be restarted", () => {
    expect(uses("dotnet", "dotnet", ["run"])).toBeUndefined();
    expect(uses("shell", "uvicorn", ["app:app"])).toBeUndefined();
    expect(uses("python", "python", ["manage.py", "runserver", "--noreload"])).toBeUndefined();
  });
});

describe("log entries", () => {
  it("keeps a line with the indented lines that continue it", () => {
    expect(
      logEntries([
        "info: Microsoft.EntityFrameworkCore.Database.Command[20101]",
        "      Executed DbCommand (3ms) [Parameters=[], CommandType='Text']",
        "      SELECT 1",
        "",
        "fail: Api[0]",
        "      boom",
      ]),
    ).toEqual([
      [
        "info: Microsoft.EntityFrameworkCore.Database.Command[20101]",
        "      Executed DbCommand (3ms) [Parameters=[], CommandType='Text']",
        "      SELECT 1",
      ],
      [""],
      ["fail: Api[0]", "      boom"],
    ]);
  });
});
