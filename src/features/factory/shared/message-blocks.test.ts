import { afterEach, describe, expect, it } from "vitest";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import {
  blocksOf,
  firstWords,
  folded,
  holdsOf,
  oneLine,
  opening,
  plainOf,
  refsOf,
  sentencesOf,
  shaped,
  spansOf,
  statusIn,
  writtenBlocksOf,
  writtenSpansOf,
  type Block,
  type Span,
} from "./message-blocks";

const spans = (text: string) =>
  spansOf(text).map((s: Span) => ("spans" in s ? [s.type, oneLine(text)] : [s.type, s.text]));
/** Lines as "label|text", lists as arrays of them. */
const outline = (blocks: readonly Block[]): unknown[] =>
  blocks.map((b) =>
    b.type === "line"
      ? b.label
        ? `${b.label}|${b.text}`
        : b.text
      : b.type === "list"
        ? { [b.ordered ? `from ${b.start}` : "dots"]: b.items.map((i) => outline(i.blocks)) }
        : b.type === "quote"
          ? { quote: outline(b.blocks) }
          : b.type,
  );

const LEAD = `Two of three tasks are on main; the last is tested but not landed.
- #1 jar, fireflies, score and glow: landed (7aafd0e).
- #3 Game Over: candidate da25a42 passed all 8 checks with Tester-1, and am having that confirmed now.
Worth knowing: the IDE's game_test/game_run refuse factory worktrees.
No questions are waiting for you.`;

