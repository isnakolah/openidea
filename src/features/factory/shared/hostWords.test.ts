// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import enMessages from "@/platform/locales/en.json";
import enTexts from "@/platform/locales/text/en.json";
import zhTexts from "@/platform/locales/text/zh.json";
import zhMessages from "@/platform/locales/zh.json";
import { SENTENCES, WORDS, type Rule } from "./hostSentences";
import { worded, wordedAll, wordedRow } from "./hostWords";
import { inOneVoice } from "./voice";

const RULES: readonly Rule[] = [...SENTENCES, ...Object.values(WORDS).flat()];
const keyOf = (rule: Rule) => (typeof rule === "string" ? rule : rule[0]);
const patternOf = (rule: Rule) => (typeof rule === "string" ? rule : rule[1]);

const CRATES = new URL("../../../../crates/", import.meta.url);
const sources = ["ide-factory/src/", "ide-host/src/factory/"].flatMap((dir) =>
  readdirSync(new URL(dir, CRATES), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".rs"))
    .map((f) => readFileSync(new URL(dir + f, CRATES), "utf8")),
);

afterEach(() => setLocale("en"));

describe("the list of sentences", () => {
  it("has English and Chinese for each", () => {
    const has = (texts: object, messages: object, key: string) =>
      Object.hasOwn(key.startsWith("factory.") ? messages : texts, key);
    expect(RULES.map(keyOf).filter((key) => !has(enTexts, enMessages, key))).toEqual([]);
    expect(RULES.map(keyOf).filter((key) => !has(zhTexts, zhMessages, key))).toEqual([]);
  });

  it("holds what the backend says, word for word", () => {
    const rust = sources
      .join("\n")
      .replace(/\\\n\s*/g, "")
      .replaceAll('\\"', '"');
    const pieces = (rule: Rule) =>
      patternOf(rule)
        .split(/\{\w+\}|<[^<>]*>/)
        .map((piece) => piece.trim().replace(/^[.,:;]\s*|[.:]$/g, ""))
        .filter((piece) => piece.split(" ").length > 2);
    /** Written in one piece there, or put together from a few. */
    const isSaid = (words: string[], most = 3): boolean =>
      most > 0 &&
      words.some((_, i) => {
        const to = words.length - i;
        return rust.includes(words.slice(0, to).join(" ")) && (i === 0 || isSaid(words.slice(to), most - 1));
      });
    const gone = RULES.flatMap((rule) => pieces(rule).filter((piece) => !isSaid(piece.split(" "))));
    expect(gone).toEqual([]);
  });
});

