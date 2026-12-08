import { expect, stubDesktop, stubSettingsWrites, test } from "./fixtures";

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

test("the Read view has the view switch, Contents, the Aa popover and the status item", async ({ workbench: page }) => {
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

  const views = page.getByRole("group", { name: "Markdown view", exact: true });
  const editorOnly = views.getByRole("button", { name: "Editor Only", exact: true });
  const split = views.getByRole("button", { name: "Editor and Preview", exact: true });
  const read = views.getByRole("button", { name: "Preview Only", exact: true });
  await expect(views.getByRole("button")).toHaveCount(3);

  await editorOnly.click();
  await expect(editorOnly).toHaveAttribute("aria-pressed", "true");
  await expect(split).toHaveAttribute("aria-pressed", "false");
  await expect(read).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Reading settings", exact: true })).toHaveCount(0);

  await read.click();
  await expect(read).toHaveAttribute("aria-pressed", "true");
  await expect(editorOnly).toHaveAttribute("aria-pressed", "false");
  await expect(split).toHaveAttribute("aria-pressed", "false");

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
  await expect(page.getByRole("button", { name: "Contents", exact: true })).toHaveAttribute("aria-pressed", "true");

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
  await split.click();
  await expect(status).toHaveCount(0);
});
