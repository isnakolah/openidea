/**
 * The buttons of a session whose worktree was removed: Read Transcript, and a split button
 * that resumes it where the "Resume in" menu says (the recommended place until another is
 * picked). A place that switches or shelves the main checkout asks first.
 */
import clsx from "clsx";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { commands, type AgentTask, type ResumeOptions, type ResumePlace } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { call } from "@/platform/ipc";
import { Button, Icon, Popup } from "@/ui";
import { ask, showError } from "@/workbench/messages";
import { taskDisplayTitle } from "../model";
import { mainCheckoutChange, resumeChoices, resumeLabel } from "./resumeOptions";
import { refreshWorkStatus } from "./sessionsState";
import styles from "./ResumeActions.module.css";

/** The place picked per session, kept while Sessions stays open. */
const picked = new Map<string, ResumePlace>();

export function ResumeActions({
  task,
  onRead,
  onResumed,
}: {
  task: AgentTask;
  /** Opens the chat to read; it can't be continued until resumed. */
  onRead: () => void;
  onResumed: () => void;
}) {
  const tx = useTx();
  // Options of the session and moment they were read for; others' are stale.
  const key = `${task.id}:${task.updatedMs ?? 0}`;
  const [loaded, setLoaded] = useState<{ key: string; options: ResumeOptions } | null>(null);
  const options = loaded?.key === key ? loaded.options : null;
  const [place, setPlace] = useState<ResumePlace | null>(() => picked.get(task.id) ?? null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const chevron = useRef<HTMLButtonElement>(null);
  const items = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    let live = true;
    call(commands.agentResumeOptions(task.id))
      .then((o) => live && setLoaded({ key, options: o }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [task.id, key]);

  const choices = options ? resumeChoices(options, tx) : [];
  const choice =
    choices.find((c) => c.place === place && !c.unavailable) ?? choices.find((c) => c.recommended) ?? choices[0];

  const pick = (p: ResumePlace) => {
    picked.set(task.id, p);
    setPlace(p);
    setOpen(false);
    chevron.current?.focus();
  };

  const resume = async () => {
    if (!options || !choice || busy) return;
    const change = mainCheckoutChange(options, choice, tx);
    if (change) {
      const title = taskDisplayTitle(task);
      const r = await ask({
        title: tx`Resume “${title}” in your main checkout?`,
        body: change,
        buttons: [{ id: "resume", label: resumeLabel(choice.place, tx), primary: true }],
      });
      if (r.button !== "resume") return;
    }
    setBusy(true);
    try {
      await call(commands.agentResumeIn(task.id, choice.place, true));
      picked.delete(task.id);
      void refreshWorkStatus();
      onResumed();
    } catch (e) {
      await showError(tx("Couldn't resume the session"), String(e));
    } finally {
      setBusy(false);
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const list = items.current.filter((b): b is HTMLButtonElement => !!b);
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      e.key === "Home"
        ? 0
        : e.key === "End"
          ? list.length - 1
          : (at + (e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length;
    list[next]?.focus();
  };

  const label = choice ? resumeLabel(choice.place, tx) : tx("Resume");
  return (
    <div className={styles.buttons}>
      <span className={styles.split}>
        <Button
          size="small"
          variant="primary"
          className={styles.primary}
          title={choice?.detail ?? label}
          disabled={!choice || busy}
          onClick={() => void resume()}
        >
          <span className={styles.label}>{label}</span>
        </Button>
        <Button
          ref={chevron}
          size="small"
          variant="primary"
          className={styles.chevron}
          aria-label={tx("Choose where to resume")}
          title={tx("Choose where to resume")}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={!choices.length || busy}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="chevron-down" size={10} />
        </Button>
      </span>
      <Button size="small" className={styles.secondary} onClick={onRead}>
        {tx("Read Transcript")}
      </Button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={chevron}
        placement="top-end"
        role="menu"
        aria-label={tx("Resume in")}
        className={styles.menu}
        autoFocus
        restoreFocus
      >
        <div onKeyDown={onMenuKey} className={styles.menuBody}>
          <span className={styles.menuTitle}>{tx("Resume in")}</span>
          {choices.map((c, i) => {
            const on = c.place === choice?.place;
            return (
              <button
                key={c.place}
                ref={(b) => {
                  items.current[i] = b;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                aria-disabled={!!c.unavailable}
                data-autofocus={on ? "" : undefined}
                className={clsx(styles.item, on && styles.itemOn, c.unavailable && styles.itemOff)}
                onClick={() => !c.unavailable && pick(c.place)}
              >
                <span className={styles.mark} aria-hidden="true">
                  {on && <Icon name="check" size={12} />}
                </span>
                <span className={styles.itemHead}>
                  <span className={styles.itemLabel}>{c.label}</span>
                  {c.recommended && <span className={styles.recommended}>{tx("Recommended")}</span>}
                </span>
                <span className={styles.itemDetail}>{c.unavailable ?? c.detail}</span>
              </button>
            );
          })}
        </div>
      </Popup>
    </div>
  );
}