describe("the parts of a message", () => {
  it("ends a list where the next thought begins, without a blank line", () => {
    expect(outline(blocksOf(LEAD))).toEqual([
      "Two of three tasks are on main; the last is tested but not landed.",
      {
        dots: [
          ["#1 jar, fireflies, score and glow: landed (7aafd0e)."],
          [expect.stringMatching(/^#3 Game Over: .* confirmed now\.$/)],
        ],
      },
      "Worth knowing:|the IDE's game_test/game_run refuse factory worktrees.",
      "No questions are waiting for you.",
    ]);
  });

  it("nests lists and keeps where a numbered one starts", () => {
    expect(outline(blocksOf("Steps:\n3. Import\n4. Run\n   - catch\n   - restart\n5. Compare"))).toEqual([
      "Steps:|",
      { "from 3": [["Import"], ["Run", { dots: [["catch"], ["restart"]] }], ["Compare"]] },
    ]);
  });

  it("reads bullets that are not Markdown's, and ticks", () => {
    expect(outline(blocksOf("• one\n• two"))).toEqual([{ dots: [["one"], ["two"]] }]);
    const [list] = blocksOf("- [x] done\n- [ ] open\n- plain");
    expect(list?.type === "list" && list.items.map((i) => i.checked)).toEqual([true, false, undefined]);
  });

  it("joins an item its writer wrapped", () => {
    const long = "- this item is long enough that the writer wrapped it at seventy-two";
    expect(outline(blocksOf(`${long}\ncolumns by hand`))).toEqual([{ dots: [[`${long.slice(2)} columns by hand`]] }]);
  });

  it("keeps the lines a person typed", () => {
    expect(outline(blocksOf("try this\nor that"))).toEqual(["try this\nor that"]);
  });

  it("does not take text for Markdown", () => {
    for (const text of ["a - b", "2 * 3 * 4", "#3 is next", "1.5 s", "-5 degrees", "**open", "`open", "a_b_c and _x"])
      expect(outline(blocksOf(text))).toEqual([text]);
    expect(outline(blocksOf("Passed\n---\nNext"))).toEqual(["Passed", "rule", "Next"]);
  });

  it("reads headings, quotes, tables and code, open fences too", () => {
    const table = "| Test | Result |\n| --- | ---: |\n| catch | passed |";
    expect(outline(blocksOf(`## Result\n${table}\n\n> said\n\n\`\`\`sh\n- not a list`))).toEqual([
      "heading",
      "table",
      { quote: ["said"] },
      "code",
    ]);
  });

  it("shows HTML as written", () => {
    expect(outline(blocksOf("<img src=x onerror=alert(1)>"))).toEqual(["<img src=x onerror=alert(1)>"]);
  });

  it("knows the one task an item is about", () => {
    const items = [
      "#1 jar",
      "#2 moths: landed (af6c058).",
      "see #2",
      "#3/message-a1 said",
      "#3's check was not run",
      "#1 jar; #2 moths",
    ];
    const [list] = blocksOf(items.map((i) => `- ${i}`).join("\n"));
    expect(list?.type === "list" && list.items.map((i) => i.task)).toEqual([1, 2, ...Array(4).fill(undefined)]);
  });
});

describe("a line", () => {
  it("finds commits, files and tools written without marks", () => {
    expect(spans("da25a42 in playtests/catch.play.json with game_test/game_run.")).toEqual([
      ["name", "da25a42"],
      ["text", " in "],
      ["name", "playtests/catch.play.json"],
      ["text", " with "],
      ["name", "game_test"],
      ["text", "/"],
      ["name", "game_run"],
      ["text", "."],
    ]);
    expect(spans("更改了 src/a.ts、src/b.ts。").filter(([type]) => type === "name")).toEqual([
      ["name", "src/a.ts"],
      ["name", "src/b.ts"],
    ]);
    expect(spans("README.md. .godot/ --fixed-fps snake_case_name").filter(([type]) => type === "name")).toEqual([
      ["name", "README.md"],
      ["name", ".godot/"],
      ["name", "--fixed-fps"],
      ["name", "snake_case_name"],
    ]);
  });

  it("shortens what is only an address", () => {
    const digest = "774633f226cfc975603865c103b278ae1773c851df0e581c8780b425f045810f";
    expect(spansOf(digest)).toEqual([{ type: "name", text: "774633f", full: digest }]);
    expect(spansOf("mcp__OpenIDEA__game_test")[0]).toMatchObject({ text: "game_test" });
    expect(spansOf("/Users/me/dev/firefly-jar.worktrees/check-1-A")[0]).toMatchObject({
      text: "…/firefly-jar.worktrees/check-1-A",
    });
  });

  it("leaves ordinary words alone", () => {
    for (const text of [
      "c4/c5 and pass/fail",
      "defaced 1234567",
      "Godot 4.7.1, e.g. here",
      "Node.js",
      "2 * 3",
      "UTF-8",
    ])
      expect(spans(text)).toEqual([["text", text]]);
  });

  it("reads marks only where they are closed around a word", () => {
    expect(spansOf("**a `b`** *c* _d_ ~~e~~").map((s) => s.type)).toEqual([
      "bold",
      "text",
      "em",
      "text",
      "em",
      "text",
      "strike",
    ]);
    for (const text of ["**a", "`a", "2 *3", "_a", "* a *"]) expect(spans(text)).toEqual([["text", text]]);
  });

  it("links to the web and nowhere else", () => {
    expect(spansOf("[docs](https://a.b/c) (https://d.e/f).").filter((s) => s.type === "link")).toEqual([
      { type: "link", href: "https://a.b/c", text: "docs" },
      { type: "link", href: "https://d.e/f", text: "d.e/f" },
    ]);
    expect(spansOf("[x](javascript:alert(1)) [y](file:///etc)").some((s) => s.type === "link")).toBe(false);
  });

  it("tells members from mentions", () => {
    expect(spans("@Lead asked Tester-1")).toEqual([
      ["mention", "Lead"],
      ["text", " asked "],
      ["person", "Tester-1"],
    ]);
  });

  it("is sure of a status only right after what it is about", () => {
    expect(statusIn("#1 jar and glow: landed (7aafd0e).")).toMatchObject({ word: "landed", outcome: "good" });
    expect(statusIn("c4: failed, no runner")).toMatchObject({ word: "failed", outcome: "bad" });
    expect(statusIn("passed", true)).toMatchObject({ outcome: "good" });
    for (const text of ["it has not landed", "#2: passed on to Lead", "#2: not landed", "failed"])
      expect(statusIn(text)).toBeNull();
  });
});

describe("the shape of a message", () => {
  const shape = (text: string) => shaped(blocksOf(text), text.length);

  it("opens with what it is about", () => {
    expect(shape(LEAD)[0]).toMatchObject({ opener: true, text: expect.stringMatching(/^Two of three/) });
    expect(shape("On it.")).toEqual([{ type: "line", label: "", text: "On it." }]);
  });

  const filler = "The runner printed every expected value and ended with exit code 0 in each of the runs. ".repeat(4);

  it("gives a label inside a long line its own paragraph and changes no word", () => {
    const text = `@Lead Candidate A passes all checks. ${filler}Next: hand it over. @Tester-1 please check again.`;
    const lines = shape(text).map((b) => (b.type === "line" ? `${b.label} ${b.text}`.trim() : ""));
    expect(lines[0]).toBe("@Lead Candidate A passes all checks.");
    expect(lines.slice(-2)).toEqual(["Next: hand it over.", "@Tester-1 please check again."]);
    expect(lines.join(" ")).toBe(text);
  });

  it("stresses the first clause of a sentence too long to stand out", () => {
    const text = `@Lead I am stuck: the candidate came back, but ${"the fault is in the runner and ".repeat(9)}so on.`;
    expect(shape(text)[0]).toMatchObject({ label: "@Lead I am stuck:" });
  });

  it("does not end a sentence at a short form or inside code", () => {
    expect(sentencesOf("Use e.g. one pass. Then `a. b` runs. Done")).toEqual([
      "Use e.g. one pass. ",
      "Then `a. b` runs. ",
      "Done",
    ]);
  });

  it("folds only what is very long", () => {
    expect(folded(shape(LEAD))).toBeNull();
    const items = Array.from({ length: 60 }, (_, i) => `- item ${i}`).join("\n");
    const [first, list, ...more] = folded(shape(`All of them:\n${items}`))!;
    expect(first).toMatchObject({ label: "All of them:" });
    expect(list?.type === "list" && list.items.length).toBeLessThan(20);
    expect(more).toEqual([]);
  });
});

it("says a message in one line without its marks", () => {
  expect(oneLine("## Done\n- **#1** `a.ts` by @Lead\n```sh\n")).toBe("Done #1 a.ts by @Lead");
});

describe("a comment from outside", () => {
  it("has its attachments as files", () => {
    const files = spansOf("See [^receipt.pdf], ![the order](https://x.test/a/order.png) and ![](shots/late.png)");
    expect(files.filter((s) => s.type === "file")).toEqual([
      { type: "file", text: "receipt.pdf" },
      { type: "file", text: "the order", href: "https://x.test/a/order.png" },
      { type: "file", text: "late.png" },
    ]);
  });

  it("stands whole while it is short, and opens with its first words when it is long", () => {
    expect(opening(blocksOf("Please add a case.\n\n- one\n- two"))).toBeNull();
    const steps = Array.from({ length: 12 }, (_, i) => `${i + 1}. Step`).join("\n");
    const { start, rest } = opening(blocksOf(`## Refunds\n\nThis is what we agreed.\n\n${steps}\n\n> Ask first`))!;
    expect(start.map((b) => b.type)).toEqual(["heading", "line"]);
    expect(holdsOf(rest)).toEqual({ tables: 0, steps: 12, points: 0, quotes: 1, code: 0, files: 0 });
    // Files count where they are attached, also in a step.
    const pictures = blocksOf("Look:\n\n1. ![before.png](https://jira.example.com/1)\n2. Then **[^after.png]**");
    expect(holdsOf(pictures)).toMatchObject({ steps: 2, files: 2 });
  });
});

describe("what a text says about its parts", () => {
  it("keeps the level of a heading and the language of code", () => {
    const text = "# One\n\n### Three\n\n```json {1}\n{}\n```\n\n```\nplain\n```";
    for (const read of [blocksOf, writtenBlocksOf])
      expect(read(text)).toEqual([
        { type: "heading", text: "One", level: 1 },
        { type: "heading", text: "Three", level: 3 },
        { type: "code", text: "{}", lang: "json" },
        { type: "code", text: "plain" },
      ]);
  });

  it("has no head for a table that was written without one", () => {
    const [table] = writtenBlocksOf("|  |  |\n| --- | --: |\n| Bar Lumen | 5 |");
    expect(table).toMatchObject({ type: "table", header: null, rows: [["Bar Lumen", "5"]], align: [null, "right"] });
  });

  it("knows who is quoted, after a dash or on a last line of their own", () => {
    const said = { type: "line", label: "", text: "Nobody should have to call." };
    expect(writtenBlocksOf("> Nobody should have to call.\n>\n> Support review, March")).toEqual([
      { type: "quote", blocks: [said], by: "Support review, March" },
    ]);
    expect(blocksOf("> Nobody should have to call.\n> — Ida Holm")).toEqual([
      { type: "quote", blocks: [said], by: "Ida Holm" },
    ]);
    expect(blocksOf("> Nobody should have to call.")).toEqual([{ type: "quote", blocks: [said] }]);
  });
});

describe("what a person wrote in Jira or on a pull request", () => {
  it("keeps a paragraph whole, with its line breaks and without labels", () => {
    const text = "Worth knowing: it is late.\nNext:\nask @noor.bakr.";
    expect(writtenBlocksOf(text)).toEqual([{ type: "line", label: "", text }]);
  });

  it("names a table by the short line right above it, not by a sentence", () => {
    const table = "| Shop | Late |\n| --- | --- |\n| Bar Lumen | 5 |";
    expect(writtenBlocksOf(`Orders after closing\n\n${table}`)).toMatchObject([
      { type: "table", caption: "Orders after closing" },
    ]);
    expect(writtenBlocksOf(`This is what we saw.\n\n${table}`).map((b) => b.type)).toEqual(["line", "table"]);
    expect(blocksOf(`Orders after closing\n\n${table}`).map((b) => b.type)).toEqual(["line", "table"]);
  });

  it("finds only what a sentence refers to", () => {
    const found = (text: string) =>
      refsOf(text).flatMap((s) => (s.type !== "text" && "text" in s ? [[s.type, s.text]] : []));
    expect(found("@noor.bakr: CRT-733 blocks #44, see #42/message-a1.")).toEqual([
      ["mention", "noor.bakr"],
      ["ticket", "CRT-733"],
      ["task", "44"],
      ["message", "#42/message-a1"],
    ]);
    expect(found("noor@example.org, UTF-8, fix/CRT-733-refuse, PR #1044, src/a.ts, Tester-1")).toEqual([]);
  });

  it("begins with its first paragraph, else with the first words there are", () => {
    expect(firstWords(writtenBlocksOf("## Why\n\n- one\n\nIt is late."))).toBe("It is late.");
    expect(firstWords(writtenBlocksOf("## Why\n\n- one\n- two"))).toBe("one");
    expect(firstWords(writtenBlocksOf("## Why"))).toBe("Why");
    expect(firstWords([])).toBe("");
  });
});

describe("words without marks", () => {
  const fresh = useFactory.getInitialState();
  afterEach(() => useFactory.setState(fresh, true));

  it("say a task by its ticket and a person by their name", () => {
    const factory = tableForTwo();
    const [card, ...cards] = factory.cards;
    useFactory.setState({ factory: { ...factory, cards: [{ ...card!, ticket: "CRT-733" }, ...cards] } });
    const text = `**#${card!.id}** and #99999, says @noor.bakr`;
    expect(plainOf(writtenSpansOf(text), new Map([["noor.bakr", "Noor Bakr"]]))).toBe(
      "CRT-733 and #99999, says @Noor Bakr",
    );
    expect(oneLine(`- #${card!.id} landed`)).toBe("CRT-733 landed");
  });
});
