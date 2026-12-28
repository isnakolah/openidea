/** What a member does and did, in the person's language. The host sends the parts of the sentence only. */
import type { tx as txNow } from "@/platform/i18n";
import { memberWord } from "../shared/mentions";
import { plainNames } from "../shared/names";
import { isNotKept } from "./model";
import type { StepVerb, WorkStep } from "./types";

type Tx = typeof txNow;
type Say = (step: WorkStep, tx: Tx) => string;

const several = ({ count }: WorkStep) => (count !== null && count > 1 ? count : null);
/** A task in it goes by its name: "#57" is "ORD-820". */
const named = ({ object }: WorkStep) => object && plainNames(object);

/** What went wrong, for the verbs that have no words of their own for it. */
const ended =
  (past: Say): Say =>
  (step, tx) => {
    const object = named(step);
    if (object && step.end === "failed") return tx`Failed: ${object}`;
    if (object && step.end === "stopped") return tx`Stopped: ${object}`;
    return past(step, tx);
  };

function commits(step: WorkStep, tx: Tx): string {
  const { count, of } = step;
  const left = of ? of.all - of.done : 0;
  if (count === null) return tx("Sorted the changes");
  if (count === 0) return left === 1 ? tx("Left 1 file out") : left ? tx`Left ${left} files out` : tx("No commits");
  if (left === 1)
    return count === 1 ? tx("Made 1 commit, left 1 file out") : tx`Made ${count} commits, left 1 file out`;
  if (left > 1)
    return count === 1 ? tx`Made 1 commit, left ${left} files out` : tx`Made ${count} commits, left ${left} files out`;
  return count === 1 ? tx("Made 1 commit") : tx`Made ${count} commits`;
}

function tested({ tests, end }: WorkStep, tx: Tx): string {
  if (end === "stopped") return tx("Stopped the tests");
  if (!tests) return end === "failed" ? tx("The tests failed") : tx("Ran the tests");
  const { passed, failed } = tests;
  const total = tests.total ?? passed + failed;
  if (failed > 0) return failed === 1 ? tx`1 of ${total} tests fails` : tx`${failed} of ${total} tests fail`;
  // The run itself broke, whatever its tests say.
  if (end === "failed") return tx("The tests failed");
  if (passed < total) return tx`${passed} of ${total} tests pass`;
  return total === 1 ? tx("The test passes") : tx`All ${total} tests pass`;
}

function checked({ tests, of, end }: WorkStep, tx: Tx): string {
  if (end === "stopped") return tx("Stopped checking the criteria");
  if (!tests) return end === "failed" ? tx("The criteria do not hold") : tx("Checked the criteria");
  const { passed, failed } = tests;
  const total = tests.total ?? of?.all ?? passed + failed;
  if (failed > 0) return failed === 1 ? tx`1 of ${total} criteria fails` : tx`${failed} of ${total} criteria fail`;
  if (passed < total) return tx`${passed} of ${total} criteria pass`;
  return total === 1 ? tx("The criterion passes") : tx`All ${total} criteria pass`;
}

function built({ object, count, end }: WorkStep, tx: Tx): string {
  if (end === "stopped") return tx("Stopped the build");
  if (end === "failed") {
    if (!count) return tx("The build failed");
    return count === 1 ? tx("The build failed, 1 error") : tx`The build failed, ${count} errors`;
  }
  return object ? tx`Built ${object}` : tx("Built the project");
}

function ran({ object, end }: WorkStep, tx: Tx): string {
  if (end === "failed") return object ? tx`${object} failed` : tx("A command failed");
  if (end === "stopped") return object ? tx`Stopped ${object}` : tx("Stopped a command");
  return object ? tx`Ran ${object}` : tx("Ran a command");
}

const isLead = (name: string) => /^lead$/i.test(name);
/** "tester 2" and "Tester-2" are "Tester 2"; without an object it is the person who is asked. */
const whom = (name: string) => memberWord(name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, " "));

const notes = ({ count }: WorkStep, tx: Tx) => (count === 1 ? tx("Left 1 note") : tx`Left ${count} notes`);

