/**
 * One voice: the person hears the Lead, never which of its team did what. What the team wrote to each
 * other names its members; where such words reach the person, the names go. The factory's own sentences are said in
 * the person's language.
 */
import { tx } from "@/platform/i18n";
import { worded } from "./hostWords";

const ROLE = "(?:Builder|Tester|Designer|Architect|Reviewer|Committer)";
/** Whom a message or a sentence of it is addressed to, before its words. */
const ADDRESS = /(^|[.?!]\s+)(?:@[A-Z][\w-]*[\s,:]+)+(\S)/g;
/** "@Tester", "Tester-1" and "Tester 1", but not a product of the project's own that is called "Builder". */
const MEMBER = new RegExp(`(^|[^\\w\`/-])(?:@${ROLE}(?:-\\d+)?|${ROLE}[- ]\\d+)(?![\\w-])`, "g");

export function inOneVoice(text: string): string {
  const said = text.replace(ADDRESS, (_, before: string, first: string) => before + first.toUpperCase());
  const named = said.replace(MEMBER, (_, before: string, at: number) => {
    const starts = at + before.length === 0 || /[.?!]\s+$/.test(said.slice(0, at) + before);
    return before + (starts ? tx("The team") : tx("the team"));
  });
  return worded(named);
}
