/** "What the Committer keeps to": what never goes in, and how commits are cut and worded. */
import { t, tx, useTx } from "@/platform/i18n";
import type { CommitRules as Rules, Delegation } from "@/platform/ipc";
import { commitRulesOf, ownFilesOf } from "./teamDraft";
import { ListFact, PickFact, type Choice, type Editing } from "./teamFields";
import styles from "./TeamPage.module.css";

const MB = 1024;
const SIZES = [500, MB, 5 * MB, 20 * MB];

/** "500 KB", "1 MB". */
const sizeName = (kb: number) => (kb < 1000 ? `${kb} KB` : `${Math.round((kb / MB) * 10) / 10} MB`);

/** The usual sizes, and the one it has when that is none of them. */
const sizes = (kb: number): Choice<string>[] =>
  [...new Set([...SIZES, kb])]
    .sort((a, b) => a - b)
    .map((n) => ({ value: String(n), name: sizeName(n), note: tx("is left out too") }));

const groups = (): Choice<Rules["group"]>[] => [
  { value: "concern", name: tx("One concern each"), note: tx("a test goes with the code it tests") },
  { value: "handOver", name: tx("One per hand-over"), note: tx("everything a hand-over changed") },
];

/** The examples are commit messages: they are shown as Git has them. */
const messages = (): Choice<Rules["message"]>[] => [
  {
    value: "history",
    name: tx("Like the history"),
    note: "ORD-733 Refuse orders once the shop has closed",
    mono: true,
  },
  {
    value: "conventional",
    name: "Conventional Commits",
    note: "fix(orders): refuse orders once the shop has closed",
    mono: true,
  },
  {
    value: "subjectAndReason",
    name: tx("Subject and reason"),
    note: "Refuse orders once the shop has closed, so nobody waits",
    mono: true,
  },
];

const lastLines = (): Choice<Rules["lastLine"]>[] => [
  { value: "nothing", name: t("factory.commit.nothing"), note: tx("no names of agents") },
  { value: "signedOff", name: "Signed-off-by", note: tx("with your name from Git") },
  { value: "coAuthored", name: "Co-authored-by", note: tx("names the agent that wrote it") },
];

/** `.openidea/factory`. The design book is committed like the project's other files, whichever is chosen. */
const ownFiles = (): Choice<ReturnType<typeof ownFilesOf>>[] => {
  const note = tx("the agreement only. The design book is the project's");
  return [
    { value: "keptOut", name: tx("Kept out of the history"), note },
    { value: "inHistory", name: tx("In the history with each version"), note },
  ];
};

export function CommitRules({ delegation, edit }: { delegation: Delegation; edit: Editing | null }) {
  const tx = useTx();
  const shown = edit?.draft.chosen ?? delegation;
  const rules = commitRulesOf(shown);
  const pick = (over: Partial<Rules>) => edit?.choose({ commit: { ...rules, ...over } });
  return (
    <dl className={styles.facts}>
      <ListFact
        name={tx("Never goes in")}
        field="never"
        patterns={rules.never}
        none={tx("No file")}
        edit={edit}
        note={tx("and any secret")}
      />
      <PickFact
        name={tx("Larger than")}
        value={String(rules.largerThanKb)}
        choices={sizes(rules.largerThanKb)}
        edit={edit}
        onPick={(kb) => pick({ largerThanKb: Number(kb) })}
      />
      <PickFact
        name={tx("Commits")}
        value={rules.group}
        choices={groups()}
        edit={edit}
        onPick={(group) => pick({ group })}
      />
      <PickFact
        name={t("factory.commit.message")}
        value={rules.message}
        choices={messages()}
        edit={edit}
        onPick={(message) => pick({ message })}
      />
      <PickFact
        name={tx("Last line")}
        value={rules.lastLine}
        choices={lastLines()}
        edit={edit}
        onPick={(lastLine) => pick({ lastLine })}
      />
      <PickFact
        name={tx("The factory's own files")}
        value={ownFilesOf(shown)}
        choices={ownFiles()}
        edit={edit}
        onPick={(to) => edit?.choose({ ownFiles: to })}
      />
    </dl>
  );
}
