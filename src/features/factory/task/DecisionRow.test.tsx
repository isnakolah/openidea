import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import type { LeadChange, Message, TaskDetail } from "@/platform/ipc";
import { lateOrders } from "../sample/activity";
import { orders } from "../sample/activity";
import { sampleClient } from "../sample/client";
import { currentScene, setScene } from "../sample/current";
import { at } from "../sample/people";
import { sceneGroups } from "../sample/scene";
import { leadChange } from "../sample/table";
import { event, say } from "../sample/task-parts";
import { setNow } from "../shared/format";
import { useFactory } from "../store";
import { Activity } from "./Activity";
import { activityOf, showTab, useActivity } from "./activityState";
import { useStanding } from "./exchange";

const fresh = useFactory.getInitialState();
const BRANCH = "feature/CRT-733-refuse-empty-orders";

afterEach(() => {
  cleanup();
  setNow(null);
  setScene(null);
  localStorage.clear();
  useActivity.setState(useActivity.getInitialState(), true);
  useStanding.setState({ pages: {} });
  vi.restoreAllMocks();
});

function Page({ task }: { task: number }) {
  const detail = useFactory((s) => s.details.get(task));
  return detail && <Activity page={{ kind: "task", detail }} />;
}

const settle = (what: () => unknown) =>
  act(async () => {
    await what();
    await new Promise((done) => setTimeout(done));
  });

async function show(detail: TaskDetail, factory = orders([detail])) {
  const task = detail.card.id;
  setScene({ factory, tasks: { [task]: detail } });
  useFactory.setState({ ...fresh, factory, openTask: task, details: new Map([[task, detail]]) }, true);
  render(<Page task={task} />);
  await settle(() => {});
}

interface Of {
  by?: "Lead" | "Factory" | "You";
  what: string;
  why?: string;
  over?: Partial<LeadChange>;
  /** Told without a record. */
  only?: boolean;
}

/** The task with nothing but these decisions. */
function decided(...all: Of[]): TaskDetail {
  const changes: LeadChange[] = [];
  const messages: Message[] = all.map(({ by = "Lead", what, why = "", over, only }, i) => {
    const time = `14:${String(10 + i)}`;
    if (!only) changes.push(leadChange(`c${i}`, at(time), what, why, { task: 52, ...over }));
    return say(`m${i}`, by, time, what, { kind: "change", change: only ? null : `c${i}` });
  });
  return { ...lateOrders([]), messages, changes, decisions: [], moves: [], ticketMoves: [] };
}

const row = (id = "m0") => document.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
const line = (id?: string) => row(id).querySelector<HTMLElement>("[data-decided]")!;
const LINKED: Of = {
  by: "Factory",
  what: `Linked CRT-733 to the branch \`${BRANCH}\` (its name has the key)`,
  why: `Ida Holm · ${BRANCH}`,
};

