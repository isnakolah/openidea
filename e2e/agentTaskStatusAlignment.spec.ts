import { agentList, expect, test } from "./fixtures";

test("the rows of the agents' list line up their state marks and times, and keep them in place on hover", async ({
  workbench: page,
}) => {
  await page.evaluate(async () => {
    const storePath = "/src/features/agents/store.ts";
    const contributionsPath = "/src/workbench/contributions.ts";
    const { useAgents } = await import(storePath);
    const now = Date.now();
    const tasks = [0, 9, 12, 20].map((minutes) => ({
      id: `run-${minutes}`,
      title: `Task last active ${minutes} minutes ago`,
      status: minutes === 20 ? "ready" : "running",
      interrupted: minutes === 20 ? { reason: "restart", atMs: now } : null,
      provider: "codex",
      isolation: "local",
      updatedMs: minutes === 20 ? null : now - minutes * 60_000,
    }));
    useAgents.setState({
      loaded: true,
      tasks: new Map(tasks.map((task) => [task.id, task])),
      docked: null,
    });
    (await import(contributionsPath)).toolWindowService().show("agents", true);
  });
  const tree = agentList(page);
  const marks = tree.locator("[data-mark]");
  await expect(marks).toHaveCount(4);
  const newest = tree.getByRole("treeitem", { name: /Task last active 0 minutes ago/ });
  const time = /^\d{1,2}:\d{2}(\s?[AP]M)?$/;
  await expect(newest.getByText(time)).toBeVisible();
  const centers = () =>
    marks.evaluateAll((icons) =>
      icons.map((icon) => {
        const { x, width } = icon.getBoundingClientRect();
        return Math.round((x + width / 2) * 10) / 10;
      }),
    );
  const aligned = Array<number>(4).fill((await centers())[0]!);
  await expect.poll(centers).toEqual(aligned);
  // The times end at the same edge.
  const times = tree.getByText(time);
  const rights = () => times.evaluateAll((spans) => spans.map((s) => Math.round(s.getBoundingClientRect().right)));
  const edge = (await rights())[0]!;
  await expect.poll(rights).toEqual(Array<number>(3).fill(edge));
  await tree.getByRole("treeitem", { name: /Task last active 9 minutes ago/ }).hover();
  await expect.poll(centers).toEqual(aligned);
  // The interrupted session, with no time of its own, shows none.
  const paused = tree.getByRole("treeitem", { name: /Task last active 20 minutes ago/ });
  await expect(paused.locator('[data-mark="paused"]')).toBeVisible();
  await expect(paused.getByText(time)).toHaveCount(0);
  await paused.hover();
  await expect.poll(centers).toEqual(aligned);
});
