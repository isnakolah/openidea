import { afterEach, describe, expect, it, vi } from "vitest";
import * as actions from "@/platform/actions";
import { setLocale } from "@/platform/i18n";
import { provideNotificationService, type NotificationService } from "@/workbench/contributions";
import { sampleClient } from "../sample/client";
import { setScene } from "../sample/scene";
import type { DecisionOption } from "@/platform/ipc";
import { tableForTwo } from "../sample/table";
import * as runs from "../board/browserRun";
import { quickScenes } from "../sample/scenes/quick";
import { useFactory } from "../store";
import { answerDecision, answerWord, inOrder } from "./decide";
import { worded } from "./hostWords";
import { withNames } from "./names";

const fresh = useFactory.getInitialState();
afterEach(() => {
  useFactory.setState(fresh, true);
  return setLocale("en");
});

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

  it("has one name for setting work aside, also in a question from before", async () => {
    expect(answerWord("Set It Aside")).toBe("Set Aside");
    await setLocale("zh");
    expect(answerWord("Set It Aside")).toBe("搁置");
    expect(answerWord("Set Aside")).toBe("搁置");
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

  it("calls a task by the key of its ticket", async () => {
    const f = tableForTwo();
    const cards = f.cards.map((c, i) => (i === 0 ? { ...c, ticket: "ORD-733" } : c));
    useFactory.setState({ factory: { ...f, cards } });
    expect(answerWord(`Allow for #${cards[0]!.id} Only`)).toBe("Allow for ORD-733 Only");
    await setLocale("zh");
    expect(answerWord(`Allow for #${cards[0]!.id} Only`)).toBe("仅允许 ORD-733");
  });

  it("calls it by that key also where the team no longer gives it back", async () => {
    const f = tableForTwo();
    const cards = f.cards.map((c, i) => (i === 0 ? { ...c, ticket: "ORD-733" } : c));
    useFactory.setState({ factory: { ...f, cards } });
    const id = cards[0]!.id;
    const begun = `The team has begun #${id}. Use Set Aside to stop it.`;
    const unknown = `Nothing shows how #${id} was before the team had it.`;
    expect(withNames(worded(begun))).toBe("The team has begun ORD-733. Use Set Aside to stop it.");
    await setLocale("zh");
    expect(withNames(worded(begun))).toBe("团队已开始处理 ORD-733。请使用“搁置”停止它。");
    expect(withNames(worded(unknown))).toBe("没有记录显示团队接手之前 ORD-733 是什么样。");
  });

  it("keeps what an agent wrote for its own question", async () => {
    await setLocale("zh");
    expect(answerWord("Take the blue one")).toBe("Take the blue one");
    expect(answerWord("Round to the cent")).toBe("Round to the cent");
  });
});

it("names the task by its ticket when an answer was not recorded", async () => {
  const f = tableForTwo();
  const [first, ...others] = f.cards;
  const factory = { ...f, cards: [{ ...first!, ticket: "ORD-733" }, ...others] };
  const decision = factory.decisions.find((d) => d.state === "waiting")!;
  setScene({ factory });
  useFactory.setState({ factory });
  const notify = vi.fn<NotificationService["notify"]>();
  provideNotificationService({ notify } as never);
  const act = vi.spyOn(sampleClient, "act").mockRejectedValue(new Error(`Nobody works on #${first!.id} now.`));
  expect(await answerDecision(decision, "allow")).toBe("failed");
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ body: "Nobody works on ORD-733 now." }));
  act.mockRestore();
  setScene(null);
});

it("opens the page to approve the first work in a repository, and takes a no at once", async () => {
  const run = vi.spyOn(actions, "executeAction").mockResolvedValue(true);
  const decide = vi.spyOn(sampleClient, "act");
  const asked = { id: "first", revision: 1, task: 58, kind: "firstWork" as const };
  expect(await answerDecision(asked, "approve")).toBe("opened");
  expect(run).toHaveBeenCalledWith("factory.task.open", { task: 58 });
  expect(decide).not.toHaveBeenCalled();
  decide.mockResolvedValue({ revision: 2, task: 58, message: null, made: null, next: null, repeated: false });
  expect(await answerDecision(asked, "refuse")).toBe("done");
  expect(decide).toHaveBeenCalledWith(expect.objectContaining({ type: "decide", option: "refuse" }));
  run.mockRestore();
  decide.mockRestore();
});

it("stops what this window runs for a task before it is dropped", async () => {
  const scene = quickScenes.QuickReady!();
  setScene(scene);
  const order: string[] = [];
  const stop = vi.spyOn(runs, "stopStarted").mockImplementation(async () => void order.push("stop"));
  const answer = vi.spyOn(sampleClient, "act").mockImplementation(async () => {
    order.push("drop");
    return { revision: 1, task: null, made: null, message: null, next: null, repeated: false };
  });
  const [asked] = scene.factory!.decisions;
  expect(await answerDecision(asked!, "drop")).toBe("done");
  expect(order).toEqual(["stop", "drop"]);
  await answerDecision(asked!, "keep");
  expect(stop).toHaveBeenCalledTimes(1);
  answer.mockRestore();
  stop.mockRestore();
  setScene(null);
});
