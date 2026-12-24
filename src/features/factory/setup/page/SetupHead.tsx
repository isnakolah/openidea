/** Over the board before the start: how far the reading is, what was found, and the one button that starts the team. */
import clsx from "clsx";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { executeAction } from "@/platform/actions";
import { t, tx, useTx } from "@/platform/i18n";
import type { GitState, Setup } from "@/platform/ipc";
import { Button, Dialog, IconButton, Kbd, Menu, Spinner, tooltipAttrs } from "@/ui";
import { breathing, CountText, mo } from "@/ui/motion";
import { AGENTS_WINDOW, notifications, usePaneShown } from "@/workbench/contributions";
import { isToolWindowVisible, useToolWindowLayout } from "@/workbench/toolwindows/store";
import { writeToLead } from "../../place/Conversation";
import { worded } from "../../shared/hostWords";
import { FilesDialog } from "../Review";
import { isFinished } from "../plan/foundCard";
import {
  acceptSetup,
  addsSite,
  cancelReading,
  forgetFound,
  lookAtProject,
  setupPhase,
  teamCards,
  useSetup,
  type SetupPhase,
} from "../store";
import { begin } from "./begun";
import { Facts } from "./Facts";
import { gitLabel, gitMissing, gitSaid, saidBy, useFirstCommit } from "./firstCommit";
import { useProjectName } from "./names";
import { readOn } from "./reading";
import styles from "./page.module.css";

/** After this long, going on waits for the reading that was stopped before. */
const NOTICED_MS = 600;

const useLeadShown = () =>
  useSyncExternalStore(useToolWindowLayout.subscribe, () => isToolWindowVisible(AGENTS_WINDOW));

interface Said {
  title: string;
  sub: string;
  wrong?: boolean;
}

/** What puts a first card into the plan: there is one to hand over, or the Lead is told of one. */
const howToPlan = ({ found }: Setup): string =>
  found.some((f) => f.accepted && !isFinished(f))
    ? tx("Hand a card to the team to start.")
    : tx("Tell the Lead what should come first.");

function startAdds(setup: Setup, made: boolean): string {
  if (addsSite(setup))
    return made
      ? tx("The repository is made. Starting adds .openidea/factory and your Jira site in .openidea/workflow.toml.")
      : tx("Nothing is changed yet. Starting adds .openidea/factory and your Jira site in .openidea/workflow.toml.");
  return made
    ? tx("The repository is made. Starting adds one folder, .openidea/factory.")
    : tx("Nothing is changed yet. Starting adds one folder, .openidea/factory.");
}

function saidOf(setup: Setup, phase: SetupPhase, team: number, project: string, made: boolean): Said {
  if (phase === "reading")
    return { title: tx`Reading ${project}`, sub: setup.progress ? worded(setup.progress) : tx("Starting to read") };
  if (setup.error) return { title: tx("Reading stopped"), sub: worded(setup.error), wrong: true };
  if (phase === "stopped") return { title: tx("Stopped"), sub: tx("What was read is kept.") };
  if (phase === "question") return { title: tx("One question left"), sub: tx("The Lead asks what should come first.") };
  if (!team) return { title: tx("Nothing for the team"), sub: howToPlan(setup) };
  return { title: tx("Ready to start"), sub: startAdds(setup, made) };
}

