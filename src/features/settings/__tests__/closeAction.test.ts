import { afterEach, expect, it } from "vitest";
import { executeAction, registerActions } from "@/platform/actions";
import { settingsActions } from "../actions";
import { closeSettings, openSettings, stage, useSettingsDialog } from "../model/staging";

const stop = registerActions(settingsActions(() => {}));
afterEach(() => {
  closeSettings();
  stop();
});

it("closes Settings and drops what was not applied, and is not listed", async () => {
  openSettings("appearance");
  stage("appearance", "global", "appearance.theme", "a-theme-of-the-test");
  expect(Object.keys(useSettingsDialog.getState().staged)).toHaveLength(1);
  await executeAction("settings.close");
  expect(useSettingsDialog.getState()).toMatchObject({ open: false, staged: {} });
  expect(settingsActions(() => {}).find((a) => a.id === "settings.close")?.hidden).toBe(true);
});
