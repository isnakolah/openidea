import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { card } from "../sample/table";
import { candidate, detailOf, proof, say } from "../sample/task-parts";
import { Made } from "./Brought";

vi.mock("../client", () => ({ factoryClient: () => ({ candidateDiff: async () => "" }) }));

beforeEach(async () => void (await setLocale("zh")));
afterEach(async () => {
  cleanup();
  await setLocale("en");
});

it("says in the person's language what was run for a candidate, and how it ended", async () => {
  const made = candidate("A", 1, "1a2b3c4d", "Builder-1", "14:40", 1, 4, 1);
  const message = say("m1", "Builder-1", "14:44", "The menu opens.", {
    kind: "handoff",
    candidate: "A",
    trail: { session: "sample-builder", summary: "worked 7 min", durationMs: 7 * 60_000 },
    proof: [
      proof("p-run", "log", "pnpm test", "failed, 3.2 s, commit 1a2b3c4d"),
      proof("p-play", "log", "Play tests on the merged result", "exit code 1, on the merged result"),
    ],
  });
  render(<Made detail={detailOf(card(60), { candidates: [made] })} message={message} made={made} />);
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Worked 7 min" }));
  expect(screen.getByText("pnpm test，失败 · 3.2 秒")).toBeInTheDocument();
  expect(screen.getByText("对合并结果的试玩测试，退出代码 1 · 针对合并后的结果")).toBeInTheDocument();
});
