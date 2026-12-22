import { expect, it } from "vitest";
import type { ToolEntry } from "../follow/model";
import type { Step } from "../follow/steps";
import { addressOf, resultOf } from "./result";

const step = (...calls: Partial<ToolEntry>[]) =>
  ({ calls: calls.map((c) => ({ title: "Run", output: null, ...c })), running: false }) as unknown as Step;

it("reads how a run went from its answer", () => {
  expect(
    resultOf(
      step(
        { command: "pnpm test", output: '{"output":"starting","runId":3}', startedMs: 1_000 },
        { output: '{"output":"1 failed","exitCode":1}', endedMs: 5_000 },
      ),
    ),
  ).toEqual({ command: "pnpm test", output: "starting\n1 failed", exitCode: 1, state: "failed", took: 4_000 });
});

it("lists the problems of a build", () => {
  const problems = [{ message: "missing ;", file: "src/A.cs", line: 12 }];
  expect(resultOf(step({ output: JSON.stringify({ isSuccess: false, problems }) }))).toMatchObject({
    output: "src/A.cs:12: missing ;",
    state: "failed",
  });
});

it("finds the page a browser call was on", () => {
  expect(addressOf(step({ output: '{"url":"http://localhost:3000/pay"}' }, { title: "Click Pay" }))).toBe(
    "http://localhost:3000/pay",
  );
  expect(addressOf(step({ title: "Open (https://a.dev/x)" }))).toBe("https://a.dev/x");
  expect(addressOf(step({ title: "Click Pay" }))).toBeNull();
});
