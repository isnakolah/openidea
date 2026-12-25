/** One line under the person's own work: who is followed, what they do, and what was not seen yet. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { useProject } from "@/platform/project";
import {
  breathing,
  Icon,
  IconButton,
  lazyComponent,
  mo,
  tooltipAttrs,
} from "@/ui";
import { maybeEditorService } from "@/workbench/contributions";
import { duration, useNow } from "../shared/format";
import { calledIn } from "../shared/mentions";
import { RoleFace } from "../shared/RoleFace";
import { useFactory } from "../store";
import { useFollowPane } from "./FollowPane";
import styles from "./line.module.css";
import { showFollow } from "./go";
import type { Target } from "./kind";
import { lineOf, openFileOf, type LineModel } from "./lineModel";
import { toggleLook, useLook } from "./looked";
import { newSteps, stepInView } from "./model";
import { useNewestStep } from "./newest";
import { useFollow } from "./store";

const Look = lazyComponent(() => import("./Look").then((m) => m.Look));

/** Whether the factory's line goes before the one of the window's agent. */
export function useFollowsHere(): boolean {
  const follows = useFollow((s) => s.target !== null);
  const isOpen = useFactory((s) => !!s.factory);
  return follows && isOpen;
}

export function FollowLine() {
  const target = useFollow((s) => s.target);
  const factory = useFactory((s) => s.factory);
  const isInTab = useFollowPane((s) => s.shown > 0);
  if (!target || !factory || isInTab) return null;
  return <Line target={target} factory={factory} />;
}

function Line({
  target,
  factory,
}: {
  target: Target;
  factory: FactorySnapshot;
}) {
  const tx = useTx();
  const atMs = useNow(10_000);
  const root = useProject((s) => s.project?.root ?? null);
  const newest = useNewestStep();
  const inView = useFollow((s) => stepInView(s) ?? null);
  const turned = useLook((s) => s.turned);
  const now = useFollow((s) => s.now);
  const lost = useFollow((s) => s.lost);
  // In Live every step counts as seen once it was shown.
  const unseen = useFollow((s) => (s.at === null ? 0 : newSteps(s).length));
  const look = useFollow((s) => s.look);

  const line = lineOf(factory, target, newest, now, atMs);
  const step = turned && inView ? inView : newest;
  const isOpen = look && step !== null && target.type !== "everyone";
  const file = openFileOf(
    newest,
    factory,
    root,
    maybeEditorService()?.openPaths?.() ?? [],
  );
  const keys = shortcutLabel("agents.toggleFollow");
  const tip = file
    ? tx`Open Follow. It also changes ${file}, which you have open. Your file stays as it is.`
    : tx("Open Follow");
  const open = () => void showFollow();
  return (
    <section
      className={styles.line}
      aria-label={tx("What you follow")}
      data-follow-line={line.is}
    >
      {isOpen && (
        <Look step={step} live={step === newest && step.endedMs === null} />
      )}
      <div className={styles.row}>
        <span
          className={clsx(
            styles.mark,
            styles[line.is],
            line.is === "live" && !lost && breathing,
          )}
        >
          <Icon name="follow" />
        </span>
        <button
          type="button"
          className={styles.open}
          onClick={open}
          {...tooltipAttrs(tip, keys, true)}
        >
          {line.who && (
            <RoleFace
              role={line.who.role}
              title={calledIn(line.who.name, factory.members)}
            />
          )}
          <span className={clsx(styles.name, line.isTask && styles.ref)}>
            {line.name}
          </span>
          <span
            className={styles.doing}
            {...mo("follow:doing", undefined, { value: line.doing })}
          >
            {line.doing}
          </span>
        </button>
        <State line={line} lost={lost} atMs={atMs} />
        <span className={styles.grow} />
        {unseen > 0 && (
          <button
            type="button"
            className={styles.unseen}
            onClick={open}
            {...tooltipAttrs(
              tx("Steps since you looked. Open where you left off"),
              undefined,
              true,
            )}
          >
            {tx`${unseen} new`}
          </button>
        )}
        {step && target.type !== "everyone" && (
          <IconButton
            size="small"
            icon={isOpen ? "chevron-down" : "chevron-up"}
            title={isOpen ? "Close the Look" : "Take a Look"}
            aria-expanded={isOpen}
            onClick={toggleLook}
          />
        )}
        <IconButton
          size="small"
          icon="close"
          title="Stop Following"
          action="factory.follow.stop"
        />
      </div>
      {/* Steps come too often to be read aloud; that it waits, failed or is done is said once. */}
      <span role="status" className={styles.srOnly}>
        {line.is === "live" ? "" : `${line.name}: ${line.doing}`}
      </span>
    </section>
  );
}

function State({
  line,
  lost,
  atMs,
}: {
  line: LineModel;
  lost: string | null;
  atMs: number;
}) {
  const tx = useTx();
  if (lost) {
    const why = lost === "reconnecting" ? tx("Reconnecting…") : lost;
    return <span className={styles.lost}>{why}</span>;
  }
  return (
    <>
      {line.evidence && (
        <span className={styles.evidence}>{line.evidence}</span>
      )}
      {line.sinceMs !== null && (
        <span className={styles.minutes}>{duration(atMs - line.sinceMs)}</span>
      )}
    </>
  );
}
