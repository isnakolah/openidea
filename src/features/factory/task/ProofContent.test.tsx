import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { proof } from "../sample/task-parts";
import { ProofContent, ProofFacts } from "./ProofContent";

const read = vi.hoisted(() => vi.fn());
vi.mock("../client", () => ({ factoryClient: () => ({ proof: read }) }));

beforeEach(async () => void (await setLocale("zh")));
afterEach(async () => {
  cleanup();
  await setLocale("en");
});

it("says how a run went in Chinese, with a short commit", () => {
  render(<ProofFacts proof={proof("p-facts", "log", "pnpm test", "exit code 1, on the merged result")} />);
  expect(screen.getByText(/^退出代码 1 · 针对合并后的结果 · /)).toBeVisible();
  cleanup();
  render(<ProofFacts proof={proof("p-passed", "log", "pnpm test", "passed, 3.2 s, commit 1a2b3c4d")} />);
  expect(screen.getByText(/^3\.2 秒 · 提交 1a2b3c4 · /)).toBeVisible();
});

it("names a picture in Chinese when the factory gave the name", async () => {
  read.mockResolvedValue({ mime: "image/png", base64: "AAAA", text: null, path: "/proof/p-play" });
  render(<ProofContent proof={proof("p-play", "screenshot", "Play tests on the merged result")} />);
  expect(await screen.findByRole("img", { name: "对合并结果的试玩测试" })).toBeVisible();
});

it("says in Chinese why evidence could not be read", async () => {
  read.mockRejectedValue(new Error("The agent could not answer"));
  render(<ProofContent proof={proof("p-lost", "log", "pnpm test")} />);
  expect(await screen.findByRole("alert")).toHaveTextContent("智能体无法回答");
});
