import { afterEach, describe, expect, it } from "vitest";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import {
  blocksOf,
  firstWords,
  folded,
  oneLine,
  plainOf,
  sentencesOf,
  shaped,
  spansOf,
  statusIn,
  writtenBlocksOf,
  writtenLine,
  writtenSpansOf,
  type Block,
} from "./message-blocks";
import { refsOf, type Span } from "./refs";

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
    expect(found("@jdoe@example.org, (@ida+x@mail.example.org).")).toEqual([
      ["mention", "jdoe@example.org"],
      ["mention", "ida+x@mail.example.org"],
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

describe("a comment in Markdown", () => {
  /** Spans in short: a text as it is, anything else with its kind. */
  const short = (spans: readonly Span[]): unknown[] =>
    spans.map((s) =>
      "spans" in s
        ? { [s.type]: short(s.spans) }
        : s.type === "text"
          ? s.text
          : s.type === "link" || (s.type === "file" && s.href)
            ? [s.type, s.text, s.href]
            : [s.type, s.text],
    );
  const line = (text: string) => short(writtenSpansOf(text));

  it("takes the backslash of an escaped sign away", () => {
    expect(line(String.raw`Use \<details\>, \<fieldset\> or \<address\> here.`)).toEqual([
      "Use <details>, <fieldset> or <address> here.",
    ]);
    expect(line(String.raw`order\_id is 2 \* 3, \[not a link\](x), \#52 and \@noor.bakr`)).toEqual([
      "order_id is 2 * 3, [not a link](x), ",
      "#",
      "52 and ",
      "@",
      "noor.bakr",
    ]);
    expect(line(String.raw`Ask @noor\_bakr`)).toEqual(["Ask ", ["mention", "noor_bakr"]]);
  });

  it("keeps a backslash in code and before a letter", () => {
    expect(line("Run `C:\\orders\\_old \\<b\\>` in C:\\orders\\new.")).toEqual([
      "Run ",
      ["code", String.raw`C:\orders\_old \<b\>`],
      String.raw` in C:\orders\new.`,
    ]);
    expect(writtenBlocksOf("```\na\\_b <br> &lt;\n```")).toEqual([{ type: "code", text: "a\\_b <br> &lt;" }]);
    expect(line("``a`b``")).toEqual([["code", "a`b"]]);
  });

  it("shows a tag as text and a sign by its name as the sign", () => {
    expect(line("<b>Late</b> &lt;details&gt; &amp; &#39;x&#39; R&D &unknown;")).toEqual([
      "<b>Late</b> <details> & 'x' R&D &unknown;",
    ]);
    expect(writtenBlocksOf("<details>\n<summary>Why</summary>\n</details>")).toEqual([
      { type: "line", label: "", text: "<details>\n<summary>Why</summary>\n</details>" },
    ]);
    expect(writtenBlocksOf("<!-- made by a tool -->\n\nSeen.")).toEqual([{ type: "line", label: "", text: "Seen." }]);
  });

  it("reads links by their words, their address and from somewhere else in the text", () => {
    expect(line("([orders:S12](https://example.test/r?id=1&amp;x=2))")).toEqual([
      "(",
      ["link", "orders:S12", "https://example.test/r?id=1&x=2"],
      ")",
    ]);
    expect(line("[the [late] order](https://example.test/a_(b))")).toEqual([
      ["link", "the [late] order", "https://example.test/a_(b)"],
    ]);
    expect(line("See https://example.test/a_b_c. Or <https://example.test/d>.")).toEqual([
      "See ",
      ["link", "example.test/a_b_c", "https://example.test/a_b_c"],
      ". Or ",
      ["link", "example.test/d", "https://example.test/d"],
      ".",
    ]);
    const [first, ...more] = writtenBlocksOf("See [the rule][r1] and [r1].\n\n[r1]: https://example.test/rule");
    expect(more).toEqual([]);
    expect(first?.type === "line" && line(first.text)).toEqual([
      "See ",
      ["link", "the rule", "https://example.test/rule"],
      " and ",
      ["link", "r1", "https://example.test/rule"],
      ".",
    ]);
  });

  it("opens nothing but the web, and keeps the words", () => {
    expect(writtenSpansOf("[x](javascript:alert) and [y](src/a.ts)")).toEqual([
      { type: "name", text: "x", full: "javascript:alert" },
      { type: "text", text: " and " },
      { type: "name", text: "y", full: "src/a.ts" },
    ]);
  });

  it("has pictures and attachments as files, and no footnote", () => {
    expect(line("![late order](https://example.test/late.png) ![](shots/a.png) [^receipt.pdf] [^1]")).toEqual([
      ["file", "late order", "https://example.test/late.png"],
      " ",
      ["file", "a.png"],
      " ",
      ["file", "receipt.pdf"],
      " [^1]",
    ]);
  });

  it("stresses what is marked, also around a reference", () => {
    expect(line("**Not *yet*:** ~~CRT-733~~ is ~5 of ~10")).toEqual([
      { bold: ["Not ", { em: ["yet"] }, ":"] },
      " ",
      { strike: [["ticket", "CRT-733"]] },
      " is ~5 of ~10",
    ]);
  });

  it("knows whom Azure DevOps means by an id", () => {
    const id = "6a5f1c2e-0b1d-4c3a-9e8f-001122334455";
    for (const one of [id, `f${id.slice(1)}`, id.toUpperCase()])
      expect(line(`@<${one}>, please look.`)).toEqual([["mention", one], ", please look."]);
  });

  it("nests lists, reads a table and does not care how lines end", () => {
    const text =
      "Two things:\r\n\r\n- one\r\n  - deeper\r\n    1. deepest\r\n- two\r\n\r\n| A | B |\r\n| --- | --- |\r\n| x \\| y | `z` |";
    expect(outline(writtenBlocksOf(text))).toEqual([
      "Two things:",
      { dots: [["one", { dots: [["deeper", { "from 1": [["deepest"]] }]] }], ["two"]] },
      "table",
    ]);
    expect(writtenBlocksOf(text).at(-1)).toMatchObject({ header: ["A", "B"], rows: [["x | y", "`z`"]] });
    expect(writtenBlocksOf("one\r\ntwo<br>three\\\r\nfour")).toEqual([
      { type: "line", label: "", text: "one\ntwo\nthree\\\nfour" },
    ]);
    expect(line("one\ntwo\nthree\\\nfour  \nfive")).toEqual(["one\ntwo\nthree\nfour\nfive"]);
  });

  it("is said on one line without its marks", () => {
    expect(writtenLine("## Why\n\n- Use \\<details\\>\n- **now**, see [it](https://example.test)\n\n> `a`")).toBe(
      "Why Use <details> now, see it a",
    );
  });
});

describe("a text from Jira", () => {
  const plain = (text: string) =>
    writtenBlocksOf(text, "jira").map((b) => (b.type === "line" ? plainOf(writtenSpansOf(b.text)) : b.type));

  it("breaks a line at two backslashes and keeps the path of a shared folder", () => {
    expect(plain(String.raw`Closed.\\ Open \\server\orders and ${"`a\\\\b`"}.`)).toEqual([
      String.raw`Closed.` + "\n" + String.raw`Open \\server\orders and a\\b.`,
    ]);
    expect(plain(String.raw`\*not bold\* and \[CRT-1\]`)).toEqual(["*not bold* and [CRT-1]"]);
  });

  it("takes a line of signs for a rule, never for a heading", () => {
    expect(plain("Closed\n---\nOpen")).toEqual(["Closed", "rule", "Open"]);
    expect(writtenBlocksOf("Closed\n---\nOpen").map((b) => b.type)).toEqual(["heading", "line"]);
  });

  it("reads files and people whose links have words", () => {
    expect(writtenBlocksOf("[the receipt](^late order.pdf) from [Noor](~noor.bakr)", "jira")).toEqual([
      { type: "line", label: "", text: "[^late order.pdf] from @noor.bakr" },
    ]);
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
