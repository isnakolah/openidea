// @vitest-environment node
import { describe, expect, it } from "vitest";
import { importsOf, readBoard, wrappedBoard } from "./board.ts";

const source = (template: string, props = "{}", logic = "class Component extends DCLogic {}") => `<!doctype html>
<html><head><title>Orders &amp; more</title><script src="./support.js"></script></head><body><x-dc>
<helmet><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet"><style>
.a{color:red}
</style></helmet>
${template}
</x-dc><script type="text/x-dc" data-dc-script data-props='${props}'>${logic}</script></body></html>`;

describe("reading a board", () => {
  it("takes it apart", () => {
    const board = readBoard(
      "Main",
      source(
        "<main><style>.b{color:blue}</style>Hi</main>",
        '{"show":{"editor":"enum","options":["nothing","it&#39;s open"],"default":"nothing"},"$preview":{"width":780,"height":480}}',
      ),
    );
    expect(board.title).toBe("Orders & more");
    expect(board.css.map((css) => css.trim())).toEqual([".a{color:red}", ".b{color:blue}"]);
    expect(board.template).toBe("<main>Hi</main>");
    expect(board.switches).toEqual({
      show: { editor: "enum", options: ["nothing", "it's open"], default: "nothing" },
    });
    expect(board.size).toEqual({ width: 780, height: 480 });
    expect(board.logic).toContain("extends DCLogic");
  });

  it("says which board it can't read", () => {
    expect(() => readBoard("Main", "<p>Hi</p>")).toThrow("Main: there is no <x-dc> block");
    expect(() => readBoard("Main", source("", "{oops"))).toThrow("Main: its data-props can't be read");
  });

  it("knows the boards inside it", () => {
    const board = readBoard("Main", source('<p>Map</p><dc-import hint-size="1px,1px" name="Map"></dc-import>'));
    expect(importsOf(board)).toEqual(["Map"]);
    expect(wrappedBoard(board)).toBeNull();
  });

  it("knows a board that only shows another one, with the values it gives itself", () => {
    const board = readBoard(
      "MainVolume",
      source('<div><dc-import name="Main" theme="{{theme}}" show="volume" hint-size="1px,1px"></dc-import></div>'),
    );
    expect(wrappedBoard(board)).toEqual({ name: "Main", props: { show: "volume" } });
  });
});
