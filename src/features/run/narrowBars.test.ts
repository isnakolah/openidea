/** What gives way when a bar gets narrow is decided by its styles alone. */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(`src/${path}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
/** The body of the block that starts with `head`. */
function block(css: string, head: string): string {
  const at = css.indexOf(head);
  expect(at, head).toBeGreaterThanOrEqual(0);
  let depth = 0;
  for (let i = css.indexOf("{", at); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(css.indexOf("{", at) + 1, i);
  }
  throw new Error(`${head} is not closed`);
}

it("keeps the Browser's address readable: the words of the buttons go first, then it gets its own row", () => {
  const css = read("features/factory/board/BrowserView.module.css");
  expect(Number(/min-width: (\d+)px/.exec(block(css, "\n.address {"))![1])).toBeGreaterThanOrEqual(150);
  const narrow = block(css, "@container (max-width: 800px)");
  expect(narrow).toMatch(/\.handText,\s*\.size,\s*\.driverText \{\s*position: absolute;/);
  expect(narrow).not.toContain(".address");
  expect(block(block(css, "@container (max-width: 480px)"), ".address")).toContain("flex: 1 0 100%");
});

it("turns the words of the Build window's header into icons before its title is cut", () => {
  const css = read("features/build/Build.module.css");
  expect(block(css, "\n.headerButton > svg")).toContain("display: none");
  const narrow = block(css, "@container toolwindow-header (max-width: 800px)");
  expect(block(narrow, ".headerButton > svg")).toContain("display: block");
  expect(narrow).toMatch(/\.words,\s*\.placeTitle \{/);
  expect(block(read("workbench/toolwindows/ToolWindows.module.css"), ".headerTabbed {")).toContain(
    "container: toolwindow-header / inline-size",
  );
});

it("gives who runs it a line of its own where one is too short", () => {
  const css = read("features/run/Run.module.css");
  expect(block(css, "\n.root {")).toContain("container: run-session / inline-size");
  const narrow = block(css, "@container run-session (max-width: 520px)");
  expect(block(narrow, ".owner {")).toContain("flex-wrap: wrap");
  expect(block(narrow, ".ownerSaid")).toContain("white-space: normal");
});

it("lets the files of a hand-over have half the height over the diff", () => {
  const css = read("features/factory/task/commit/sheet.module.css");
  expect(block(block(css, "@container sheet (max-width: 720px)"), ".list")).toContain("max-height: 50%");
});
