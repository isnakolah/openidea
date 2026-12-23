import { expect, test } from "./fixtures";

test("shows a notification in the status bar of a narrow window, its actions in the Notifications window", async ({
  workbench: page,
}) => {
  await page.setViewportSize({ width: 420, height: 540 });
  const title = "Validation failed for the catalog service";
  const body = "The build stopped while checking the catalog response type.";
  const action = "recheckCatalogServiceResponsePayloadAfterRegeneratingTypesForDevelopment";
  await page.evaluate(
    async ({ title, body, action }) => {
      const servicePath = "/src/workbench/contributions.ts";
      const { notifications } = await import(/* @vite-ignore */ servicePath);
      notifications().notify({
        level: "error",
        title,
        body,
        actions: [{ label: action, run: () => document.body.setAttribute("data-validation-retried", "true") }],
      });
    },
    { title, body, action },
  );

  // In the status bar, never over the editor: within the window, on one line.
  const news = page.getByRole("alert").filter({ hasText: title });
  await expect(news).toBeInViewport({ ratio: 1 });
  const bar = (await page.getByRole("contentinfo", { name: "Status bar" }).boundingBox())!;
  const item = (await news.boundingBox())!;
  expect(item.y).toBeGreaterThanOrEqual(bar.y);
  expect(item.x + item.width).toBeLessThanOrEqual(bar.x + bar.width);
  // A long action gives way too where the bar has no room for it; ✕ stays whole.
  const inline = (await news.getByRole("button", { name: action, exact: true }).boundingBox())!;
  const dismiss = (await news.getByRole("button", { name: "Dismiss" }).boundingBox())!;
  expect(inline.width).toBeGreaterThan(0);
  expect(dismiss.x).toBeGreaterThanOrEqual(inline.x + inline.width);
  expect(dismiss.x + dismiss.width).toBeLessThanOrEqual(item.x + item.width);

  // Nothing opens over the editor on hover; a click opens the Notifications window, whose entry
  // shows the whole message and the actions, which fit its width.
  await news.hover();
  await expect(page.getByRole("group", { name: title })).toHaveCount(0);
  await news.getByRole("button", { name: /^Open: / }).click();
  const entry = page.getByRole("listitem").filter({ hasText: body });
  await expect(entry).toBeVisible();
  const retry = entry.getByRole("button", { name: action, exact: true });
  await expect(retry).toBeInViewport();
  await retry.click();
  await expect(page.locator("body")).toHaveAttribute("data-validation-retried", "true");
  await expect(page.locator("[data-status-news]")).toHaveCount(0);
});
