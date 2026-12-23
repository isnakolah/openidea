/** Over the board before the start: how far the reading is, what was found, and the one button that starts the team. */
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { t, tx, useTx } from "@/platform/i18n";
import type { Setup } from "@/platform/ipc";
import { Button, Dialog, IconButton, Kbd, Menu, tooltipAttrs } from "@/ui";
import { CountText, mo } from "@/ui/motion";
import { AGENTS_WINDOW, notifications, usePaneShown } from "@/workbench/contributions";
import { isToolWindowVisible, useToolWindowLayout } from "@/workbench/toolwindows/store";
import { writeToLead } from "../../place/Conversation";
import { worded } from "../../shared/hostWords";
import { FilesDialog } from "../Review";
import { acceptSetup, cancelReading, forgetFound, setupPhase, teamCards, useSetup, type SetupPhase } from "../store";
import { begin } from "./begun";
import { Facts } from "./Facts";
import { useProjectName } from "./names";
import { readOn } from "./reading";
import styles from "./page.module.css";

const useLeadShown = () =>
  useSyncExternalStore(useToolWindowLayout.subscribe, () => isToolWindowVisible(AGENTS_WINDOW));

interface Said {
  title: string;
  sub: string;
  wrong?: boolean;
}

function saidOf(setup: Setup, phase: SetupPhase, team: number, project: string, made: boolean): Said {
  if (phase === "reading")
    return { title: tx`Reading ${project}`, sub: setup.progress ? worded(setup.progress) : tx("Starting to read") };
  if (setup.error) return { title: tx("Reading stopped"), sub: worded(setup.error), wrong: true };
  if (phase === "stopped") return { title: tx("Stopped"), sub: tx("What was read is kept.") };
  if (phase === "question") return { title: tx("One question left"), sub: tx("The Lead asks what should come first.") };
  if (!team) return { title: tx("Nothing for the team"), sub: tx("Hand a card to the team to start.") };
  return {
    title: tx("Ready to start"),
    sub: made
      ? tx("The repository is made. Starting adds one folder, .openidea/factory.")
      : tx("Nothing is changed yet. Starting adds one folder, .openidea/factory."),
  };
}

