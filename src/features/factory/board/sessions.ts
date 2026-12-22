/** What the title bar's card says about a session of the factory: its task, and the question it waits on. */
import { tx } from "@/platform/i18n";
import type { Decision, FactorySnapshot, Member } from "@/platform/ipc";
import type { SessionQuestion, SessionWork, SessionWorkService } from "@/workbench/contributions";
import { answerDecision, inOrder, ticketKey, wantsTicket, wantsWords } from "../shared/decide";
import { duration, now } from "../shared/format";
import { personLabel } from "../shared/ui";
import { useFactory } from "../store";
import { isFixed, waitingDecisions } from "./model";

/** `hold.ts +8 −7`: the files and lines of a proposed change. */
export function proposedIn(diff: string | null): string | null {
  if (!diff) return null;
  const lines = diff.split("\n");
  const files = lines.flatMap((l) => (l.startsWith("+++ ") ? [l.slice(4).trim().split("/").at(-1)!] : []));
  const count = (sign: string) => lines.filter((l) => l.startsWith(sign) && !l.startsWith(sign.repeat(3))).length;
  return `${files.join(", ")} +${count("+")} −${count("-")}`.trim();
}

function questionOf(d: Decision): SessionQuestion {
  const options = inOrder(d.options);
  return {
    question: d.question,
    why: [d.why, d.recommendation].filter(Boolean).join(" ") || null,
    options,
    proposed: proposedIn(d.diff),
    waited: () => duration(now() - d.askedMs),
    answer: async (id, words) => {
      const option = options.find((o) => o.id === id) ?? options.find(wantsWords);
      if (!option) throw new Error(tx("Choose one of the answers."));
      if (wantsTicket(option) && !ticketKey(words ?? ""))
        throw new Error(tx("Write the key of a ticket, such as CRT-719."));
      if (wantsWords(option) && !words) throw new Error(tx("Say what should change."));
      const outcome = await answerDecision(d, option.id, wantsTicket(option) ? ticketKey(words!) : words);
      if (outcome === "stale")
        throw new Error(
          tx("The question changed before your answer arrived, so nothing was decided. This is how it stands now."),
        );
      if (outcome === "failed") throw new Error(tx("Your answer was not recorded"));
    },
  };
}

/** The question `member` waits on: its task's, or for the Lead the oldest of all. */
export function workOfMember(factory: FactorySnapshot, member: Member): SessionWork {
  const waiting = isFixed(factory) ? [] : waitingDecisions(factory);
  const decision = member.role === "lead" ? waiting[0] : waiting.find((d) => d.task !== null && d.task === member.task);
  const task = member.task ?? decision?.task ?? null;
  const card = factory.cards.find((c) => c.id === task);
  return {
    title: card ? `#${card.id} ${card.title}` : personLabel(member.name, member),
    line: member.activity ?? card?.line ?? "",
    question: decision ? questionOf(decision) : null,
  };
}

/** Kept by snapshot: the same answer until the factory says something new. */
const known = new WeakMap<FactorySnapshot, Map<string, SessionWork | null>>();

export const sessionWork: SessionWorkService = {
  of: (session) => {
    const { factory } = useFactory.getState();
    if (!factory) return null;
    const works = known.get(factory) ?? new Map<string, SessionWork | null>();
    known.set(factory, works);
    if (!works.has(session)) {
      const member = factory.members.find((m) => m.session === session);
      works.set(session, member ? workOfMember(factory, member) : null);
    }
    return works.get(session)!;
  },
  subscribe: (listener) => useFactory.subscribe(listener),
};
