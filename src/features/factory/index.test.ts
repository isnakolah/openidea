import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { emitLocalIdeEvent } from "@/platform/ipc";
import { clearNotifications, installNotifyEvents, useNotifications } from "@/workbench/notificationStore";
import { activate } from "./index";

// Only what the feature itself provides is looked at here.
const part = vi.hoisted(() => () => () => {});
vi.mock("./board/activate", () => ({ activateBoard: part }));
vi.mock("./board/browserActivate", () => ({ activateBrowserView: part }));
vi.mock("./design/activate", () => ({ activateDesign: part }));
vi.mock("./manage/activate", () => ({ activateManage: part }));
vi.mock("./place/workPlaces", () => ({ startWorkPlaces: part }));
vi.mock("./setup/activate", () => ({ activateSetup: part }));
vi.mock("./store", () => ({ startFactoryStore: part }));
vi.mock("./task/activate", () => ({ activateTask: part }));

let uninstall = () => {};
beforeEach(async () => {
  await setLocale("zh");
  uninstall = installNotifyEvents();
});
afterEach(async () => {
  uninstall();
  clearNotifications();
  await setLocale("en");
});

it("gives the host's notices the factory's words for as long as it is active", () => {
  const body = "One check passed. Starts as soon as there is room.";
  const told = () => {
    clearNotifications();
    emitLocalIdeEvent({ type: "notify", level: "info", title: "Notifications", body });
    return useNotifications.getState().items[0]!.body;
  };
  expect(told()).toBe(body);
  const deactivate = activate();
  expect(told()).toBe("1 项检查已通过。有空位时立即开始。");
  deactivate();
  expect(told()).toBe(body);
});
