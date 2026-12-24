import { describe, expect, it } from "vitest";
import {
  allContainers,
  childPath,
  defaultCollapsed,
  filterTree,
  flattenVisible,
  formatBytes,
  isJsonContentType,
  isParseError,
  linkTargetOf,
  nextPageUrl,
  nodeAt,
  pagingOf,
  parseJsonTree,
  prettyPrint,
  previewText,
  printNode,
  type JsonTree,
} from "./model";

const DISHES = JSON.stringify({
  dishes: [
    {
      dishId: "6f1c2a7e-0000-4000-8000-000000000021",
      uniqueId: "aaa-63912",
      crops: [
        { id: { value: 1 }, code: "CF", displayName: "Coffee" },
        { id: { value: 2 }, code: "CO", displayName: "Cocoa" },
      ],
    },
  ],
  page: 1,
  pageSize: 1,
  totalCount: 65001,
  totalPages: 65001,
});

function tree(text: string): JsonTree {
  const t = parseJsonTree(text);
  if (isParseError(t)) throw new Error(t.error);
  return t;
}

describe("parseJsonTree", () => {
  it("keeps paths, kinds, values, offsets and pretty-printed lines", () => {
    const t = tree(DISHES);
    const code = nodeAt(t, "$.dishes[0].crops[1].code")!;
    expect(code.kind).toBe("string");
    expect(code.value).toBe("CO");
    expect(DISHES.slice(code.start, code.end)).toBe('"CO"');
    expect(t.root.line).toBe(1);
    expect(t.root.endLine).toBe(t.lineCount);
    expect(t.lineCount).toBe(printNode(t.root).split("\n").length);
    // Each node's line is where it appears in the pretty-printed text.
    const lines = printNode(t.root).split("\n");
    expect(lines[code.line - 1]!.trim()).toBe('"code": "CO",');
    const crops = nodeAt(t, "$.dishes[0].crops")!;
    expect(lines[crops.endLine - 1]!.trim()).toBe("]");
    expect(crops.children).toHaveLength(2);
    expect(nodeAt(t, "$.totalPages")!.value).toBe(65001);
  });

  it("parses every kind, escapes and big documents", () => {
    const t = tree('﻿ {"a b":[true,false,null,-1.5e3,"x\\"y\\u00e9"],"e":{},"f":[]}');
    expect(nodeAt(t, "$['a b'][4]")!.value).toBe('x"yé');
    expect(nodeAt(t, "$['a b'][3]")!.raw).toBe("-1.5e3");
    expect(nodeAt(t, "$['a b'][2]")!.kind).toBe("null");
    expect(nodeAt(t, "$.e")!.line).toBe(nodeAt(t, "$.e")!.endLine);
    const big = JSON.stringify(Array.from({ length: 50_000 }, (_, i) => ({ i, name: `n${i}` })));
    expect(tree(big).root.children).toHaveLength(50_000);
  });

  it("reports where a document stops being JSON", () => {
    expect(parseJsonTree('{"a":1,}')).toMatchObject({ offset: 7 });
    expect(parseJsonTree('{"a" 1}')).toMatchObject({ error: expect.stringContaining(":") });
    expect(isParseError(parseJsonTree("[1] 2"))).toBe(true);
    expect(isParseError(parseJsonTree('"open'))).toBe(true);
    expect(isParseError(parseJsonTree(""))).toBe(true);
    expect(isParseError(parseJsonTree("<html></html>"))).toBe(true);
  });

  it("quotes keys that aren't identifiers", () => {
    expect(childPath("$", "dishes")).toBe("$.dishes");
    expect(childPath("$", "a-b")).toBe("$['a-b']");
    expect(childPath("$", "it's")).toBe("$['it\\'s']");
    expect(childPath("$.x", 3)).toBe("$.x[3]");
  });
});

