import { afterEach, beforeEach, expect, it } from "vitest";
import type { LaunchConfig, RunConfig } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useWorkPlaces } from "@/workbench/contributions";
import { inItsPlace } from "../sourcePlace";

const launch = (adapter: string, request = "launch"): LaunchConfig => ({
  name: "Orders API",
  adapter,
  request,
  program: null,
  args: [],
  cwd: null,
  env: {},
  extraJson: JSON.stringify({ port: 5005 }),
});
const config = (params?: Record<string, string>) => ({ id: "orders-api", name: "Orders API", params }) as RunConfig;
const extraOf = (l: LaunchConfig) => JSON.parse(l.extraJson!) as unknown;
const late = "/work/CRT-733";

beforeEach(() => {
  useProject.setState({ project: { root: "/work/orders" } as never });
  useWorkPlaces.setState({ factory: true });
});
afterEach(() => {
  useProject.setState({ project: null });
  useWorkPlaces.setState(useWorkPlaces.getInitialState(), true);
});

it.each(["java-debug", "java-analyzer", "kotlin-debug-adapter", "kotlin-lsp", "elixir-ls-debugger"])(
  "names the copy of the files to %s, which finds breakpoints by name",
  (adapter) => {
    expect(extraOf(inItsPlace(launch(adapter), config()))).toEqual({
      port: 5005,
      __openideaPlace: { project: "/work/orders", worktree: "/work/orders" },
    });
    expect(extraOf(inItsPlace(launch(adapter, "attach"), config({ "run.place": late })))).toEqual({
      port: 5005,
      __openideaPlace: { project: "/work/orders", worktree: late },
    });
  },
);

it("leaves a debugger that goes by path as it is", () => {
  for (const adapter of ["debugpy", "js-debug", "delve", "lldb-dap"]) {
    const asked = launch(adapter);
    expect(inItsPlace(asked, config({ "run.place": late }))).toBe(asked);
  }
});

it("leaves everything as it is without a factory", () => {
  useWorkPlaces.setState({ factory: false });
  const asked = launch("java-debug");
  expect(inItsPlace(asked, config())).toBe(asked);
});

it("does not guess the copy of a process that was attached to by hand", () => {
  const asked = launch("java-debug", "attach");
  expect(inItsPlace(asked, undefined)).toBe(asked);
});

it("leaves launch JSON it can not read to the host", () => {
  const asked = { ...launch("elixir-ls-debugger"), extraJson: "{" };
  expect(inItsPlace(asked, config())).toBe(asked);
});
