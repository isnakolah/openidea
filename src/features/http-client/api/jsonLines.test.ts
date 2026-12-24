import { expect, it } from "vitest";
import { jsonLines } from "./jsonLines";

const shown = (text: string) =>
  jsonLines(text)!.map(
    (l) => `${"  ".repeat(l.depth)}${l.key ? `${l.key}: ` : ""}${l.leaf?.value ?? l.mark}${l.comma ? "," : ""}`,
  );

it("lays out objects, lists and empty ones", () => {
  expect(shown('{"id":"o-7","lines":[{"sku":"a"},2],"tags":[],"by":{}}')).toEqual([
    "{",
    '  "id": "o-7",',
    '  "lines": [',
    "    {",
    '      "sku": "a"',
    "    },",
    "    2",
    "  ],",
    '  "tags": [],',
    '  "by": {}',
    "}",
  ]);
});
it("names each value as a check does", () => {
  const paths = jsonLines('{"status":"open","lines":[{"unit price":1}],"a":{"b":null}}')!.flatMap(
    (l) => l.leaf?.path ?? [],
  );
  expect(paths).toEqual(["body.status", 'lines[0]["unit price"]', "a.b"]);
  expect(jsonLines("[[1]]")!.find((l) => l.leaf)!.leaf!.path).toBe("[0][0]");
});
it("keeps numbers as they were sent, and text with brackets whole", () => {
  expect(shown('{"n":12345678901234567890,"t":"a, {b: \\"c\\"}"}').slice(1, 3)).toEqual([
    '  "n": 12345678901234567890,',
    '  "t": "a, {b: \\"c\\"}"',
  ]);
});
it("is only for objects and lists", () => {
  expect([jsonLines("42"), jsonLines("nope"), jsonLines("")]).toEqual([null, null, null]);
});
