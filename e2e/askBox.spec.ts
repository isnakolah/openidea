import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const source =
  "export function summarizeOrders(items: number[]): number {\n  const sharedToken = items.reduce((sum, value) => sum + value, 0);\n  return sharedToken;\n}\n";
const file = "/dev/acme-api/summary.ts";

/** The menu's rows by separator group, as `editorContextMenuLayout.spec.ts` reads them. */
function menuGroups(menu: Locator): Promise<string[][]> {
  return menu.locator('[role="separator"], [role="menuitem"], [role="menuitemcheckbox"]').evaluateAll((elements) => {
    const groups: string[][] = [[]];
    for (const element of elements) {
      if (element.getAttribute("role") === "separator") groups.push([]);
      else groups.at(-1)!.push(element.querySelector('[class*="_label_"]')!.textContent!);
    }
    return groups;
  });
}

/** Sets the editor's selection (`anchor`..`head`, offsets in `source`) and returns a point on `at`. */
async function select(page: Page, anchor: number, head: number, at: number) {
  return page.evaluate(
    async ({ anchor, head, at }) => {
      const editorApi = "/src/editor/api.ts";
      const { activeEditor } = await import(/* @vite-ignore */ editorApi);
      const { view } = activeEditor();
      view.dispatch({ selection: { anchor, head } });
      view.focus();
      const rect = view.coordsAtPos(at)!;
      return { x: rect.left + 1, y: (rect.top + rect.bottom) / 2 };
    },
    { anchor, head, at },
  );
}

test("the editor context menu starts with an ask box about the selected lines", async ({ workbench: page }) => {
  await page.evaluate(
    async ({ file, source }) => {
      const backend = "/src/editor/core/backend.ts";
      const contributions = "/src/workbench/contributions.ts";
      const { docBackend } = await import(/* @vite-ignore */ backend);
      const { editorService } = await import(/* @vite-ignore */ contributions);
      docBackend().files.set(file, source);
      await editorService().openFile(file);
    },
    { file, source },
  );
  await expect(page.locator(".cm-content")).toContainText("sharedToken");

  const menu = page.getByRole("menu", { name: "Context menu" });
  const popup = menu.locator("xpath=ancestor::*[@data-popup][1]");

  // Lines 1–3 selected; the right click lands inside the selection, on line 2.
  const inside = await select(page, 0, source.indexOf("return sharedToken;") + 6, source.indexOf("sharedToken") + 2);
  await page.mouse.click(inside.x, inside.y, { button: "right" });
  await expect(menu).toBeVisible();

  const ask = popup.getByRole("textbox", { name: "Ask Claude about these 3 lines…", exact: true });
  await expect(ask).toBeVisible();
  await expect(ask).toHaveAttribute("placeholder", "Ask Claude about these 3 lines…");
  await expect(ask).toBeFocused();
  // The field heads the menu: it comes before every row.
  expect(
    await popup.evaluate((el) => {
      const field = el.querySelector("[data-menu-header] input");
      const rows = el.querySelector('[role="menu"]');
      const first = el.querySelector<HTMLElement>("input, button, [role^='menuitem']");
      return (
        !!field &&
        !!rows &&
        first === field &&
        (field.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      );
    }),
  ).toBe(true);
  await expect(menu.getByRole("textbox")).toHaveCount(0);

  // The rows below are the menu's usual ones.
  const groups = await menuGroups(menu);
  expect(groups).toContainEqual(["Cut", "Copy", "Paste", "Copy / Paste Special", "Column Selection Mode"]);
  expect(groups).toContainEqual(["Find in Files…", "Find Usages", "Go To"]);
  expect(groups).toContainEqual(["Run 'summary.ts'", "Debug 'summary.ts'", "More Run/Debug"]);
  expect(groups).toContainEqual(["Split Right", "Open In"]);
  expect(groups).toContainEqual(["Local History", "Git"]);

  // Down Arrow moves from the field into the rows.
  await page.keyboard.press("ArrowDown");
  await expect(ask).not.toBeFocused();
  expect(
    await page.evaluate(() => {
      const focused = document.activeElement;
      return {
        role: focused?.getAttribute("role") ?? null,
        inMenu: focused?.closest('[role="menu"]')?.getAttribute("aria-label") ?? null,
      };
    }),
  ).toEqual({ role: expect.stringMatching(/^menuitem/), inMenu: "Context menu" });

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(ask).toHaveCount(0);

  // Without a selection the field asks about the caret's line.
  const caret = source.indexOf("return") + 2;
  const outside = await select(page, caret, caret, caret);
  await page.mouse.click(outside.x, outside.y, { button: "right" });
  await expect(menu).toBeVisible();
  const askLine = popup.getByRole("textbox", { name: "Ask Claude about line 3…", exact: true });
  await expect(askLine).toBeFocused();
  await expect(askLine).toHaveAttribute("placeholder", "Ask Claude about line 3…");
  await expect(menu.getByRole("menuitem", { name: /^Find in Files/ })).toHaveCount(0);
  await expect(menu.getByRole("menuitem", { name: /^Split Right/ })).toBeVisible();

  await askLine.press("Escape");
  await expect(menu).toHaveCount(0);
});
