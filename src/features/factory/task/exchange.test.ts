import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import type { Delivery, Message, TaskDetail } from "@/platform/ipc";
import { draftForNoor, fromIda, fromNoor, lateOrders, orders } from "../sample/activity";
import { draftOf } from "../sample/comments";
import { at } from "../sample/people";
import { delivery, say } from "../sample/task-parts";
import {
  arrived,
  closeExchange,
  draftedIn,
  exchangeOf,
  isMember,
  keepExchange,
  replyPosted,
  sendingNow,
  showExchange,
  shownIn,
  takenBack,
  useShownInChat,
  useStanding,
  waitingIn,
} from "./exchange";

const { members } = orders([]);
const WORDS = "Can the refusal say when the shop opens?";

const ask = (deliveries: Delivery[], over: Partial<Message> = {}) =>
  say("q1", "You", "15:07", WORDS, { task: 52, deliveries, ...over });
const answer = say("r1", "Lead", "15:08", "Yes, in the text itself.", { task: 52, replyTo: "q1" });
const to = (state: Delivery["state"], over: Partial<Delivery> = {}) => delivery("Lead", "Lead", state, "15:07", over);

const withTalk = (...messages: Message[]): TaskDetail => {
  const detail = lateOrders();
  return { ...detail, messages: [...detail.messages, ...messages] };
};
const standing = () => useStanding.getState().pages[52];
const now = (detail: TaskDetail) => exchangeOf(detail, standing(), members);
const first = (detail: TaskDetail) => now(detail)!.told[0]!;

beforeEach(() => {
  useStanding.setState({ pages: {} });
});

describe("what became of a question", () => {
  it("is being written once it is queued or picked up", () => {
    expect(first(withTalk(ask([to("queued")])))).toMatchObject({ who: "Lead", stage: "writing" });
    expect(first(withTalk(ask([to("pickedUp")])))).toMatchObject({ who: "Lead", stage: "writing" });
  });

  it("waits with the reason when nobody can read it yet", () => {
    const reason = "Lead is not answering. It is asked again.";
    expect(first(withTalk(ask([to("queued", { reason })])))).toMatchObject({ stage: "waiting", reason });
  });

  it("is answered by the message that its delivery names", () => {
    showExchange(52, "q1");
    const detail = withTalk(ask([to("answered", { answer: "r1" })]), answer);
    expect(first(detail)).toMatchObject({ stage: "answered", answer: { text: "Yes, in the text itself." } });
    // The answer is on its way to this window.
    expect(first(withTalk(ask([to("answered", { answer: "r1" })])))).toMatchObject({ stage: "writing", answer: null });
  });

  it("is passed on, blocked or not delivered, with the reason", () => {
    showExchange(52, "q1");
    for (const state of ["passedOn", "blocked", "notDelivered"] as const)
      expect(first(withTalk(ask([to(state, { reason: "Builder 1 works on #46." })])))).toMatchObject({
        stage: state,
        reason: "Builder 1 works on #46.",
      });
  });

  it("has a line for everybody who was asked, and none for who is only told", () => {
    const tester = delivery("Tester", "Tester-1", "pickedUp", "15:07");
    const told = delivery("Reviewer", "Reviewer", "forInformation", "15:07");
    expect(now(withTalk(ask([to("pickedUp"), tester, told])))!.told.map((t) => t.who)).toEqual(["Lead", "Tester-1"]);
  });

  it("says when there was nobody to ask", () => {
    showExchange(52, "q1");
    expect(now(withTalk(ask([])))).toMatchObject({ unheard: true, told: [] });
  });
});

