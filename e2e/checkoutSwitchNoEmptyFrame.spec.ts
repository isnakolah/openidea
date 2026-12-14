import { expect, ipcCalls, openFromTree, stubDesktop, test } from "./fixtures";

declare global {
  interface Window {
    __frames?: { seen: number; empty: string[] };
    __showCheckout?: ((shown: boolean) => void) | null;
  }
}

const WORKTREE = "/dev/acme-api.worktrees/harden-login";

test("Switching to another checkout leaves nothing on screen empty or dimmed while it opens", async ({
  workbench: page,
}) => {
  await openFromTree(page, "README.md");
  await stubDesktop(page);
  await page.evaluate(() => {
    // The checkout's own window opens out of sight; the test decides when it is ready.
    window.__ipc.handlers.checkout_show = () => new Promise<boolean>((resolve) => (window.__showCheckout = resolve));

    const frames = (window.__frames = { seen: 0, empty: [] as string[] });
    const count = (selector: string) => document.querySelectorAll(selector).length;
    const look = () => {
      const empty: string[] = [];
      if (count('[role="tablist"][aria-label="Editor tabs"] [role="tab"]') === 0) empty.push("editor tabs");
      if (count('[role="tree"][aria-label="Project"] [role="treeitem"]') === 0) empty.push("project tree");
      if (count(".cm-editor .cm-line") === 0) empty.push("editor text");
      if (document.querySelector("[data-project-frame] [inert]")) empty.push("content is inert");
      for (const el of document.querySelectorAll<HTMLElement>(".cm-editor")) {
        for (let at: HTMLElement | null = el; at; at = at.parentElement) {
          if (Number(getComputedStyle(at).opacity) < 1) empty.push("editor is dimmed");
        }
      }
      if (empty.length) frames.empty.push(...empty);
    };
    // Every change to the page, and every frame painted, until the switch is over.
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true });
    const eachFrame = () => {
      frames.seen++;
      look();
      requestAnimationFrame(eachFrame);
    };
    requestAnimationFrame(eachFrame);
  });

  const switched = page.evaluate(async (path) => {
    const module = "/src/workbench/switchCheckout.ts";
    const { switchCheckout } = await import(/* @vite-ignore */ module);
    return switchCheckout(path, "harden-login");
  }, WORKTREE);

  // A window that takes a while to open says so in the status bar, and only there.
  await expect.poll(async () => (await ipcCalls(page, "checkout_show")).length).toBe(1);
  await expect(page.getByText("Switching to harden-login…")).toBeVisible();
  await expect(
    page.getByRole("tablist", { name: "Editor tabs" }).getByRole("tab", { name: "README.md" }),
  ).toBeVisible();
  await page.evaluate(() => new Promise((r) => setTimeout(r, 400)));

  await page.evaluate(() => window.__showCheckout?.(true));
  expect(await switched).toBe("there");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

  const frames = await page.evaluate(() => window.__frames!);
  expect(frames.seen).toBeGreaterThan(10);
  expect([...new Set(frames.empty)]).toEqual([]);
  expect(await ipcCalls(page, "checkout_show")).toEqual([{ path: WORKTREE, then: null }]);
  // This window still shows its own checkout: the frame, not the page, moved to the other one.
  await expect(page.getByRole("treeitem", { name: /acme-api/ })).toBeVisible();
});
