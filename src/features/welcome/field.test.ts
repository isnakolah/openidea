import { describe, expect, it } from "vitest";
import { offersFor, readField } from "./field";

const HOME = "/Users/me";

describe("readField", () => {
  it.each([
    ["https://github.com/orders/api", "https://github.com/orders/api"],
    ["  https://example.test/orders/api.git ", "https://example.test/orders/api.git"],
    ["http://example.test:8080/orders.git", "http://example.test:8080/orders.git"],
    ["ssh://git@example.test:2222/orders/api.git", "ssh://git@example.test:2222/orders/api.git"],
    ["git@example.test:orders/api.git", "git@example.test:orders/api.git"],
    ["git://example.test/orders.git", "git://example.test/orders.git"],
    ["github.com/orders/api", "https://github.com/orders/api"],
    ["'https://example.test/orders/api.git'", "https://example.test/orders/api.git"],
  ])("takes %s for an address", (typed, url) => expect(readField(typed, HOME)).toEqual({ kind: "url", url }));

  it.each([
    ["/Users/me/dev/orders", "/Users/me/dev/orders"],
    ["/Users/me/my own orders app", "/Users/me/my own orders app"],
    ["~/dev/orders", "/Users/me/dev/orders"],
    ["~", "/Users/me"],
    ["C:\\dev\\orders", "C:\\dev\\orders"],
    ["d:/dev/orders", "d:/dev/orders"],
    ["\\\\share\\dev\\orders", "\\\\share\\dev\\orders"],
    ["file:///Users/me/my%20orders", "/Users/me/my orders"],
    ["file:///C:/dev/orders", "C:/dev/orders"],
    ['"/Users/me/dev/orders"', "/Users/me/dev/orders"],
    ["/Users/me/订单", "/Users/me/订单"],
  ])("takes %s for a path", (typed, path) => expect(readField(typed, HOME)).toEqual({ kind: "path", path }));

  it.each([
    "a page that lists orders",
    "a CSV/JSON converter for orders",
    "sync orders with https://example.test every night",
    "做一个订单管理网站",
    "用 React 做订单页面",
    "Build me an orders app.",
  ])("takes %s for a sentence", (text) => expect(readField(text, HOME)).toEqual({ kind: "sentence", text }));

  it.each([
    "orders",
    "orders api",
    "orders/api",
    "订单",
    "https://",
    "example.test/orders/api",
    "~orders",
    "git@example.test",
    "feature/CRT-733",
  ])("takes %s for a name", (text) => expect(readField(text, HOME)).toEqual({ kind: "name", text }));

  it("leaves ~ as it is while the home folder is not known", () => {
    expect(readField("~/dev", null)).toEqual({ kind: "path", path: "~/dev" });
    expect(readField("   ")).toEqual({ kind: "empty" });
  });
});

describe("offersFor", () => {
  const offers = (typed: string, found: "dir" | "file" | null = null, has = (_: string) => true) =>
    offersFor(readField(typed, HOME), found, has).map((o) => [o.id, o.action, o.arg]);

  it("hands on what was typed", () => {
    expect(offers("https://example.test/orders.git")).toEqual([
      ["clone", "vcs.clone", "https://example.test/orders.git"],
    ]);
    expect(offers("~/orders", "dir")).toEqual([["folder", null, "/Users/me/orders"]]);
    expect(offers("~/orders.txt", "file")).toEqual([["file", "file.openPaths", ["/Users/me/orders.txt"]]]);
    expect(offers("~/gone")).toEqual([]);
    expect(offers("a page that lists orders")).toEqual([
      ["factory", "factory.setup.new", { idea: "a page that lists orders" }],
    ]);
  });

  it("offers nothing this window has no action for", () => {
    expect(offers("https://example.test/orders.git", null, () => false)).toEqual([]);
    expect(offers("a page that lists orders", null, () => false)).toEqual([]);
  });

  it("finds its commands by the start of a word, and stays quiet otherwise", () => {
    expect(offers("clo").map(([id]) => id)).toEqual(["clone"]);
    expect(offers("ssh").map(([id]) => id)).toEqual(["remote"]);
    expect(offers("orders")).toEqual([]);
    expect(offers("c")).toEqual([]);
  });
});