export function SetupHead({ setup }: { setup: Setup }) {
  const tx = useTx();
  const project = useProjectName();
  const { busy, error, moved, repositoryMade, look } = useSetup();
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
  // The team works in copies, so what they start from comes before the start.
  const [making, setMaking] = useState<GitState | null>(null);
  const [gitProblem, setGitProblem] = useState<string | null>(null);
  const first = useFirstCommit(setGitProblem);
  const git = reading || failed ? null : (making ?? gitMissing(setup, look));
  const lacks = git && gitSaid(git, look, first.picked);
  const said: Said = lacks
    ? { title: lacks.text, sub: lacks.more, wrong: true }
    : saidOf(setup, phase, team, project, repositoryMade);
  const whyNot = phase === "question" ? tx("Tell the Lead what should come first.") : howToPlan(setup);
  const share = Math.min(1, Math.max(0, setup.share ?? 0));

  // The button that had the focus is another one now, or none.
  const was = useRef<string | null>(null);
  const state = failed ? "failed" : (git ?? phase);
  useLayoutEffect(() => {
    if (was.current === state) return;
    was.current = state;
    if (!paneShown || document.activeElement !== document.body) return;
    if (state === "question" && leadShown) writeToLead(null);
    else (main.current ?? moreButton.current)?.focus({ preventScroll: true });
  }, [state, paneShown, leadShown]);
  // A refusal belongs to what was pressed last.
  useEffect(() => () => useSetup.setState({ error: null, moved: false }), []);

  const [going, setGoing] = useState(false);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!going) return;
    const timer = setTimeout(() => setWaiting(true), NOTICED_MS);
    return () => {
      clearTimeout(timer);
      setWaiting(false);
    };
  }, [going]);
  const readAgain = async () => {
    if (going) return;
    setGoing(true);
    begin();
    try {
      await readOn();
    } finally {
      setGoing(false);
    }
  };
  // Not `disabled`, which would drop the focus while it works.
  const press = (run: () => unknown) => ({
    "aria-disabled": busy || going || making !== null || undefined,
    onClick: () => {
      if (!busy && !going && making === null) void run();
    },
  });
  const spinner = going && (
    <span aria-hidden="true" className={styles.spin}>
      <Spinner size={12} />
    </span>
  );
  const start = async () => {
    if (await acceptSetup()) {
      // The start lands on the board, also where Work was closed or covered meanwhile.
      await executeAction("factory.board.open");
      return;
    }
    // The host looked at Git again; what it misses is said and made here.
    const now = await lookAtProject();
    if (now && now.git !== "ready") useSetup.setState({ error: null });
  };
  const makeGit = async () => {
    if (!git) return;
    setMaking(git);
    setGitProblem(null);
    try {
      if (!(await first.make())) return;
      await lookAtProject();
      await readAgain();
    } catch (e) {
      setGitProblem(saidBy(e));
    } finally {
      setMaking(null);
    }
  };
  // It may be put into Git elsewhere meanwhile.
  const lacking = git !== null;
  useEffect(() => {
    if (!lacking) return;
    const again = () => void lookAtProject();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [lacking]);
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

  const sub = waiting && phase === "stopped" ? tx("Waiting for the stopped reading to end") : said.sub;
  const problem =
    gitProblem ??
    (error && worded(error)) ??
    (moved ? tx("The plan changed while you were looking at it. This is the newer one.") : null);
  return (
    <section aria-label={said.title} className={styles.head} {...mo("setup:head")}>
      <header>
        {reading && <i aria-hidden="true" className={clsx(styles.dot, breathing)} />}
        <h1>
          <CountText value={said.title} />
        </h1>
        <span
          role="status"
          className={said.wrong ? styles.wrongSub : styles.sub}
          {...tooltipAttrs(sub, undefined, true)}
        >
          <CountText value={sub} />
        </span>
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
            {...press(cancelReading)}
            {...tooltipAttrs(tx("What was read is kept"), undefined, true)}
          >
            Stop
          </Button>
        ) : git ? (
          <>
            <Button variant="ghost" onClick={first.choose}>
              Choose Files…
            </Button>
            <Button
              key="git"
              ref={main}
              variant="primary"
              {...press(makeGit)}
              data-setup-go=""
              aria-keyshortcuts="Meta+Enter"
            >
              {gitLabel(git)}
              <Kbd binding="Meta+Enter" className={styles.keys} />
            </Button>
          </>
        ) : failed ? (
          <Button key="again" ref={main} variant="primary" aria-busy={going || undefined} {...press(readAgain)}>
            {spinner}
            {tx("Try Again")}
          </Button>
        ) : phase === "stopped" ? (
          <Button key="on" ref={main} variant="primary" aria-busy={going || undefined} {...press(readAgain)}>
            {spinner}
            {tx("Go On")}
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
              data-tooltip-focus=""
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
              {...press(start)}
              data-setup-go=""
              aria-keyshortcuts="Meta+Enter"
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
          {problem}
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
                { label: "Read Again", disabled: busy || going, run: () => void readAgain() },
                {
                  label: "Show the Files It Adds…",
                  disabled: !setup.files.length,
                  run: () => setDialog("files"),
                },
                { kind: "separator" },
                { label: "Forget What Was Found…", disabled: busy || going, run: () => setDialog("forget") },
              ]
            : []
        }
      />
      {first.dialog}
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
