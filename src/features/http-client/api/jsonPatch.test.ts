import { describe, expect, it } from "vitest";
import { withFields } from "./form";

const LINES = `{
    "ticket": "CRT-733",
    "to": { "city": "Oslo",  "zip": 150 },
    "lines": [ {"sku": "a"}, {"sku": "b"} ]
}`;
const to = { city: "Oslo", zip: 150 };
const lines = [{ sku: "a" }, { sku: "b" }];

describe("a body with other values", () => {
  it("keeps its one line", () => {
    expect(withFields('{"ticket": "CRT-733"}', { ticket: "CRT-740" })).toBe('{"ticket": "CRT-740"}');
    expect(withFields('{"a":1,"b":2}', { a: 1, b: 2, c: [1, { d: 2 }] })).toBe('{"a":1,"b":2,"c": [1,{"d":2}]}');
    expect(withFields('{"a": 1}', { a: 1, b: 2 })).toBe('{"a": 1, "b": 2}');
  });
  it("keeps all but the value that changed", () => {
    const next = { ticket: "CRT-733", to: { city: "Oslo", zip: 160 }, lines };
    expect(withFields(LINES, next)).toBe(LINES.replace("150", "160"));
    const line = { ticket: "CRT-733", to, lines: [{ sku: "a" }, { sku: 'c"}' }] };
    expect(withFields(LINES, line)).toBe(LINES.replace('"b"', '"c\\"}"'));
  });
  it("gets a new field in a line like the others, and loses one with its line", () => {
    expect(withFields(LINES, { ticket: "CRT-733", to, lines, note: { by: "Ida" } })).toBe(
      LINES.replace(/\n}$/, ',\n    "note": {\n      "by": "Ida"\n    }\n}'),
    );
    expect(withFields(LINES, { to, lines })).toBe(LINES.replace('"ticket": "CRT-733",\n    ', ""));
    expect(withFields(LINES, { ticket: "CRT-733", to })).toBe(LINES.replace(/,\n {4}"lines".*/, ""));
    expect(withFields(LINES, { lines })).toBe(`{\n    "lines": [ {"sku": "a"}, {"sku": "b"} ]\n}`);
  });
  it("keeps variables, in strings and as values", () => {
    const text = '{"id": {{orderId}}, "name": "{{who}}", "n": 1}';
    expect(withFields(text, { id: "\u0001{{orderId}}", name: "{{who}}", n: 2 })).toBe(text.replace("1}", "2}"));
    expect(withFields(text, { id: 7, name: "{{who}}", n: "\u0001{{count}}" })).toBe(
      '{"id": 7, "name": "{{who}}", "n": {{count}}}',
    );
  });
  it("is written anew when there was none, a key was there twice, or a list lost an item", () => {
    expect(withFields("", { a: 1 })).toBe('{\n  "a": 1\n}');
    expect(withFields("{}", { a: 1 })).toBe('{"a":1}');
    expect(withFields('{"a": 1, "a": 2}', { a: 3 })).toBe('{"a":3}');
    expect(withFields('{"a": [1, 2], "b": 1}', { a: [2], b: 1 })).toBe('{"a": [2], "b": 1}');
    expect(withFields('{"a": 1}', {})).toBe("");
  });
});
