import { afterEach, describe, expect, it } from "vitest";
import type { TaskDetail } from "@/platform/ipc";
import { cancelling, emailing, refunding, row } from "../../sample/brief";
import { briefScenes } from "../../sample/scenes/brief";
import { setNow } from "../../shared/format";
import { answerDraft, canApprove, chosenIn, draftsOf, landingDraft, openIn, shownAs, stagesOf, undoOf } from "./model";
import { briefOf, type Brief } from "./types";
import { approveNote, approveWord, landingNote, lineOf } from "./words";

afterEach(() => setNow(null));

const chosen = (brief: Brief, drafts: Record<string, string> = {}) => chosenIn(brief, 57, drafts);
const without = (brief: Brief, ...ids: string[]): Brief => ({
  ...brief,
  rows: brief.rows.map((r) => (ids.includes(r.repository) ? { ...r, without: true } : r)),
});

describe("the button", () => {
  it("follows what changes", () => {
    const word = (...ids: string[]) => approveWord({ rows: ids.map((id) => row(id, "changes", "")) });
    expect(word("payments", "notify", "home")).toBe("Approve, Make 3 Sub-tasks");
    expect(word("payments")).toBe("Approve, Start in payments");
    expect(word()).toBe("Approve");
  });

  it("says what keeps it", () => {
    const brief = emailing();
    expect(approveNote(brief, chosen(brief), true)).toBe("2 things it depends on are open");
    const one = without(brief, "guest-mail");
    expect(approveNote(one, chosen(one), true)).toBe("One thing it depends on is open");
    const none = without(brief, "guest-mail", "customer-data");
    expect(approveNote(none, chosen(none), true)).toBe("Nothing starts before.");
    expect(approveNote(cancelling(), chosen(cancelling()), true)).toBe("In Jira, as you. Nothing starts before.");
    expect(approveNote(cancelling(), chosen(cancelling()), false)).toBe("Nothing starts before.");
  });
});

describe("what still waits", () => {
  it("is what the change depends on and nobody could read or find", () => {
    const brief = emailing();
    expect(openIn(brief, chosen(brief))).toBe(2);
    expect(canApprove(brief, chosen(brief))).toBe(false);
    const settled = without(brief, "guest-mail", "customer-data");
    expect(canApprove(settled, chosen(settled))).toBe(true);
  });

  it("is not what nothing depends on", () => {
    expect(openIn(cancelling(), chosen(cancelling()))).toBe(0);
  });

  it("is a question nobody suggests an answer for", () => {
    const [question] = cancelling().questions;
    const options = question!.options.map((o) => ({ ...o, recommended: false }));
    const brief = cancelling({ questions: [{ ...question!, options }] });
    expect(canApprove(brief, chosen(brief))).toBe(false);
    expect(canApprove(brief, chosen(brief, { [answerDraft(57, question!.id)]: "no" }))).toBe(true);
  });

  it("is a question in the person's own words until there are some", () => {
    const brief = cancelling({ questions: [{ id: "who", text: "Who is told?", options: [], answer: null }] });
    const place = answerDraft(57, "who");
    expect(openIn(brief, chosen(brief, { [place]: "  " }))).toBe(1);
    expect(chosen(brief, { [place]: " The shop " }).answers).toEqual({ who: "The shop" });
  });

  it("is everything while nothing changes", () => {
    const brief = cancelling({ rows: [row("payments", "reuse", "")] });
    expect(canApprove(brief, chosen(brief))).toBe(false);
  });
});

it("takes what was chosen here before what the Architect suggests", () => {
  expect(chosen(cancelling())).toEqual({ landing: "inOrder", answers: { "refund-fails": "yes" } });
  const drafts = { [landingDraft(57)]: "together", [answerDraft(57, "refund-fails")]: "no" };
  expect(chosen(cancelling(), drafts)).toEqual({ landing: "together", answers: { "refund-fails": "no" } });
  expect(chosen(cancelling(), { [landingDraft(57)]: "gone", [answerDraft(57, "refund-fails")]: "gone" })).toEqual(
    chosen(cancelling()),
  );
  expect(draftsOf(57, drafts)).toBe(true);
  expect(draftsOf(5, drafts)).toBe(false);
});