describe("in Chinese", () => {
  beforeEach(async () => void (await setLocale("zh")));

  const says = (cases: Record<string, string>) =>
    expect(Object.fromEntries(Object.keys(cases).map((text) => [text, worded(text)]))).toEqual(cases);

  it("says the lines and notes of the cards", () =>
    says({
      "Starts as soon as there is room.": "有空位时立即开始。",
      "Three checks failed, two passed, one running.": "3 项检查未通过，2 项已通过，1 项正在运行。",
      "One check passed.": "1 项检查已通过。",
      "Version 3.": "版本 3。",
      "Everything passed. Adding it to pull request 8768.": "全部通过。正在添加到拉取请求 8768。",
      "PR 8768 · 1 approval · 2 open comments · build running":
        "拉取请求 8768 · 1 个批准 · 2 条未解决的评论 · build 正在运行",
      "PR 8768 · waiting for review": "拉取请求 8768 · 等待审查",
      "Testing in Jira · Ida Holm's · PR 8768 merged": "Jira：Testing · Ida Holm 负责 · 拉取请求 8768 已合并",
      "Two places are free. Nothing new starts while three decisions wait.":
        "有 2 个空位。还有 3 项决定待处理，暂不开始新任务。",
      "After #3, #4 and #5.": "在 #3、#4、#5 之后。",
      "Waits for your answer: May I edit src/pay/rules.ts?": "等待你回答：可以编辑 src/pay/rules.ts 吗？",
      "I tried it three times and it still goes wrong: The total is wrong":
        "我尝试了 3 次，仍然有问题：The total is wrong",
      "Set aside · The plan changed.": "已搁置 · 计划已更改。",
      "Builder 1 is busy on #4, Builder 2 has something else next. The first one free takes it.":
        "构建者 1 正忙于 #4、构建者 2 接下来有其他工作。最先空闲的成员会接手。",
      "The Builder finishes a step on #47 first.": "构建者先完成 #47 的一个步骤。",
      "Noor Bakr asks for your review. 1 comment is drafted": "Noor Bakr 请你审查。已起草 1 条评论",
      "Integrated on main · Version 3": "已集成到 main · 版本 3",
    }));

  it("says what was done on the person's word", () =>
    says({
      "Marked done by you. Its checks did not run.": "由你标记为完成。检查均未运行。",
      "Marked done by you. 1 of 2 checks passed.": "由你标记为完成。2 项检查中有 1 项已通过。",
      "#3 marked done by you, through the Lead": "#3 由你通过负责人标记为完成",
      "Merged outside the factory. Its checks did not run.": "已在工厂之外合并。检查均未运行。",
      "Pull request 90 was merged outside the factory": "拉取请求 90 已在工厂之外合并",
      "Moved ABC-1 from Testing to Done in Jira": "已在 Jira 中将 ABC-1 从“Testing”移至“Done”",
    }));

  it("says the questions of the factory, and why it asks", () =>
    says({
      "Table plan is ready. Open its pull request?": "“Table plan”已就绪。要创建拉取请求吗？",
      "I can't get any further with #7 on my own. What should I do?": "我自己无法继续处理 #7 了。该怎么办？",
      "Raise memory from 12 GB to 16 GB?": "要将内存限制从 12 GB 提高到 16 GB 吗？",
      "All 3 checks passed. Only you can judge this: Does it look right?":
        "全部 3 项检查已通过。只有你能判断：Does it look right?",
      "Its check passed. feature/x is pushed and a pull request opened into the default branch.":
        "检查已通过。将推送 feature/x，并创建目标为默认分支的拉取请求。",
      "main moved on while #7 was built, and both changed a.ts, b.ts and c.ts.":
        "在构建 #7 期间，main 有了新的更改，且双方都更改了 a.ts、b.ts、c.ts。",
      "The deposit is held. It reaches you because src/pay/** is protected.":
        "The deposit is held. 需要由你决定，因为 src/pay/** 受保护。",
      "Every part of the goal was built, and I had the whole product tried from the start.\n\nThis is Version 2.\n\nOnly you can judge these:\n\n- The colours":
        "目标的每个部分都已构建，我也让团队从头试用了整个产品。\n\n这是版本 2。\n\n以下内容只有你能判断：\n\n- The colours",
      "$42 of $60 is in use": "已使用 $42，共 $60",
    }));

  it("says the limits", () =>
    says({
      "Memory is full: 12 of 12 GB is in use.": "内存已满：已使用 12 GB，共 12 GB。",
      "#4 needs about $3.20, and $1 of $60 is left.": "#4 约需 $3.20，剩余 $1，共 $60。",
      "A check run waits in line. All 8 cores of this project are in use.":
        "一次检查运行正在排队。此项目的 8 个核心均在使用中。",
      "CPU passed 80 % of its limit: 7 cores of 8 cores": "处理器已超过限制的 80%：7 个核心，共 8 个核心",
      "Lead changed the limits: spend from $40 to no limit, review date from none to 2026-12-24":
        "负责人更改了限制：花费从 $40 改为无限制，审查日期从无改为 2026-12-24",
      "spend $40, memory 12 GB": "花费 $40，内存 12 GB",
    }));

  it("says the standup", () =>
    says({
      "Two things were released and four are moving. Three are held up, and two of those wait for you. There are three questions to take to standup.":
        "发布了 2 项，4 项正在进行。3 项受阻，其中 2 项在等你处理。有 3 个问题需要带到站会。",
      "Nothing was finished and nothing is moving. One is held up, and it waits for you.":
        "没有完成的任务，也没有进行中的任务。1 项受阻，正在等你处理。",
      "It was sent back two times.": "被退回过 2 次。",
    }));

  it("says the briefing and what was restarted", () =>
    says({
      "2 building, 1 in testing.": "2 项正在构建，1 项正在测试。",
      "#7 Sign in: After #3.": "#7 Sign in：在 #3 之后。",
      "Step 3 of 5: Write the tests": "步骤 3/5：Write the tests",
      "The factory was down and is back. Two tasks go on from their last saved step. Held after three restarts: #4, #5.":
        "工厂曾停止运行，现已恢复。2 项任务从上次保存的步骤继续。重启三次后暂缓：#4、#5。",
    }));

  it("says what was changed, asked and allowed", () =>
    says({
      "Changed #3: title, what is part of it and checks": "更改了 #3：标题、包含的内容、检查项",
      "Undone: Set #3 aside": "已撤销：搁置了 #3",
      "3 files by hand, +10 −2: a.ts, b.ts, c.ts": "手动更改了 3 个文件，+10 −2：a.ts、b.ts、c.ts",
      "@Lead I need to edit package.json. A new library": "@Lead 我需要编辑 package.json。A new library",
      "Approved for this task. Keep it small": "已批准，仅限此任务。Keep it small",
      "until handoff": "直到交接",
      "Sent 2 comments and voted Approve with Suggestions.": "已发送 2 条评论并投票：批准并附建议。",
      "Pre-review done: 1 must fix and 2 questions. I drafted a comment for each. Pick the ones to send, and change any of them first.":
        "预审完成：1 项必须修复、2 个问题。我为每一项起草了评论。请选择要发送的评论，发送前可以修改。",
    }));

  it("says the setup", () =>
    says({
      "When there is work": "有工作时",
      "Should finished work go to main by itself?": "已完成的工作是否应自动进入 main？",
      "Is Sign in finished? The sources disagree.": "“Sign in”完成了吗？各来源的说法不一致。",
    }));

  it("says what a change replaced, line by line", () => {
    expect(wordedRow("Priority: High")).toBe("优先级：高");
    expect(wordedRow("Booking form · Large · 5 checks")).toBe("Booking form · 大 · 5 项检查");
  });

  it("puts sentences one after the other", () => {
    expect(wordedAll("main changed the same lines. Which ones stay?", "main moved on while #7 was built.")).toBe(
      "main 更改了相同的行。保留哪些？在构建 #7 期间，main 有了新的更改。",
    );
    expect(wordedAll("Set #3 aside.", "The shop asked for it")).toBe("搁置了 #3。The shop asked for it");
  });

  it("follows the one voice", () => {
    expect(inOneVoice("Builder 1 finishes a step on #4 first.")).toBe("团队先完成 #4 的一个步骤。");
  });

  it("leaves what somebody wrote", () => {
    for (const text of [
      "The rules are written. Nothing new starts until you answer one.",
      "The build is busy on #4 again",
      "Can you look at the menu? The photos are slow.",
      "Reads the menu · slow",
      "May I juggle src/a.ts?",
      "- Declined.",
    ])
      expect(worded(text)).toBe(text);
  });
});

it("leaves the English, and a language without the words, as they are", async () => {
  expect(worded("Memory is full: 12 of 12 GB is in use.")).toBe("Memory is full: 12 of 12 GB is in use.");
  await setLocale("pl");
  expect(worded("Memory is full: 12 of 12 GB is in use.")).toBe("Memory is full: 12 of 12 GB is in use.");
});
