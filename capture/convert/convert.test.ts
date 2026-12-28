// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isBuiltPage, samplesOf, takeDrop, Written, writeDrop } from "./book.ts";
import { convert, pageId, withStyle, type Job } from "./convert.ts";
import type { DrawRequest, Shot } from "./page.ts";
import { parseCss, questionsOf } from "./styles.ts";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), "convert-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function putBoard(name: string, template: string, options: { switches?: object; css?: string } = {}): void {
  const { switches = {}, css = "" } = options;
  writeFileSync(
    path.join(folder, `${name}.dc.html`),
    `<html><head><title>${name} board</title></head><body><x-dc><helmet><style>${css}</style></helmet>${template}</x-dc>` +
      `<script type="text/x-dc" data-props='${JSON.stringify({ ...switches, $preview: { width: 780, height: 480 } })}'></script></body></html>`,
  );
}

const SHOW = { show: { editor: "enum", options: ["nothing", "menu", "past"], default: "nothing" } };

/** Stands for the browser: the template with the value of `show` in it, and every rule used. */
function stage(answer: (request: DrawRequest) => Partial<Shot> | null = () => ({})) {
  const asked: DrawRequest[] = [];
  return {
    asked,
    async draw(request: DrawRequest): Promise<Shot | null> {
      asked.push(request);
      const board = request.boards[request.name]!;
      const css = board.css.join("\n");
      const more = answer(request);
      if (!more || request.state.atEnd) return null;
      return {
        html: board.template.replaceAll("{{show}}", String(request.state.props.show ?? "")),
        pictures: [],
        css,
        used: questionsOf(parseCss(css)),
        size: request.size,
        unresolved: [],
        missing: [],
        ...more,
      };
    },
  };
}

const job = (more: Partial<Job> = {}): Job => ({
  topic: "orders",
  folder,
  group: "Orders",
  ...more,
});

const CHOICE = {
  question: "How is it shown?",
  options: [
    { board: "Main", title: "A map", tradeoff: "Wide." },
    { board: "MainIdea", title: "Lanes", tradeoff: "Long." },
  ],
};

