import { describe, expect, it } from "vitest";
import {
  answersOf,
  cutRules,
  elementOf,
  fontsInMarkup,
  fontsOf,
  parseCss,
  questionsOf,
  shareStyles,
  writeRules,
  type Used,
} from "./styles.ts";

const used = (selectors: string[], media: string[] = []): Used => ({
  selectors: new Set(selectors),
  media: new Set(media),
});
const page = (html: string) => new DOMParser().parseFromString(html, "text/html");
/** What a drawing keeps of a style sheet. */
function kept(css: string, html: string, holds: string[] = []): string {
  const rules = parseCss(css);
  const answers = answersOf(questionsOf(rules), page(html), (condition) => holds.includes(condition));
  return writeRules(cutRules(rules, used(answers.selectors, answers.media)));
}

describe("reading a style sheet", () => {
  it("writes one declaration per line and leaves out remarks, motion, fonts and imports", () => {
    const css = `@import url("x.css"); /* } */
      .a , .b{color:red;background:url("data:image/svg+xml,a;b}c") no-repeat}
      @keyframes spin{to{rotate:1turn}} @font-face{font-family:X;src:url(x)}
      .c{--x:;content:"}"}`;
    expect(writeRules(parseCss(css))).toBe(
      '.a,\n.b {\n  color: red;\n  background: url("data:image/svg+xml,a;b}c") no-repeat;\n}\n.c {\n  --x: ;\n  content: "}";\n}\n',
    );
  });

  it("keeps a short form and the part that follows it, with a variable in the first", () => {
    expect(writeRules(parseCss(".a{border:1px solid var(--bd);border-left:0}"))).toBe(
      ".a {\n  border: 1px solid var(--bd);\n  border-left: 0;\n}\n",
    );
  });

  it("does not stop at a sheet that breaks off", () => {
    expect(writeRules(parseCss(".a{color:red} } .b{color:blue"))).toBe(
      ".a {\n  color: red;\n}\n.b {\n  color: blue;\n}\n",
    );
  });
});

describe("cutting to what is used", () => {
  it("keeps only selectors that find something", () => {
    expect(kept(".a,.b{color:red}.c .a{color:blue}.a:is(.b,.x){top:0}", '<p class="a">A</p>')).toBe(
      ".a {\n  color: red;\n}\n",
    );
  });

  it("keeps rules of the page itself and of parts that are no elements", () => {
    const css = "body{margin:0}:where(.a)>::before{content:'x'}::placeholder{color:red}.b::after{content:''}";
    expect(kept(css, '<p class="a"><i></i></p>')).toBe(
      "body {\n  margin: 0;\n}\n:where(.a)>::before {\n  content: 'x';\n}\n::placeholder {\n  color: red;\n}\n",
    );
  });

  it("drops what needs a pointer, and shows the focus the drawing has", () => {
    const css = ".a:hover{color:red}.a:focus-visible{outline:2px solid}.b:focus{outline:none}";
    expect(kept(css, '<p class="a" data-shown="focus focus-visible"></p><p class="b"></p>')).toBe(
      '.a[data-shown~="focus-visible"] {\n  outline: 2px solid;\n}\n',
    );
  });

  it("keeps conditions that hold, and is still for everybody", () => {
    const css = `@media (max-width:1240px){.a{color:red}} @media (max-width:300px){.a{color:blue}}
      @media (prefers-reduced-motion:reduce){.a{opacity:1}} @media (prefers-reduced-motion:no-preference){.a{opacity:0}}
      @container page (max-width:880px){.a{top:0}.z{top:1px}}`;
    expect(kept(css, '<p class="a"></p>', ["(max-width:1240px)"])).toBe(
      "@media (max-width:1240px) {\n  .a {\n    color: red;\n  }\n}\n.a {\n  opacity: 1;\n}\n" +
        "@container page (max-width:880px) {\n  .a {\n    top: 0;\n  }\n}\n",
    );
  });

  it("does not fall over a selector this browser does not know", () => {
    expect(kept(".a:-moz-ui-invalid{color:red}.a{color:blue}", '<p class="a"></p>')).toBe(".a {\n  color: blue;\n}\n");
  });

  it.each([
    [".a::before", ".a"],
    [".a > ::after", ".a > *"],
    ["::selection", "*"],
    [".a:before", ".a"],
    [".a:first-child", ".a:first-child"],
  ])("asks for the element of %s", (selector, element) => {
    expect(elementOf(selector)).toBe(element);
  });
});

describe("sharing styles between the drawings of a page", () => {
  const drawing = (css: string, selectors: string[]) => ({ rules: parseCss(css), used: used(selectors) });

  it("gives the page what all start with, and each drawing the rest it uses", () => {
    const start = ".t{--a:1}.a{top:0}";
    const { page: shared, own } = shareStyles([
      drawing(`${start}.b{top:1px}.same{top:2px}`, [".t", ".b", ".same"]),
      drawing(`${start}.c{top:3px}.same{top:2px}`, [".t", ".a", ".same"]),
    ]);
    expect(shared).toBe(".t {\n  --a: 1;\n}\n.a {\n  top: 0;\n}\n");
    // `.same` is in both, yet after rules that are not: moved to the page it could lose against them.
    expect(own).toEqual([".b {\n  top: 1px;\n}\n.same {\n  top: 2px;\n}\n", ".same {\n  top: 2px;\n}\n"]);
  });

  it("does not let rules nobody uses end the common start", () => {
    const { page: shared, own } = shareStyles([
      drawing(".light{top:0}.a{top:1px}", [".a"]),
      drawing(".light{top:9px}.a{top:1px}", [".a"]),
    ]);
    expect(shared).toBe(".a {\n  top: 1px;\n}\n");
    expect(own).toEqual(["", ""]);
  });

  it("keeps the later of two equal rules", () => {
    const { page: shared } = shareStyles([drawing(".a{top:0}.b{top:1px}.a{top:0}", [".a", ".b"])]);
    expect(shared).toBe(".b {\n  top: 1px;\n}\n.a {\n  top: 0;\n}\n");
  });
});

describe("fonts", () => {
  it.each([
    ["Inter,system-ui,sans-serif", "Inter Variable,system-ui,sans-serif"],
    ["400 13px/1.4 'Inter', sans-serif", "400 13px/1.4 Inter Variable, sans-serif"],
    ['"JetBrains Mono",ui-monospace', "JetBrains Mono Variable,ui-monospace"],
    ["'Source Serif 4',Georgia,serif", "Georgia,Georgia,serif"],
    ["Inter Variable, Interstate", "Inter Variable, Interstate"],
  ])("writes %s as the book names it", (value, wanted) => {
    expect(fontsOf(value)).toBe(wanted);
  });

  it("changes styles that name fonts and nothing else", () => {
    expect(writeRules(parseCss('.a{font-family:Inter;--mono:"JetBrains Mono",x}.b::before{content:"Inter"}'))).toBe(
      '.a {\n  font-family: Inter Variable;\n  --mono: JetBrains Mono Variable,x;\n}\n.b::before {\n  content: "Inter";\n}\n',
    );
    expect(
      fontsInMarkup(
        '<p style="color:red;font-family:&quot;Inter&quot;, x;top:0" title="Inter">Inter <text font-family="Inter"></text></p>',
      ),
    ).toBe(
      '<p style="color:red;font-family:Inter Variable, x;top:0" title="Inter">Inter <text font-family="Inter Variable"></text></p>',
    );
  });
});