export function SetupHead({ setup }: { setup: Setup }) {
  const tx = useTx();
  const project = useProjectName();
  const { busy, error, moved, repositoryMade } = useSetup();
  const leadShown = useLeadShown();
  const paneShown = usePaneShown();
  const [more, setMore] = useState(false);
  const [dialog, setDialog] = useState<"files" | "forget" | null>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLButtonElement>(null);

  const phase = setupPhase({ setup });
  const team = teamCards(setup).length;
  const reading = phase === "reading";
  const failed = !reading && !!setup.error;
  const said = saidOf(setup, phase, team, project, repositoryMade);
  const whyNot =
    phase === "question" ? tx("Tell the Lead what should come first.") : tx("Hand a card to the team to start.");
  const share = Math.min(1, Math.max(0, setup.share ?? 0));

  // The button that had the focus is another one now, or none.
  const was = useRef<string | null>(null);
  const state = failed ? "failed" : phase;
  useLayoutEffect(() => {
    if (was.current === state) return;
    was.current = state;
    if (!paneShown || document.activeElement !== document.body) return;
    if (state === "question" && leadShown) writeToLead(null);
    else (main.current ?? moreButton.current)?.focus({ preventScroll: true });
  }, [state, paneShown, leadShown]);
  // A refusal belongs to what was pressed last.
  useEffect(() => () => useSetup.setState({ error: null, moved: false }), []);

  const readAgain = () => {
    begin();
    void readOn();
  };
  const forget = async () => {
    setDialog(null);
    if (!(await forgetFound())) return;
    begin();
    notifications().notify({
      level: "info",
      title: "Forgotten. Nothing was changed.",
      tone: "ok",
      key: "factory.setup",
    });
  };

  const problem = error ?? (moved ? tx("The plan changed while you were looking at it. This is the newer one.") : null);
  return (
    <section aria-label={said.title} className={styles.head} {...mo("setup:head")}>
      <header>
        {reading && <i aria-hidden="true" className={styles.dot} />}
        <h1>
          <CountText value={said.title} />
        </h1>
        <span
          role="status"
          className={said.wrong ? styles.wrongSub : styles.sub}
          {...tooltipAttrs(said.sub, undefined, true)}
        >
          <CountText value={said.sub} />
        </span>
        <span className={styles.grow} />
        {!leadShown && (
          <Button variant="ghost" icon="toolwindow-agents" onClick={() => writeToLead(null)}>
            Ask the Lead
          </Button>
        )}
        {!reading && (
          <IconButton
            ref={moreButton}
            icon="more-horizontal"
            size="large"
            title="More Actions"
            aria-haspopup="menu"
            aria-expanded={more}
            onClick={() => setMore(!more)}
          />
        )}
        {reading ? (
          <Button
            key="stop"
            ref={main}
            disabled={busy}
            onClick={() => void cancelReading()}
            {...tooltipAttrs(tx("What was read is kept"), undefined, true)}
          >
            Stop
          </Button>
        ) : failed ? (
          <Button key="again" ref={main} variant="primary" disabled={busy} onClick={readAgain}>
            Try Again
          </Button>
        ) : phase === "stopped" ? (
          <Button key="on" ref={main} variant="primary" disabled={busy} onClick={readAgain}>
            Go On
          </Button>
        ) : (
          (phase === "ready" || phase === "question") &&
          (team === 0 ? (
            <Button
              key="none"
              ref={main}
              variant="primary"
              className={styles.cant}
              // Not `disabled`: the keyboard reaches the reason too.
              aria-disabled
              aria-description={whyNot}
              {...tooltipAttrs(whyNot, undefined, true)}
            >
              Start
            </Button>
          ) : (
            <Button
              key="start"
              ref={main}
              variant="primary"
              disabled={busy}
              data-setup-go=""
              aria-keyshortcuts="Meta+Enter"
              onClick={() => void acceptSetup()}
              {...tooltipAttrs(tx("Start the team"), undefined, true)}
            >
              {t("factory.setup.start", { count: team })}
              <Kbd binding="Meta+Enter" className={styles.keys} />
            </Button>
          ))
        )}
      </header>
      {problem && (
        <p role="alert" className={styles.problem}>
          {error ? worded(problem) : problem}
        </p>
      )}
      <Facts setup={setup} />
      {reading && (
        <span
          role="progressbar"
          aria-label={said.title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={setup.share == null ? undefined : Math.round(share * 100)}
          aria-valuetext={said.sub}
          className={styles.line}
        >
          <i style={{ transform: `scaleX(${share})` }} />
        </span>
      )}
      <Menu
        open={more}
        onClose={() => setMore(false)}
        anchor={moreButton}
        placement="bottom-end"
        aria-label={tx("More Actions")}
        items={
          more
            ? [
                { label: "Read Again", run: readAgain },
                {
                  label: "Show the Files It Adds…",
                  disabled: !setup.files.length,
                  run: () => setDialog("files"),
                },
                { kind: "separator" },
                { label: "Forget What Was Found…", run: () => setDialog("forget") },
              ]
            : []
        }
      />
      {dialog === "files" && <FilesDialog setup={setup} onClose={() => setDialog(null)} />}
      {dialog === "forget" && (
        <Dialog
          open
          title="Forget what was found?"
          width={440}
          onClose={() => setDialog(null)}
          buttons={[
            { label: "Cancel", role: "cancel", autoFocus: true },
            { label: "Forget What Was Found", role: "default", onClick: () => void forget() },
          ]}
        >
          <p className={styles.ask}>
            {tx(
              "The cards, the facts and what you corrected are removed. Your files, branches and tickets stay as they are.",
            )}
          </p>
        </Dialog>
      )}
    </section>
  );
}