describe("converting a topic", () => {
  it("makes a page of each board and a state of each drawing that differs", async () => {
    putBoard("Main", "<p>{{show}}</p>", { switches: SHOW, css: ".a{top:0}.b{top:1px}" });
    putBoard("Other", "<p>same</p>", { switches: SHOW, css: ".a{top:0}.c{top:2px}" });
    const { pages, stopped, failed } = await convert(job(), stage());
    expect([stopped, failed]).toEqual([[], []]);
    expect(pages.map(({ id, title, group }) => [id, title, group])).toEqual([
      ["orders-main", "Main board", "Orders"],
      ["orders-other", "Other board", "Orders"],
    ]);
    const frames = pages.map((page) =>
      page.frames.map(({ id, width, states }) => [id, width, states.map((state) => state.id)]),
    );
    expect(frames).toEqual([[["main", 780, ["usual", "menu", "past"]]], [["other", 780, ["usual"]]]]);
    // What all drawings of a page use is said once, and no page knows the styles of another.
    expect(pages[0]!.css).toBe(".a {\n  top: 0;\n}\n.b {\n  top: 1px;\n}\n");
    expect(pages[0]!.frames[0]!.states[1]!.html).toBe("<p>menu</p>");
    expect(pages[1]!.css).not.toContain(".b");
  });

  it("gives a drawing the styles only it uses", async () => {
    putBoard("Main", "<p>{{show}}</p>", { switches: SHOW });
    const { pages } = await convert(
      job(),
      // An inner board that only one state shows brings a sheet of its own.
      stage(({ state }) => ({
        css: state.title === "Menu" ? ".a{top:0}.b{top:1px}" : ".a{top:0}",
        used: { selectors: [".a", ".b"], media: [] },
      })),
    );
    expect(pages[0]!.css).toBe(".a {\n  top: 0;\n}\n");
    expect(pages[0]!.frames[0]!.states.map(({ html }) => html)).toEqual([
      "<p>nothing</p>",
      "<p><style>\n.b {\n  top: 1px;\n}\n</style>menu</p>",
      "<p>past</p>",
    ]);
  });

  it("names a page after its board, so the same board is the same page in every run", async () => {
    putBoard("Main", "<p>Hi</p>");
    putBoard("Other", "<p>Hi</p>");
    const ids = async (more: Partial<Job> = {}) => (await convert(job(more), stage())).pages.map((page) => page.id);
    const first = await ids();
    expect(await ids()).toEqual(first);
    expect(await ids({ boards: ["Other"], group: "Elsewhere" })).toEqual(["orders-other"]);
    expect(pageId("game-studio", "GamePaused")).toBe("game-studio-game-paused");
  });

  it("keeps the boards of a choice on one page, and stops it when one can't be drawn", async () => {
    putBoard("Main", "<p>map</p>");
    putBoard("MainIdea", "<p>lanes</p>");
    putBoard("Other", "<p>Hi</p>");
    const { pages } = await convert(job({ choices: [CHOICE] }), stage());
    expect(pages.map((page) => [page.id, page.frames.map((frame) => frame.option)])).toEqual([
      ["orders-main", ["A", "B"]],
      ["orders-other", [undefined]],
    ]);
    expect(pages[0]!.choice!.options.map((option) => option.letter)).toEqual(["A", "B"]);

    const broken = await convert(
      job({ choices: [CHOICE] }),
      stage(({ name }) => {
        if (name === "MainIdea") throw new Error("its logic fails");
        return {};
      }),
    );
    expect(broken.pages.map((page) => page.id)).toEqual(["orders-other"]);
    expect(broken.stopped).toEqual([{ page: "Main board", why: ["an option of its choice could not be drawn"] }]);
  });

  it("looks for private things in a choice", async () => {
    putBoard("Main", "<p>map</p>");
    putBoard("MainIdea", "<p>lanes</p>");
    const question = `Which, for ${["ABC", "42"].join("-")}?`;
    const { stopped } = await convert(job({ choices: [{ ...CHOICE, question }] }), stage());
    expect(stopped[0]!.why).toEqual(["its titles: a ticket key in its text"]);
  });

  it("stops the page of a board that holds a mail address, and says where without the address", async () => {
    const mail = ["ida.holm", "initech.dev"].join("@");
    putBoard("Main", `<p class="who">${mail}</p>`);
    putBoard("Fine", "<p>noor@example.com</p>");
    writeFileSync(
      path.join(folder, "canvas.json"),
      JSON.stringify({
        pages: [
          { id: "a", name: "First" },
          { id: "b", name: "Second" },
        ],
        boards: {
          "Main.dc.html": { x: 0, y: 0, w: 10, h: 10, page: "a" },
          "Fine.dc.html": { x: 0, y: 0, w: 10, h: 10, page: "b" },
        },
      }),
    );
    const { pages, stopped } = await convert(job({ group: undefined }), stage());
    expect(stopped).toEqual([{ page: "Main board", why: ['Main, Usual: a mail address in <p class="who">'] }]);
    expect(JSON.stringify(stopped)).not.toContain("initech");
    // The other page is not held up by it.
    expect(pages.map((page) => [page.group, page.title])).toEqual([["Second", "Fine board"]]);
  });

  it("looks at captions and styles too", async () => {
    const ticket = ["ABC", "42"].join("-");
    putBoard("Main", "<p>Hi</p>", { css: `.a::before{content:"${ticket}"}` });
    writeFileSync(
      path.join(folder, "canvas.json"),
      JSON.stringify({ boards: { "Main.dc.html": { x: 0, y: 0, w: 10, h: 10, title: `See ${ticket}` } } }),
    );
    const { stopped } = await convert(job(), stage());
    expect(stopped[0]!.why).toEqual([
      "its styles: a ticket key in its text",
      "Main, its title and caption: a ticket key in its text",
    ]);
    expect((await convert(job({ samples: ["ABC"] }), stage())).stopped).toEqual([]);
  });

  it("shows a board that only shows another one as a state of that one", async () => {
    putBoard("Main", "<p>{{show}}</p>", { switches: SHOW });
    putBoard("MainPast", '<dc-import name="Main" show="past"></dc-import>');
    const { pages } = await convert(job({ statesOf: { MainPast: "Main" }, becomes: { Main: "board/main" } }), stage());
    expect(pages.map((page) => page.frames.length)).toEqual([1]);
    expect(pages[0]!.frames[0]!.becomes).toBe("board/main");
    expect(pages[0]!.frames[0]!.states.map((state) => state.title)).toEqual(["Usual", "MainPast board", "Menu"]);
  });

  it("sends the page only the boards it needs", async () => {
    putBoard("Main", '<p><dc-import name="Map"></dc-import></p>');
    putBoard("Map", "<i></i>");
    putBoard("Else", "<i></i>");
    const { asked, ...drawing } = stage();
    await convert(job({ boards: ["Main", "Else"], outerClass: "dark" }), drawing);
    expect(asked.map(({ boards }) => Object.keys(boards).sort())).toContainEqual(["Main", "Map"]);
    expect(asked.map(({ boards }) => Object.keys(boards))).toContainEqual(["Else"]);
    expect(asked[0]!.outerClass).toBe("dark");
  });

  it("goes on after a board that fails, and says which", async () => {
    putBoard("Main", "<p>Hi</p>");
    putBoard("Broken", "<p>Hi</p>");
    const { pages, failed } = await convert(
      job(),
      stage(({ name }) => {
        if (name === "Broken") throw new Error("its logic fails");
        return {};
      }),
    );
    expect(failed).toEqual(["Broken, Usual: its logic fails"]);
    expect(pages.map((page) => page.id)).toEqual(["orders-main"]);
  });

  it("names boards that are not in the folder, before anything is drawn", async () => {
    putBoard("Main", "<p>Hi</p>");
    const drawing = stage();
    await expect(convert(job({ boards: ["Main", "Zoo", "Access"] }), drawing)).rejects.toThrow(/Access, Zoo$/);
    expect(drawing.asked).toEqual([]);
  });

  it("gives a board with more states than a frame takes a second frame, where its list goes on to another thing", async () => {
    const options = [
      "",
      ...["fol", "mod"].flatMap((area) => Array.from({ length: 15 }, (_, n) => `${area}:Item ${n}`)),
    ];
    putBoard("Main", "<p>{{show}}</p>", { switches: { show: { editor: "enum", options, default: "" } } });
    const parts = { Main: [{ from: "mod", title: "A module" }] };
    const { pages, notes } = await convert(job({ parts }), stage());
    expect(notes).toEqual([]);
    expect(pages[0]!.frames.map(({ id, title, states }) => [id, title, states.length])).toEqual([
      ["main", "Main board", 16],
      ["main-mod", "A module", 15],
    ]);
    const gone = convert(job({ parts: { Main: [{ from: "sol", title: "A solution" }] } }), stage());
    await expect(gone).rejects.toThrow("Main has no part “sol”");
  });

  it("says what it left out and what was missing", async () => {
    const options = ["x", ...Array.from({ length: 26 }, (_, index) => `o${index}`)];
    putBoard("Main", "<p>{{show}}</p>", { switches: { show: { options, default: "x" } } });
    const { notes } = await convert(
      job(),
      stage(() => ({ missing: ["2cd54f"], unresolved: ["Main: {{gone}}"] })),
    );
    expect(notes).toEqual([
      "Main: left out O23, O24, O25",
      "Main: a grey box for a picture that is not there: 2cd54f",
      "Main: nothing for Main: {{gone}}",
    ]);
  });

  it("gives a page another id when Built has its own of that name", async () => {
    putBoard("Main", "<p>Hi</p>");
    const { pages } = await convert(job(), stage(), { isTaken: (page) => page === "orders-main" });
    expect(pages[0]!.id).toBe("orders-main-2");
  });

  it("stops a page with a drawing the book would not show", async () => {
    putBoard("Main", "<p>Hi</p>");
    const { stopped } = await convert(
      job(),
      stage(() => ({ html: `<p>${"a ".repeat(300_000)}</p>` })),
    );
    expect(stopped[0]!.why).toEqual(["Main, Usual: its drawing is over 512 KB"]);
  });
});

