import { beforeAll, describe, expect, it } from "vitest";
import { loadMarkdown, markupToHtml } from "@/editor/lsp/markdown";
import { renderDoc, type DocStyle } from "./docRender";
import { addAlertIcons, docContent } from "./renderedDocContent";
import { renderXmlDoc } from "./xmlDocRender";

const markdown = (md: string) => markupToHtml({ kind: "markdown", value: md });
const C = ".cm-openidea-renderedDoc";

beforeAll(async () => void (await loadMarkdown()));

const block = (lines: string[], style: DocStyle = "block") =>
  docContent(renderDoc(`/**\n${lines.map((l) => ` * ${l}`).join("\n")}\n */`, style, markdown)!);

function xml(lines: string[]) {
  const doc = renderXmlDoc(lines.map((l) => `/// ${l}`).join("\n"), markdown);
  if (typeof doc === "string") throw new Error("not read as XML");
  return docContent(doc);
}

/** Each section as its cells: `label`, `name`, `value`. */
const grid = (root: HTMLElement) =>
  [...root.querySelectorAll(`${C}Facts`)].map((facts) => [...facts.children].map((c) => c.textContent!.trim()));

const kinds = (root: ParentNode) =>
  [...root.querySelectorAll("code")].map((c) => [c.textContent, c.className.replace("cm-openidea-renderedDoc-", "")]);

describe("the details", () => {
  const cells = [
    ["Params", "orderId", "The order.", "amount", "How much."],
    ["Returns", "The refund."],
    ["Throws", "NotPaidException", "Never paid."],
  ];

  it("puts block tags on the grid", () => {
    const root = block([
      "Refunds.",
      "@param orderId The order.",
      "@param amount How much.",
      "@return The refund.",
      "@throws NotPaidException Never paid.",
    ]);
    expect(grid(root)).toEqual(cells);
    expect(root.querySelectorAll(`${C}Wide`)).toHaveLength(1);
    expect(root.querySelector(`${C}Label${C}-good`)?.textContent).toBe("Returns");
    expect(root.querySelector(`${C}Label${C}-bad`)?.textContent).toBe("Throws");
  });

  it("puts XML sections on the same grid, exceptions still linked", () => {
    const root = xml([
      "<summary>Refunds.</summary>",
      '<param name="orderId">The order.</param>',
      '<param name="amount">How much.</param>',
      "<returns>The refund.</returns>",
      '<exception cref="NotPaidException">Never paid.</exception>',
    ]);
    expect(grid(root)).toEqual(cells);
    expect(root.querySelector(`${C}Name a[href^="#doc-ref:"] > code`)?.className).toContain("-number");
  });

  it("colours response codes, and shows an example as a block and references on one line", () => {
    const root = xml([
      "<summary>Adds an order.</summary>",
      "<example><code>Add(1);</code></example>",
      '<response code="201">Made.</response>',
      '<response code="404">No shop.</response>',
      '<seealso cref="Order"/>',
      '<seealso cref="Shop"/>',
    ]);
    expect(kinds(root).slice(0, 2)).toEqual([
      ["201", "good"],
      ["404", "warn"],
    ]);
    expect(root.querySelector(`${C}Facts pre`)?.textContent?.trim()).toBe("Add(1);");
    expect(grid(root).at(-1)).toEqual(["See also", "Order, Shop"]);
  });
});

describe("what the reader must know", () => {
  it("comes first, most of it plain after its first sentence", () => {
    const root = block(["Prints it.", "@beta", "@deprecated Use {@link Mail#send} instead. The post ends in March."]);
    const [old, beta] = root.querySelectorAll(`${C}Must`);
    expect(root.firstElementChild!.contains(old!)).toBe(true);
    expect(old!.querySelector(`${C}First`)?.textContent).toBe("Use Mail#send instead.");
    expect(old!.textContent!.replace(/\n/g, "")).toBe("DeprecatedUse Mail#send instead. The post ends in March.");
    expect(beta!.textContent).toBe("Experimental");
    expect(grid(root)).toEqual([]);
    addAlertIcons(root);
    expect(root.querySelectorAll(`${C}Must > svg`)).toHaveLength(2);
  });

  it("reads Markdown alerts, a note among the details", () => {
    const root = block([
      "Sends.",
      "",
      "> [!CAUTION]",
      "> Charges twice, e.g. on retry. Check.",
      "",
      "> [!NOTE]",
      "> Slow.",
    ]);
    expect(root.querySelector(`${C}Must-bad ${C}First`)?.textContent).toBe("Charges twice, e.g. on retry.");
    expect(grid(root)).toEqual([["Note", "Slow."]]);
    expect(root.textContent).not.toContain("[!");
  });

  it("reads XML notes", () => {
    const root = xml([
      "<summary>Sends.</summary>",
      '<remarks>By post.<note type="warning">Charges twice.</note><note>Slow.</note></remarks>',
    ]);
    expect(root.querySelector(`${C}Must-bad`)?.textContent?.replace(/\n/g, "")).toBe("WarningCharges twice.");
    expect(root.querySelector(`${C}Body`)?.textContent?.trim()).toBe("By post.");
    expect(grid(root)).toEqual([["Note", "Slow."]]);
  });
});

it("colours inline code by what it is", () => {
  const root = block(['`42` `null` `"eur"` `amount` `Location`', "@param amount How much."]);
  expect(kinds(root.querySelector(`${C}Body`)!)).toEqual([
    ["42", "number"],
    ["null", "keyword"],
    ['"eur"', "string"],
    ["amount", "name"],
    ["Location", ""],
  ]);
});

it("heads remarks that follow more than a title, and frames a table", () => {
  const root = xml([
    "<summary><para>The life of an order</para><para>It moves one way.</para></summary>",
    '<remarks>Before it is sent.<list type="table"><item><term>Draft</term><description>Open</description></item></list></remarks>',
  ]);
  expect(root.querySelector(`${C}Summary`)?.textContent?.trim()).toBe("The life of an order");
  expect(root.querySelector(`${C}Heading`)?.textContent).toBe("Remarks");
  expect(root.querySelector(`${C}Sheet table`)?.textContent?.replace(/\s+/g, " ").trim()).toContain("Draft");
  expect(root.querySelector("thead")).toBeNull();
});
