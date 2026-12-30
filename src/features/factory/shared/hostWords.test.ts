// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import enMessages from "@/platform/locales/en.json";
import enTexts from "@/platform/locales/text/en.json";
import zhTexts from "@/platform/locales/text/zh.json";
import zhMessages from "@/platform/locales/zh.json";
import { card } from "../sample/table";
import { SENTENCES, WORDS, type Rule } from "./hostSentences";
import { worded, wordedAll, wordedAs, wordedRow } from "./hostWords";
import { withNames } from "./names";
import { inOneVoice } from "./voice";

const RULES: readonly Rule[] = [...SENTENCES, ...Object.values(WORDS).flat()];
const keyOf = (rule: Rule) => (typeof rule === "string" ? rule : rule[0]);
const patternOf = (rule: Rule) => (typeof rule === "string" ? rule : rule[1]);

const CRATES = new URL("../../../../crates/", import.meta.url);
/** The factory, its design book, the runs and builds its agents start, and the games it plays. */
const sources = [
  "ide-design/src/",
  "ide-factory/src/",
  "ide-game/src/",
  "ide-host/src/factory/",
  "ide-host/src/ops/",
  "ide-host/src/mcp/run/",
].flatMap((dir) =>
  readdirSync(new URL(dir, CRATES), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".rs"))
    .map((f) => readFileSync(new URL(dir + f, CRATES), "utf8")),
);
/** What the window says of a capture, which the host only hands on. */
sources.push(
  ...["capture/inpage.ts", "src/features/browser/capture/job.ts", "src/features/browser/capture/drop.ts"].map((file) =>
    readFileSync(new URL(`../${file}`, CRATES), "utf8"),
  ),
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

it("calls Built by its name only", () => {
  expect(worded("“Order list” is on the Built shelf. #47 built it.")).toBe("“Order list” is in Built. #47 built it.");
});

it("calls the processor in English as the pages do, and leaves what somebody wrote", () => {
  const says = (text: string) => worded(text);
  expect(says("CPU reached its limit: 4 cores of 4 cores. Nothing new starts")).toMatch(/^Processor reached/);
  expect(says("CPU needs at least one core")).toBe("Processor needs at least one core");
  expect(says("Raise CPU from 4 cores to 8 cores")).toBe("Raise processor from 4 cores to 8 cores");
  expect(says("Lead changed the limits: spend from $40 to $60, CPU from 4 cores to 8 cores")).toContain(
    ", processor from 4 cores",
  );
  // What this version writes stays as it is.
  const now = "Processor reached its limit: 4 cores of 4 cores. Nothing new starts";
  expect(says(now)).toBe(now);
  expect(says("The CPU graph from Monday is wrong")).toBe("The CPU graph from Monday is wrong");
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

  it("says that the account does not have a model", () =>
    says({
      "Ready. Starts when the Builder has a model of your account.": "已就绪。构建者有你账号可用的模型后开始。",
      "The usual model is not available for your account.": "你的账号无法使用常用模型。",
      "Waits for another model: claude-opus-5-6 is not available for your account":
        "等待更换模型：你的账号无法使用 claude-opus-5-6",
      "Lead is not answering: Waits for another model: claude-opus-5-6 is not available for your account. Its requests wait for you.":
        "负责人没有响应：等待更换模型：你的账号无法使用 claude-opus-5-6。它的请求正在等待你处理。",
      "The team needs another model": "团队需要更换模型",
      "Builder: claude-opus-5-6 is not available for your account. Choose another one in Factory › Team.":
        "构建者：你的账号无法使用 claude-opus-5-6。请在“工厂 › 团队”中选择其他模型。",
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
      "Processor passed 80 % of its limit: 7 cores of 8 cores": "处理器已超过限制的 80%：7 个核心，共 8 个核心",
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

  it("says why work of the person's own waits, and what the team takes from it", () =>
    says({
      "Your branch, 2 commits, 1 file not committed": "你的分支，2 个提交，1 个文件未提交",
      "You and Claude, 3 files not committed": "你和 Claude，3 个文件未提交",
      "Your pull request, 1 comment to answer": "你的拉取请求，1 条评论待回复",
      "It goes on from your 3 commits, in its own copy. Your branch stays as it is. 2 files you have not committed are not taken along.":
        "将在独立副本中从你的 3 个提交继续。你的分支保持不变。有 2 个尚未提交的文件不会带过去。",
      "It starts in its own copy. Your files stay as they are.": "将在独立副本中开始。你的文件保持不变。",
    }));

  it("says what was asked and answered about an overview", () =>
    says({
      "Shorter, please.": "请写短一些。",
      "Plainer words, please.": "请用更通俗的说法。",
      "More detail, please.": "请写得更详细。",
      "Shorter, please. Leave the prices out": "请写短一些。Leave the prices out",
      "Reworded. The facts are the same, and the old wording is one click away.":
        "已改写。事实不变，点击一下即可查看原来的措辞。",
      "The overview is written for where the work is now.": "概览已按目前的进展写好。",
      "Old overviews: #4 and #7. The work went on since they were written.":
        "旧的概览：#4、#7。概览写成后，工作又有了进展。",
    }));

  it("says whether work can be taken back from the team", () =>
    says({
      "The team has begun #4. Use Set Aside to stop it.": "团队已开始处理 #4。请使用“搁置”停止它。",
      "Nothing shows how #4 was before the team had it.": "没有记录显示团队接手之前 #4 是什么样。",
      "Taken back from the team": "已从团队收回",
    }));

  it("says what left the project", () =>
    says({
      "A comment was posted in ORD-733": "已在 ORD-733 中发布评论",
      "A pull request was opened for #12": "已为 #12 创建拉取请求",
      "ORD-733 was moved to Testing in Jira": "已在 Jira 中将 ORD-733 移至“Testing”",
    }));

  it("says what Health suggests and what became of it", () =>
    says({
      "The new rule is in effect: Prices are whole cents": "新规则已生效：Prices are whole cents",
      "The wording was changed: Prices\nWrite prices in cents.\nNever round them.":
        "措辞已更改：Prices\nWrite prices in cents.\nNever round them.",
      "3 Builders": "3 名构建者",
      "3 Builders can work at once.": "3 名构建者可以同时工作。",
      "Ignore test-results/": "忽略 test-results/",
      "Add `test-results/` to `.gitignore`, as its own commit with the next task.":
        "将 `test-results/` 添加到 `.gitignore`，随下一个任务作为单独的提交。",
      "Access to src/pay given back.": "已重新授予对 src/pay 的访问权限。",
    }));

  it("says what the review of the setup proposes", () =>
    says({
      "Add tests for src/orders": "为 src/orders 添加测试",
      "Repair 1 failing test": "修复 1 项未通过的测试",
      "It fails on main today, before anybody changed anything": "在任何人更改之前，今天在 main 上就未通过",
      "Urgent, and nobody has started it": "紧急，并且还没有人开始",
      "Card deposits is not in the plan": "Card deposits 不在计划中",
      "Listed in docs/plan.md": "列在 docs/plan.md 中",
      "docs/plan.md, line 12": "docs/plan.md，第 12 行",
      "same branch": "同一分支",
    }));

  it("says how the project is read, and what the Lead makes of it", () =>
    says({
      "Jira tickets, 12 of 40": "Jira 工单，12/40",
      "Finished work, 1 commit": "已完成的工作，1 个提交",
      "No commit or session names a Jira ticket, so there is nothing to look up":
        "没有提交或会话提到 Jira 工单，因此没有可查询的内容",
      "I am reading the project. What is under way comes onto the board as I find it, and it stays yours.":
        "我正在阅读此项目。我发现进行中的工作时会放到看板上，它仍归你所有。",
      "orders is built with .NET and React. Its 312 tests pass.":
        "orders 使用 .NET、React 构建。它的 312 项测试均已通过。",
      "Refuse late orders and Card deposits are one card now.":
        "Refuse late orders 和 Card deposits 现在是同一张卡片。",
      "I could not change this: only you change this, in the plan.": "我无法更改此项：此项只能由你在计划中更改。",
      "The project is made for .NET 9, and this computer has 8.0.404.": "此项目面向 .NET 9，而此计算机上有 8.0.404。",
      "You took Pull request 90 off Card deposits. Where does it belong?":
        "你已将 Pull request 90 从 Card deposits 中移除。它属于哪里？",
    }));

  it("says what the design book refuses, and what is wrong with its files", () =>
    says({
      "Only the capture changes what is built. Copy the frame to Coming Next and change it there.":
        "只有截取会更改已构建的内容。请将画框复制到“即将推出”，再在那里更改。",
      "#47 builds this design already.": "#47 已在构建此设计。",
      "“Tip at checkout” looks as drawn": "“Tip at checkout”与设计稿一致",
      "Build “Pay and tip” as drawn.": "按设计稿构建“Pay and tip”。",
      "2 things differ from the design.": "有 2 处与设计不同。",
      "One thing differs from the design.": "有 1 处与设计不同。",
      "Held beside its design. Nothing differs.": "已与设计对照，没有差异。",
      "This design is approved already.": "此设计已获批准。",
      "#47 has built this design already.": "#47 已构建此设计。",
      "Work has begun on #47.": "#47 的工作已开始。",
      "Choose an option first.": "请先选择一个方案。",
      "This approval is not known any more.": "此批准已不存在。",
      "You took it back.": "你已收回。",
      "Set #47 aside first.": "请先搁置 #47。",
      "Card form has no drawing yet.": "“Card form”还没有绘图。",
      "This page can't be read. Fix .openidea/design/next/checkout/page.json first.":
        "无法读取此页面。请先修复 .openidea/design/next/checkout/page.json。",
      "Git left a conflict in this file.": "Git 在此文件中留下了冲突。",
      ".openidea/design/book.json: Git left a conflict in this file.":
        ".openidea/design/book.json：Git 在此文件中留下了冲突。",
      "The drawing is 640 KB. At most 512 KB are shown.": "绘图为 640 KB，最多显示 512 KB。",
      'The frame "bar" has two states called "usual".': "画框“bar”有两个名为“usual”的状态。",
      "The design changed: Card form, Empty.": "设计已更改：Card form, Empty。",
      "“Add a Task from a Ticket” is on the Built shelf. #47 built it.":
        "“Add a Task from a Ticket”已进入“已构建”。由 #47 构建。",
    }));

  it("says why a start can be undone or not", () =>
    says({
      "The start can't be undone any more: Version 2 was made.": "已无法撤销启动：已创建版本 2。",
      "The start can't be undone any more: A comment was posted in ORD-733.":
        "已无法撤销启动：已在 ORD-733 中发布评论。",
      "The start can't be undone now: #4 is being pushed, and that may be done already.":
        "现在无法撤销启动：正在推送 #4，并且可能已经完成。",
      "The team's 2 copies of the project": "团队的 2 份项目副本",
    }));

  it("says where changes were saved, and what stays", () =>
    says({
      "Your changes were saved": "你的更改已保存",
      "3 uncommitted files in orders.worktrees/ORD-733 are saved to /data/Open IDEA/recovered/ORD-733.":
        "orders.worktrees/ORD-733 中 3 个未提交的文件已保存到 /data/Open IDEA/recovered/ORD-733。",
      "1 uncommitted file in orders.worktrees/ORD-733 is saved to /data/recovered/ORD-733. 2 uncommitted files in orders.worktrees/check-5 are saved to /data/recovered/check-5. These stay, because they may be yours: ord-806, docs/plan.md":
        "orders.worktrees/ORD-733 中 1 个未提交的文件已保存到 /data/recovered/ORD-733。orders.worktrees/check-5 中 2 个未提交的文件已保存到 /data/recovered/check-5。以下内容会保留，因为它们可能属于你：ord-806, docs/plan.md",
      "The file .openidea/workflow.toml": "文件 .openidea/workflow.toml",
      "The Jira site the start added to .openidea/workflow.toml": "启动时添加到 .openidea/workflow.toml 的 Jira 站点",
      "/work/orders.worktrees/try-4-B stays as it is, because it could not be saved: it has a commit that is on no branch":
        "/work/orders.worktrees/try-4-B 保持不变，因为无法保存其中的内容：其中有一个提交不在任何分支上",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: Git was told not to look at src/my menu.ts":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：Git 被设置为不检查 src/my menu.ts",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: fatal: bad object HEAD":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：fatal: bad object HEAD",
      // On a card, while the merge is tried again
      "/work/orders.worktrees/land-4 stays as it is, because it could not be saved: it changed while it was saved. It is tried again.":
        "/work/orders.worktrees/land-4 保持不变，因为无法保存其中的内容：保存期间内容发生了更改。正在重试。",
    }));

  it("says why the copy for a review stays as it is", () =>
    says({
      "It has changes of yours, so it was not moved to the newest push.": "其中有你的更改，因此没有移到最新推送。",
      "It has a commit of yours, so it was not moved to the newest push.": "其中有你的提交，因此没有移到最新推送。",
      "It is kept because it has changes of yours.": "已保留，因为其中有你的更改。",
      "It is kept because it has a commit of yours.": "已保留，因为其中有你的提交。",
      "It was made by the previous version and has no changes of yours.": "它由上一个版本创建，其中没有你的更改。",
      "It was made by the previous version and what is in it can't be told apart from your work, so it was not moved to the newest push.":
        "它由上一个版本创建，无法判断其中的内容是否属于你，因此没有移到最新推送。",
      "It is kept because it was made by the previous version and what is in it can't be told apart from your work.":
        "已保留，因为它由上一个版本创建，无法判断其中的内容是否属于你。",
      "It is kept because you have it open.": "已保留，因为你正打开它。",
    }));

  it("says that a secret in an earlier commit keeps it here, also on a card", () =>
    says({
      "An earlier commit on this branch holds a secret in src/pay.ts, line 4. Nothing was pushed or merged. Hand over again, so that the commits are made without it.":
        "此分支上较早的提交在 src/pay.ts 的第 4 行包含机密信息。没有推送或合并任何内容。请重新交接，以便创建不含机密信息的提交。",
      "An earlier commit on this branch holds a secret in its message. Nothing was pushed or merged. Hand over again, so that the commits are made without it.":
        "此分支上较早的提交在提交消息中包含机密信息。没有推送或合并任何内容。请重新交接，以便创建不含机密信息的提交。",
      "Putting right what went wrong: An earlier commit on this branch holds a secret in .env. Nothing was pushed or merged. Hand over again, so that the commits are made without it":
        "正在修正问题：此分支上较早的提交在 .env 中包含机密信息。没有推送或合并任何内容。请重新交接，以便创建不含机密信息的提交",
      "The factory can't see which commits this would send, so it can't look for secrets in them. Nothing was sent. Commit first, then send in a call of its own, from your workspace and with the folder and the branch written out.":
        "工厂无法看出这会发送哪些提交，因此无法检查其中是否有机密信息。没有发送任何内容。请先提交，再从你的工作区用单独的调用发送，并写明文件夹和分支。",
      "The author or the date of the commits holds a secret. Write it without.":
        "提交的作者或日期包含机密信息。请去掉后再写。",
    }));

  it("says every reason why a copy could not be saved", () =>
    says({
      "/work/orders.worktrees/try stays as it is, because it could not be saved: it is no checkout of its own":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：它不是独立的检出目录",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: src/menu.ts is in the middle of a merge":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：src/menu.ts 的合并尚未完成",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: the repository in libs/menu has changes":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：libs/menu 中的仓库有更改",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: the patch does not have all of src/menu.ts":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：补丁没有包含 src/menu.ts 的全部更改",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: the copy of src/menu.ts is not the same":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：src/menu.ts 的副本与原文件不一致",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: /work/orders.worktrees/try/pipe is no file that can be copied":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：/work/orders.worktrees/try/pipe 不是可以复制的文件",
      "/work/orders.worktrees/try stays as it is, because it could not be saved: /data/recovered/my menu is a link and can't be copied here":
        "/work/orders.worktrees/try 保持不变，因为无法保存其中的内容：/data/recovered/my menu 是链接，无法在此复制",
    }));

  it("says where a folder of an earlier hand-over is, with its path as it was given", () =>
    says({
      "A temporary folder for the commits could not be saved file by file, so all of it was moved to /data/Open IDEA/recovered/commit-4.":
        "用于创建提交的临时文件夹无法逐个文件保存，因此已将它整个移到 /data/Open IDEA/recovered/commit-4。",
      "The folder /work/orders.worktrees/commit-4 is left over from earlier commits and could not be moved to /data/recovered: /work/orders.worktrees/commit-4/pipe can't be copied. Move it somewhere else yourself, then try again.":
        "文件夹 /work/orders.worktrees/commit-4 是之前创建提交时留下的，无法移到 /data/recovered：无法复制 /work/orders.worktrees/commit-4/pipe。请自行将它移到别处，然后重试。",
      "The merge with the project's branch can't be made anew.\nfatal: refusing to merge":
        "无法重新创建与项目分支的合并。\nfatal: refusing to merge",
    }));

  it("says that the Jira site has to be added by hand", () =>
    says({
      'The Jira site was not added to .openidea/workflow.toml, because the file changed before that was done. Until it is there, the board reads no tickets from Jira. Add this at the end of the file:\n\n```toml\n[jira]\nbase_url = "https://jira.example.test"\nproject = "ORD"\n```':
        '未将 Jira 站点添加到 .openidea/workflow.toml，因为在添加之前文件已更改。添加之前，看板不会从 Jira 读取工单。请在文件末尾添加以下内容：\n\n```toml\n[jira]\nbase_url = "https://jira.example.test"\nproject = "ORD"\n```',
    }));

  it("says what keeps finished work from being merged", () =>
    says({
      "#4 has no candidate B": "#4 没有候选 B",
      "The branch main does not exist": "分支 main 不存在",
      "What could not be merged": "无法合并的内容",
      "Play tests on the merged result": "对合并结果的试玩测试",
      "exit code 1, on the merged result": "退出代码 1，针对合并后的结果",
      "it conflicts with what landed on main meanwhile, in src/a.ts, src/b.ts. Merge main into your branch and solve it there":
        "它与期间合并到 main 的内容冲突，涉及 src/a.ts、src/b.ts。请将 main 合并到你的分支，并在那里解决",
      "“orders” does not hold any more (slow)": "“orders”不再成立（slow）",
      "“orders” does not hold any more (slow), and 3 more": "“orders”不再成立（slow），另有 3 项",
      "The commit of candidate B is gone": "候选 B 的提交已不存在",
      "The branch already has everything in this candidate": "分支已包含此候选的全部内容",
      "Git could not merge it: exit status 1": "Git 无法合并：exit status 1",
      "main moved while the merge was tested. It is merged again.": "测试合并期间 main 有了新提交。正在重新合并。",
      "You are in the middle of a merge or rebase on main. The version waits until that is finished.":
        "你在 main 上的合并或变基尚未完成。此版本会等到它完成。",
      "You have changes in src/a.ts, src/b.ts that are not committed, and this version changes the same files. Commit them or put them aside, and it lands. Nothing was changed.":
        "src/a.ts、src/b.ts 中有你尚未提交的更改，而此版本也更改了这些文件。提交或先收起这些更改后，此版本就会合并。没有更改任何内容。",
      "You have changes in src/a.ts, src/b.ts and 3 more that are not committed, and this version changes the same files. Commit them or put them aside, and it lands. Nothing was changed.":
        "src/a.ts、src/b.ts 和另外 3 个文件中有你尚未提交的更改，而此版本也更改了这些文件。提交或先收起这些更改后，此版本就会合并。没有更改任何内容。",
    }));

  it("says what is kept of versions, and why going back has to wait", () =>
    says({
      "Git can't be started: exit status 1": "无法启动 Git：exit status 1",
      "git ended with exit status 1": "Git 异常结束：exit status 1",
      "The landed commit is no longer in the repository": "已合并的提交已不在仓库中",
      "The candidate is no longer in the repository": "该候选已不在仓库中",
      "The branch is no longer in the repository": "该分支已不在仓库中",
      "Version 3 already is another commit (ab12cd3)": "版本 3 已是另一个提交（ab12cd3）",
      "Version 3 is not kept in this repository": "此仓库未保留版本 3",
      "Version 3 is not kept here": "此处未保留版本 3",
      "Version 3 can't be read: exit status 1": "无法读取版本 3：exit status 1",
      "Version 3 is no longer in the repository": "版本 3 已不在仓库中",
      "There is no version 3": "没有版本 3",
      "“orders” was answered. What was published stays published": "“orders”已得到回答。已发布的内容不会撤回",
      "Data already changed by src/a.ts, src/b.ts stays as it is": "src/a.ts、src/b.ts 已更改的数据保持不变",
      "Data already changed by src/a.ts, src/b.ts and 3 more stays as it is":
        "src/a.ts、src/b.ts 和另外 3 个文件已更改的数据保持不变",
      "orders of #4 keeps its state in Jira": "#4 的 orders 在 Jira 中保持原状态",
      "The product already is as it was in version 3": "产品已经与版本 3 相同",
      "main is in the middle of a cherry-pick. Finish it, then go back.":
        "main 上的拣选尚未完成。请先完成它，然后再返回。",
      "You have changes in src/a.ts, src/b.ts that are in no commit, and going back would replace them. Commit them or put them aside, then go back again. Nothing was changed.":
        "src/a.ts、src/b.ts 中有你尚未提交的更改，返回旧版本会覆盖它们。请提交或先收起这些更改，然后再次返回。没有更改任何内容。",
      "You have changes in src/a.ts, src/b.ts and 3 more that are in no commit, and going back would replace them. Commit them or put them aside, then go back again. Nothing was changed.":
        "src/a.ts、src/b.ts 和另外 3 个文件中有你尚未提交的更改，返回旧版本会覆盖它们。请提交或先收起这些更改，然后再次返回。没有更改任何内容。",
      "/data/orders is not in a Git repository": "/data/orders 不在 Git 仓库中",
      "The project is not in a Git repository": "项目不在 Git 仓库中",
      "No commit of #4 is left in the repository": "仓库中已没有 #4 的提交",
      "main is open in another folder, so this copy is on no branch.":
        "main 已在另一个文件夹中打开，因此此副本不在任何分支上。",
      "The branch is as it was left. Version 3 is commit ab12cd3.": "分支保持离开时的状态。版本 3 是提交 ab12cd3。",
      "Dependencies are not installed. The code can be read and edited; running it needs the install.":
        "尚未安装依赖项。可以阅读和编辑代码；运行前需要先安装。",
      "#4 does not exist": "#4 不存在",
      "Candidate B is no longer in the repository": "候选 B 已不在仓库中",
      "#4 has no worktree": "#4 没有工作树",
      "The diff has 3 MB. Compare the commits ab12cd3 and ef56ab7 instead.":
        "差异有 3 MB。请改为比较提交 ab12cd3 和 ef56ab7。",
      "The diff has 3 MB. Open the files instead.": "差异有 3 MB。请改为打开文件。",
      "This folder is not in the project's repository": "此文件夹不在项目的仓库中",
      "There is no such edit": "没有这样的编辑",
      "The folder of this edit is gone": "此编辑所在的文件夹已不存在",
      "These changes were committed or undone since": "这些更改之后已被提交或撤销",
      "You edited 2 files: src/a.ts, src/b.ts": "你编辑了 2 个文件：src/a.ts、src/b.ts",
    }));

  it("says who runs the factory, and whether it goes on in the background", () =>
    says({
      "The factory was turned off.": "工厂已关闭。",
      "orders on this computer runs the factory of this project (its record is in /data/orders). Open the project there, or turn its factory off there first.":
        "此计算机上的 orders 正在运行此项目的工厂（记录位于 /data/orders）。请在那里打开项目，或先在那里关闭工厂。",
      "Open a project folder to use a factory": "打开项目文件夹以使用工厂",
      "OpenIDEA is closing": "OpenIDEA 正在关闭",
      "The host is closing": "主机正在关闭",
      "The factory is closing": "工厂正在关闭",
      "The factory is stopping": "工厂正在停止",
      "This project already has a factory": "此项目已有工厂",
      "The factory is paused, so there is nothing to keep running": "工厂已暂停，因此没有需要继续运行的内容",
      "No task can go on now, so there is nothing to keep running": "目前没有任务可以继续，因此没有需要继续运行的内容",
      "The server ends when you disconnect, because it is set not to stay on for automations":
        "断开连接时服务器会停止，因为它未设置为为自动化保持运行",
      "The server goes on when you disconnect.": "断开连接后服务器会继续运行。",
      "Goes on in the background until you open OpenIDEA again, log out or restart the computer.":
        "在后台继续运行，直到你再次打开 OpenIDEA、注销或重启计算机。",
      "OpenIDEA did not start in the background (exit status 1). The factory stops when you quit.":
        "OpenIDEA 未能在后台启动（exit status 1）。退出时工厂会停止。",
      "OpenIDEA started in the background but did not take on this factory. The factory stops when you quit.":
        "OpenIDEA 已在后台启动，但没有接管此工厂。退出时工厂会停止。",
      "Added by you": "由你添加",
      "Open the project on orders to run its factory there": "在 orders 上打开项目，以便在那里运行工厂",
      "This proof is no longer on this computer": "此证明已不在此计算机上",
      "This run is no longer on this computer": "此运行记录已不在此计算机上",
      "The file is larger than 25 MB. Add a smaller one, or name its path in the message.":
        "文件大于 25 MB。请添加较小的文件，或在消息中写明其路径。",
      "The file did not arrive whole. Add it again.": "文件没有完整传到。请重新添加。",
      "The file is empty": "文件为空",
      "Another OpenIDEA runs this factory. This window follows it; make changes there, or close it first.":
        "另一个 OpenIDEA 正在运行此工厂。此窗口只跟随显示；请在那里更改，或先关闭它。",
      "The factory is still open. Pause it and close it, then turn it off.":
        "工厂仍处于打开状态。请先暂停并关闭它，然后再停用。",
      "Work is under way on #4 and #5. Pause the factory first, so that it is saved.":
        "#4、#5 的工作正在进行。请先暂停工厂，以便保存工作。",
      "No earlier factory is kept here": "此处没有保留以前的工厂",
      "Another tool runs this project. The board only shows it, so nothing can be changed here.":
        "此项目由另一个工具运行。看板仅用于显示，因此无法在此更改。",
    }));

  it("says what a cleanup removes, and why it leaves the rest", () =>
    says({
      "Only the person removes saved uncommitted files.": "只有你能移除已保存的未提交文件。",
      "Mostly build and test output, saved more than 14 days ago": "主要是构建和测试输出，保存已超过 14 天",
      "It can't be removed now: slow": "现在无法移除：slow",
      "Runnable copy of version 3": "版本 3 的可运行副本",
      "#4 is not done": "#4 尚未完成",
      "It has uncommitted work": "其中有未提交的工作",
      "It has uncommitted work (Builder 1 worked in it)": "其中有未提交的工作（构建者 1 在其中工作过）",
      "#4 is done and version 3 holds all of its files": "#4 已完成，版本 3 包含其全部文件",
      "Builder 1 works in it": "构建者 1 正在其中工作",
      "You have it open": "你正打开它",
      "B runs in it": "B 正在其中运行",
      "It could not be checked: exit status 1": "无法检查：exit status 1",
      "It is not one of the factory's own folders": "它不是工厂自己的文件夹",
      "#4 did not become a version": "#4 没有成为版本",
      "#4 uses it too": "#4 也在使用它",
      "Git does not know it as a worktree of this project": "Git 不认为它是此项目的工作树",
      "It is a checkout of its own": "它是独立的检出目录",
      "It is locked in Git": "它在 Git 中被锁定",
      "The worktree can't be read": "无法读取工作树",
      "A merge or rebase in it is not finished": "其中的合并或变基尚未完成",
      "It has submodules checked out": "其中检出了子模块",
      "Version 3 is not kept in the repository yet": "仓库尚未保留版本 3",
      "It holds commits that are on no branch": "其中有不在任何分支上的提交",
      "It holds a file that Git ignores and exists nowhere else: orders":
        "其中有一个被 Git 忽略且别处没有的文件：orders",
      "Made again by the next build or install": "下次构建或安装时会重新生成",
      "It can be built again from its commit": "可以从其提交重新构建",
      "In use by 3 worktree": "3 个工作树正在使用",
      "Filled again when it is needed": "需要时会重新填充",
      "Compressed. Nothing of it is lost": "已压缩，没有丢失任何内容",
      "Transcript B": "对话记录 B",
      "Saved temporary copy orders": "已保存的临时副本 orders",
      "Saved uncommitted files orders": "已保存的未提交文件 orders",
      "Saved uncommitted files": "已保存的未提交文件",
      "You chose to remove what was saved more than 30 days ago": "你选择了移除保存超过 30 天的内容",
      "They may be your work, so only you remove them: /data/orders":
        "它们可能是你的工作，因此只能由你移除：/data/orders",
      "Removed by a cleanup once older than 14 days: /data/orders": "超过 14 天后由清理移除：/data/orders",
      "3 saved temporary copy": "3 个已保存的临时副本",
      "Every message, 3 in all": "全部消息，共 3 条",
      "The recovery point on main": "main 上的恢复点",
      "With every commit on it": "包含其上的所有提交",
      "Conversation of #4": "#4 的对话",
      "Proof of #4": "#4 的证明",
    }));

  it("says why a review, a ticket or a setup is refused", () =>
    says({
      "Pull request 3 is yours. Somebody else has to review it.": "拉取请求 3 是你的，需要由其他人审查。",
      "Pull request 3 is closed already.": "拉取请求 3 已关闭。",
      "The review is being sent. Try again in a moment.": "正在发送审查。请稍后重试。",
      "This review was sent. Write on the pull request instead.": "此审查已发送。请改为在拉取请求上撰写。",
      "The pull request has not been read yet": "尚未读取此拉取请求",
      "This comment is no longer among the drafts": "此评论已不在草稿中",
      "This comment is on the pull request already": "此评论已在拉取请求上",
      "The commit ab12cd3 could not be fetched": "无法获取提交 ab12cd3",
      "The project's origin is not an Azure DevOps repository: pull requests are opened there":
        "项目的 origin 不是 Azure DevOps 仓库，而拉取请求需要在那里创建",
      "No Jira site is set: add [jira] base_url to .openidea/workflow.toml or set a token in Settings › Version Control › Jira":
        "未设置 Jira 站点：请在 .openidea/workflow.toml 中添加 [jira] base_url，或在“设置 › 版本控制 › Jira”中设置令牌",
      "ORD-733 was not moved in Jira: exit status 1": "未在 Jira 中移动 ORD-733：exit status 1",
      "ORD-733 could not be found in Jira. Check the key and try again.":
        "在 Jira 中找不到 ORD-733。请检查编号后重试。",
      "ORD-733 is not back in Testing in Jira yet.": "ORD-733 在 Jira 中尚未恢复为 Testing。",
      "This comment is not there any more.": "此评论已不存在。",
      "#4 has no pull request.": "#4 没有拉取请求。",
      "#4 has no pull request yet.": "#4 还没有拉取请求。",
      "It is being posted now.": "正在发布。",
      "No setup is open for this project": "此项目没有打开的设置",
      "The factory was already started from this review": "工厂已从此次审查启动",
      "The project is still being read": "仍在读取项目",
      "A card needs a name": "卡片需要名称",
      "Pick a folder or file": "请选择文件夹或文件",
      "That file may hold secrets, so it is not read": "该文件可能包含机密信息，因此不会读取",
      "The team needs at least one Builder and one Tester": "团队至少需要一名构建者和一名测试者",
      "Pick a folder inside it. All of it is too much to read": "请选择其中的一个文件夹。全部内容过多，无法读取",
      "The project itself is read already": "项目本身已被读取",
      "No agent is installed on this computer": "此计算机上没有安装智能体",
    }));

  it("says that a card is finished only where the host refuses, which it does without a full stop", () => {
    says({ "Refuse late orders is finished already": "Refuse late orders 已经完成" });
    expect(worded("The menu is finished already.")).toBe("The menu is finished already.");
  });

  it("says why a step failed after one try", () =>
    says({
      "The work could not be started: Memory is full: 12 of 12 GB is in use.":
        "工作无法启动：内存已满：已使用 12 GB，共 12 GB。",
      "The work could not be started, 3 times in a row: The port is taken": "工作连续 3 次无法启动：The port is taken",
      "Merging it failed: The commit of candidate B is gone": "合并失败：候选 B 的提交已不存在",
      "Opening the pull request failed: The port is taken": "创建拉取请求失败：The port is taken",
      "Pushing to the pull request failed: The port is taken": "推送到拉取请求失败：The port is taken",
    }));

  it("says why a module can't run in a worktree, and what was not built", () =>
    says({
      "This module can not run in ORD-733: only Maven modules, and Gradle modules that OpenIDEA builds itself, run in a worktree. Run it in the project, or open that folder as a project.":
        "此模块无法在 ORD-733 中运行：在工作树中只能运行 Maven 模块，以及由 OpenIDEA 自行构建的 Gradle 模块。请在项目中运行，或将该文件夹作为项目打开。",
      "This module can not run in ORD-733: services/orders does not exist there. Run it in the project, or open that folder as a project.":
        "此模块无法在 ORD-733 中运行：那里没有 services/orders。请在项目中运行，或将该文件夹作为项目打开。",
      "This module can not run in ORD-733: it could not be built there (exit code 1). Run it in the project, or open that folder as a project.":
        "此模块无法在 ORD-733 中运行：无法在那里构建（退出代码 1）。请在项目中运行，或将该文件夹作为项目打开。",
      "This module can not run in ORD-733: Maven did not tell its class path (exit code 1). Run it in the project, or open that folder as a project.":
        "此模块无法在 ORD-733 中运行：Maven 没有给出它的类路径（退出代码 1）。请在项目中运行，或将该文件夹作为项目打开。",
      "The output folder ../orders/out leads out of the worktree. Nothing was built.":
        "输出文件夹 ../orders/out 指向工作树之外。没有构建任何内容。",
    }));

  it("says where a secret in earlier work is", () =>
    says({
      "An earlier commit on the branch factory/2 holds a secret in src/order.ts, line 1. Nothing was pushed. Send only your own branch, or wait until the work on the branch factory/2 is handed over again without the secret.":
        "分支 factory/2 上较早的提交在 src/order.ts 的第 1 行包含机密信息。没有推送任何内容。请只发送你自己的分支，或等待分支 factory/2 上的工作在去除机密信息后重新交接。",
      "An earlier commit on the branch factory/2 holds a secret in its message. Nothing was pushed. Send only your own branch, or wait until the work on the branch factory/2 is handed over again without the secret.":
        "分支 factory/2 上较早的提交在提交消息中包含机密信息。没有推送任何内容。请只发送你自己的分支，或等待分支 factory/2 上的工作在去除机密信息后重新交接。",
      "An earlier commit on the tag v1.2 holds a secret in src/order.ts, line 1. Nothing was pushed. Send only your own branch, or wait until the work on the tag v1.2 is handed over again without the secret.":
        "标签 v1.2 上较早的提交在 src/order.ts 的第 1 行包含机密信息。没有推送任何内容。请只发送你自己的分支，或等待标签 v1.2 上的工作在去除机密信息后重新交接。",
      "An earlier commit on the tag v1.2 holds a secret in its message. Nothing was pushed. Send only your own branch, or wait until the work on the tag v1.2 is handed over again without the secret.":
        "标签 v1.2 上较早的提交在提交消息中包含机密信息。没有推送任何内容。请只发送你自己的分支，或等待标签 v1.2 上的工作在去除机密信息后重新交接。",
      "An earlier commit on HEAD~1 holds a secret in src/order.ts, line 1. Nothing was pushed. Send only your own branch, or wait until the work on HEAD~1 is handed over again without the secret.":
        "HEAD~1 上较早的提交在 src/order.ts 的第 1 行包含机密信息。没有推送任何内容。请只发送你自己的分支，或等待 HEAD~1 上的工作在去除机密信息后重新交接。",
      "An earlier commit on HEAD~1 holds a secret in its message. Nothing was pushed. Send only your own branch, or wait until the work on HEAD~1 is handed over again without the secret.":
        "HEAD~1 上较早的提交在提交消息中包含机密信息。没有推送任何内容。请只发送你自己的分支，或等待 HEAD~1 上的工作在去除机密信息后重新交接。",
    }));

  it("says what was read for the setup", () =>
    says({
      "12 documents": "12 个文档",
      "12 documents. 3 more were not read": "12 个文档。另有 3 个未读取",
      "12 documents, 3 notes. 2 more documents were not read. 1 file was not read because of size":
        "12 个文档，3 条备注。另有 2 个文档未读取。1 个文件因过大而未读取",
      "4 notes. 2 files were not read because of size. 1 file with secrets left closed":
        "4 条备注。2 个文件因过大而未读取。1 个包含机密信息的文件未打开",
      "3 checkouts": "3 个检出目录",
      "3 checkouts, 1 with work that is not committed. Not readable: orders-old, orders-try":
        "3 个检出目录，其中 1 个有未提交的工作。无法读取：orders-old、orders-try",
      "Tickets of another repository left the board, 47 in all, because nothing says they are yours. The setup as it was is kept in /data/orders/setup-before-cards-left.json. To get them back, quit OpenIDEA, copy that file over setup.json beside it and open the project again. They then stay until the tickets are read again.":
        "来自另一个仓库的 47 个工单已离开看板，因为没有任何信息表明它们与你有关。原来的设置保存在 /data/orders/setup-before-cards-left.json。如需恢复，请退出 OpenIDEA，用该文件覆盖同一文件夹中的 setup.json，然后重新打开项目。之后它们会保留，直到再次读取工单。",
      "The project is not in Git yet": "项目尚未使用 Git",
      "No test command and no automatic build were found": "没有找到测试命令和自动构建",
      "2 commands, 1 automatic build": "2 条命令，1 个自动构建",
      "There are no commits yet": "尚无提交",
      "40 commits": "40 个提交",
      "40 commits. 12 older ones were not read": "40 个提交。12 个较早的未读取",
      "9 sessions": "9 个会话",
      "9 sessions. 2 without a readable transcript, so only the dates are known":
        "9 个会话。2 个没有可读的对话记录，因此只知道日期",
      "12 tickets": "12 个工单",
      "12 tickets, the newest ones. Older ones were not read.": "12 个最新的工单。较早的未读取。",
      "Codex read the findings. Only what they back up is used.": "Codex 已阅读这些发现。只采用有依据的内容。",
      "Codex's answer could not be used. The cards come from the records alone.":
        "Codex 的回答无法使用。卡片仅根据记录生成。",
      "The agent took too long. The goal is your sentence as it is. Edit the plan to say it in more lines.":
        "智能体用时过长。目标就是你写的原句。可编辑计划，写得更详细。",
      "The agent could not answer: the line was cut. Titles come from commits and tickets as they are, and who uses it is not worked out.":
        "智能体无法回答：the line was cut。标题直接取自提交和工单，且没有分析谁会使用它。",
      "The agent's usage limit is reached": "已达到智能体的用量限制",
      "The agent asked for more than it may do": "智能体请求的操作超出了允许范围",
      "GitHub's command line tool (gh) is not installed here": "这里未安装 GitHub 命令行工具（gh）",
      "Not signed in to Jira here": "此处未登录 Jira",
      "Not signed in to Azure DevOps here": "此处未登录 Azure DevOps",
      "The project is not on GitHub": "项目不在 GitHub 上",
      "GitHub's answer: expected value": "GitHub 的回答：expected value",
      "git log failed": "git log 失败",
      "docs/old notes can't be opened: No such file": "无法打开 docs/old notes：No such file",
      "docs/keys may hold secrets, so it is not read": "docs/keys 可能包含机密信息，因此不读取",
      "Quipu manages this project": "此项目由 Quipu 管理",
      "example/orders, read only. Quipu manages this project.": "example/orders，只读。此项目由 Quipu 管理。",
    }));

  it("says where a card of the setup comes from", () =>
    says({
      "Worktree card-deposits, 3 commits": "工作树 card-deposits，3 个提交",
      "Branch feature/card-deposits": "分支 feature/card-deposits",
      "12 older commits, not read one by one": "12 个较早的提交，未逐个读取",
      "An open item in docs/todo.md": "docs/todo.md 中的未完成事项",
      "2 notes in the code, first src/order.ts:12 “Check the total, then save”":
        "代码中的 2 条备注，第一条位于 src/order.ts:12：“Check the total, then save”",
      "Codex session “Card deposits, first try”, 1 commit, no transcript":
        "Codex 会话“Card deposits, first try”，1 个提交，没有对话记录",
      "Jira ORD-733, 3 commits, 2 passing tests recorded": "Jira ORD-733，3 个提交，记录了 2 个通过的测试",
      "GitHub pull request #12": "GitHub 拉取请求 #12",
      "Azure DevOps issue #12": "Azure DevOps 议题 #12",
      "3 commits; Jira ORD-733, two cards merged": "3 个提交；Jira ORD-733，由两张卡片合并",
      "3 commits; Jira ORD-733, two cards merged; Branch menu, two cards merged":
        "3 个提交；Jira ORD-733，由两张卡片合并；分支 menu，由两张卡片合并",
      "3 commits, part of a conversation about more than one thing": "3 个提交，属于涉及多件事的对话",
      "split from Card deposits by you": "由你从“Card deposits”拆分",
    }));

  it("says how a recorded run ended", () =>
    says({
      passed: "已通过",
      "failed · 3.2 s": "失败 · 3.2 秒",
      "recorded · 12.0 s": "已记录 · 12.0 秒",
      "commit 1a2b3c4": "提交 1a2b3c4",
      "exit code 1 · on the merged result": "退出代码 1 · 针对合并后的结果",
      "stopped after 10 minutes": "10 分钟后停止",
    }));

  it("says why the person is refused", () =>
    says({
      "There is no such message": "没有这条消息",
      "The message is empty": "消息为空",
      "This request is not in the record": "记录中没有此请求",
      "The message it answers is gone": "所回复的消息已不存在",
      "An answer belongs in the conversation of its question": "回答应写在提出问题的对话中",
      "Only its author can change a message.": "只有作者能更改消息。",
      "This is a record, not a message. It stays as it was.": "这是一条记录，不是消息。它保持原样。",
      "This request is already settled.": "此请求已处理完毕。",
      "It is already with them.": "已经交给对方了。",
      "A task needs a title": "任务需要标题",
      "#4 is already called “Card deposits”. Write in its conversation instead.":
        "#4 已使用名称“Card deposits”。请改为在它的对话中留言。",
      "#4 has changed since you read it (revision 3, you have 2). Read it again.":
        "#4 在你阅读之后已更改（当前修订版 3，你的是 2）。请重新阅读。",
      "#4 is not in Planned any more. Read the board again.": "#4 已不在“已计划”中。请重新查看看板。",
      "#4 is named twice": "#4 出现了两次",
      "Planned was put in another order since. Order it as you want it now.":
        "“已计划”的顺序此后已更改。请按你现在的想法重新排序。",
      "A task can't be linked to itself": "任务不能链接到自身",
      "#4 and #5 would wait for each other": "#4 和 #5 会互相等待",
      "#4 and #5 would belong to each other": "#4 和 #5 会互相从属",
      "There is no such link": "没有这个链接",
      "The message it comes from is gone": "来源消息已不存在",
      "Every place in Building is taken.": "“正在构建”已没有空位。",
      "Every place in Testing is taken.": "“测试”已没有空位。",
      "#4 is kept for Builder 2.": "#4 为构建者 2 保留。",
      "#4 is not planned.": "#4 不在计划中。",
      "Nobody is called Tester 3": "没有名为 Tester 3 的成员",
      "Builder 1 does not test. Name a Tester.": "构建者 1 不负责测试。请指定一名测试者。",
      "Tester 1 does not build. Name a Builder.": "测试者 1 不负责构建。请指定一名构建者。",
      "#4 has no candidate to test.": "#4 没有可测试的候选。",
      "#4 waits for its pull request. Comments on it start a new round.":
        "#4 正在等待其拉取请求。在其中发表评论会开始新的一轮。",
      "#4 is done. Say what to change to start a new round.": "#4 已完成。说明要更改什么，即可开始新的一轮。",
      "Nobody works on #4 now.": "现在没有人处理 #4。",
      "#4 is done. Go back to an earlier version instead.": "#4 已完成。请改为返回较早的版本。",
      "#4 is done. Reopen it when the person asks.": "#4 已完成。在你要求时才会重新打开。",
      "Nothing is built for #4 yet.": "尚未为 #4 构建任何内容。",
      "#4 has no check Z": "#4 没有检查 Z",
      "#4 has no checks to run.": "#4 没有可运行的检查。",
      "#4 waits for an answer first.": "#4 先要等待回答。",
      "Candidate B came back and is being put right. The next one is checked again.":
        "候选 B 已退回，正在修正。下一个候选会重新检查。",
      "#4 is not being tested now.": "#4 现在没有在测试。",
      "#4 has no candidate that passed every check.": "#4 没有通过全部检查的候选。",
      "#4 waits for the person's answer. Nobody else can keep it.": "#4 正在等待你回答。其他人无法保留它。",
      "Candidate B of #4 is not the newest one any more.": "#4 的候选 B 已不是最新的。",
      "#4 has nothing to merge by hand.": "#4 没有需要手动合并的内容。",
      "#4 has nothing to look at yet. Write in its conversation instead.":
        "#4 还没有可查看的内容。请改为在它的对话中留言。",
      "The comments are empty": "评论为空",
      "A comment is placed outside the picture": "有一条评论位于图片之外",
      "Say what to change": "请说明要更改什么",
      "There is no such comment": "没有这条评论",
      "This message is not placed on the result": "这条消息没有标在结果上",
      "The check is empty": "检查为空",
      "The comment it comes from is gone": "来源评论已不存在",
      "There is no such edit": "没有这样的编辑",
      "#4 never had a workspace.": "#4 从未有过工作区。",
      "In pull request mode Version 3 comes back through a revert pull request. Revert it in Azure DevOps; the factory sees the merge like any other.":
        "在拉取请求模式下，版本 3 需通过还原拉取请求恢复。请在 Azure DevOps 中还原；工厂会像对待其他合并一样识别它。",
      "Version 3 is the current one.": "版本 3 就是当前版本。",
      "Going back to a version is already under way.": "已经在返回某个版本。",
      "In this project work lands through its pull request. #4 gets one when the person agrees.":
        "在此项目中，工作通过拉取请求合并。你同意后会为 #4 创建一个。",
      "Only the member it is addressed to can do that.": "只有收到它的成员能这样做。",
      "This record is the Lead's.": "这份记录属于负责人。",
      "This is how the team answers. Reply to the comment instead.": "这是团队的回答方式。请改为回复评论。",
      "Only an independent Tester can pass a check, with a recorded run. Ask with @Tester.":
        "只有独立的测试者能凭记录的运行使检查通过。请用 @Tester 提出。",
      "The Reviewer drafts. Add a comment of your own instead.": "草稿由审查者撰写。请改为添加你自己的评论。",
      "Members take and hand over tasks. Assign the task, or say what to change in its conversation.":
        "任务由成员领取和交接。请分配任务，或在它的对话中说明要更改什么。",
      "The Lead closes the goal with what proves it. Change the plan if you want something else.":
        "负责人会凭证明结束目标。如果你想要别的结果，请更改计划。",
      "Builder 1 built it": "构建者 1 构建了它",
      "Builder 1 changed files for it": "构建者 1 为它更改了文件",
      "Builder 1 built it, so someone else checks it.": "构建者 1 构建了它，因此由其他人检查。",
      "“order.log” is not a file the factory recorded.": "“order.log”不是工厂记录的文件。",
      "Builder 1 works on something else first.": "构建者 1 先处理其他工作。",
      "Builder 1 is busy on #4, Builder 2 is not answering. Name somebody free, or wait.":
        "构建者 1 正忙于 #4、构建者 2 没有响应。请指定空闲的成员，或等待。",
      "Builder 1 is busy on #4, Builder 2 is not answering.": "构建者 1 正忙于 #4，构建者 2 没有响应。",
    }));

  it("says which kind the project is now, one of its own by the name it has", () =>
    says({
      "This project is “Web app” now. It was “Game”.": "此项目现在是“Web 应用”，之前是“游戏”。",
      "This project is “Firmware” now. It was “Service”.": "此项目现在是“Firmware”，之前是“服务”。",
      "The person corrected what kind of software this is: it is “Service” now, not “Web app”.":
        "你更正了这个软件的类型：现在是“服务”，不是“Web 应用”。",
    }));

  it("says which branch the factory works from now, and what a task begun before does", () =>
    says({
      "The factory works from `next` now, not from `main`.": "工厂现在基于 `next` 工作，不再基于 `main`。",
      "The factory works from `next` now, not from `main`. New work starts there and lands there. A task with work of its own finishes on its branch.":
        "工厂现在基于 `next` 工作，不再基于 `main`。新工作从那里开始，也合并到那里。已有自己改动的任务在原来的分支上完成。",
      "Started over from `next`: it had nothing of its own yet.": "已从 `next` 重新开始：它还没有自己的改动。",
      "`factory/43` is the branch of #43.": "`factory/43` 是 #43 的分支。",
      "Version 3 is on `main`, and the factory works from `next` now.":
        "版本 3 在 `main` 上，而工厂现在基于 `next` 工作。",
      "The branch nowhere does not exist": "分支 nowhere 不存在",
    }));

  it("says what the work writes into a conversation and on a card", () =>
    says({
      "#4 is being merged right now. Try again when it is done.": "#4 正在合并。请在完成后重试。",
      "3 tests ran after this, and 5 before it. If tests were not meant to go, add a task that brings them back.":
        "此后运行了 3 个测试，之前为 5 个。如果测试不应减少，请添加任务将其恢复。",
      "No tests were counted after this, and 5 before it. Look at what happened to the project's tests.":
        "此后没有统计到测试，之前为 5 个。请查看项目的测试发生了什么。",
      "`pnpm test` failed and then passed on the same result. A test that can't be relied on hides real faults: consider a task that makes it steady.":
        "`pnpm test` 对同一结果先未通过，后又通过。不可靠的测试会掩盖真正的问题：可考虑添加任务使其稳定。",
      "main changed the same lines as pull request 12. Merge main into your branch, solve it there and hand it over again.":
        "main 与拉取请求 12 更改了相同的行。请将 main 合并到你的分支，在那里解决冲突，然后重新交接。",
      "@Builder main changed the same lines as #4. Merge main into your branch, solve it there and hand it over again. The lines are in src/order.ts.":
        "@Builder main 与 #4 更改了相同的行。请将 main 合并到你的分支，在那里解决冲突，然后重新交接。这些行位于 src/order.ts。",
      "@Builder The person brought main and #4 together in its worktree. Commit what is not committed yet, see that both still do what they should, and hand it over again.":
        "@Builder 你已在它的工作树中将 main 与 #4 合并。请提交尚未提交的内容，确认两者仍正常工作，然后重新交接。",
      "@Builder main changed the same lines as #4. Merge main into your branch, solve it there and hand it over again. Where both changed the same lines, keep what main has.":
        "@Builder main 与 #4 更改了相同的行。请将 main 合并到你的分支，在那里解决冲突，然后重新交接。双方更改了相同的行时，保留 main 的内容。",
      "@Builder main changed the same lines as #4. Merge main into your branch, solve it there and hand it over again. Where both changed the same lines, keep what #4 has.":
        "@Builder main 与 #4 更改了相同的行。请将 main 合并到你的分支，在那里解决冲突，然后重新交接。双方更改了相同的行时，保留 #4 的内容。",
      "2 comments on the running result.": "对运行结果的 2 条评论。",
      "2 files by hand, +4 −1: src/a.ts, src/b.ts": "手动更改了 2 个文件，+4 −1：src/a.ts、src/b.ts",
      "Edits to src/a.ts": "对 src/a.ts 的编辑",
      "Edits to 2 files": "对 2 个文件的编辑",
      "Review and keep the changes made by hand.": "检查并保留手动所做的更改。",
      "Back to Version 3": "返回版本 3",
      "@Lead Two attempts at #4 failed, the last one on: The total is wrong. Read what failed with board_proof. Answer this message with a different way to do it and the work goes on with that, or give it to somebody else with board_assign.":
        "@Lead #4 的两次尝试均未成功，最近一次的问题是：The total is wrong。用 board_proof 查看未通过的内容。回复此消息给出其他做法，工作就会据此继续；也可以用 board_assign 交给其他人。",
      "Try the whole product · Version 3": "试用整个产品 · 版本 3",
      "Try again what was repaired · Version 3": "重新试用修复的内容 · 版本 3",
      "Use Version 3 from the start, as the person would, and see whether each line holds.":
        "像你会做的那样从头使用版本 3，看看每一行是否成立。",
      "@Tester Please try the whole product as it is at Version 3.": "@Tester 请试用版本 3 时的整个产品。",
      "@Tester These could not be tried. Find another way to try them, from a clean start:":
        "@Tester 以下内容无法试用。请从干净的状态开始，另找办法试用：",
      "@Tester Candidate B is ready.": "@Tester 候选 B 已就绪。",
      "@Tester Please run this again on candidate B:": "@Tester 请在候选 B 上重新运行：",
      "Testing #4 showed something wrong outside it, against the goal:": "测试 #4 时发现了它之外的问题，与目标不符：",
      "The goal stays open until it is repaired. Add a task with `fixes` unless one that is planned already covers it.":
        "在修复之前，目标保持未完成。请添加带有 `fixes` 的任务，除非已计划的任务已涵盖它。",
      "@Lead I am stuck: The port is taken.": "@Lead 我卡住了：The port is taken.",
      "Builder 1 can't act on “Please test this”: No runner.": "构建者 1 无法处理“Please test this”：No runner.",
      "Merging #4 has failed three times: No network. It is tried again by itself. Remove the cause if you can.":
        "合并 #4 已失败三次：No network。系统会自动重试。如果可以，请消除原因。",
      "#4 still waits for you: What to do?. Answer this message with what to do and the work goes on, give it to somebody else with board_assign, try it again with board_lead takeBack, or set it aside.":
        "#4 仍在等待你：What to do?。回复此消息说明该怎么做，工作就会继续；也可以用 board_assign 交给其他人，用 board_lead takeBack 重试，或将其搁置。",
      "It could not be merged. The person has been asked. If somebody else can do it, board_assign gives it to them and takes the question back.":
        "It could not be merged。已询问你。如果其他人能做，用 board_assign 交给对方，并收回问题。",
      "Builder 1 is stuck again after the Lead helped 3 times: The port is taken":
        "负责人协助 3 次后，构建者 1 再次卡住：The port is taken",
      "4 of 4 passed.": "4/4 已通过。",
      "You were restarted. Look at the board and go on where you were.": "你已重新启动。请查看看板，从之前的位置继续。",
      "to Builder 2, with this request": "随此请求转给构建者 2",
      "It no longer has the task.": "它已不再负责此任务。",
      "@Builder main changed the same lines as #4. Merge main into your branch, solve it there and hand it over again. The lines are in src/order.ts, src/menu.ts. Where both changed the same lines, keep what #4 has.\nThe person says: Keep the new prices":
        "@Builder main 与 #4 更改了相同的行。请将 main 合并到你的分支，在那里解决冲突，然后重新交接。这些行位于 src/order.ts、src/menu.ts。双方更改了相同的行时，保留 #4 的内容。\n你说：Keep the new prices",
      "@Tester Please run this again on candidate B:\n- The total is right":
        "@Tester 请在候选 B 上重新运行：\n- The total is right",
      "2 checks can't run here: no phone. Give it to a Tester again with board_lead takeBack once it can run, or say how else to prove it. Ask the person only if the check itself has to change.":
        "2 项检查无法在这里运行：no phone。能够运行后，用 board_lead takeBack 再次交给测试者，或说明还能怎样证明。只有检查本身需要更改时才询问你。",
      "One check is not checked yet.": "1 项检查尚未进行。",
      "Starting #4 has failed three times: No network. It is tried again by itself. Remove the cause if you can.":
        "启动 #4 已失败三次：No network。系统会自动重试。如果可以，请消除原因。",
    }));

  it("says why a file is in no commit", () =>
    says({
      "Only reformatted": "仅格式更改",
      "Build output, 1.5 MB": "构建输出，1.5 MB",
      "3 MB, larger than 500 KB": "3 MB，大于 500 KB",
      "Holds a password": "包含密码",
    }));

  it("says how a hand-over is sorted", () =>
    says({
      "Sorting 1 changed file": "正在整理 1 个更改的文件",
      "2 commits. The checks run": "2 个提交。正在运行检查",
      "1 commit, 4 files. Nothing left out": "1 个提交，4 个文件。没有排除任何内容",
      "Left out menu.png": "已排除 menu.png",
      "Included a.ts and b.ts": "已纳入 a.ts、b.ts",
      "Discarded 3 files": "已放弃 3 个文件",
      "Move this password out of the code?": "将此密码移出代码？",
      "`src/pay.ts` holds a key on line 4. It is in no commit. The code can read it from `.env.local`, which Git ignores.":
        "`src/pay.ts` 的第 4 行包含密钥。它不在任何提交中。代码可以从被 Git 忽略的 `.env.local` 中读取。",
      "Reformat menu.ts, from ORD-733": "重新格式化 menu.ts，来自 ORD-733",
      "The Committer has #4. Then a Tester takes it.": "提交员正在处理 #4，之后由测试者接手。",
    }));

  it("says why nothing was committed, and shows a secret only as the host masked it", () => {
    says({
      "src/pay.ts, line 4 holds a secret, so nothing was committed. The person decides about it first. Wait for their answer.":
        "src/pay.ts 的第 4 行包含机密信息，因此没有提交任何内容。需要先由你决定。请等待回答。",
      "The project's pre-commit hook refused the commit:\nsrc/pay.ts: key = AKIA••••\nno tabs":
        "项目的 pre-commit 钩子拒绝了提交：\nsrc/pay.ts: key = AKIA••••\nno tabs",
      "Earlier commits hold a secret and are not kept: Try AKIA•••• · Menu.":
        "较早的提交包含机密信息，因此不保留：Try AKIA•••• · Menu。",
      "2 other files wait with it.": "另有 2 个文件随之等待。",
      "menu.png is too large to be read.": "menu.png 过大，无法读取。",
      "These commits are pushed and stay as they are.": "这些提交已推送，保持不变。",
    });
    // A sentence about a secret takes its kind only: with anything else in that place it is not one of ours.
    const value = `AKIA${"0123456789ABCDEF"}`;
    const withValue = `Move this ${value} out of the code?`;
    expect(worded(withValue)).toBe(withValue);
  });

  it("says why a merge did not hold, also after the words it goes back with", () =>
    says({
      "It worked alone and failed together with the rest of the product: the project's build (`dotnet build`) fails with it: exit code 1":
        "它单独运行正常，但与产品其余部分一起运行时失败：项目的构建（`dotnet build`）在合并后失败：退出代码 1",
      "It worked alone and failed together with the rest of the product: the project's tests (`dotnet test`) fail with it, 2 of 312 failed":
        "它单独运行正常，但与产品其余部分一起运行时失败：项目的测试（`dotnet test`）在合并后未通过，312 项中有 2 项失败",
      "main does not build by itself (`dotnet build`: stopped after 20 minutes), so nothing can be merged into it. The task is not the cause. It is tried again.":
        "main 本身无法构建（`dotnet build`：20 分钟后停止），因此无法向其中合并任何内容。原因不在此任务。正在重试。",
      "the project's build (`go build ./...`) could not be run here: exit code 127. It is tried again.":
        "无法在这里运行项目的构建（`go build ./...`）：退出代码 127。正在重试。",
      "It worked alone and failed together with the rest of the product: “Three coins: #3 c1” ran before and can't be checked any more (There is no picture to compare with yet)":
        "它单独运行正常，但与产品其余部分一起运行时失败：“Three coins: #3 c1”以前能运行，现在无法再检查（还没有可供比较的图片）",
      "“Three coins: #3 c1” was not checked after the merge, so nothing says that it still holds: There is no picture to compare with yet. Have it checked another way, or add a task that makes it possible.":
        "“Three coins: #3 c1”在合并后没有检查，因此无法说明它仍然成立：还没有可供比较的图片。请用其他方式检查，或添加任务使其可以检查。",
      "the project's build (`make build`) could not be run here: stopped":
        "无法在这里运行项目的构建（`make build`）：已停止",
    }));

  it("says why a run can't start in a worktree", () =>
    says({
      "'Orders API' can not run in ORD-733: Tomcat deploys only what the project builds. Run it in the project, or open that folder as a project.":
        "“Orders API”无法在 ORD-733 中运行：Tomcat 只部署项目构建的内容。请在项目中运行，或将该文件夹作为项目打开。",
      "'Orders' can not run in /work/orders-4: an external tool runs before it, and that works only in the project.":
        "“Orders”无法在 /work/orders-4 中运行：运行前需要执行外部工具，而它只能在项目中使用。",
      "Waiting for the running build of this project": "正在等待此项目当前的构建",
    }));

  it("says the setup", () =>
    says({
      "When there is work": "有工作时",
    }));

  it("says what a change replaced, line by line", () => {
    expect(wordedRow("Priority: High")).toBe("优先级：高");
    expect(wordedRow("Booking form · Large · 5 checks")).toBe("Booking form · 大 · 5 项检查");
  });

  it("says what holds the members to their workspace", () =>
    says({
      "The sandbox is switched off with OPENIDEA_FACTORY_SANDBOX.": "沙盒已通过 OPENIDEA_FACTORY_SANDBOX 关闭。",
      "Xcode and Swift builds use a sandbox of their own, so members work without one here.":
        "Xcode 和 Swift 构建使用自己的沙盒，因此成员在这里工作时没有沙盒。",
      "Install bubblewrap (bwrap) and allow user namespaces, so that members can't write outside their workspace.":
        "请安装 bubblewrap (bwrap) 并允许用户命名空间，使成员无法在其工作区之外写入。",
      "This computer has no sandbox the factory can use, so only its permission checks hold members back.":
        "此计算机没有工厂可用的沙盒，因此只有权限检查能约束成员。",
    }));

  it("says why the history found something, and leaves the same words elsewhere", () => {
    const why = ["On #4", "Mentions #4", "In the text", "Changes menu.ts", "By Builder 1", "In the title of #4"];
    expect(why.map((w) => wordedAs("found", w))).toEqual([
      "在 #4 中",
      "提到 #4",
      "在文本中",
      "更改了 menu.ts",
      "由构建者 1",
      "在 #4 的标题中",
    ]);
    expect(wordedAs("found", "Somebody else went on with it later")).toBe("后来由其他人接手");
    expect(wordedAs("found", "Changes the menu")).toBe("Changes the menu");
    expect(worded("In the text")).toBe("In the text");
  });

  it("says where a version of a skill comes from", () => {
    expect(wordedAs("skillNote", "Found in .claude/skills")).toBe("位于 .claude/skills");
    expect(wordedAs("skillNote", "Approved by You")).toBe("由你批准");
    expect(wordedAs("skillNote", "Shorter steps")).toBe("Shorter steps");
    expect(worded("Approved by Noor")).toBe("Approved by Noor");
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

  it("says why a hand-over, a discard or a commit is refused", () =>
    says({
      "#4 is done already.": "#4 已完成。",
      "keys.ts holds a secret, so no copy of it is kept. The factory discards nothing without a copy.":
        "keys.ts 包含机密信息，因此不会保留它的副本。没有副本时，工厂不会放弃任何更改。",
      "menu.mov is too large to keep a copy of. The factory discards nothing without a copy.":
        "menu.mov 过大，无法保留副本。没有副本时，工厂不会放弃任何更改。",
      "menu.mov is too large to be moved to another task.": "menu.mov 过大，无法移到另一个任务。",
      "The factory can't tell now whether you changed menu.ts yourself, so it is not discarded. It can again once an agent has finished a turn in this task's folder.":
        "工厂现在无法判断 menu.ts 是否由你自己更改，因此没有放弃它。等智能体在此任务的文件夹中完成一轮工作后，就能再次判断。",
      "The factory can't tell any more whether you changed menu.ts yourself, so it is not discarded: its list of your edits was damaged.":
        "工厂已无法判断 menu.ts 是否由你自己更改，因此没有放弃它：记录你所做更改的列表已损坏。",
      "The message of a commit got a secret while it was committed. Nothing was committed.":
        "提交时，有一条提交消息中出现了机密信息。没有提交任何内容。",
      "The message of a commit got a secret while it was committed.": "提交时，有一条提交消息中出现了机密信息。",
      "src/pay.ts got a secret while it was committed.": "提交 src/pay.ts 时出现了机密信息。",
      "#4 is done already. #5 is on its way to its pull request. Try again in a minute.":
        "#4 已完成。#5 正在提交到其拉取请求。请一分钟后重试。",
    }));

  it("says why a setup does not start", () =>
    says({
      "The reading was stopped. Go on with it, or read again, before starting.":
        "读取已停止。请先继续读取或重新读取，然后再开始。",
      "The factory lives where the project is. Open the project on build-box to set it up there.":
        "工厂与项目位于同一台计算机上。请在 build-box 上打开项目，在那里设置工厂。",
      "The project is not in Git yet. Create a repository first.": "项目尚未使用 Git。请先创建仓库。",
      "Nothing is committed yet. Make the first commit first.": "尚未提交任何内容。请先创建第一个提交。",
      "The folder could not be read: Permission denied": "无法读取文件夹：Permission denied",
      "docs/old could not be read: Permission denied": "无法读取 docs/old：Permission denied",
      "menu has a name Git can't take from here": "menu 的名称无法从这里交给 Git",
    }));

  it("says what a pause did to the members at work", () =>
    says({
      "Members at work have up to 20 seconds to end their turn, then they are stopped. The files they changed stay in their workspaces, and work goes on from the last step on record.":
        "正在工作的成员最多有 20 秒来结束当前一轮，之后会被停止。他们更改的文件保留在各自的工作区中，工作会从最近记录的步骤继续。",
      "Builder 1 did not end its turn in time after the pause and was stopped. The files it changed are still in its workspace. What it was in the middle of is cut off. The last step on record is “Write the form. Then test it”.":
        "暂停后，构建者 1 没有及时结束当前一轮，已被停止。它更改的文件仍在其工作区中。它正在做的事已中断。最近记录的步骤是“Write the form. Then test it”。",
      "Tester 1 did not end its turn in time after the pause and was stopped. The files it changed are still in its workspace. What it was in the middle of is cut off, and no step is on record yet.":
        "暂停后，测试者 1 没有及时结束当前一轮，已被停止。它更改的文件仍在其工作区中。它正在做的事已中断，且尚无步骤记录。",
      "Builder 1 was told to stop after the pause, but its turn has not ended yet. The files it changed are still in its workspace.":
        "暂停后已要求构建者 1 停止，但它的当前一轮尚未结束。它更改的文件仍在其工作区中。",
    }));

  it("says what a look back proposes and what became of it", () =>
    says({
      "Only the person answers what a look back proposes. It waits in Health.":
        "回顾提出的建议只由你答复。它在“健康”中等待。",
      "A look back at 18 to 24 December proposes:\n- Build with high effort: 3 of 4 finished tasks were sent back. More effort costs more for each task.\n- Look for this before handing over: Total: wrong: It sent #4 back. It would be looked for before trying it out. Fixing it took 1 h 5 min.\n\nEach waits in Health for the person to approve or decline. Carry out none of it before they approve it.":
        "回顾 12 月 18 日至 24 日后提出以下建议：\n- 以高思考强度构建：4 项已完成的任务中有 3 项被退回。思考强度越高，每项任务的花费越多。\n- 交接前检查这一点：Total: wrong：它使 #4 被退回。以后会在试用之前先检查这一点。修正用了 1 小时 5 分钟。\n\n每一条都在“健康”中等待你批准或拒绝。在你批准之前不会执行。",
      "Approved: Build with high effort. What is built from now on is built with high effort":
        "已批准：以高思考强度构建。今后以高思考强度构建",
      "No longer in effect: Let the team edit src/menu without asking": "不再生效：允许团队无需询问即可编辑 src/menu",
      "Declined: Try out more at once: 3 instead of 2": "已拒绝：同时试用更多：3 项，而不是 2 项",
      "It sent #4 back. It would be looked for before trying it out. Fixing it took 2 days.":
        "它使 #4 被退回。以后会在试用之前先检查这一点。修正用了 2 天。",
      "#4 was accepted without it, and #7 had to repair it.": "#4 在没有此检查的情况下被接受，之后由 #7 修复。",
      "#4, #5 and #7 waited 3 h to be tried out.": "#4、#5、#7 等待试用共 3 小时。",
      "#4 and #5 waited less than a minute to be tried out. It is more than you allowed.":
        "#4、#5 等待试用共不到一分钟。这超出了你允许的数量。",
      "3 of 4 finished tasks were sent back. More effort costs more for each task.":
        "4 项已完成的任务中有 3 项被退回。思考强度越高，每项任务的花费越多。",
      "The limit was reached twice and new work waited.": "已达到限制两次，新工作因此等待。",
      "#4 and #5 asked for it and got it.": "#4、#5 请求过此权限并已获得。",
      "#4 Card deposits was accepted. #7 The total is wrong was found 2 days later":
        "#4 Card deposits 已被接受。2 天后发现了 #7 The total is wrong",
      "#4 Card deposits: candidate B failed on The total is right":
        "#4 Card deposits：候选 B 未通过：The total is right",
      "#4 Card deposits: The total is wrong. 3 h until it was right.":
        "#4 Card deposits：The total is wrong。3 小时后修正完成。",
      "What this proposal is about is no longer in the record": "此建议所涉及的内容已不在记录中",
      "There is no such proposal": "没有这条建议",
      "The team has no such role": "团队中没有这个角色",
      "Nothing was worked on in this time, so there is nothing to look back on":
        "这段时间没有进行任何工作，因此没有可回顾的内容",
      "Approved: Look for this before handing over: The total is wrong. It is late. Added to what every Builder is told":
        "已批准：交接前检查这一点：The total is wrong. It is late。已加入每名构建者收到的说明",
      "Approved: Raise spend from $10 to $20. Changed spend from $10 to $20":
        "已批准：将花费从 $10 提高到 $20。已更改：花费从 $10 改为 $20",
      "Approved: Check on every task like #4: The total is right. Added to new tasks and to 2 planned":
        "已批准：对每项类似 #4 的任务进行检查：The total is right。已加入新任务和 2 项已计划的任务",
      "Approved: Try out more at once: 3 instead of 2. 3 tasks tried out at once instead of 2":
        "已批准：同时试用更多：3 项，而不是 2 项。同时试用 3 项任务，而不是 2 项",
      "Approved: Let the team edit src/menu without asking. src/menu is now part of what the team may change":
        "已批准：允许团队无需询问即可编辑 src/menu。src/menu 现已属于团队可更改的范围",
      "A look back at 28 November to 3 December proposes:\n- Raise memory from 8 GB to 16 GB: The limit was reached 3 times and new work waited.\n- Let the team edit src/menu without asking: #4 and #5 asked for it and got it.\n\nEach waits in Health for the person to approve or decline. Carry out none of it before they approve it.":
        "回顾 11 月 28 日至 12 月 3 日后提出以下建议：\n- 将内存从 8 GB 提高到 16 GB：已达到限制 3 次，新工作因此等待。\n- 允许团队无需询问即可编辑 src/menu：#4、#5 请求过此权限并已获得。\n\n每一条都在“健康”中等待你批准或拒绝。在你批准之前不会执行。",
    }));

  it("says why the record of a factory can't be opened", () =>
    says({
      "The factory can't go on, because its record can't be brought up to date (Task #4 can't be stored: key must be a string). Nothing was changed, and the project's files open as usual.":
        "工厂无法继续：无法将其记录更新到最新格式（无法保存任务 #4：key must be a string）。没有做任何更改，项目文件可以照常打开。",
      "This change can't be stored: missing field `card`": "无法保存此更改：missing field `card`",
      "Task #4 can't be stored: missing field `card`": "无法保存任务 #4：missing field `card`",
      "The factory can't go on, because a copy of its record has to be kept first and can't be written in /data/orders (its path is not valid text). Nothing was changed, and the project's files open as usual.":
        "工厂无法继续：需要先保留一份记录的副本，但无法写入 /data/orders（其路径不是有效的文本）。没有做任何更改，项目文件可以照常打开。",
      "The factory's record /data/orders/factory.sqlite3 can't be read (file is not a database). It was left as it is; restore it from a backup.":
        "无法读取工厂的记录 /data/orders/factory.sqlite3（file is not a database）。它保持原样；请从备份恢复。",
      "This factory was last run by a newer OpenIDEA (record format 3, this one reads 2). Update OpenIDEA to open it. Nothing was changed.":
        "此工厂上次由更新版本的 OpenIDEA 运行（记录格式 3，当前版本可读取 2）。请更新 OpenIDEA 后再打开。没有更改任何内容。",
      "The list of what the factory made can't be read: expected value": "无法读取工厂所创建内容的清单：expected value",
      "The list of what is removed can't be read: expected value": "无法读取待移除内容的清单：expected value",
    }));

  it("says what a task goes on from", () =>
    says({
      "Jira ticket ORD-733: Card deposits. Read it with jira_read_issue; it is the source of what to build.":
        "Jira 工单 ORD-733：Card deposits。请用 jira_read_issue 阅读；要构建的内容以它为准。",
      "The branch feature/deposits has work on it already. Your copy starts with it: look at that first.":
        "分支 feature/deposits 上已有工作。你的副本从它开始：请先查看这部分。",
      "PR 12 has work on it already.": "PR 12 中已有工作。",
      "It was begun in the conversation “Card deposits, first try”.": "它始于对话“Card deposits, first try”。",
      "Your copy starts with it: look at that first.": "你的副本从它开始：请先查看这部分。",
      "Card deposits. The branch feature/deposits has work on it already. Your copy starts with it: look at that first.":
        "Card deposits。分支 feature/deposits 上已有工作。你的副本从它开始：请先查看这部分。",
      "Card deposits. PR 12 has work on it already.": "Card deposits。PR 12 中已有工作。",
      "Card deposits. It was begun in the conversation “Deposits”.": "Card deposits。它始于对话“Deposits”。",
      "feature/deposits is checked out in /work/orders two. Finish or remove that worktree first.":
        "feature/deposits 已在 /work/orders two 中检出。请先完成或移除该工作树。",
      "git status: the answer can't be read": "git status：无法读取其输出",
      "git cat-file: the answer is not complete": "git cat-file：输出不完整",
      "Jira ticket ORD-733: Card deposits. Read it with jira_read_issue; it is the source of what to build. PR 12 has work on it already. Your copy starts with it: look at that first.":
        "Jira 工单 ORD-733：Card deposits。请用 jira_read_issue 阅读；要构建的内容以它为准。PR 12 中已有工作。你的副本从它开始：请先查看这部分。",
    }));

  it("says what others did on a ticket the team got, after the ticket's own text", async () => {
    const factory = { cards: [card(4, { ticket: "ORD-733" })], setAside: [] };
    const named = (text: string) => withNames(worded(text), factory);
    const jira =
      "Jira ticket ORD-733: Card deposits. Read it with jira_read_issue; it is the source of what to build. There is work on it already: the conversation “Deposits, fees and refunds”, the branch `mine/ORD-733`, pull request 12 and 3 commits. Look at that first.";
    expect(named(jira)).toBe(
      "Jira 工单 ORD-733：Card deposits。请用 jira_read_issue 阅读；要构建的内容以它为准。已有相关工作：对话“Deposits, fees and refunds”、分支 `mine/ORD-733`、拉取请求 12、3 个提交。请先查看这些工作。",
    );
    // Somebody's own words before it stay.
    const own =
      "Guests pay a deposit.\nAsk Noor Bakr first. There is work on it already: the commit “Finish #4”. Look at that first.";
    expect(named(own)).toBe(
      "Guests pay a deposit.\nAsk Noor Bakr first. 已有相关工作：提交“Finish ORD-733”。请先查看这些工作。",
    );
    const other = "There is work on it already: a page in the wiki. Look at that first.";
    expect(named(other)).toBe(other);
    await setLocale("en");
    expect(named(jira)).toBe(jira);
    expect(named(own)).toBe(own.replace("#4", "ORD-733"));
  });

  it("says the other refusals of what the person does", () =>
    says({
      "There is no such request": "没有这个请求",
      "This request has changed since you read it (revision 3, you have 2).":
        "此请求在你阅读之后已更改（当前修订版 3，你的是 2）。",
      "This request already has its answer.": "此请求已有答复。",
      "Begin the note with the smaller target": "请在备注开头写明更小的范围",
      "src/pay is not a part of src/menu. Begin the note with the smaller target.":
        "src/pay 不属于 src/menu。请在备注开头写明更小的范围。",
      "Say why, and what to do instead": "请说明原因，以及应改为怎么做",
      "It is already yours to answer.": "它已经在等你答复。",
      "This access is not open.": "此权限未开放。",
      "This access is over. Ask again.": "此权限已结束。请重新请求。",
      "There is nothing to post under this comment.": "此评论下没有可发布的内容。",
      "The comment is empty": "评论为空",
      "#4 is not linked to a Jira ticket.": "#4 未链接到 Jira 工单。",
      "This ticket is yours. Hand it to the team first.": "此工单由你负责。请先将它交给团队。",
      "This comment is the team's or yours already.": "此评论已由团队或你处理。",
      "The team has no Lead now.": "团队目前没有负责人。",
      "A comment in Jira has no status.": "Jira 中的评论没有状态。",
      "src/old.ts is not a file of the project.": "src/old.ts 不是此项目的文件。",
      "Only its author can change a comment.": "只有作者能更改评论。",
      "There is no such question": "没有这个问题",
      "This question already has its answer.": "此问题已有回答。",
      "This question no longer needs an answer.": "此问题不再需要回答。",
      "“Maybe” is not one of the answers: Yes, No": "“Maybe”不是可选的回答：Yes, No",
      "Say what you want instead": "请说明你想要什么",
      "There is no such record": "没有这条记录",
      "This can't be undone by itself. Tell the Lead what you want instead.":
        "无法单独撤销此操作。请告诉负责人你想要什么。",
      "There is no Lead to take it back": "没有负责人可以将它收回",
      "There is no such defect": "没有这个缺陷",
      "Nothing like this was put off": "没有推迟过这样的内容",
      "The record has moved on, and this is not suggested any more. Look at what is suggested now.":
        "记录已有新的内容，不再建议这一项。请查看现在的建议。",
      "The team has as many of them already": "团队中已有这么多",
      "There is nothing like this to put back": "没有可以这样恢复的内容",
      "This skill is not in the project any more": "此技能已不在项目中",
      "Say what to remember and why": "请说明要记住什么以及原因",
      "There is no such lesson": "没有这条经验",
      "The team works on ORD-733 already.": "团队已在处理 ORD-733。",
      "#4 is the person's review of a pull request and ends there.": "#4 是你对拉取请求的审查，在那里结束。",
      "ORD-733 is a Jira ticket: it is done here when it is done in Jira, so move it there.":
        "ORD-733 是 Jira 工单：在 Jira 中完成后，这里才算完成，因此请在 Jira 中移动它。",
      "#4 is the factory's own look at the product, not work to close.":
        "#4 是工厂自己对产品的试用，不是可以关闭的工作。",
      "#4 is on its way to its pull request. Try again in a minute.": "#4 正在提交到其拉取请求。请一分钟后重试。",
      "#4 is not closed on the person's word.": "#4 不是按你的意思关闭的。",
      "#4 started on the ticket's branch already. Set it aside instead.": "#4 已在该工单的分支上开始。请改为将其搁置。",
      "#4 started already. Its branch has its name.": "#4 已开始。它的分支已有名称。",
      "There is a ticket for it already: ORD-733.": "它已有工单：ORD-733。",
      "Write the checks of #4 from its ticket: it can't start without them.":
        "请根据工单编写 #4 的检查项：没有检查项就无法启动。",
      "#4 is not a review of a pull request": "#4 不是对拉取请求的审查",
      "src/old.ts is not a file of the repository": "src/old.ts 不是此仓库的文件",
      "#4 is not in this standup": "#4 不在此站会中",
      "There is no Lead to write it. What the board knows is up to date.": "没有负责人来撰写。看板上的内容是最新的。",
      "This note is no longer in the standup": "此备注已不在站会中",
      "The standup of this day is not kept any more": "这一天的站会记录已不再保留",
      "Builder is in the team twice": "团队中有两个构建者",
      "The team needs a Tester": "团队需要一名测试者",
      "There is one Lead: two would decide against each other": "只能有一名负责人：两名会做出相互冲突的决定",
      "A specialist needs a name": "专家需要名称",
      "Say what the specialist is responsible for": "请说明专家负责什么",
      "Somebody is already called Payments": "已有成员使用名称 Payments",
      "Nobody on the team is called Payments": "团队中没有名为 Payments 的成员",
      "A specialist is one of a kind. Add another one instead.": "每名专家都是独一无二的。请改为再添加一名。",
      "Builder 1 works on nothing now": "构建者 1 现在没有工作",
      "#4 is set aside.": "#4 已搁置。",
      "#4 is done. Start a new round or add a task.": "#4 已完成。请开始新的一轮或添加任务。",
      "Builder 1 already has #4.": "构建者 1 已在处理 #4。",
      "Only the record of a factory that was turned off is set aside": "只有已停用工厂的记录才能移到一边",
      "The factory is still open": "工厂仍处于打开状态",
      "Another OpenIDEA runs this factory and records its proof.": "另一个 OpenIDEA 正在运行此工厂并记录其证明。",
      ".openidea/factory was written by a newer OpenIDEA (format 3). Update OpenIDEA to use it.":
        ".openidea/factory 由更新版本的 OpenIDEA 写入（格式 3）。请更新 OpenIDEA 后再使用。",
      "A limit can't be more than this machine has: 16 GB": "限制不能超过这台计算机的配置：16 GB",
      "CPU needs at least one core": "CPU 至少需要一个核心",
      "Processor needs at least one core": "处理器至少需要一个核心",
      "A factory needs at least one Builder and one Tester": "工厂至少需要一名构建者和一名测试者",
      "That is not one of the answers": "这不是可选的回答",
      "Another tool runs this project. The board can show its work, but no factory is started here.":
        "此项目由其他工具运行。看板可以显示其工作，但不会在这里启动工厂。",
      "Jira tickets is still being read": "仍在读取：Jira 工单",
      "Needs your answer first: Phone first or desktop first?": "需要你先回答：手机优先还是桌面优先？",
      "Pick at least two cards to merge": "请至少选择两张要合并的卡片",
      "Pick one card to split": "请选择一张要拆分的卡片",
      "Name each new piece on its own line": "请将每个新部分的名称各写一行",
      "Several skills are named release-notes. Pick the one to use first.":
        "有多个技能名为 release-notes。请先选择要使用的一个。",
      "release-notes has no update waiting": "release-notes 没有待处理的更新",
      "release-notes already uses that version": "release-notes 已在使用该版本",
      "The kept copy of this skill version is missing or was changed": "此技能版本的保留副本缺失或已被更改",
      "openidea carries the board's own tools, so it stays on.": "openidea 提供看板自身的工具，因此保持启用。",
      "Nothing is recorded of the work on #4 yet.": "尚无 #4 的工作记录。",
      "This computer's sandbox stopped working": "此计算机的沙盒已停止工作",
      "It is posted, but the thread is still open: timed out": "已发布，但该讨论仍未解决：timed out",
      "The team's own notes are not posted anywhere.": "团队自己的备注不会发布到任何地方。",
      "Jira tickets is only read while the factory is set up": "仅在设置工厂时读取：Jira 工单",
      "Quipu's board could not be read from GitHub: timed out": "无法从 GitHub 读取 Quipu 的看板：timed out",
      "The project has no commit yet": "项目还没有提交",
      "The project has no repository": "项目没有仓库",
      "ORD-733 is in Done now, so it was not moved back to To Do.": "ORD-733 现在处于 Done，因此没有移回 To Do。",
      "ORD-733 is moved in Jira, but not on the record: disk full": "ORD-733 已在 Jira 中移动，但未写入记录：disk full",
      "ORD-733 was not moved to In Review in Jira: timed out": "未能在 Jira 中将 ORD-733 移至 In Review：timed out",
    }));

  it("says the design book", () =>
    says({
      "Designer 1 is drawing Menu. Leave a comment on it instead.": "设计师 1 正在绘制 Menu。请改为在上面留下评论。",
      "That frame is on another page": "该画框位于另一页",
      "A comment needs a place": "评论需要一个位置",
      "A choice needs at least two designs": "至少需要两个设计才能选择",
      "Two designs are called Menu": "有两个设计名为 Menu",
      "Recommend one design at most": "最多推荐一个设计",
      "There is nothing to choose on this page": "此页没有可选择的内容",
      "No files were given": "未提供文件",
      "The design book was written by a newer OpenIDEA": "设计手册由更新版本的 OpenIDEA 写入",
      "Reads the design": "正在读取设计",
      "Edits the design": "正在编辑设计",
      "Reviews the design": "正在审查设计",
      "The capture needs this project open in OpenIDEA on a Mac.": "截取需要在 Mac 上的 OpenIDEA 中打开此项目。",
      "You said that Built is filled by the browser": "你将“已构建”设为由浏览器填充",
      "You said that Built is filled by `pnpm design:capture`": "你将“已构建”设为由 `pnpm design:capture` 填充",
      "title: it is empty.": "title：内容为空。",
      "You approved Card form: #47": "你批准了 Card form：#47",
      "You made Card form a task: #47": "你批准了 Card form：#47",
      "Card form has its place on the page now. Nothing was put back.":
        "Card form 现在占用了它在页面上的位置。没有恢复任何内容。",
      "The row Card form was in is gone. Nothing was put back.": "Card form 所在的行已不存在。没有恢复任何内容。",
      "A drawing of Card form is not kept any more, so it can't be put back.":
        "Card form 的一个绘图已不再保留，因此无法恢复。",
      "Card form becomes checkout/form already": "Card form 已对应 checkout/form",
      "You put Card form back": "你恢复了 Card form",
      "Card form stands where Two was. Move it first.": "Card form 位于 Two 原来的位置。请先移动它。",
      "This frame is not kept any more, so it can't be put back.": "此画框已不再保留，因此无法恢复。",
      "It answered 500.": "它返回了 500。",
      "Opened /login instead of /orders. Sign in once in the built-in browser.":
        "打开的是 /login，而不是 /orders。请在内置浏览器中登录一次。",
      "State refund: No button “Refund”. Closest: button “Refund ORD-123”":
        "状态 refund：没有 button “Refund”。最接近的是：button “Refund ORD-123”",
      "button “Pay” is behind dialog": "button “Pay” 被 dialog 挡住",
      "orders/list, state usual: something still loads.": "orders/list，状态 usual：仍有内容在加载。",
      "The product does not run here, and this capture may not start it. Start it first.":
        "产品没有在此运行，而此次截取不能启动它。请先启动产品。",
      "states: a screen has 1 to 24, not 30.": "states：一个界面有 1 到 24 个状态，而不是 30 个。",
      "a ticket whose prefix is not among the book's samples": "前缀不在手册示例中的工单",
    }));

  it("says when a member or a step gives way", () =>
    says({
      "Version 3 could not be restored: timed out": "无法恢复版本 3：timed out",
      "It is not clear whether merging candidate B happened: timed out. #4 went on meanwhile.":
        "无法确定合并候选 B 是否已完成：timed out。#4 在此期间已继续。",
      "The agent did not begin within three minutes. Work that needs no decision goes on; nothing new starts.":
        "智能体在三分钟内没有开始。无需决定的工作会继续；不会开始新的工作。",
      "Builder 1 is not answering: The session is gone. Its requests wait for you.":
        "构建者 1 没有响应：会话已不存在。它的请求正在等待你处理。",
      "Its turn broke off.": "它的当前一轮中断了。",
      "Builder 1 has no task and gave no sign of life for 30 minutes. It was stopped and is free again.":
        "构建者 1 没有任务，且已有 30 分钟没有动静。它已被停止，现在空闲。",
      "Its turn ended three times with the task still open, and it gave no reason.":
        "它的一轮工作三次结束时任务仍未完成，且没有说明原因。",
      "Builder 1 ended its turn three times without an answer": "构建者 1 三次结束一轮工作都没有回答",
      "Its agent stopped (it gave no reason) and is tried again in 30 seconds":
        "它的智能体已停止（它没有说明原因），将在 30 秒后重试",
      "Its agent stopped (overloaded) and is tried again in 5 minutes":
        "它的智能体已停止（overloaded），将在 5 分钟后重试",
      "Its agent failed 5 times in a row: overloaded": "它的智能体连续失败 5 次：overloaded",
      "it gave no reason": "它没有说明原因",
      "The usual model was not available: overloaded": "常用模型不可用：overloaded",
      "This session has ended": "此会话已结束",
      "The session is gone": "会话已不存在",
      "The agent stopped: it gave no reason": "智能体已停止：它没有说明原因",
      "The session was archived": "会话已归档",
      "The agent did not begin within three minutes": "智能体在三分钟内没有开始",
      "this step broke off inside OpenIDEA": "此步骤在 OpenIDEA 内部中断",
      "The goal is met: Orders can be paid by card\nTried twice": "目标已达成：Orders can be paid by card\nTried twice",
      "It sent #4 Card deposits back.": "它使 #4 Card deposits 被退回。",
    }));

  it("says on the last line what is left of commits that failed", () =>
    says({
      "The project's pre-commit hook refused the commit:\nmenu.ts: no tabs\n1 commit stays on the branch.":
        "项目的 pre-commit 钩子拒绝了提交：\nmenu.ts: no tabs\n1 个提交保留在分支上。",
      "The message of a commit got a secret while it was committed.\n2 commits stay on the branch. What was staged before could not be staged again.":
        "提交时，有一条提交消息中出现了机密信息。\n2 个提交保留在分支上。之前暂存的内容无法重新暂存。",
      "src/pay.ts got a secret while it was committed.\n1 commit stays on the branch.":
        "提交 src/pay.ts 时出现了机密信息。\n1 个提交保留在分支上。",
      "The agent took too long\nWhat was staged before could not be staged again.":
        "智能体用时过长\n之前暂存的内容无法重新暂存。",
      "The commit could not be made:\nfatal: no space left\n3 commits stay on the branch.":
        "无法创建提交：\nfatal: no space left\n3 个提交保留在分支上。",
    }));

  it("says the title of a proposal of a look back where it is known to be one", () => {
    const titles = {
      "Look for this before handing over: The total is wrong": "交接前检查这一点：The total is wrong",
      "Check on every task like #4: The total is right": "对每项类似 #4 的任务进行检查：The total is right",
      "Try out more at once: 3 instead of 2": "同时试用更多：3 项，而不是 2 项",
      "Build with xhigh effort": "以极高思考强度构建",
      "Raise CPU from 4 cores to 8 cores": "将处理器从 4 个核心提高到 8 个核心",
      "Raise processor from 4 cores to 8 cores": "将处理器从 4 个核心提高到 8 个核心",
      "Let the team edit src/menu without asking": "允许团队无需询问即可编辑 src/menu",
    };
    for (const [title, said] of Object.entries(titles)) expect(wordedAs("proposal", title)).toBe(said);
    expect(worded("Build with high effort")).toBe("Build with high effort");
  });

  it("says the day of a conversation", () =>
    says({ "Conversation “Card deposits”, 12 December": "对话“Card deposits”，12 月 12 日" }));

  it("calls a Jira issue by its key", () => {
    const factory = { cards: [card(4, { ticket: "ORD-733" })], setAside: [] };
    const named = (text: string) => withNames(worded(text), factory);
    expect(named("#4 is done already.")).toBe("ORD-733 已完成。");
    expect(named("#4 is on its way to its pull request. Try again in a minute.")).toBe(
      "ORD-733 正在提交到其拉取请求。请一分钟后重试。",
    );
    expect(named("It sent #4 back. It would be looked for before trying it out. Fixing it took 2 days.")).toBe(
      "它使 ORD-733 被退回。以后会在试用之前先检查这一点。修正用了 2 天。",
    );
  });

  it("leaves what somebody wrote", () => {
    for (const text of [
      "The rules are written. Nothing new starts until you answer one.",
      "The build is busy on #4 again",
      "Can you look at the menu? The photos are slow.",
      "Reads the menu · slow",
      "May I juggle src/a.ts?",
      "- Declined.",
      "Adding tests for the menu",
      "Add tests for the menu",
      "Add a price to the menu",
      "Left out the prices",
      "Ignore it.",
      "Change the colours, from the start",
      "The menu passes",
      "The branch is in the middle of a merge",
      "It changed while it was saved",
      "Shorter, please, and with the prices",
      "3 commits, and no transcript of the talk",
      "The menu failed, no transcript",
      "The tests passed after 3.2 s",
      "Approved: the new menu. Go on with it",
      "Declined: the new menu",
      "The menu is still being read",
      "Raise the price from 2 to 3",
      "Changed the colours",
      "It took 3 days",
      "Nothing is left\n1 commit stays on the branch of the menu.",
      "12 December",
    ])
      expect(worded(text)).toBe(text);
  });
});

it("leaves the English, and a language without the words, as they are", async () => {
  expect(worded("Memory is full: 12 of 12 GB is in use.")).toBe("Memory is full: 12 of 12 GB is in use.");
  await setLocale("pl");
  expect(worded("Memory is full: 12 of 12 GB is in use.")).toBe("Memory is full: 12 of 12 GB is in use.");
});

describe("several repositories", () => {
  beforeEach(async () => void (await setLocale("zh")));

  it("says the sentences about them, also with a dot in the name", () => {
    expect(worded("Waits for a Builder: 1 of 1 in payments are at work.")).toBe(
      "等待构建者：payments 中 1 个名额中已有 1 个在工作。",
    );
    expect(worded("Orders.Web is being prepared.")).toBe("正在准备 Orders.Web。");
    expect(worded("Work in payments is stopped.")).toBe("payments 中的工作已停止。");
    expect(
      worded("This machine has 2 Builders at most, and notify would get 3. Change that in the limits first."),
    ).toBe("这台机器最多有 2 名构建者，而 notify 将需要 3 名。请先在限制中更改。");
  });
});

it("says in Chinese that a quick task could not land, with the reason as it came", async () => {
  await setLocale("zh");
  expect(worded("It could not land in main. What now?")).toBe("无法合入 main。接下来怎么办？");
  expect(worded("It could not land in main. Nothing landed.")).toBe("无法合入 main。没有合入任何内容。");
  expect(worded("Nothing has landed. the runner was gone.")).toBe("没有合入任何内容。the runner was gone。");
});
