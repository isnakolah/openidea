/** Pieces the Game tab's views share: the row's tail, checks, tags. */
import { useRef, useState, type ReactNode } from "react";
import clsx from "clsx";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Candidate } from "@/platform/ipc";
import { Button, Chip, Icon, IconButton, Kbd, Menu, Toolbar } from "@/ui";
import { tooltipAttrs } from "@/ui/Tooltip";
import type { CheckLine } from "./place";
import { viewOf, viewsOf } from "./place";
import { usePlace, type View } from "./source";
import { useGame } from "./store";
import styles from "./Game.module.css";

const VIEWS: Record<View, string> = {
  play: "Play the Game",
  clip: "Watch the Clip",
  round: "Compare Before and After",
  versions: "Versions",
};

/** The tab's one row: controls, what goes on, then where the person is and the way back. */
export function Bar({ controls, state, children }: { controls?: ReactNode; state: ReactNode; children?: ReactNode }) {
  const tx = useTx();
  const { task } = usePlace();
  return (
    <Toolbar className={styles.toolbar} aria-label={tx("Game")}>
      {controls}
      <span className={styles.state} role="status">
        {state}
      </span>
      <span className={styles.grow} />
      {children}
      <ViewMenu />
      {task !== null && (
        <Button
          size="small"
          variant="ghost"
          className={styles.back}
          onClick={() => void executeAction("factory.task.back")}
        >
          {tx("Back to Work")}
          <Kbd action="factory.task.back" className={styles.kbd} />
        </Button>
      )}
    </Toolbar>
  );
}

function ViewMenu() {
  const tx = useTx();
  const { detail, factory, chosen } = usePlace();
  const auto = useGame((s) => s.auto);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const views = viewsOf(detail, factory);
  const view = viewOf(detail, factory, chosen);
  return (
    <>
      <IconButton
        ref={button}
        size="small"
        icon="more-horizontal"
        title={tx("More")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={button}
        placement="bottom-end"
        items={[
          ...(views.length > 1
            ? views.map((v) => ({
                label: VIEWS[v],
                checked: v === view,
                run: () => usePlace.setState({ chosen: v }),
              }))
            : []),
          ...(views.length > 1 ? [{ kind: "separator" as const }] : []),
          {
            label: "Run Saved Changes by Themselves",
            checked: auto,
            hint: tx("While the game runs, a saved change to its files is compiled and takes over"),
            run: () => useGame.setState({ auto: !auto }),
          },
        ]}
      />
    </>
  );
}

/** Which exact commit is on screen. */
export function CandidateChip({ candidate }: { candidate: Candidate }) {
  const tx = useTx();
  return (
    <Chip icon="lock" title={tx("This exact commit; later edits do not change it")}>
      {tx`Candidate ${candidate.letter}`} · {candidate.commit.slice(0, 7)}
    </Chip>
  );
}

/** Where the person is, in a few words. */
export function Where({ children, title }: { children: string; title?: string }) {
  return (
    <span className={styles.where} {...tooltipAttrs(title)}>
      <Icon name="info" size={14} />
      <span>{children}</span>
    </span>
  );
}

const MARKS = {
  passed: ["check", styles.passed],
  failed: ["close", styles.failed],
  running: ["step-active", styles.running],
  notRun: ["step-pending", styles.waiting],
  noRunner: ["warning", styles.waiting],
} as const;

export function Checks({ lines }: { lines: readonly CheckLine[] }) {
  const tx = useTx();
  const words = {
    passed: tx("passed"),
    failed: tx("failed"),
    running: tx("running"),
    notRun: tx("not run"),
    noRunner: tx("can't run here"),
  };
  return (
    <ul className={styles.checks}>
      {lines.map((line) => {
        const [icon, look] = MARKS[line.state];
        // A running check says how far it is instead.
        const said =
          line.state === "running" && line.note
            ? line.note
            : line.note
              ? `${line.note.replace(/,? expected.*$/, "")}, ${words[line.state]}`
              : words[line.state];
        return (
          <li key={line.text}>
            <Icon name={icon} size={14} className={look} />
            <span className={styles.check} {...tooltipAttrs(line.text, undefined, true)}>
              {line.text}
            </span>
            <span className={styles.note} {...tooltipAttrs(line.note ?? undefined, undefined, true)}>
              {said}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function Tag({ tone, children }: { tone: "good" | "bad" | "quiet" | "accent" | "draft"; children: ReactNode }) {
  return <span className={clsx(styles.tag, styles[`tag-${tone}`])}>{children}</span>;
}

/** The clock time of something that happened. */
export const clockOf = (ms: number) =>
  new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
