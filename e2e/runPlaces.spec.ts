/** Software Factory: Run works in the place of the open tab, and says what runs there and whose it is. */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

async function open(page: Page, scene: string, width = 1440, height = 900) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${scene}: ${e.stack ?? e.message}`));
  await page.setViewportSize({ width, height });
  await page.goto(`/?factory=${scene}`);
  await expect(page.locator("html[data-factory-scene=open]")).toBeAttached({ timeout: 20_000 });
  return () => expect(errors, "uncaught page errors").toEqual([]);
}

const control = (page: Page) => page.getByRole("group", { name: "Run", exact: true });
const chooser = (page: Page) => control(page).locator("[data-run-chooser]");
const slot = (page: Page) => control(page).locator("[data-run-slot]");
const others = (page: Page) => page.locator("[data-run-others]");
const button = (page: Page, name: string | RegExp) =>
  control(page).getByRole("button", { name, exact: typeof name === "string" });

/** Changes the first session, as the host would tell it. */
const patchFirst = (page: Page, change: Record<string, unknown> | null) =>
  page.evaluate(async (over) => {
    const path = "/src/features/run/store.ts";
    const { useRun } = await import(/* @vite-ignore */ path);
    useRun.setState((s: { sessions: object[] }) => ({
      sessions: over === null ? s.sessions.slice(1) : s.sessions.map((o, i) => (i === 0 ? { ...o, ...over } : o)),
    }));
  }, change);

test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: "reduce" }));

for (const scene of ["RunTask", "RunTaskLight"])
  test(`${scene}: the run of the task's worktree, with whose it is and where its app is`, async ({ page }) => {
    const done = await open(page, scene);
    await expect(chooser(page)).toHaveAccessibleName(/^Orders API in CRT-733, started by the Tester 1[23] min ago$/);
    await expect(chooser(page).getByRole("img", { name: "Tester" })).toBeVisible();
    await expect(slot(page)).toHaveText(":5002");
    await expect(slot(page)).toHaveAccessibleName("Open localhost:5002 in the Browser");
    await expect(button(page, "Rerun Orders API in CRT-733")).toBeEnabled();
    await expect(button(page, "Stop Orders API in CRT-733, the Tester is told")).toBeEnabled();
    await expect(others(page)).toHaveText("+2");
    await expect(others(page)).toHaveAccessibleName(/^Also running: Shop Web in CRT-741, Order Tests in #48$/);
    expect((await control(page).boundingBox())!.height).toBe(28);
    done();
  });

test("the board shows the project, where nothing runs", async ({ page }) => {
  const done = await open(page, "RunBoard");
  await expect(chooser(page)).toHaveAccessibleName("Orders API in orders");
  await expect(slot(page)).toHaveCount(0);
  await expect(button(page, "Run Orders API in orders")).toBeEnabled();
  await expect(button(page, "Debug Orders API in orders")).toBeEnabled();
  await expect(button(page, "Stop")).toBeDisabled();
  await expect(others(page)).toHaveText("+3");
  done();
});

test("nothing moves when a run starts, waits, fails or ends in the place", async ({ page }) => {
  const done = await open(page, "RunTask");
  const layout = () =>
    control(page).evaluate((el) =>
      [el, ...[...el.querySelectorAll(":scope > button:not([data-run-slot])")].slice(-3)].map((node) => {
        const { left, width } = node.getBoundingClientRect();
        return [Math.round(left), Math.round(width)];
      }),
    );
  await expect(slot(page)).toBeVisible();
  const expected = await layout();
  for (const change of [
    { status: "stopping" },
    { status: "starting", port: null },
    { status: "failed", exitCode: 134 },
    { status: "finished", exitCode: 0 },
  ]) {
    await patchFirst(page, change);
    await expect(control(page)).not.toHaveAttribute("data-run-phase", "running");
    expect(await layout(), change.status).toEqual(expected);
  }
  done();
});

test("what an agent starts stays beside the control, what the person starts elsewhere comes to it", async ({
  page,
}) => {
  const done = await open(page, "RunTask");
  const start = (owner: "agent" | "you") =>
    page.evaluate(async (kind) => {
      const path = "/src/features/run/store.ts";
      const { useRun } = await import(/* @vite-ignore */ path);
      const { configs, sessions } = useRun.getState();
      const web = sessions.find((s: { config: { id: string } }) => s.config.id === "shop-web");
      const owner = { kind, name: "", role: null, task: null, startedBy: null, taken: false };
      const config = configs.find((c: { id: string }) => c.id === "order-tests");
      const session = { ...web, id: `new:${kind}`, runId: 90, config, port: null, startedAt: Date.now(), owner };
      useRun.setState({ sessions: [...sessions, { ...session, status: "starting" }] });
    }, owner);
  await start("agent");
  await expect(others(page)).toHaveText("+3");
  await expect(chooser(page)).toContainText("Orders API");
  await start("you");
  await expect(chooser(page)).toContainText("Order Tests");
  await expect(chooser(page)).toHaveAccessibleName(/^Order Tests in CRT-741/);
  done();
});

