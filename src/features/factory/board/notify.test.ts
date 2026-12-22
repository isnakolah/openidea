import { beforeEach, expect, it, vi } from "vitest";
import { tableForTwo } from "../sample/table";

const notify = vi.fn();
const expire = vi.fn();
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<object>()),
  notifications: () => ({ notify, expire }),
}));

const factory = tableForTwo();
const question = factory.decisions[0]!;

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
  notify.mockClear();
  expire.mockClear();
});

it("tells a question once, also after the window was closed and opened", async () => {
  const { announce } = await import("./notify");
  announce(factory, null);
  announce({ ...factory, revision: factory.revision + 1 }, factory);
  expect(notify).toHaveBeenCalledTimes(1);

  vi.resetModules();
  const again = await import("./notify");
  again.announce(factory, null);
  expect(notify).toHaveBeenCalledTimes(1);
});

it("tells it again when the question itself changed", async () => {
  const { announce } = await import("./notify");
  announce(factory, null);
  announce({ ...factory, decisions: [{ ...question, revision: question.revision + 1 }] }, factory);
  expect(notify).toHaveBeenCalledTimes(2);
});

it("takes the notification away once it is answered anywhere", async () => {
  const { announce } = await import("./notify");
  announce(factory, null);
  announce({ ...factory, decisions: [] }, factory);
  expect(expire).toHaveBeenCalledWith(`factory.decision.${question.id}`);
});

it("says nothing from an old copy", async () => {
  const { announce } = await import("./notify");
  announce({ ...factory, host: { ...factory.host, connected: false } }, null);
  expect(notify).not.toHaveBeenCalled();
});
