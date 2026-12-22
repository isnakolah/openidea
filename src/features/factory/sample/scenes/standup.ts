/** The standup, as the design's screens show it. */
import { executeAction } from "@/platform/actions";
import type { Member } from "@/platform/ipc";
import { loadStandup, useStandup } from "../../board/standupView";
import { setNow } from "../../shared/format";
import { at, busy, member, team } from "../people";
import type { Scene, Scenes } from "../scene";
import { dayBefore, openOn48, standup } from "../standup";
import { card, decision, message, paymentRule, tableForTwo } from "../table";

const WORK: Record<string, Member> = {
  Lead: team[0]!,
  "Builder-1": member("builder", 1, busy(48, "Fixing two review comments", "08:40")),
  "Builder-2": member("builder", 2, busy(49, "Writing the queue rules", "08:15")),
  "Builder-3": member("builder", 3, busy(44, "Keeping Pay on the screen at 200%", "08:55")),
  "Tester-1": member("tester", 1, busy(45, "Checking the menu page", "09:02")),
};

function factory() {
  const f = tableForTwo();
  const said = (id: string, author: string, time: string, text: string) => message(id, author, at(time), text);
  return tableForTwo({
    cards: [
      card(53, { title: "Staff view of the day", order: 0, checksTotal: 0 }),
      card(47, { title: "Email confirmation", order: 1, after: [52] }),
      card(50, { title: "Card deposits", state: "needsYou", people: ["Builder-3"], checksPassed: 2, checksTotal: 4 }),
      card(44, {
        title: "Zoom on phones",
        state: "building",
        people: ["Builder-3"],
        checksPassed: 3,
        checksFailed: 1,
        checksTotal: 4,
        returns: 1,
      }),
      card(49, { title: "Waiting list", state: "building", people: ["Builder-2"], checksPassed: 1, checksTotal: 4 }),
      card(45, { title: "Photo menu", state: "testing", people: ["Tester-1"], checksPassed: 3, checksTotal: 5 }),
      card(48, {
        title: "Narrow-screen fixes",
        state: "review",
        people: ["Builder-1"],
        checksPassed: 3,
        checksTotal: 3,
      }),
      card(52, {
        title: "Refuse orders after closing",
        state: "review",
        people: ["Reviewer"],
        checksPassed: 3,
        checksTotal: 3,
        returns: 1,
      }),
      card(43, { title: "Table plan", state: "needsYou", people: ["Reviewer"], checksPassed: 4, checksTotal: 4 }),
      card(46, { title: "Mobile checkout", state: "done", version: 7, sinceMs: at("08:52") }),
      card(41, { title: "Book a table", state: "done", version: 6, sinceMs: at("16:20", -1) }),
    ],
    members: team.map(
      (m): Member => WORK[m.name] ?? { ...m, state: "idle", task: null, activity: null, sinceMs: null },
    ),
    briefing: { ...f.briefing, now: [], since: [], next: [], watch: [], needsYou: [] },
    earlierBriefings: [],
    delegation: { ...f.delegation, autoLand: false, landing: { type: "pullRequest", target: null } },
    decisions: [
      {
        ...paymentRule,
        question: "Allow a change to a payment rule?",
        why: "A deposit is held when the table is booked, not when the guest arrives. Payment rules are yours to decide.",
      },
      decision("d52", "Add opensAt to the refusal?", at("08:58"), {
        kind: "choice",
        task: 52,
        why: "Ida Holm asked in Jira for the next opening time. That adds a field to the response of POST /orders, and changes to the API are yours to decide.",
        options: [
          { id: "add", label: "Add it", detail: null, recommended: true },
          { id: "keep", label: "Keep as is", detail: null, recommended: false },
        ],
      }),
      decision("d43", "Open its pull request?", at("09:05"), {
        kind: "pullRequest",
        task: 43,
        why: "Four of four checks pass. The pull request would go to the booking team.",
        options: [
          { id: "open", label: "Open the pull request", detail: null, recommended: true },
          { id: "stop", label: "Not yet", detail: null, recommended: false },
        ],
      }),
    ],
    leadTalk: [
      said(
        "lt1",
        "Lead",
        "15:04",
        "What waits for you stays on top of the message box until you answer it. Everything else keeps moving.",
      ),
      said("lt2", "You", "15:05", "what is holding up the staff view?"),
      said("lt3", "Lead", "15:05", "#53 waits for a free Builder. #49 is closest to done, about 20 minutes."),
      said(
        "lt4",
        "Lead",
        "15:06",
        "Two things changed in Jira. CRT-741 was raised to High, so #45 goes ahead of #44. Ida Holm commented on CRT-733; it is on #52.",
      ),
    ],
  });
}

function scene(over: Partial<Scene> = {}): Scene {
  setNow(at("15:06"));
  const { open, ...rest } = over;
  return {
    factory: factory(),
    standups: [standup(), dayBefore()],
    ...rest,
    open: async () => {
      await executeAction("factory.standup.open");
      await executeAction("factory.lead.open");
      await open?.();
    },
  };
}

export const standupScenes: Scenes = {
  Standup: () => scene({ dark: true }),
  /** One question was answered, everyone is named, and the next question is about what moves. */
  StandupAsk: () =>
    scene({
      standups: [
        standup({
          notes: [openOn48],
          form: { short: [], people: ["done", "moving", "held", "next"], wishes: [] },
        }),
        dayBefore(),
      ],
      open: async () => {
        // Reading it for the first time starts with the whole standup.
        await loadStandup("table-for-two");
        useStandup.setState({ scope: { section: "moving" } });
      },
    }),
};
