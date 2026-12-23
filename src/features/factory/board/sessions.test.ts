import { afterEach, beforeEach, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import { currentScene, setScene } from "../sample/scene";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { proposedIn, sessionWork } from "./sessions";

const base = tableForTwo();
const factory = { ...base, members: base.members.map((m) => ({ ...m, session: `s-${m.name}` })) };
beforeEach(() => {
  setScene({ factory });
  useFactory.setState({ factory });
});
afterEach(() => setScene(null));

it("names a member's task and gives the Lead's session the question that waits", () => {
  expect(sessionWork.of("s-Builder-2")).toMatchObject({ title: "#44 Payment recovery copy", question: null });
  const lead = sessionWork.of("s-Lead")!;
  expect(lead.title).toBe("#50 Authorise the card when the table is held");
  expect(lead.question!.proposed).toBe("hold.ts +8 −7");
  expect(sessionWork.of("s-Lead")).toBe(lead);
  expect(sessionWork.of("somebody else's")).toBeNull();
});

it("calls the task by the key of its ticket", () => {
  const cards = factory.cards.map((c) => (c.id === 44 ? { ...c, ticket: "CRT-733" } : c));
  useFactory.setState({ factory: { ...factory, cards } });
  expect(sessionWork.of("s-Builder-2")!.title).toBe("CRT-733 Payment recovery copy");
});

it("says what a member does in the person's language", async () => {
  const members = factory.members.map((m) => ({ ...m, activity: "Starts as soon as there is room." }));
  await setLocale("zh");
  try {
    useFactory.setState({ factory: { ...factory, members } });
    expect(sessionWork.of("s-Builder-2")!.line).toBe("有空位时立即开始。");
  } finally {
    await setLocale("en");
  }
});

it("answers with an option, takes words as a wish for changes, and never guesses", async () => {
  const { question } = sessionWork.of("s-Lead")!;
  await expect(question!.answer("changes", null)).rejects.toThrow("Say what should change.");
  await question!.answer(null, "Only for tables of six");
  expect(currentScene()!.factory!.decisions).toEqual([]);
});

it("asks nothing when another tool runs the project", () => {
  useFactory.setState({ factory: { ...factory, external: "inspect" } });
  expect(sessionWork.of("s-Lead")!.question).toBeNull();
});

it("counts the lines of a proposed change", () => {
  expect(proposedIn("--- a/x/a.ts\n+++ b/x/a.ts\n@@ -1 +1,2 @@\n-a\n+b\n+c")).toBe("a.ts +2 −1");
  expect(proposedIn(null)).toBeNull();
});
