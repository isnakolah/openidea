import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const source = [
  "# Garden notes",
  "## Borders",
  "The foxglove grows tall along the north wall.",
  "## Paths",
  "Gravel keeps the paths dry in winter.",
].join("\n\n");

const TO_CLAUDE_HINT =
  "Starts with @Claude, so Claude answers here in a line or two. Delete @Claude for a plain comment.";
const PLAIN_HINT = "No @Claude: a plain comment, saved on the text and not sent to Claude.";

/** Double-clicks `word` in the rendered preview, which selects it the way a reader does. */
async function selectWord(page: Page, preview: Locator, word: string) {
  const point = await preview.evaluate((root, word) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(word) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + word.length);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    throw new Error(`"${word}" is not in the preview`);
  }, word);
  await page.mouse.dblclick(point.x, point.y);
  await expect.poll(() => page.evaluate(() => document.getSelection()?.toString())).toBe(word);
}

test("selecting text in the Read view opens a comment box addressed to Claude; a plain comment is saved", async ({
  workbench: page,
}) => {
  await page.evaluate(async (source) => {
    const backendPath = "/src/editor/core/backend.ts";
    const servicePath = "/src/workbench/contributions.ts";
    const { docBackend } = await import(/* @vite-ignore */ backendPath);
    const { editorService } = await import(/* @vite-ignore */ servicePath);
    const path = "/dev/acme-api/garden.md";
    docBackend().files.set(path, source);
    await editorService().openFile(path);
  }, source);
  await page.getByRole("button", { name: "Preview Only", exact: true }).click();
  const preview = page.getByRole("document", { name: "Markdown preview" });
  await expect(preview.getByText("The foxglove grows tall along the north wall.", { exact: true })).toBeVisible();

  const box = page.getByRole("textbox", { name: "Comment", exact: true });
  const toClaudeHint = page.getByText(TO_CLAUDE_HINT, { exact: true });
  const plainHint = page.getByText(PLAIN_HINT, { exact: true });

  await selectWord(page, preview, "foxglove");
  await expect(box).toBeVisible();
  await expect(box).toHaveValue("@Claude ");
  await expect(toClaudeHint).toBeVisible();

  await box.fill("Is this the right plant?");
  await expect(plainHint).toBeVisible();
  await expect(toClaudeHint).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Comment", exact: true })).toBeEnabled();

  await box.fill("@Claude Is this the right plant?");
  await expect(toClaudeHint).toBeVisible();
  await expect(plainHint).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send to Claude", exact: true })).toBeEnabled();

  await box.press("Escape");
  await expect(box).toHaveCount(0);
  const modeButton = page.getByRole("button", { name: /^Comment Mode/ });
  await expect(modeButton).toHaveAccessibleName("Comment Mode");

  await selectWord(page, preview, "foxglove");
  await expect(box).toHaveValue("@Claude ");
  await box.fill("Check the spelling of foxglove");
  await expect(plainHint).toBeVisible();
  await box.press("Enter");
  await expect(box).toHaveCount(0);

  // One open comment: a dot on the Comment Mode button, and the count in its name and tooltip.
  await expect(modeButton).toHaveAccessibleName("Comment Mode · 1 open comment");
  await expect(modeButton.locator("xpath=following-sibling::span[@aria-hidden='true']")).toBeVisible();
  await page.evaluate(async () => {
    const actions = "/src/platform/actions.ts";
    const { executeAction } = await import(/* @vite-ignore */ actions);
    await executeAction("comments.showAll");
  });
  const comments = page.getByRole("region", { name: "Comments", exact: true });
  await expect(comments).toBeVisible();
  await expect(comments.getByRole("button", { name: "Open 1", exact: true })).toHaveAttribute("aria-pressed", "true");
  const row = comments.getByRole("button").filter({ hasText: "Check the spelling of foxglove" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Comment");
  await expect(comments.getByRole("button", { name: "Send 1 draft to Claude", exact: true })).toBeVisible();
  await expect(comments).toContainText("garden.md");
});