it("puts a drawing's styles first inside its outer element", () => {
  expect(withStyle('<div title="a > b"><p></p></div>', ".a {}\n")).toBe(
    '<div title="a > b"><style>\n.a {}\n</style><p></p></div>',
  );
  expect(withStyle("<p></p>", "")).toBe("<p></p>");
});

describe("handing pages to the book", () => {
  it("writes every file it names", async () => {
    putBoard("Main", "<p>{{show}}</p>", { switches: SHOW, css: ".a{background:url(data:image/png;base64,AAEC)}" });
    const { pages } = await convert(
      job(),
      stage(({ state }) => (state.title === "Menu" ? { size: { width: 780, height: 900 } } : {})),
    );
    const drop = path.join(folder, "drop");
    writeDrop(drop, pages);
    const read = (file: string) => readFileSync(path.join(drop, file), "utf8");
    const said = JSON.parse(read("drop.json"));
    expect(said.full).toBe(false);
    expect(said.pages).toEqual([
      {
        id: "orders-main",
        title: "Main board",
        group: { id: "orders", title: "Orders" },
        ownStyles: true,
        rows: [],
        css: "orders-main/page.css",
      },
    ]);
    expect(said.frames[0].id).toBe("orders-main/main");
    expect(said.frames[0].states[1]).toEqual({
      id: "menu",
      title: "Menu",
      height: 900,
      file: "orders-main/main.menu.html",
    });
    expect(read(said.frames[0].states[1].file)).toBe("<p>menu</p>");
    expect(read(said.pages[0].css)).toContain(`url(book:pictures/${said.pictures[0].name})`);
    expect(read(said.pictures[0].file)).toBe("\u0000\u0001\u0002");
  });

  it("says a choice in the drop", async () => {
    putBoard("Main", "<p>map</p>");
    putBoard("MainIdea", "<p>lanes</p>");
    const { pages } = await convert(job({ choices: [CHOICE] }), stage());
    const drop = path.join(folder, "drop");
    writeDrop(drop, pages);
    const said = JSON.parse(readFileSync(path.join(drop, "drop.json"), "utf8"));
    expect(said.pages[0].choice.question).toBe("How is it shown?");
    expect(said.frames.map((frame: { id: string; option: string }) => [frame.id, frame.option])).toEqual([
      ["orders-main/main", "A"],
      ["orders-main/main-idea", "B"],
    ]);
  });

  it("knows a page nobody touched from one somebody changed", () => {
    const page = path.join(folder, ".openidea/design/next/the-board");
    const out = path.join(folder, "target");
    expect(new Written(folder, out).refusal("the-board")).toBeNull();
    mkdirSync(path.join(page, "comments"), { recursive: true });
    writeFileSync(path.join(page, "page.json"), "{}");
    expect(new Written(folder, out).refusal("the-board")).toMatch(/not converted here/);
    new Written(folder, out).note(["the-board"]);
    expect(new Written(folder, out).refusal("the-board")).toBeNull();
    writeFileSync(path.join(page, "comments/c-1.json"), "{}");
    expect(new Written(folder, out).refusal("the-board")).toMatch(/somebody changed it/);
  });

  it("notes the pages that went in when the book refuses one of three, and says why", () => {
    const out = path.join(folder, "target");
    const put = (page: string) => {
      const at = path.join(folder, ".openidea/design/next", page);
      mkdirSync(at, { recursive: true });
      writeFileSync(path.join(at, "page.json"), "{}");
    };
    const finding =
      "second/main.usual.html:3  a mail address that is not at example.com or another domain for examples";
    const text = `2 frames, 2 states: 2 new, 0 changed, 0 gone. 4 files written.\n  new first/main/usual\nNot taken: ${finding}\n`;
    const handed = takeDrop(folder, "drop", ["first", "second", "third"], new Written(folder, out), () => {
      put("first");
      put("third");
      return { text, good: false };
    });
    expect(handed.refused).toEqual([finding]);
    expect(handed.said).toHaveLength(2);
    // The next run may replace what went in. A page that comes to stand where the refused one was is somebody's own.
    put("second");
    const next = new Written(folder, out);
    expect(["first", "second", "third"].map((page) => next.refusal(page) === null)).toEqual([true, false, true]);
  });

  it("fails when the book took nothing and gives no reason", () => {
    const written = new Written(folder, path.join(folder, "target"));
    expect(() => takeDrop(folder, "drop", ["first"], written, () => ({ text: "", good: false }))).toThrow(
      "did not take",
    );
  });

  it("reads what the book says of itself", () => {
    expect(samplesOf(folder)).toEqual([]);
    mkdirSync(path.join(folder, ".openidea/design/built/board"), { recursive: true });
    writeFileSync(path.join(folder, ".openidea/design/book.json"), '{"format":2,"samples":["SHOP"]}');
    expect(samplesOf(folder)).toEqual(["SHOP"]);
    expect(isBuiltPage(folder, "board")).toBe(true);
    expect(isBuiltPage(folder, "other")).toBe(false);
  });
});