describe("the line of a decision", () => {
  it("says the act with its thing, the reason and the time, and who in the tooltip of its mark", async () => {
    setNow(at("15:07"));
    await show(decided(LINKED));
    expect(line()).toHaveTextContent(`Linked to branch ${BRANCH}name has the key14:10`);
    expect(within(row()).getByRole("img", { name: "Done by the Factory" })).toHaveAttribute(
      "data-tooltip",
      "Done by the Factory",
    );
    const branch = row().querySelector(`[data-tooltip^="${BRANCH}"]`)!;
    expect(branch).toHaveAttribute("data-tooltip", `${BRANCH}\nIda Holm`);
    expect(row()).not.toHaveTextContent("Say so here");
  });

  it("has the mark of the Lead for what the Lead decided", async () => {
    await show(decided({ what: "Set #52 aside", why: "It waits for the release." }));
    expect(within(row()).getByRole("img", { name: "Decided by the Lead" })).toBeInTheDocument();
  });

  it.each<[Of, string]>([
    [
      { what: "Linked CRT-733 (named in its title)", why: "CRT-733 · Late orders" },
      "Linked to CRT-733named in the title",
    ],
    [
      { what: "Linked CRT-733 to the conversation “First look” (its branch names it)", why: "Claude · First look" },
      "Linked to conversation First lookbranch names it",
    ],
    [{ what: "Linked CRT-733 to pull request 8812 (its title names it)" }, "Linked to pull request 8812title names it"],
    [{ what: "Linked CRT-733 to 4 commits (their messages name it)" }, "Linked to 4 commitsmessages name it"],
    [{ by: "You", what: `Put the branch \`${BRANCH}\` back on CRT-733` }, `Linked again to ${BRANCH}`],
    [{ what: "Set #52 aside", why: "Not in this release." }, "Set asideNot in this release"],
    [{ what: "Took #52 back" }, "Taken back"],
    [
      { by: "Factory", what: "#52 moved from Builder-1 to Builder-2", only: true },
      "Handed from Builder 1 to Builder 2",
    ],
    [{ what: "Builder-1 goes on with #52", why: "It knows the code." }, "Handed to Builder 1It knows the code"],
    [
      {
        what: "Builder-1 uses claude-opus-5",
        over: { before: "claude-sonnet-5, medium", after: "claude-opus-5, high" },
      },
      "Builder 1 uses claude-opus-5, high",
    ],
    [
      { what: "#52 marked done by you, through the Lead", over: { asked: { message: "x", words: "Close it" } } },
      "Marked doneyou asked",
    ],
    [{ what: "Added a check to #52: It works at `21:59`" }, "Added a check: It works at 21:59"],
  ])("words %o", async (of, words) => {
    await show(decided(of));
    const said = line().cloneNode(true) as HTMLElement;
    said.querySelector("time")!.remove();
    expect(said.textContent).toBe(words);
  });

  it("closes as merged outside, and as opened again", async () => {
    const detail = decided();
    const merged = event("out", "15:00", "Pull request 8768 was merged outside the factory");
    const again = event("again", "15:02", "Reopened");
    await show({ ...detail, messages: [merged, again] });
    expect(line("out")).toHaveTextContent("Closed as donepull request 8768 was merged");
    expect(row("again")).toHaveTextContent("Reopened");
  });

  it("keeps a long reason behind an icon, which opens it", async () => {
    const why = "The release is on Thursday and this touches the price of every order.";
    await show(decided({ what: "Set #52 aside", why }));
    expect(line()).not.toHaveTextContent("The release");
    const info = within(row()).getByRole("button", { name: "Why" });
    expect(info).toHaveAttribute("data-tooltip", why);
    fireEvent.click(info);
    expect(info).toHaveAttribute("aria-expanded", "true");
    expect(row()).toHaveTextContent(why);
  });

  it("is told once, with what the factory said of it beside", async () => {
    const detail = decided({ what: "Set #52 aside", why: "Not in this release." });
    const beside = event("n", "14:10", "Set aside · Not in this release.");
    await show({ ...detail, messages: [...detail.messages, beside] });
    expect(row("n")).toBeNull();
    expect(line()).toBeInTheDocument();
  });
});

describe("the way back", () => {
  const withWork = () => {
    const detail = decided(LINKED);
    const work = { id: `branch:${BRANCH}`, kind: "branch", target: BRANCH, title: BRANCH, change: "c0" } as never;
    const notes = { key: "CRT-733", draft: null, draftingMs: null, touches: null, lookingMs: null, work: [work] };
    return [detail, orders([detail], { tickets: [notes] })] as const;
  };

  it("is an icon with a tooltip, reached with Tab, and turns into Redo where the work can be linked again", async () => {
    const user = userEvent.setup();
    const send = vi.spyOn(sampleClient, "act");
    await show(...withWork());
    const undo = within(row()).getByRole("button", { name: `Undo: Linked to branch ${BRANCH}` });
    expect(undo).toHaveAttribute("data-tooltip", "Undo");
    expect(undo).toHaveTextContent("");
    act(() =>
      within(row())
        .getByRole("button", { name: /^Reply/ })
        .focus(),
    );
    await user.tab();
    expect(undo).toHaveFocus();
    await settle(() => user.keyboard("{Enter}"));
    expect(send).toHaveBeenLastCalledWith({ type: "undoChange", change: "c0" });
    await waitFor(() => expect(line()).toHaveAttribute("data-undone"));
    expect(line()).toHaveTextContent("Undone");
    expect(line()).toHaveFocus();
    const redo = within(row()).getByRole("button", { name: /^Redo: / });
    expect(redo).toHaveAttribute("data-tooltip", "Redo");
    await settle(() => fireEvent.click(redo));
    expect(send).toHaveBeenLastCalledWith({ type: "putBackWork", task: 52, work: `branch:${BRANCH}` });
    await waitFor(() => expect(line()).not.toHaveAttribute("data-undone"));
  });

  it("ends with Undone where nothing can be done again", async () => {
    await show(decided({ what: "Set #52 aside", over: { undone: true } }));
    expect(line()).toHaveTextContent("Undone");
    expect(within(row()).queryByRole("button", { name: /^(?:Undo|Redo)/ })).toBeNull();
  });

  it("offers nothing where it can't be taken back", async () => {
    await show(decided({ what: "Set #52 aside", over: { undoable: false } }));
    expect(within(row()).queryByRole("button", { name: /^Undo/ })).toBeNull();
  });

  it("answers it in the box, with the decision attached", async () => {
    await show(decided(LINKED));
    fireEvent.click(within(row()).getByRole("button", { name: /^Reply or ask about it/ }));
    expect(activityOf(52).attached).toMatchObject({
      place: "history",
      of: "m0",
      who: "Factory",
      text: `Linked to branch ${BRANCH}`,
    });
  });
});