test("a start that waits says so, and Stop gives it up", async ({ page }) => {
  const done = await open(page, "RunWaits");
  await page.keyboard.press("Escape");
  await expect(chooser(page)).toHaveAccessibleName("Orders API in orders, waits for memory");
  await expect(slot(page)).toHaveText("Waits");
  await expect(button(page, "Run Orders API in orders")).toBeDisabled();
  await expect(button(page, "Debug Orders API in orders")).toBeDisabled();
  await expect(others(page)).toHaveText("+2");
  await button(page, "Do Not Start Orders API").click();
  await expect(page.getByText("Orders API will not start.").first()).toBeVisible();
  done();
});

test("a start waits for the build before it, and Stop stops that build", async ({ page }) => {
  const done = await open(page, "BuildRunning");
  await expect(chooser(page)).toHaveAccessibleName("Orders API in orders, starts when it is built");
  await expect(control(page)).toHaveAttribute("data-run-phase", "starting");
  await expect(button(page, "Run Orders API in orders")).toBeDisabled();
  await expect(button(page, "Stop the build")).toBeEnabled();
  done();
});

test("the count opens the list of what runs by keyboard, and Escape shuts it", async ({ page }) => {
  const done = await open(page, "RunTask");
  await others(page).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
  await expect(dialog.getByRole("option").first()).toContainText("CRT-733");
  await expect(dialog.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  done();
});

test("a run that is taken over is the person's, without a word to the Tester", async ({ page }) => {
  const done = await open(page, "RunTaken");
  await expect(chooser(page)).toHaveAccessibleName(
    /^Orders API in CRT-733, yours, started by the Tester 1[23] min ago$/,
  );
  await expect(button(page, "Stop Orders API in CRT-733")).toBeEnabled();
  done();
});

for (const width of [1440, 1100, 900, 860, 480])
  test(`at ${width} px the name ends in an ellipsis and every button stays`, async ({ page }) => {
    const done = await open(page, "RunTask", width);
    await page.evaluate(async () => {
      const path = "/src/features/run/store.ts";
      const { useRun } = await import(/* @vite-ignore */ path);
      const name = "Orders API with a launch profile that has a very long name";
      useRun.setState((s: { configs: { id: string }[] }) => ({
        configs: s.configs.map((c) => (c.id === "orders-api" ? { ...c, name } : c)),
      }));
    });
    const name = chooser(page).locator("[data-toolbar-label]");
    await expect(name).toContainText("Orders API with");
    await expect(name).toHaveCSS("text-overflow", "ellipsis");
    expect((await name.boundingBox())!.width).toBeLessThanOrEqual(width <= 860 ? 85 : 241);
    for (const action of [/^Rerun /, /^Debug /, /^Stop /])
      await expect(button(page, action)).toBeInViewport({ ratio: 1 });
    done();
  });

test("the name and the mark change over, and nothing moves with reduced motion", async ({ page }) => {
  const done = await open(page, "MotionRun");
  await expect(chooser(page).locator('[data-mo="run-name"]')).toHaveText("Orders API");
  await expect(chooser(page).locator('[data-mo="run-mark"]')).toHaveAttribute("data-mo-v", "idle");
  await page.evaluate(async () => {
    const path = "/src/features/run/store.ts";
    const { selectConfig } = await import(/* @vite-ignore */ path);
    selectConfig("shop-web");
  });
  await expect(chooser(page).locator('[data-mo="run-name"]').last()).toHaveText("Shop Web");
  const moving = await control(page).evaluate((el) =>
    el
      .getAnimations({ subtree: true })
      .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
      .some((frame) => "transform" in frame && frame.transform !== "none"),
  );
  expect(moving).toBe(false);
  done();
});

test("a project without a factory shows no place", async ({ workbench: page }) => {
  await expect(control(page)).toBeVisible();
  await expect(control(page)).not.toHaveAttribute("data-place", /.*/);
});

test("a test run says how many of its tests are done", async ({ page }) => {
  const done = await open(page, "RunOpen");
  await expect(page.getByText(/^14 (?:of|\/) 61$/)).toBeVisible();
  done();
});

for (const width of [1440, 900, 600])
  test(`a run of another place says which place it is of at ${width}`, async ({ page }) => {
    const done = await open(page, "RunElsewhere", width);
    await expect(control(page).locator("[data-run-elsewhere]")).toContainText("CRT-741");
    await expect(control(page).locator("[data-run-elsewhere]")).toBeInViewport({ ratio: 1 });
    done();
  });

test("choosing a running run again and again only shows it", async ({ page }) => {
  const done = await open(page, "RunOpen");
  const sessions = () =>
    page.evaluate(async () => {
      const path = "/src/features/run/store.ts";
      const { useRun } = await import(/* @vite-ignore */ path);
      return useRun.getState().sessions.length as number;
    });
  const before = await sessions();
  const list = page.getByRole("dialog", { name: "Run/Debug Configurations", exact: true });
  for (let i = 0; i < 6; i++) {
    if (i > 0) await chooser(page).press("Enter");
    await page.keyboard.press("Enter");
    await expect(list).toHaveCount(0);
    expect(await sessions()).toBe(before);
  }
  done();
});

test("a run that ended, and one that is paused, say so", async ({ page }) => {
  const ended = await open(page, "RunExit");
  await expect(control(page)).toContainText("Exit 1");
  ended();
  const paused = await open(page, "RunPaused");
  await expect(control(page)).toContainText("Paused");
  paused();
});
