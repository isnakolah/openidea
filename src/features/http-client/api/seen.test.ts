import { expect, it } from "vitest";
import type { HttpExchange } from "@/platform/ipc";
import type { EndpointEntry } from "@/workbench/contributions";
import { newRun, type Run } from "./runs";
import { seenFields } from "./seen";

const entry = { method: "POST", url: "/todos", path: "/p/a.py", line: 0, col: 0 } as EndpointEntry;
const run = (id: string, url = "{{host}}/todos"): Run => ({
  ...newRun({
    id,
    title: "",
    file: null,
    only: 0,
    startedMs: 0,
    agent: null,
    steps: [
      { file: "", request: 0, line: 0, name: null, title: null, method: "POST", url, profile: null, neededBy: null },
    ],
  } as unknown as Run["info"]),
  results: [{ exchange: id } as Run["results"][number]],
});
const sent = (body: string) => ({ request: { body } }) as unknown as HttpExchange;

it("collects the fields of the last requests to the endpoint", () => {
  const found = seenFields(entry, [run("b"), run("a"), run("x", "{{host}}/users")], {
    a: sent('{"title":"x"}'),
    b: sent('{"title":"y","notes":"z"}'),
    x: sent('{"email":"e"}'),
  });
  expect(found).toEqual({ names: ["title", "notes"], requests: 2 });
});

it("takes nothing from a body that isn't an object", () => {
  expect(seenFields(entry, [run("a"), run("b")], { a: sent("[1]"), b: sent("") })).toEqual({ names: [], requests: 0 });
});
