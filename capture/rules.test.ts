// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  apart,
  forDrawing,
  inScheme,
  moduleNames,
  productNames,
  productSource,
  withNames,
  withSources,
} from "./rules.ts";

const sheet = (source: string, css = "") => ({ source, css, pictures: [] });
const nameOf = (source: string) => productNames([source]).get(source);

it("takes nothing from Node, since a window runs it", () => {
  const text = readFileSync(path.join(import.meta.dirname, "rules.ts"), "utf8");
  expect([...text.matchAll(/from "([^"]+)"/g)].map((found) => found[1])).toEqual(["./inpage.ts"]);
});

describe("the name of a product's sheet", () => {
  it.each([
    ["src/orders/board.module.css", "board"],
    ["assets/index-DiwrgTda.css", "index"],
    ["assets/order-list-Di-rgTda.css", "order-list"],
    ["static/css/main.3f2a91bc.css", "main"],
    ["_next/static/css/3f2a91bc0d11.css", "sheet"],
    ["src/App.vue", "App"],
    ["css/checkout.css", "checkout"],
    ["css/my-settings.css", "my-settings"],
    ["css/tokens.css", "css-tokens"],
    ["node_modules/@acme/kit/dist/kit.css", "lib-acme-kit"],
  ])("%s is %s", (source, name) => expect(nameOf(source)).toBe(name));

  it("never gives two files one name", () => {
    const names = productNames(["a/3f2a91bc.css", "a/4f2a91bc.css", "one/card.css", "two/card.css"]);
    expect(new Set(names.values()).size).toBe(4);
    expect([names.get("one/card.css"), names.get("two/card.css")]).toEqual(["one-card", "two-card"]);
  });

  it("says where a file is from the checkout, never where the checkout is", () => {
    expect(productSource("/Users/ida/shop/src/a.css?used", "/Users/ida/shop/")).toBe("src/a.css");
    expect(productSource("http://localhost:4173/css/a.css?v=3", "/Users/ida/shop")).toBe("css/a.css");
    expect(productSource("/Users/ida/kit/src/a.css", "/Users/ida/shop")).toBe("src/a.css");
    expect(productSource("http://localhost:4173/@fs/Users/ida/shop/src/a.css", "/Users/ida/shop")).toBe("src/a.css");
    expect(productSource("/Users/ida/shop/node_modules/kit/a.css", "/Users/ida/shop")).toBe("node_modules/kit/a.css");
  });

  it("counts the sheets a page writes itself", () => {
    const all = withSources([sheet(""), sheet(""), sheet("http://localhost/a.css"), sheet("")], "/shop");
    expect(all.map((one) => one.source)).toEqual(["page", "page", "a.css", "page-2"]);
  });
});

describe("the names of classes", () => {
  const names = (css: string, source = "src/board.module.css") =>
    moduleNames([sheet(source, css)], productNames([source]));

  it.each(["btn", "card__title", "md\\:flex", "css-1x2y3z", "sc-bdVaJa", "b-3f2a91bc", "new__card__wide"])(
    "keeps %s",
    (name) => expect(names(`.${name} {\n  color: red;\n}\n`).size).toBe(0),
  );

  it("calls those of CSS modules after their sheet", () => {
    expect([...names("._bar_1x2y3_5 {\n}\n._bar_1x2y3_5:hover ._wide-row_1x2y3_12 {\n}\n")]).toEqual([
      ["_bar_1x2y3_5", "board__bar"],
      ["_wide-row_1x2y3_12", "board__wide-row"],
    ]);
    expect([...names(".board_bar__a1B2c {\n}\n", "static/css/3f2a91bc.css")]).toEqual([
      ["board_bar__a1B2c", "board__bar"],
    ]);
  });

  it("tells two modules in one file of a build apart", () => {
    const found = names("._bar_1x2y3_5 {\n}\n._bar_9z8y7_1 {\n}\n", "assets/index-DiwrgTda.css");
    expect([...found.values()]).toEqual(["index__bar", "index-2__bar"]);
  });

  it("leaves names that would become one", () => {
    expect(names(".card_bar__a1B2c {\n}\n.card_bar__x9Y8z {\n}\n").size).toBe(0);
  });

  it("changes a drawing as it changes the sheet", () => {
    const all = names("._bar_1x2y3_5 {\n}\n");
    expect(withNames(`<div class="_bar_1x2y3_5 btn">`, all)).toBe(`<div class="board__bar btn">`);
    expect(withNames("._bar_1x2y3_5:hover {", all)).toBe(".board__bar:hover {");
  });
});

describe("rules for the book", () => {
  it("puts those for plain elements apart, also inside a condition", () => {
    const css =
      "table,\n.grid {\n  margin: 0;\n}\n@media (min-width: 600px) {\n  a {\n    color: red;\n  }\n  .b {\n    color: red;\n  }\n}\n";
    const { plain, named } = apart(css);
    expect(plain).toBe("table {\n  margin: 0;\n}\n@media (min-width: 600px) {\n  a {\n    color: red;\n  }\n}\n");
    expect(named).toBe(".grid {\n  margin: 0;\n}\n@media (min-width: 600px) {\n  .b {\n    color: red;\n  }\n}\n");
  });

  it("does not count a class that is only asked about", () => {
    expect(apart("a:not(.btn) {\n  color: red;\n}\n").named).toBe("");
  });

  it("means the drawing's own outer elements by body and html", () => {
    const swapped = (selector: string) => forDrawing(`${selector} {\n  color: red;\n}\n`).split(" {")[0];
    expect(swapped("body")).toBe('div:where([data-page="body"])');
    expect(swapped("html.dark body > .card")).toBe(
      'div:where([data-page="html"]).dark div:where([data-page="body"]) > .card',
    );
    expect(swapped("html")).toBe("html");
    expect(swapped(".body, .my-body")).toBe(".body,\n.my-body");
  });

  it("answers for light and dark", () => {
    const css = "@media (prefers-color-scheme: dark) {\n}\n@media (prefers-color-scheme:light) {\n}\n";
    expect(inScheme(css, "dark")).toBe("@media (min-width: 0px) {\n}\n@media (max-width: 0px) {\n}\n");
  });
});