describe("what stands over the box", () => {
  it("is the last question that still waits, also when the page is opened again", () => {
    expect(now(lateOrders())).toBeNull();
    expect(waitingIn(withTalk(ask([to("pickedUp")])))?.id).toBe("q1");
    expect(waitingIn(withTalk(ask([to("answered", { answer: "r1" })]), answer))).toBeNull();
  });

  it("stays with its answer once it was found waiting", () => {
    keepExchange(52, "q1");
    expect(now(withTalk(ask([to("answered", { answer: "r1" })]), answer))!.told[0]!.answer?.id).toBe("r1");
  });

  it("is nothing that is shown elsewhere: the overview's talk and what the team does with a comment", () => {
    const about = { label: "The overview", task: 52, ticket: null, file: null, quote: null };
    expect(waitingIn(withTalk(ask([to("pickedUp")], { about: { ...about, place: "overview", of: null } })))).toBeNull();
    const detail = withTalk(ask([to("pickedUp")]));
    expect(waitingIn({ ...detail, comments: [{ ...fromIda, requests: ["q1"] }] })).toBeNull();
  });

  it("goes when it is closed, and a later question stands there again", () => {
    const detail = withTalk(ask([to("pickedUp")]));
    keepExchange(52, "q1");
    closeExchange(52, "q1");
    expect(now(detail)).toBeNull();
    const later = say("q2", "You", "15:09", "And at noon?", { task: 52, deliveries: [to("pickedUp")] });
    expect(now({ ...detail, messages: [...detail.messages, later] })?.id).toBe("q2");
  });

  it("shows words at once, and as the message they become", () => {
    const detail = lateOrders();
    const known = new Set(detail.messages.map((m) => m.id));
    const turn = sendingNow(52, { text: WORDS, atMs: at("15:07"), about: null, known });
    expect(now(detail)).toMatchObject({ turn, id: null, text: WORDS, told: [{ who: "Lead", stage: "writing" }] });
    const there = withTalk(ask([to("pickedUp")]));
    expect(now(there)).toMatchObject({ turn, id: "q1" });
    arrived(52, turn, "q1");
    expect(now(there)).toMatchObject({ turn, id: "q1" });
  });

  it("names who will read them", () => {
    sendingNow(52, { text: "@Builder and @Tester, please.", atMs: 0, about: null, known: new Set() });
    expect(now(lateOrders())!.told.map((t) => t.who)).toEqual(["Builder", "Tester"]);
  });

  it("does not come back when it was closed before the factory had it", () => {
    const known = new Set(lateOrders().messages.map((m) => m.id));
    const turn = sendingNow(52, { text: WORDS, atMs: at("15:07"), about: null, known });
    closeExchange(52, null);
    arrived(52, turn, "q1");
    expect(now(withTalk(ask([to("pickedUp")])))).toBeNull();
  });

  it("stays closed when the factory named it after the words were sent", () => {
    const known = new Set(lateOrders().messages.map((m) => m.id));
    const turn = sendingNow(52, { text: WORDS, atMs: at("15:07"), about: null, known });
    arrived(52, turn, "q1");
    closeExchange(52, null);
    expect(now(withTalk(ask([to("pickedUp")])))).toBeNull();
  });

  it("gives way to what stood there when the words were not taken", () => {
    showExchange(52, "q1");
    const before = standing();
    const turn = sendingNow(52, { text: "More", atMs: 0, about: null, known: new Set() });
    takenBack(52, turn, before);
    expect(standing()).toBe(before);
  });

  it("is left out of the activity until it closes", () => {
    const detail = withTalk(ask([to("answered", { answer: "r1" })]), answer);
    showExchange(52, "q1");
    expect(shownIn(now(detail))).toEqual(["q1", "r1"]);
    const { result, rerender } = renderHook(({ known }) => useShownInChat(52, known), {
      initialProps: { known: detail },
    });
    const shown = result.current;
    expect([...shown]).toEqual(["q1", "r1"]);
    // A record that is read again with the same messages is no change.
    rerender({ known: { ...detail } });
    expect(result.current).toBe(shown);
    act(() => closeExchange(52, "q1"));
    expect([...result.current]).toEqual([]);
  });
});

describe("the reply it drafted", () => {
  const quote = { label: "Ida Holm", text: fromIda.text, task: 52 };
  const about = {
    label: "#52",
    task: 52,
    ticket: "CRT-733",
    file: null,
    quote,
    place: "comment",
    of: fromIda.id,
  } as const;
  const detail = withTalk(ask([to("answered", { answer: "r1" })], { about }), answer);
  const draft = draftOf("Yes, from the next version.", { by: "Lead", role: "lead", atMs: at("15:08"), checked: null });

  beforeEach(() => showExchange(52, "q1"));

  it("is the team's draft under the comment the question is about", () => {
    expect(draftedIn(now(detail)!, [{ ...fromIda, draft }])).toMatchObject({
      comment: { id: fromIda.id },
      text: "Yes, from the next version.",
      posted: false,
    });
    expect(draftedIn(now(detail)!, [{ ...fromIda, draft: { ...draft, by: "You" } }])).toBeNull();
    // Drafted before the question, and for somebody else.
    expect(draftedIn(now(detail)!, [{ ...fromNoor, ...draftForNoor }])).toBeNull();
  });

  it("says that it is posted for as long as it is", () => {
    replyPosted(52, { comment: fromIda.id, text: "Yes, from the next version." });
    const own = {
      id: "p1",
      author: "You",
      role: null,
      atMs: at("15:09"),
      text: "Yes, from the next version.",
      own: true,
    };
    expect(draftedIn(now(detail)!, [{ ...fromIda, replies: [own] }])).toMatchObject({ posted: true });
    expect(draftedIn(now(detail)!, [fromIda])).toBeNull();
  });
});

it("knows whom an @ can ask", () => {
  expect(isMember("Tester-1", members)).toBe(true);
  expect(isMember("tester", members)).toBe(true);
  expect(isMember("Committer", [...members, { ...members[0]!, name: "Committer", role: "committer" }])).toBe(false);
  expect(isMember("Nobody", members)).toBe(false);
});