describe("how it lands", () => {
  const names = (brief: Brief) => stagesOf(brief).map((s) => s.repositories.map((r) => r.name));

  it("has what can land at the same time together", () => {
    expect(names(cancelling())).toEqual([["shared-contracts"], ["orders", "kitchen-screen"]]);
  });

  it("goes on without a part that no longer changes, and past a circle", () => {
    const brief = cancelling();
    const rows = brief.rows.map((r) => (r.repository === "shared-contracts" ? { ...r, verdict: "reuse" as const } : r));
    expect(names({ ...brief, rows })).toEqual([["orders", "kitchen-screen"]]);
    const circle = brief.steps.map((s) => (s.repository === "shared-contracts" ? { ...s, after: ["home"] } : s));
    expect(
      names({ ...brief, steps: circle })
        .flat()
        .sort(),
    ).toEqual(["kitchen-screen", "orders", "shared-contracts"]);
  });

  it("says who merges what is approved together", () => {
    expect(landingNote("together", 2)).toBe("Both are approved, then merged one after the other by you.");
    expect(landingNote("together", 3)).toBe("All are approved, then merged one after the other by you.");
    expect(landingNote("inOrder", 3)).toBeNull();
  });
});

describe("on the page", () => {
  const of = (scene: string, id: number, over: Partial<Brief> = {}) => {
    const { factory, tasks } = briefScenes[scene]!();
    const detail = tasks![id]!;
    return { factory, detail: { ...detail, brief: { ...briefOf(detail)!, ...over } } as TaskDetail };
  };
  const shown = (...args: Parameters<typeof of>) => shownAs(of(...args).detail);

  it("asks, or is one line, or says that it is being placed", () => {
    expect(shown("BriefClear", 57)).toBe("asks");
    expect(shown("BriefUnread", 58)).toBe("line");
    expect(shown("BriefReading", 57)).toBe("reading");
    expect(shown("BriefFailed", 58)).toBe("failed");
  });

  it("leaves the undo to the question about first work", () => {
    const { factory, detail } = of("BriefUnread", 58);
    const repositories = (factory as unknown as { repositories: { id: string }[] }).repositories.map((r) =>
      r.id === "payments" ? { ...r, work: "asked" } : r,
    );
    expect(undoOf(detail, briefOf(detail)!, { ...factory!, repositories } as never)).toBeNull();
  });

  it("is planned again until something was handed over", () => {
    const { factory, detail } = of("BriefUnread", 58);
    const undo = (over: Partial<TaskDetail["card"]> = {}) =>
      undoOf({ ...detail, card: { ...detail.card, ...over } }, briefOf(detail)!, factory);
    expect(undo()).toBe("placed");
    expect(undo({ candidate: "A" })).toBeNull();
    expect(undo({ state: "done" })).toBeNull();
  });

  it("takes an approval back until somebody began on a sub-task", () => {
    const { factory, detail } = of("BriefClear", 57, { state: "approved" });
    const undo = (building: number) => {
      const parts = { total: 3, done: 0, building };
      return undoOf({ ...detail, card: { ...detail.card, parts } as never }, briefOf(detail)!, factory);
    };
    expect(undo(0)).toBe("approved");
    expect(undo(1)).toBeNull();
  });

  it("says in one line where the work is", () => {
    expect(lineOf(refunding())).toBe("The Architect placed this in **payments**.");
    expect(lineOf(emailing({ state: "approved" }))).toBe("Brief approved by you. The work is in **notify**.");
    setNow(new Date(2026, 5, 3, 15).getTime());
    const approvedMs = new Date(2026, 5, 3, 14, 20).getTime();
    expect(lineOf(cancelling({ state: "approved", approvedMs }))).toBe("Brief approved by you, 14:20.");
  });
});
