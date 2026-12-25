/** What the team learned about a repository: on its page, and on the page of the task that learned it. */
import { useRef } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import { Icon, IconButton } from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import { promptInput } from "@/workbench/inputDialogs";
import { isFixed } from "../../board/model";
import { plainNames } from "../../shared/names";
import type { GoodToKnow, NetworkRepository } from "../../shared/networkTypes";
import { repositoriesOf } from "../../shared/repository";
import { LinkedText, TaskRef } from "../../shared/ui";
import { onlyHere, useFactory } from "../../store";
import { tell } from "../records";
import { ask } from "./ask";
import { useKnownNetwork, useNetwork } from "./model";
import styles from "./one.module.css";

/** As long as the host takes a line. */
const LONGEST = 200;

const changesNow = () => useKnownNetwork.getState().network?.changes ?? [];

async function addLine({ id, name }: NetworkRepository): Promise<void> {
  const text = await promptInput({
    title: txNow`Good to Know About ${name}`,
    label: "One line. Every agent that works there reads it.",
    okLabel: "Add",
    validate: (value) => {
      const { length } = value.trim();
      if (length === 0) return "Value must not be empty";
      return length > LONGEST ? txNow`${length} characters. At most ${LONGEST} fit.` : null;
    },
  });
  if (text) await ask({ type: "addKnowledge", repository: id, text });
}

/** `false` when the factory refused it. */
async function takeOut({ id }: NetworkRepository, line: GoodToKnow): Promise<boolean> {
  const before = new Set(changesNow().map((c) => c.id));
  if (!(await ask({ type: "takeOutKnowledge", repository: id, line: line.id }))) return false;
  const made = changesNow().find((c) => c.repository === id && !before.has(c.id));
  tell(
    txNow("Taken out. The agents no longer read it."),
    onlyHere(
      () =>
        void ask(
          made
            ? { type: "undoKnowledge", change: made.id, keep: "mine" }
            : { type: "addKnowledge", repository: id, text: line.text },
        ),
    ),
  );
  return true;
}

export function Learned({ repository }: { repository: NetworkRepository }) {
  const tx = useTx();
  const fixed = useFactory((s) => !s.factory || isFixed(s.factory));
  const section = useRef<HTMLElement>(null);
  const remove = async (line: GoodToKnow) => {
    // The button that was pressed goes with its line.
    if (await takeOut(repository, line))
      section.current?.querySelector<HTMLElement>("header button")?.focus({ preventScroll: true });
  };
  return (
    <section ref={section} className={styles.section} aria-label={tx("Good to know")}>
      <header>
        <h2>{tx("Good to know")}</h2>
        {!fixed && (
          <IconButton icon="plus" iconSize={14} title="Add What You Know" onClick={() => void addLine(repository)} />
        )}
      </header>
      {repository.good.length === 0 ? (
        <p className={styles.muted}>{tx("Nothing yet. What the team learns here is kept here.")}</p>
      ) : (
        <ul className={styles.good}>
          {repository.good.map((line) => (
            <li key={line.id}>
              <span className={styles.sign}>
                {line.by === "You" ? <RoleFace role="person" size={16} /> : <Icon name="idea" size={14} />}
              </span>
              <span className={styles.words}>
                <LinkedText>{line.text}</LinkedText>
                {line.task !== null && (
                  <span className={styles.from}>
                    {" "}
                    {tx("Learned in")} <TaskRef id={line.task} />
                  </span>
                )}
              </span>
              {!fixed && (
                <IconButton
                  icon="close"
                  iconSize={14}
                  className={styles.onRow}
                  title="Take It Out"
                  aria-label={tx`Take it out: ${plainNames(line.text)}`}
                  onClick={() => void remove(line)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** What this task taught the team, a line each with its Undo. Nothing while home is alone. */
export function LearnedInTask({ task }: { task: number }) {
  const several = useFactory((s) => !!s.factory && repositoriesOf(s.factory).length > 0);
  return several ? <Lines task={task} /> : null;
}

function Lines({ task }: { task: number }) {
  const tx = useTx();
  const network = useNetwork();
  const fixed = useFactory((s) => !s.factory || isFixed(s.factory));
  const lines = (network?.repositories ?? []).flatMap((r) =>
    r.good.filter((line) => line.task === task).map((line) => ({ r, line })),
  );
  if (lines.length === 0) return null;
  return (
    <ul className={styles.kept} aria-label={tx("What was learned")}>
      {lines.map(({ r, line }) => {
        const where = `\`${r.name}\``;
        return (
          <li key={`${r.id} ${line.id}`}>
            <span className={styles.sign}>
              <Icon name="idea" size={14} />
            </span>
            <span className={styles.words}>
              <LinkedText>{tx`Kept for ${where}: ${line.text}`}</LinkedText>
            </span>
            {!fixed && (
              <IconButton
                icon="undo"
                iconSize={14}
                title="Undo"
                aria-label={tx`Undo: ${plainNames(line.text)}`}
                onClick={() => void takeOut(r, line)}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