const WORDS: Record<StepVerb, readonly [now: Say, past: Say]> = {
  read: [
    (s, tx) => (several(s) ? tx`Reads ${s.count} files` : s.object ? tx`Reads ${s.object}` : tx("Reads files")),
    ended((s, tx) => (several(s) ? tx`Read ${s.count} files` : s.object ? tx`Read ${s.object}` : tx("Read files"))),
  ],
  edit: [
    (s, tx) => (several(s) ? tx`Edits ${s.count} files` : s.object ? tx`Edits ${s.object}` : tx("Edits files")),
    ended((s, tx) =>
      several(s) ? tx`Edited ${s.count} files` : s.object ? tx`Edited ${s.object}` : tx("Edited files"),
    ),
  ],
  write: [
    (s, tx) => (s.object ? tx`Writes ${s.object}` : tx("Writes a file")),
    ended((s, tx) => (s.object ? tx`Wrote ${s.object}` : tx("Wrote a file"))),
  ],
  delete: [
    (s, tx) => (s.object ? tx`Deletes ${s.object}` : tx("Deletes a file")),
    ended((s, tx) => (s.object ? tx`Deleted ${s.object}` : tx("Deleted a file"))),
  ],
  run: [(s, tx) => (s.object ? tx`Runs ${s.object}` : tx("Runs a command")), ran],
  test: [(_, tx) => tx("Runs the tests"), tested],
  check: [
    ({ of, tests }, tx) => {
      const all = of?.all ?? tests?.total ?? 0;
      return all > 1 ? tx`Checks the ${all} criteria` : tx("Checks the criteria");
    },
    checked,
  ],
  build: [(s, tx) => (s.object ? tx`Builds ${s.object}` : tx("Builds the project")), built],
  open: [
    (s, tx) => (s.object ? tx`Opens ${s.object}` : tx("Opens a page")),
    ended((s, tx) => (s.object ? tx`Opened ${s.object}` : tx("Opened a page"))),
  ],
  look: [
    (s, tx) => (s.object ? tx`Looks at ${s.object}` : tx("Looks around")),
    ended((s, tx) => (s.object ? tx`Looked at ${s.object}` : tx("Looked around"))),
  ],
  sort: [(_, tx) => tx("Sorts the changes"), commits],
  commit: [(_, tx) => tx("Commits the changes"), commits],
  review: [
    (s, tx) => (s.object ? tx`Reviews ${s.object}` : tx("Reviews the change")),
    ended((s, tx) => (s.count ? notes(s, tx) : s.object ? tx`Reviewed ${s.object}` : tx("Reviewed the change"))),
  ],
  note: [
    (s, tx) => (s.object ? tx`Writes a note on ${s.object}` : tx("Writes a note")),
    (s, tx) => (s.count ? notes(s, tx) : s.object ? tx`Left a note on ${s.object}` : tx("Left a note")),
  ],
  plan: [
    (s, tx) => (s.object ? tx`Plans ${named(s)}` : tx("Writes the plan")),
    ended((s, tx) => (s.object ? tx`Planned ${named(s)}` : tx("Wrote the plan"))),
  ],
  assign: [
    (s, tx) => (s.object ? tx`Hands out ${named(s)}` : tx("Hands out work")),
    ended((s, tx) => (s.object ? tx`Handed out ${named(s)}` : tx("Handed out work"))),
  ],
  ask: [
    (step, tx) => {
      if (step.texts !== "shown" && !step.object) return tx("Asks a question");
      if (!step.object) return tx("Asks you");
      return isLead(step.object) ? tx("Asks the Lead") : tx`Asks ${whom(step.object)}`;
    },
    (step, tx) => {
      if (step.texts !== "shown" && !step.object) return tx("Asked a question");
      if (!step.object) return tx("Asked you");
      return isLead(step.object) ? tx("Asked the Lead") : tx`Asked ${whom(step.object)}`;
    },
  ],
  answer: [(_, tx) => tx("Answers a question"), (_, tx) => tx("Answered a question")],
  handOver: [(_, tx) => tx("Hands over"), (_, tx) => tx("Handed over")],
  search: [
    (s, tx) => (s.object ? tx`Searches for ${s.object}` : tx("Searches the project")),
    ended((s, tx) => (s.object ? tx`Searched for ${s.object}` : tx("Searched the project"))),
  ],
  think: [(_, tx) => tx("Thinks it over"), (_, tx) => tx("Thought it over")],
  use: [
    (s, tx) => (s.object ? tx`Uses ${s.object}` : tx("Uses a tool")),
    ended((s, tx) => (s.object ? tx`Used ${s.object}` : tx("Used a tool"))),
  ],
  repository: [
    (s, tx) => (s.object ? tx`Chooses ${named(s)}` : tx("Chooses the repository")),
    ended((s, tx) => (s.object ? tx`Chose ${named(s)}` : tx("Chose the repository"))),
  ],
  brief: [(_, tx) => tx("Writes the brief"), (_, tx) => tx("Wrote the brief")],
};

const OF_A_FILE: ReadonlySet<StepVerb> = new Set(["read", "edit", "write", "delete", "review", "note"]);
/** What the host calls the design book: its own words, not a name. */
const DESIGN = "the design";
const inWords = (step: WorkStep, tx: Tx): WorkStep =>
  step.object === DESIGN ? { ...step, object: tx("the design") } : step;
/** A name has a space before it in a Chinese sentence, a Chinese word has none. */
const joined = (text: string) => text.replace(/(\p{Script=Han}) (?=\p{Script=Han})/gu, "$1");

/** While the texts are held back, the path still tells which file it is. */
const withFile = (step: WorkStep): WorkStep =>
  step.object === null && step.path && OF_A_FILE.has(step.verb)
    ? { ...step, object: step.path.slice(step.path.lastIndexOf("/") + 1) }
    : step;

function sentence(step: WorkStep, tense: 0 | 1, tx: Tx): string {
  const text = WORDS[step.verb][tense](inWords(withFile(step), tx), tx);
  return step.object === DESIGN ? joined(text) : text;
}

/** A newer host may know more verbs: then the object stands alone. */
const say = (step: WorkStep, tense: 0 | 1, tx: Tx): string =>
  Object.hasOwn(WORDS, step.verb) ? sentence(step, tense, tx) : (named(step) ?? "");

/** "Edits OrderService.cs". */
export const doing = (step: WorkStep, tx: Tx): string => say(step, 0, tx);
/** "Edited OrderService.cs", "2 of 63 tests fail", "Made 2 commits, left 3 files out". */
export const did = (step: WorkStep, tx: Tx): string => say(step, 1, tx);
/** As the step stands. */
export const said = (step: WorkStep, tx: Tx): string => (step.endedMs === null ? doing : did)(step, tx);
/** Why there is nothing to see in a step whose texts were given up; else nothing. */
export const notKept = (step: WorkStep, tx: Tx): string | null =>
  isNotKept(step) ? tx("Not kept: the secret files could not be read in time") : null;
