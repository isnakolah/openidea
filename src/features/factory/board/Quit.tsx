import { useEffect, useId, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { FactoryProject } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Dialog, Icon, Radio } from "@/ui";
import { factoryClient } from "../client";
import { taskTitle } from "../shared/names";
import { useFactory } from "../store";
import { useQuit, type QuitAnswer } from "./leaving";
import styles from "./quit.module.css";

export function QuitDialog() {
  const asked = useQuit((s) => s.answer !== null);
  return asked ? <Question /> : null;
}

type Choice = Exclude<QuitAnswer, "stay">;

const CARDS: readonly { value: Choice; label: string; detail: string }[] = [
  {
    value: "keep",
    label: "Keep it running in the background",
    detail: "The team goes on until you open OpenIDEA again, log out or restart the computer.",
  },
  {
    value: "pause",
    label: "Pause it, then quit",
    detail: "The current step finishes and the work is saved. The team starts again when you open the project.",
  },
];

/** The other factories at work on this computer; none when the host can't say. */
function useOthers(title: string): readonly FactoryProject[] {
  const root = useProject((s) => s.project?.root);
  const [projects, setProjects] = useState<readonly FactoryProject[]>([]);
  useEffect(() => {
    factoryClient()
      .projects()
      .then(setProjects, () => {});
  }, []);
  return projects.filter((p) => p.root !== root && p.title !== title && !p.paused && p.running > 0);
}

function Question() {
  const tx = useTx();
  const name = useId();
  const { answer, busy: going, error } = useQuit();
  const factory = useFactory((s) => s.factory);
  const others = useOthers(factory?.title ?? "");
  // Started at login, the background host has every factory of this computer, whatever is chosen here.
  const always = useProject((s) => s.settings?.agents?.automations?.autoStartService === true);
  const [choice, setChoice] = useState<Choice>("keep");
  if (!answer || !factory) return null;
  const busy = factory.cards.filter((c) => c.state === "building" || c.state === "testing");
  const names = others.map((p) => p.title).join(", ");
  return (
    <Dialog
      open
      title="Quit OpenIDEA?"
      width={680}
      onClose={() => answer("stay")}
      primaryEnter
      footerStart={<span className={styles.once}>{tx("Asked once. Change it in Settings, Software Factory.")}</span>}
      buttons={[
        { label: "Cancel", role: "cancel", disabled: going },
        { label: "Quit", role: "default", autoFocus: true, disabled: going, onClick: () => answer(choice) },
      ]}
    >
      <div className={styles.quit}>
        <b>{tx`${factory.title} is working on this computer`}</b>
        <p>{tx("What should happen to it when OpenIDEA quits?")}</p>
        <div
          role="radiogroup"
          aria-label={tx("What should happen to it when OpenIDEA quits?")}
          className={styles.cards}
        >
          {CARDS.map((c) => (
            <div
              key={c.value}
              className={styles.card}
              data-chosen={choice === c.value || undefined}
              onClick={() => !going && setChoice(c.value)}
            >
              <Radio
                name={name}
                checked={choice === c.value}
                disabled={going}
                label={<b>{tx(c.label)}</b>}
                aria-describedby={`${name}-${c.value}`}
                onChange={() => setChoice(c.value)}
              />
              <p id={`${name}-${c.value}`}>{tx(c.detail)}</p>
              {c.value === "pause" && busy.length > 0 && (
                <p>
                  {busy.length === 1 ? tx("In progress:") : tx`${busy.length} tasks in progress:`}{" "}
                  {busy.map((c) => taskTitle(c, factory)).join(", ")}
                </p>
              )}
            </div>
          ))}
        </div>
        {going && <p role="status">{tx("Starting it in the background…")}</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <ul className={styles.notes}>
          {others.length > 0 && (
            <li>
              <Icon name="server" size={14} />
              <span>
                <b>{tx`Also at work on this computer: ${names}.`}</b>{" "}
                {choice === "keep" || always
                  ? tx("That goes on in the background too.")
                  : tx("That stops too, and goes on when OpenIDEA is open again.")}
              </span>
            </li>
          )}
          <li>
            <Icon name="info" size={14} />
            <span>
              {tx(
                "When you open the project again, the status bar and the Lead's update say what happened while you were away.",
              )}
            </span>
          </li>
        </ul>
      </div>
    </Dialog>
  );
}
