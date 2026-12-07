import { describe, expect, it } from "vitest";
import { parseAgentLink, taskLink } from "./deepLinks";

describe("parseAgentLink", () => {
  it("reads task, work item and file links", () => {
    expect(parseAgentLink("openidea://task/abc123")).toEqual({ kind: "task", id: "abc123" });
    expect(parseAgentLink("openidea://work/%238447")).toEqual({ kind: "work", key: "#8447" });
    expect(parseAgentLink("openidea://file?path=%2Fw%2Fa.ts&line=12")).toEqual({
      kind: "file",
      path: "/w/a.ts",
      line: 11,
    });
    expect(parseAgentLink("openidea://file?path=%2Fw%2Fa.ts")).toEqual({ kind: "file", path: "/w/a.ts", line: null });
  });

  it("rejects other links", () => {
    expect(parseAgentLink("https://example.com/task/1")).toBeNull();
    expect(parseAgentLink("openidea://task/")).toBeNull();
    expect(parseAgentLink("not a url")).toBeNull();
  });

  it("round-trips a task link", () => {
    expect(parseAgentLink(taskLink("a b"))).toEqual({ kind: "task", id: "a b" });
  });
});
