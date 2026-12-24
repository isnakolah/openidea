import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { fromIdea, historyRead, thisMac } from "../sample/setup";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { MissingRunner } from "./MissingRunner";
import { UndoStart } from "./page/UndoStart";
import { FactPopover } from "./plan/FactPopover";
import { Review } from "./Review";
import { useSetup } from "./store";

const client = vi.hoisted(() => ({ task: vi.fn(), undoStartPreview: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

const CLOSING = "工厂正在关闭";
const refuse = async () => {
  throw new Error("The factory is closing");
};

beforeEach(async () => void (await setLocale("zh")));
afterEach(async () => {
  cleanup();
  useSetup.setState(useSetup.getInitialState(), true);
  await setLocale("en");
});

it("says why the checks and the way back could not be read", async () => {
  client.task.mockImplementation(refuse);
  render(<MissingRunner input={{ kind: "factory.runner", key: "factory.runner:42", data: { task: 42 } }} />);
  expect(await screen.findByText(CLOSING)).toBeVisible();
  cleanup();

  client.undoStartPreview.mockImplementation(refuse);
  render(<UndoStart onClose={() => {}} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(CLOSING);
});

it("names the task of a missing runner once", async () => {
  const factory = tableForTwo();
  const card = { ...factory.cards[0]!, ticket: "CRT-733", title: "CRT-733: Opening hours", mirror: null, review: null };
  useFactory.setState({ factory: { ...factory, cards: [card] } });
  client.task.mockResolvedValue({ card, checks: [] });
  render(<MissingRunner input={{ kind: "factory.runner", key: "runner", data: { task: card.id } }} />);
  expect(await screen.findByRole("button", { name: "CRT-733 Opening hours" })).toBeVisible();
  useFactory.setState({ factory: undefined, details: new Map() });
});

it("says why the sandbox is off, in the review and beside what is left alone", () => {
  const uncontained = "Xcode and Swift builds use a sandbox of their own, so members work without one here.";
  const host = { ...thisMac, uncontained };
  const words = "Xcode 和 Swift 构建使用自己的沙盒，因此成员在这里工作时没有沙盒。";
  render(<Review setup={{ ...fromIdea(), host }} />);
  expect(screen.getByText(words)).toBeVisible();
  cleanup();

  render(<FactPopover setup={historyRead({ host })} fact="left" anchor={document.body} onClose={() => {}} />);
  expect(screen.getByText(words)).toBeVisible();
});
