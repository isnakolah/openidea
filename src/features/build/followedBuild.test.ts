import { expect, it } from "vitest";
import { followedBuild } from "./followedBuild";

const root = "/p";

it("shows a build's problems where they are", () => {
  const output = JSON.stringify({
    isSuccess: false,
    problems: [{ message: "no such type", kind: "ERROR", group: "E1", file: "src/a.rs", line: 3, column: 5 }],
  });
  const state = followedBuild({ running: false, output, root });
  expect(state.status).toBe("failed");
  expect(state.messages).toEqual([
    {
      severity: "error",
      text: "no such type",
      path: "/p/src/a.rs",
      range: { start: { line: 2, col: 4 }, end: { line: 2, col: 4 } },
      code: "E1",
    },
  ]);
});

it("says how it ended, and keeps an error's text", () => {
  expect(followedBuild({ running: true, output: null, root }).status).toBe("running");
  expect(followedBuild({ running: false, output: '{"isSuccess":true,"problems":[]}', root }).status).toBe("success");
  const failed = followedBuild({ running: false, output: "No build system", root });
  expect([failed.status, failed.lines.length]).toEqual(["failed", 1]);
});
