/** What the person and the Lead said to each other, at the times the pages of the design show. */
import type { Delivery, Message } from "@/platform/ipc";
import { aboutGuest, guestText, TOO_LONG, TWO_SENTENCES } from "./rules";
import type { SessionNow } from "@/workbench/contributions";
import { at } from "./people";
import { delivery, say } from "./task-parts";

const said = (id: string, author: string, time: string, text: string, over: Partial<Message> = {}) =>
  say(id, author, time, text, { task: null, ...over });

function asked(how: "answered" | "queued"): Message {
  const answer = how === "answered" ? { answer: "talk:3" } : {};
  return said("talk:2", "You", "15:05", "what is holding up the staff view?", {
    deliveries: [delivery("Lead", "Lead", how, "15:05", answer)],
  });
}

const opening = () =>
  said(
    "talk:1",
    "Lead",
    "15:04",
    "What waits for you stays on top of the message box until you answer it. Everything else keeps moving.",
    { kind: "told" },
  );

/** Until 15:05. */
export const firstTalk = (): Message[] => [
  opening(),
  asked("answered"),
  said("talk:3", "Lead", "15:05", "#53 waits for a free Builder. #49 is closest to done, about 20 minutes.", {
    kind: "told",
    replyTo: "talk:2",
  }),
];

/** While the Lead doesn't answer. */
export const heldTalk = (): Message[] => [opening(), asked("queued")];

/** Many references in one message, with commas, brackets and stops beside them. */
export const listTalk = (): Message[] => [
  ...firstTalk(),
  said(
    "talk:4",
    "Lead",
    "15:06",
    "These wait for one answer (CRT-733), and these can start now: CRT-719, CRT-741, CRT-733, CRT-719, CRT-741. The rest is in CRT-733 (**see CRT-741**).",
    { kind: "told" },
  ),
];

/** `suggestions`: how many wait in Health. */
export const leadTalk = (suggestions = 3): Message[] => [
  ...firstTalk(),
  said(
    "talk:4",
    "Lead",
    "15:06",
    "Two things changed in Jira. #45 was raised to High, so it goes ahead of #44. Ida Holm commented on #52; the comment is on its task.",
    { kind: "told" },
  ),
  said("talk:5", "Lead", "15:06", `${suggestions} suggestions wait in Health.`, { kind: "told", change: "health" }),
];

/** The person wrote from #52 for the team of #50; `message` is what became of it there. */
export const handoverTalk = (message: string): Message[] => [
  ...firstTalk(),
  said("talk-1", "You", "15:07", "how is the deposits task going? tell its Builder that cash stays as it is", {
    about: { label: "#52 Refuse orders after closing", task: 52, ticket: null, file: null, quote: null },
    passed: [{ task: 50, to: "builder", message }],
    deliveries: [delivery("Lead", "Lead", "answered", "15:07", { answer: "talk-2" })],
  }),
  said(
    "talk-2",
    "Lead",
    "15:07",
    "#50 is in Building, as of 15:04. The card rule is written and its 4 tests pass. It waits for you: the Builder wants to change a payment rule.",
    { kind: "told", replyTo: "talk-1" },
  ),
];

/** What the person wrote under Health about the summaries, and the Lead's answer. */
const HEALTH_ASKED = "talk-health";
export const healthTalk = (): Message[] => [
  ...leadTalk(),
  said(HEALTH_ASKED, "You", "15:12", TOO_LONG, {
    about: {
      label: "Health",
      task: null,
      ticket: null,
      file: null,
      quote: { label: aboutGuest.name, text: guestText, task: null },
      place: "health",
      of: aboutGuest.id,
    },
    deliveries: [delivery("Lead", "Lead", "answered", "15:12", { answer: "talk-health-2" })],
  }),
  said("talk-health-2", "Lead", "15:12", TWO_SENTENCES, { kind: "told", replyTo: HEALTH_ASKED }),
];

/** Before anything is planned, and while the first tickets are read. */
export const startTalk = (reading: boolean): Message[] => [
  said(
    "talk:0",
    "Lead",
    "09:00",
    reading
      ? "I am reading your Jira tickets. Cards appear as I go, and I will say here when one needs you."
      : "Nothing is planned yet. Tell me what you want built, or hand me one of your Jira tickets.",
    { kind: "told" },
  ),
];

const WAITING = "to-lead";
/** A question just before 15:07, and what became of it. */
export const waitingTalk = (over: Partial<Delivery> = {}): Message[] => [
  ...firstTalk(),
  said("talk:9", "You", "15:06", "can CRT-733 still go out today?", {
    deliveries: [delivery("Lead", "Lead", "pickedUp", "15:06", { id: WAITING, atMs: at("15:07") - 12_000, ...over })],
  }),
];

/** The Lead's session at 15:07, at work on that question. */
export const leadAtWork = (over: Partial<SessionNow> = {}): SessionNow => ({
  state: "running",
  error: null,
  asked: `New on the board for you: [board ${WAITING}]`,
  waiting: [],
  step: null,
  said: "",
  retrying: false,
  heardMs: at("15:07"),
  ...over,
});

/** It finishes something else first. */
export const leadBehind = (): SessionNow =>
  leadAtWork({ asked: "New on the board for you: Write the overview of #49.", waiting: [`[board ${WAITING}]`] });

/** The factory is paused, and the Lead answered what was asked meanwhile. */
export const pausedTalk = (): Message[] => [
  ...waitingTalk({ state: "answered", answer: "talk:10" }),
  said(
    "talk:10",
    "Lead",
    "15:07",
    "Yes, if you resume before 16:00. Its last check is left, and nobody runs it while the factory is paused.",
    { kind: "told", replyTo: "talk:9" },
  ),
];
