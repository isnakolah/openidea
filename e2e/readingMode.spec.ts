import { chooseMarkdownView, expect, markdownViewButton, stubDesktop, stubSettingsWrites, test } from "./fixtures";

const filler = (label: string) => Array.from({ length: 24 }, (_, i) => `${label} paragraph ${i + 1}.`);
const source = [
  "# Field guide",
  "An introduction to the guide.",
  "## Planning",
  ...filler("Planning"),
  "## Building",
  ...filler("Building"),
  "## Shipping",
  ...filler("Shipping"),
].join("\n\n");

test("the Read view has the view menu, Contents, the Aa popover and the status item", async ({ workbench: page }) => {
  await stubDesktop(page);
  await stubSettingsWrites(page);
  await page.evaluate(async (source) => {
    const backendPath = "/src/editor/core/backend.ts";
    const servicePath = "/src/workbench/contributions.ts";
    const { docBackend } = await import(/* @vite-ignore */ backendPath);
    const { editorService } = await import(/* @vite-ignore */ servicePath);
    const path = "/dev/acme-api/field-guide.md";
    docBackend().files.set(path, source);
    await editorService().openFile(path);
  }, source);

  // One button shows the current view; its menu lists the three, the current one checked.
  const view = markdownViewButton(page);
  await view.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitemcheckbox")).toHaveText([
    "Editor Only",
    "Editor and Preview",
    "Live Preview",
    "Preview Only",
  ]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(view).toBeFocused();

  await chooseMarkdownView(page, "Editor Only");
  await expect(view).toHaveAccessibleName("Markdown view · Editor Only");
  await expect(page.getByRole("button", { name: "Reading settings", exact: true })).toHaveCount(0);

  await chooseMarkdownView(page, "Preview Only");
  await expect(view).toHaveAccessibleName("Markdown view · Preview Only");
  await view.click();
  await expect(menu.getByRole("menuitemcheckbox", { name: "Preview Only", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");

  const preview = page.getByRole("document", { name: "Markdown preview" });
  await expect(preview).toHaveAttribute("data-reading", "true");
  await expect(preview.getByRole("heading", { name: "Shipping", exact: true })).toBeAttached();

  // A lone first h1 is the document's title, not a Contents entry.
  const contents = page.getByRole("navigation", { name: "Contents", exact: true });
  await expect(contents).toBeVisible();
  await expect(contents.getByRole("listitem")).toHaveCount(3);
  await expect(contents.getByRole("button", { name: "Field guide", exact: true })).toHaveCount(0);
  await expect(contents.getByText("Section 1 of 3", { exact: true })).toBeVisible();
  await expect(contents.getByRole("button", { name: "Planning", exact: true })).toHaveAttribute(
    "aria-current",
    "location",
  );
  // Contents has no toolbar button of its own: its switch is in the Aa popover.
  await expect(page.getByRole("button", { name: "Contents", exact: true })).toHaveCount(0);

  await contents.getByRole("button", { name: "Shipping", exact: true }).click();
  await expect(contents.getByText("Section 3 of 3", { exact: true })).toBeVisible();
  await expect(contents.getByRole("button", { name: "Shipping", exact: true })).toHaveAttribute(
    "aria-current",
    "location",
  );

  const status = page.getByRole("button", { name: "Reading · Serif 17", exact: true });
  await expect(status).toBeVisible();

  const aa = page.getByRole("button", { name: "Reading settings", exact: true });
  await expect(aa).toHaveAttribute("aria-expanded", "false");
  await aa.click();
  await expect(aa).toHaveAttribute("aria-expanded", "true");
  const popover = page.getByRole("dialog", { name: "Reading settings", exact: true });
  await expect(popover).toBeVisible();
  await expect(popover.getByText("17 px", { exact: true })).toBeVisible();
  const sidebar = popover.getByRole("switch", { name: "Contents sidebar", exact: true });
  await expect(sidebar).toBeChecked();
  await sidebar.click();
  await expect(contents).toHaveCount(0);
  await sidebar.click();
  await expect(contents).toBeVisible();

  await popover.getByRole("button", { name: "Larger text", exact: true }).click();
  await expect(popover.getByText("18 px", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reading · Serif 18", exact: true })).toBeVisible();
  await expect.poll(() => preview.evaluate((el) => el.style.getPropertyValue("--reading-size"))).toBe("18px");

  await popover.getByRole("button", { name: "Reset to defaults", exact: true }).click();
  await expect(popover.getByText("17 px", { exact: true })).toBeVisible();
  await expect(status).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
  await expect(aa).toBeFocused();

  // The status item is the Read view's: Split hides it.
  await chooseMarkdownView(page, "Editor and Preview");
  await expect(status).toHaveCount(0);
});
