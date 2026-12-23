import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { loadStandup, useStandup } from "../board/standupView";
import { loadBook, useDesign } from "../design/state";
import { loadSetup, useSetup } from "../setup/store";

const refuse = vi.hoisted(() => async () => {
  throw new Error("The agent could not answer");
});
vi.mock("../client", () => ({ factoryClient: () => ({ setup: refuse, design: refuse, standup: refuse }) }));

const SAID = "智能体无法回答";

beforeEach(async () => void (await setLocale("zh")));
afterEach(async () => {
  useSetup.setState(useSetup.getInitialState(), true);
  useDesign.setState(useDesign.getInitialState(), true);
  useStandup.setState(useStandup.getInitialState(), true);
  await setLocale("en");
});

it("keeps why the factory refused in the person's language", async () => {
  await loadSetup();
  expect(useSetup.getState().error).toBe(SAID);
  await loadBook();
  expect(useDesign.getState().error).toBe(SAID);
  await loadStandup("orders");
  expect(useStandup.getState().unread).toBe(SAID);
});
