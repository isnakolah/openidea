/** A kept tab stays mounted behind the shown one; its CSS animations pause there and run again when shown. */
import type { Locator } from "@playwright/test";
import { expect, openFromTree, stubDesktop, test } from "./fixtures";

// Reduced motion turns a spinner once.
test.use({ reducedMotion: "no-preference" });

/** How many of the element's own animations are running. */
const running = (target: Locator) => () =>
  target.evaluate((el) => el.getAnimations().filter((a) => a.playState === "running").length);

test("a loading table tab's spinner pauses in the background and resumes when shown again", async ({
  workbench: page,
}) => {
  await openFromTree(page, "README.md");
  await stubDesktop(page);
  await page.evaluate(async () => {
    // The rows never arrive, so the table keeps showing its loading spinner.
    window.__ipc.handlers.db_table_page = () => new Promise(() => {});
    window.__ipc.handlers.cancel_request = () => null;
    const storePath = "/src/features/database/store.ts";
    const tableInputPath = "/src/features/database/tableInput.ts";
    const contributionsPath = "/src/workbench/contributions.ts";
    const { useDatabase } = await import(/* @vite-ignore */ storePath);
    const { tableInput } = await import(/* @vite-ignore */ tableInputPath);
    const { editorService } = await import(/* @vite-ignore */ contributionsPath);
    useDatabase.setState({ loaded: true, sources: [{ id: "shop", name: "Shop", driver: "postgres" }] });
    await editorService().openInput(tableInput("shop", "public", "customer"), { focus: true });
  });
  // The background tab is aria-hidden, so the same spinner is found in both states.
  const spinner = page
    .getByRole("toolbar", { name: "Table actions", includeHidden: true })
    .getByRole("status", { name: "Loading", includeHidden: true });
  await expect(spinner).toBeVisible();
  await expect.poll(running(spinner)).toBe(1);

  const tabs = page.getByRole("tablist", { name: "Editor tabs" });
  await tabs.getByRole("tab", { name: "README.md", exact: true }).click();
  await expect(tabs.getByRole("tab", { name: "README.md", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect.poll(running(spinner)).toBe(0);

  await tabs.getByRole("tab", { name: "customer", exact: true }).click();
  await expect(spinner).toBeVisible();
  await expect.poll(running(spinner)).toBe(1);
});