it("opens the log of a linked branch", async () => {
  const log = vi.fn();
  const off = registerActions([{ id: "vcs.showLog", title: "Log", run: ({ arg }) => log(arg) as undefined }]);
  await show(decided(LINKED));
  await settle(() => fireEvent.click(row().querySelector(`button[data-tooltip^="${BRANCH}"]`)!));
  expect(log).toHaveBeenCalledWith({ branch: BRANCH });
  off();
});

describe("the sample scenes", () => {
  /** Four words in a row that a line says twice. */
  const twice = (text: string) => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    const seen = new Set<string>();
    for (let i = 0; i + 4 <= words.length; i++) {
      const phrase = words.slice(i, i + 4).join(" ");
      if (seen.has(phrase)) return phrase;
      seen.add(phrase);
    }
    return null;
  };
  /** The text as it is seen: what stands apart is apart. */
  const seenIn = (el: Element) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    while (walk.nextNode()) texts.push(walk.currentNode.textContent!);
    return texts.join(" ");
  };

  it("finds words that are said twice", () => {
    expect(twice("Linked to the ticket CRT-733 linked to the ticket")).toBe("linked to the ticket");
  });

  const scenes = sceneGroups.flatMap((group) => Object.entries(group));
  it("show no marks of Markdown in an event, and no words twice in a decision", { timeout: 120_000 }, async () => {
    const wrong: string[] = [];
    let events = 0;
    let decisions = 0;
    for (const [name, make] of scenes) {
      const scene = make();
      for (const detail of Object.values(scene.tasks ?? {})) {
        if (!scene.factory || !detail) continue;
        showTab(detail.card.id, "history");
        // oxlint-disable-next-line no-await-in-loop -- one document shows one scene at a time
        await show(detail, scene.factory);
        for (const el of document.querySelectorAll('[data-type="history"]')) {
          events++;
          const text = seenIn(el);
          if (/`|\*\*/.test(text)) wrong.push(`${name}: ${text}`);
          if (!el.querySelector("[data-decided]")) continue;
          decisions++;
          const again = twice(text);
          if (again) wrong.push(`${name}: “${again}” twice`);
        }
        cleanup();
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(events).toBeGreaterThan(100);
    expect(decisions).toBeGreaterThan(10);
  });

  it("have the decisions of a task: a few alone, one undone, and six in a row counted", async () => {
    const scene = sceneGroups.map((g) => g.TaskDecisions).find(Boolean)!();
    setNow(at("15:07"));
    setScene(scene);
    await sampleClient.act({ type: "undoChange", change: "decided-noted" });
    const now = currentScene()!;
    await show(now.tasks![52]!, now.factory!);
    const all = () => [...document.querySelectorAll("[data-decided]")].map((el) => el.textContent);
    expect(document.querySelector("[data-undone]")).toHaveTextContent("Undone");
    expect(all().some((text) => text!.includes("Jira To Do → In Progress"))).toBe(true);
    const before = all().length;
    fireEvent.click(screen.getByRole("button", { name: /^6 changes/ }));
    expect(all()).toHaveLength(before + 6);
  });
});
