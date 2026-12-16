import { afterEach, beforeEach, expect, it } from "vitest";
import { useWebRunConfigs } from "@/workbench/contributions";
import { findAddress, moveHost, useApi } from "./project";
import { createsElsewhere, draftOf, useDrafts } from "./send";
import { fakeBackend, openProject, TODOS } from "./testProject";

let back: ReturnType<typeof fakeBackend>;
const ENV = "/p/http/http-client.env.json";
const PRIVATE = "/p/http/http-client.private.env.json";
const env = (path: string, host: string) =>
  (back.files[path] = JSON.stringify({ dev: { host, email: "a@b.c" }, test: { host: "https://test.example.com" } }));

beforeEach(() => {
  back = fakeBackend();
  openProject({ setup: { environment: "dev" } as never, address: null });
  useDrafts.setState({ byRoute: {}, confirming: {}, starting: {} });
  useWebRunConfigs.setState({
    configs: [{ id: "a", name: "Api", url: "http://localhost:5000/swagger", running: false, kind: "dotnet" } as never],
  });
});
afterEach(() => {
  back.restore();
  useWebRunConfigs.setState({ configs: [] });
});

const address = async () => {
  await findAddress();
  return useApi.getState().address;
};

it("is the run configuration's when nothing says otherwise, and the setup's before that", async () => {
  expect(await address()).toBe("http://localhost:5000");
  useApi.setState({ setup: { address: "http://localhost:7000" } as never });
  expect(await address()).toBe("http://localhost:7000");
});

it("is the environment's host, because that is what the request uses", async () => {
  env(ENV, "https://shared.example.com/");
  expect(await address()).toBe("https://shared.example.com");
  // So a request that creates something there is asked about first.
  expect(createsElsewhere(draftOf(TODOS[1]!), useApi.getState().address)).toBe(true);
  env(PRIVATE, "http://localhost:9000");
  expect(await address()).toBe("http://localhost:9000");
});

it("ignores a host another variable makes, and a file that isn't JSON", async () => {
  env(ENV, "https://{{machine}}.example.com");
  expect(await address()).toBe("http://localhost:5000");
  back.files[ENV] = "{ dev";
  expect(await address()).toBe("http://localhost:5000");
});

it("changes where the project keeps it", async () => {
  env(ENV, "https://shared.example.com");
  await moveHost("http://localhost:5001");
  expect(JSON.parse(back.files[ENV]!)).toEqual({
    dev: { host: "http://localhost:5001", email: "a@b.c" },
    test: { host: "https://test.example.com" },
  });
  expect(useApi.getState().address).toBe("http://localhost:5001");
});

it("adds no environment file of its own", async () => {
  await moveHost("http://localhost:5001");
  expect(back.files).toEqual({});
});
