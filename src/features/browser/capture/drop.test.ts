import { describe, expect, it } from "vitest";
import { dropOf, type DropOptions, type Shot, type Taken } from "./drop";
import { screen, shot } from "./samples.testing";

const OPTIONS: DropOptions = { root: "/w/shop", scheme: "dark", failed: [] };
const sheet = (source: string, css: string) => ({ source, css, pictures: [] });
const files = (taken: Taken[], options = OPTIONS) =>
  new Map(dropOf(taken, options).map((file) => [file.name, file.text ?? file.base64!]));
const one = (patch: Partial<Shot>) => files([{ screen: screen("orders/list"), shots: [shot(patch)] }]);
const dropIn = (all: Map<string, string>) => JSON.parse(all.get("drop.json")!) as Record<string, unknown[]>;

describe("the files of a capture", () => {
  it("names a class of CSS modules alike in the sheet and in the drawing", () => {
    const all = one({ sheets: [sheet("/w/shop/src/board.module.css", "._bar_1x2y3_5 {\n  color: red;\n}\n")] });
    expect(all.get("styles/board.css")).toBe(".board__bar {\n  color: red;\n}\n");
    expect(all.get("drawings/orders/list.usual.html")).toBe(`<div class="board__bar">Orders</div>\n`);
    expect(dropIn(all).sheets).toContainEqual({
      name: "board",
      source: "src/board.module.css",
      file: "styles/board.css",
    });
  });

  it("puts rules for plain elements in base, before all classes", () => {
    const all = one({ sheets: [sheet("/w/shop/a.css", ".card {\n  margin: 0;\n}\nbody {\n  margin: 0;\n}\n")] });
    expect(all.get("styles/base.css")).toBe('div:where([data-page="body"]) {\n  margin: 0;\n}\n');
    expect(dropIn(all).sheets!.map((s) => (s as { name: string }).name)).toEqual(["tokens", "base", "a"]);
  });

  it("holds the custom properties that something asks for, with the values of the page", () => {
    const all = one({
      sheets: [
        sheet("/w/shop/a.css", ":root {\n  --ink: white;\n  --unused: 1px;\n}\n.card {\n  color: var(--ink);\n}\n"),
      ],
      tokens: { "--ink": "black", "--unused": "1px" },
    });
    expect(all.get("styles/tokens.css")).toBe(":root {\n  --ink: black;\n}\n");
    expect(all.get("styles/a.css")).not.toContain("--ink:");
  });

  it("answers for the scheme it was captured in", () => {
    const css = "@media (prefers-color-scheme: dark) {\n  .card {\n    color: white;\n  }\n}\n";
    expect(one({ sheets: [sheet("/w/shop/a.css", css)] }).get("styles/a.css")).toContain("@media (min-width: 0px)");
  });

  it("has the pages in the order of the list, with their rows and titles", () => {
    const all = files([
      { screen: screen("people/list", { page: "People", place: 2 }), shots: [shot()] },
      { screen: screen("orders/b", { page: "Later", place: 1 }), shots: [shot()] },
      {
        screen: screen("orders/a", { page: "Orders", place: 0, group: "Shop", row: "The list" }),
        shots: [shot(), shot({ state: "narrow", title: "Narrow", width: 390 })],
      },
    ]);
    const drop = dropIn(all);
    expect(drop.pages).toEqual([
      { id: "orders", title: "Orders", group: "Shop", rows: [{ id: "the-list", title: "The list" }] },
      { id: "people", title: "People", rows: [] },
    ]);
    expect(drop.frames![0]).toEqual({
      id: "orders/a",
      title: "orders/a",
      row: "the-list",
      width: 1280,
      height: 900,
      states: [
        { id: "usual", title: "Usual", file: "drawings/orders/a.usual.html" },
        { id: "narrow", title: "Narrow", file: "drawings/orders/a.narrow.html", width: 390 },
      ],
    });
  });

  it("says what is missing: styles, pictures, fonts, and what failed", () => {
    const all = files(
      [
        {
          screen: screen("orders/list"),
          shots: [
            shot({
              unread: { sheets: ["cdn.example.com"], pictures: ["img.example.com"] },
              fonts: { css: "", fonts: [], missing: ["Inter"] },
              loading: "<i>",
            }),
          ],
        },
      ],
      { ...OPTIONS, failed: [{ screen: "orders/new", why: "It answered 500." }] },
    );
    const drop = dropIn(all);
    expect(drop.notes).toEqual([
      "Styles from cdn.example.com can't be read: the drawings lack them.",
      "Pictures from img.example.com are left out.",
      "Drawn in another font: Inter.",
      "orders/list, state usual: something still loads.",
    ]);
    expect(drop.failed).toEqual([{ screen: "orders/new", why: "It answered 500." }]);
  });

  it("sends a picture or a font that two states share once", () => {
    const both = {
      pictures: [{ name: "aa.png", base64: "AA==" }],
      fonts: {
        css: `@font-face {\n  src: url("inter-1.woff2") format("woff2");\n}\n`,
        fonts: [{ name: "inter-1.woff2", base64: "AAAA" }],
        missing: [],
      },
    };
    const all = dropOf(
      [{ screen: screen("orders/list"), shots: [shot(both), shot({ ...both, state: "empty" })] }],
      OPTIONS,
    );
    expect(all.filter((file) => file.base64).map((file) => file.name)).toEqual([
      "pictures/aa.png",
      "fonts/inter-1.woff2",
    ]);
    expect(all.find((file) => file.name === "styles/fonts.css")!.text!.match(/@font-face/g)).toHaveLength(1);
  });
});