describe("printing", () => {
  it("pretty-prints with two spaces keeping numbers as written", () => {
    expect(prettyPrint('{"a":[1,{"b":12345678901234567890}],"c":{}}')).toBe(
      '{\n  "a": [\n    1,\n    {\n      "b": 12345678901234567890\n    }\n  ],\n  "c": {}\n}',
    );
    expect(prettyPrint("not json")).toBe("not json");
  });

  it("formats sizes", () => {
    expect(formatBytes(312)).toBe("312 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("previews and folding", () => {
  it("previews primitives with values and nested members by key", () => {
    const t = tree(DISHES);
    expect(previewText(nodeAt(t, "$.dishes[0].crops[0]")!)).toBe('{ id, "code": "CF", "displayName": "Coffee" }');
    expect(previewText(tree("[1,[2],{}]").root)).toBe("[ 1, […], {…} ]");
    const long = previewText(tree(JSON.stringify({ a: "x".repeat(50), b: "y".repeat(50), c: 1 })).root);
    expect(long.length).toBeLessThanOrEqual(90);
    expect(long).toContain("…");
  });

  it("folds small objects in arrays by default, as the mockup shows", () => {
    const t = tree(DISHES);
    const collapsed = defaultCollapsed(t);
    expect(collapsed.has("$.dishes[0].crops[0]")).toBe(true);
    expect(collapsed.has("$.dishes[0]")).toBe(false);
    const rows = flattenVisible(t, collapsed);
    const shown = rows.map((r) => `${r.kind}:${r.node.path}`);
    expect(shown).toContain("folded:$.dishes[0].crops[0]");
    expect(shown).not.toContain("leaf:$.dishes[0].crops[0].code");
    expect(rows[0]).toMatchObject({ kind: "open", line: 1 });
    expect(rows.at(-1)).toMatchObject({ kind: "close", line: t.lineCount });
    // The last member has no comma; the others do.
    const total = rows.find((r) => r.node.path === "$.totalPages")!;
    expect(total.comma).toBe(false);
    expect(rows.find((r) => r.node.path === "$.page")!.comma).toBe(true);
  });

  it("shows every line when nothing is folded and only the root when all are", () => {
    const t = tree(DISHES);
    expect(flattenVisible(t, new Set())).toHaveLength(t.lineCount);
    const folded = flattenVisible(t, allContainers(t));
    expect(folded.map((r) => r.kind)).toEqual(["open", "folded", "leaf", "leaf", "leaf", "leaf", "close"]);
  });
});

describe("filterTree", () => {
  it("keeps matches with their ancestors and opens them", () => {
    const t = tree(DISHES);
    const f = filterTree(t, "cocoa")!;
    expect([...f.matches].map((n) => n.path)).toEqual(["$.dishes[0].crops[1].displayName"]);
    const rows = flattenVisible(t, defaultCollapsed(t), { visible: f.visible });
    const paths = rows.filter((r) => r.kind !== "close").map((r) => r.node.path);
    expect(paths).toEqual([
      "$",
      "$.dishes",
      "$.dishes[0]",
      "$.dishes[0].crops",
      "$.dishes[0].crops[1]",
      "$.dishes[0].crops[1].displayName",
    ]);
    expect(filterTree(t, "  ")).toBeNull();
  });

  it("matches keys and shows a matched container's members", () => {
    const t = tree(DISHES);
    const f = filterTree(t, "CROPS")!;
    expect(f.visible.has(nodeAt(t, "$.dishes[0].crops[0].code")!)).toBe(true);
    expect(f.visible.has(nodeAt(t, "$.page")!)).toBe(false);
  });
});

describe("paging", () => {
  it("finds page, size and total pages, and the next page's URL", () => {
    const t = tree(DISHES);
    const p = pagingOf(t)!;
    expect(p).toMatchObject({ page: 1, pageSize: 1, totalPages: 65001 });
    expect(p.totalNode.path).toBe("$.totalPages");
    expect(nextPageUrl("https://localhost:5500/api/v1/orders/x/dishes?page=1&pageSize=1", p)).toBe(
      "https://localhost:5500/api/v1/orders/x/dishes?page=2&pageSize=1",
    );
    expect(nextPageUrl("http://localhost/dishes", p)).toBe("http://localhost/dishes?page=2");
    expect(nextPageUrl("not a url", p)).toBeNull();
  });

  it("derives total pages from a total count, and stops on the last page", () => {
    const p = pagingOf(tree('{"pageNumber":3,"pageSize":10,"totalCount":30,"items":[]}'))!;
    expect(p).toMatchObject({ page: 3, totalPages: 3 });
    expect(nextPageUrl("http://x/y?pageNumber=3", p)).toBeNull();
    const q = pagingOf(tree('{"pageNumber":1,"pageSize":10,"totalCount":30}'))!;
    expect(nextPageUrl("http://x/y?pageNumber=1", q)).toBe("http://x/y?pageNumber=2");
    expect(pagingOf(tree('{"items":[],"total":3}'))).toBeNull();
    expect(pagingOf(tree("[1]"))).toBeNull();
  });
});

describe("isJsonContentType", () => {
  it("accepts JSON and +json types", () => {
    expect(isJsonContentType("application/json; charset=utf-8")).toBe(true);
    expect(isJsonContentType("application/problem+json")).toBe(true);
    expect(isJsonContentType("text/html")).toBe(false);
    expect(isJsonContentType(null)).toBe(false);
  });
});

describe("linkTargetOf", () => {
  const base = "https://localhost:5500/api/v1/orders?page=1";
  it("links absolute web addresses and paths, resolved against the document", () => {
    expect(linkTargetOf("https://example.com/x?y=1", null)).toBe("https://example.com/x?y=1");
    expect(linkTargetOf("/api/v1/orders/9b0d", base)).toBe("https://localhost:5500/api/v1/orders/9b0d");
  });
  it("leaves ids, words, protocol-relative and other schemes alone", () => {
    expect(linkTargetOf("6f1c2a7e-0000-4000-8000-000000000021", base)).toBeNull();
    expect(linkTargetOf("Coffee", base)).toBeNull();
    expect(linkTargetOf("//evil.example/x", base)).toBeNull();
    expect(linkTargetOf("javascript:alert(1)", base)).toBeNull();
    expect(linkTargetOf("/a b", base)).toBeNull();
    expect(linkTargetOf("/api", null)).toBeNull();
  });
});
