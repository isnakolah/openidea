import { expect, it } from "vitest";
import { traceState } from "./setupParts";

it("sees SQL and log as soon as one answer had them", () => {
  expect(traceState({ running: true }, "ASP.NET Core", false, { lines: ["x"] })).toBe("on");
});

it("asks for one restart when an API we can follow was running before its log could be read", () => {
  expect(traceState({ running: true }, "ASP.NET Core", false, { lines: null })).toBe("restart");
  expect(traceState({ running: true }, "Spring", false, { lines: null })).toBe("restart");
  // Listed from an OpenAPI document: the configuration says what it is.
  expect(traceState({ running: true, kind: "npm" }, "OpenAPI", false, { lines: null })).toBe("restart");
});

it("says when the API was started somewhere else", () => {
  expect(traceState({ running: false }, "ASP.NET Core", false, { lines: null })).toBe("elsewhere");
  expect(traceState(null, "FastAPI", false, { lines: null })).toBe("elsewhere");
});

it("offers a change in the API where no start of ours can add it", () => {
  expect(traceState({ running: true }, "Laravel", false, { lines: null })).toBe("unsupported");
  expect(traceState({ running: true, kind: "maven" }, "Spring", false, { lines: null })).toBe("unsupported");
});

it("doesn't guess before a request was sent", () => {
  expect(traceState({ running: true }, "ASP.NET Core", false, undefined)).toBe("unknown");
  expect(traceState({ running: false }, "ASP.NET Core", false, undefined)).toBe("on");
});

it("stays off when the project turned it off", () => {
  expect(traceState({ running: true }, "ASP.NET Core", true, { lines: ["x"] })).toBe("unsupported");
});
