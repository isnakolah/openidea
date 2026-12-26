import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { emitLocalIdeEvent } from "@/platform/ipc";
import { clearNotifications, installNotifyEvents, useNotifications } from "@/workbench/notificationStore";
import { activate } from "./index";
import { card, tableForTwo } from "./sample/table";
import { useFactory } from "./store";

// Only what the feature itself provides is looked at here.
const part = vi.hoisted(() => () => () => {});
vi.mock("./azure/activate", () => ({ activateAzure: part }));
vi.mock("./board/activate", () => ({ activateBoard: part }));
vi.mock("./board/browserActivate", () => ({ activateBrowserView: part }));
vi.mock("./design/activate", () => ({ activateDesign: part }));
vi.mock("./follow/activate", () => ({ activateFollow: part }));
vi.mock("./manage/activate", () => ({ activateManage: part }));
vi.mock("./place/workPlaces", () => ({ startWorkPlaces: part }));
vi.mock("./place/repositoryFolders", () => ({ startRepositoryFolders: part }));
vi.mock("./setup/activate", () => ({ activateSetup: part }));
vi.mock("./store", async (original) => ({ ...(await original<object>()), startFactoryStore: part }));
vi.mock("./task/activate", () => ({ activateTask: part }));

let uninstall = () => {};
beforeEach(async () => {
  await setLocale("zh");
  uninstall = installNotifyEvents();
});
afterEach(async () => {
  uninstall();
  clearNotifications();
  useFactory.setState({ factory: undefined });
  await setLocale("en");
});

const told = (body: string) => {
  clearNotifications();
  emitLocalIdeEvent({ type: "notify", level: "info", title: "Notifications", body });
  return useNotifications.getState().items[0]!.body;
};

it("gives the host's notices the factory's words for as long as it is active", () => {
  const body = "One check passed. Starts as soon as there is room.";
  const words = "1 项检查已通过。有空位时立即开始。";
  // The catalog knows a sentence of it, not the whole.
  const without = told(body);
  expect(without).not.toBe(words);
  const deactivate = activate();
  expect(told(body)).toBe(words);
  deactivate();
  expect(told(body)).toBe(without);
});

it("calls a task in a notice by the key of its ticket, and translates one that is not the factory's", async () => {
  useFactory.setState({ factory: tableForTwo({ cards: [card(52, { ticket: "ORD-733" })] }) });
  const deactivate = activate();
  try {
    expect(told("python is not installed")).toBe("python 未安装");
    await setLocale("en");
    expect(told("#52 waits for #99.")).toBe("ORD-733 waits for #99.");
  } finally {
    deactivate();
  }
});
