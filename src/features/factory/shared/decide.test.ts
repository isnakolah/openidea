import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import type { DecisionOption } from "@/platform/ipc";
import { answerWord, inOrder } from "./decide";

afterEach(() => setLocale("en"));

const option = (id: string, label: string, detail: string | null = null, recommended = false): DecisionOption => ({
  id,
  label,
  detail,
  recommended,
});

describe("the answers of a question", () => {
  const asked = [
    option("decline", "Decline", "The task goes on without it."),
    option("changes", "Ask for Changes"),
    option("allow", "Allow for #50 Only", null, true),
  ];

  it("has the recommended one first and the one that declines last", () => {
    expect(inOrder(asked).map((o) => o.label)).toEqual(["Allow for #50 Only", "Ask for Changes", "Decline"]);
  });

  it("reads in the person's language", async () => {
    await setLocale("zh");
    expect(inOrder(asked).map((o) => o.label)).toEqual(["仅允许 #50", "要求修改", "拒绝"]);
    expect(inOrder(asked).at(-1)?.detail).toBe("任务会在没有它的情况下继续。");
    expect(answerWord("Raise to 12 GB")).toBe("提高到 12 GB");
    expect(answerWord("Take main")).toBe("保留 main 的");
    expect(answerWord("Take the Task's")).toBe("保留任务的");
    // The pull request is made here, not looked at.
    expect(answerWord("Open Pull Request")).toBe("创建拉取请求");
  });

  it("keeps what an agent wrote for its own question", async () => {
    await setLocale("zh");
    expect(answerWord("Take the blue one")).toBe("Take the blue one");
    expect(answerWord("Round to the cent")).toBe("Round to the cent");
  });
});
