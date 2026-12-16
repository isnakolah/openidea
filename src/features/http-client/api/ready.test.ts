import { expect, it } from "vitest";
import { apiName, parts, testKind, type Known } from "./ready";

const NOTHING: Known = {
  endpoints: [],
  setup: null,
  address: null,
  config: null,
  openapiFrom: null,
  profiles: [],
  signIn: null,
  token: null,
  reload: null,
  trace: "unknown",
  example: null,
  exampleKind: null,
};
const part = (k: Partial<Known>, id: string) => parts({ ...NOTHING, ...k }).find((p) => p.id === id)!;

it("says what an unknown project still needs, without calling it broken", () => {
  const all = parts(NOTHING);
  expect(all).toHaveLength(8);
  expect(all.filter((p) => p.state === "ok")).toEqual([]);
  expect(all.filter((p) => p.state === "warn").map((p) => p.id)).toEqual(["endpoints", "address"]);
});

it("names the framework most endpoints use", () => {
  const endpoints = [{ framework: "ASP.NET Core" }, { framework: "ASP.NET Core" }, { framework: "Flask" }];
  expect(part({ endpoints }, "endpoints")).toMatchObject({ state: "ok", found: "3 in ASP.NET Core code" });
});

it("warns about a profile that can't sign in", () => {
  const setup = { profiles: { Member: {}, Admin: {} } };
  const profiles = [{ name: "Admin", signedIn: false, expiresMs: null, error: "401" }];
  expect(part({ setup, signIn: "POST /login", token: "accessToken" }, "signIn").found).toBe("POST /login, accessToken");
  expect(part({ setup, profiles }, "signIn")).toMatchObject({ state: "warn", found: "Admin can't sign in" });
});

it("offers a restart only when that turns tracing on", () => {
  expect(part({ trace: "restart" }, "trace").action).toBe("Restart");
  expect(part({ trace: "unsupported" }, "trace")).toMatchObject({ state: "off", action: "Set Up" });
});

it("names the API after its run configuration, then its address", () => {
  expect(apiName({ name: "VerticalSlice.Api: https" }, null)).toBe("VerticalSlice.Api");
  expect(apiName(null, "http://localhost:8080/")).toBe("localhost:8080");
});

it("recognises the test framework of an example", () => {
  expect(testKind("/a/Journey.cs", "[Fact]")).toBe("xUnit");
  expect(testKind("/a/FlowTest.java", "import org.junit.jupiter.api.Test;")).toBe("JUnit 5");
  expect(testKind("/a/test_flow.py", "def test_x():")).toBe("pytest");
  expect(testKind("/a/README.md", "")).toBeNull();
});
