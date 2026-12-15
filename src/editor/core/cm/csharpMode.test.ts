import { expect, it } from "vitest";
import { highlightTokens } from "@/editor/lsp/markdown";

const keywords = async (code: string) =>
  (await highlightTokens(code, "csharp")).filter((t) => /keyword/i.test(t.cls)).map((t) => code.slice(t.from, t.to));

it("reads contextual keywords as names where they are names", async () => {
  expect(await keywords("sealed class Flag(string? group = null, object value, int from)")).toEqual([
    "sealed",
    "class",
    "null",
  ]);
});

it("keeps them as keywords in queries and accessors", async () => {
  expect(await keywords("var q = from a in b group a by a.X into g select g;")).toEqual(
    expect.arrayContaining(["from", "group", "into", "select"]),
  );
  expect(await keywords("int X { get => x; set { x = 1; } }")).toEqual(expect.arrayContaining(["get", "set"]));
});
