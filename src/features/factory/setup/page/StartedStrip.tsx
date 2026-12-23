/** After the start the board says what was done, and offers the way back, until something is finished. */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { Button, Icon, IconButton, tooltipAttrs } from "@/ui";
import { Fold } from "@/ui/motion";
import { usePaneShown } from "@/workbench/contributions";
import { isEarlier } from "../../board/model";
import { factoryClient } from "../../client";
import { useNow, when } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { withNames } from "../../shared/names";
import { useFactory } from "../../store";
import { useSetup } from "../store";
import { Facts } from "./Facts";
import { UndoStart } from "./UndoStart";
import styles from "./page.module.css";

const HOUR = 3_600_000;
/** So long after the start the strip still takes the focus the Start button had. */
const JUST = 10_000;

const keyOf = (project: string) => `openidea.factory.start.dismissed.${project}`;
/** The start of each project that was put away. */
const useDismissed = create<Record<string, number>>(() => ({}));

function dismissed(project: string): number | null {
  try {
    return Number(localStorage.getItem(keyOf(project))) || null;
  } catch {
    return null;
  }
}

function dismiss(project: string, startedMs: number) {
  useDismissed.setState({ [project]: startedMs });
  try {
    localStorage.setItem(keyOf(project), String(startedMs));
  } catch {
    // Without storage it stays away as long as the window.
  }
}

/** Work of the team, not what was there before it or somebody else's ticket. */
const hasFinished = ({ cards }: Pick<FactorySnapshot, "cards">) =>
  cards.some((c) => c.state === "done" && !c.mirror && !isEarlier(c));

function startedWords(startedMs: number, now: number): string {
  return now - startedMs < HOUR
    ? txNow("Started just now. Your files and branches are as they were.")
    : txNow`Started ${when(startedMs)}. Your files and branches are as they were.`;
}

export function StartedStrip() {
  const factory = useFactory((s) => s.factory);
  // A factory that an earlier version started has no note of when.
  if (!factory || factory.startedMs == null) return null;
  return <Strip key={`${factory.projectId}:${factory.startedMs}`} factory={factory} startedMs={factory.startedMs} />;
}

function Strip({ factory, startedMs }: { factory: FactorySnapshot; startedMs: number }) {
  const tx = useTx();
  const now = useNow();
  const { projectId: project } = factory;
  const setup = useSetup((s) => s.setup);
  const foundShown = useSetup((s) => s.foundShown);
  const away = useDismissed((s) => s[project]) ?? dismissed(project);
  const paneShown = usePaneShown();
  const [asking, setAsking] = useState(false);
  const [whyNot, setWhyNot] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null);
  const found = useRef<HTMLButtonElement>(null);
  const undo = useRef<HTMLButtonElement>(null);

  const shown = away !== startedMs && !hasFinished(factory);
  const possible = !!factory.startCanBeUndone && factory.host.connected;
  const accepted = setup?.acceptedMs != null ? setup : null;
  const say = startedWords(startedMs, now);

  // Only the host knows what stands in the way.
  useEffect(() => {
    if (possible || !shown) return;
    let left = false;
    void factoryClient()
      .undoStartPreview()
      .then((preview) => !left && setWhyNot(preview.whyNot))
      .catch(() => {});
    return () => {
      left = true;
    };
  }, [possible, shown, factory.revision]);
  useEffect(() => {
    if (!shown || !paneShown || document.activeElement !== document.body || now - startedMs > JUST) return;
    (found.current ?? undo.current)?.focus({ preventScroll: true });
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only right after the start
  }, []);

  const reason = possible
    ? undefined
    : whyNot
      ? withNames(worded(whyNot))
      : tx("The start can't be undone any more. You can turn the factory off in Settings.");
  const putAway = () => {
    const board = root.current?.closest("[data-factory-board]");
    dismiss(project, startedMs);
    useSetup.setState({ foundShown: false });
    board?.querySelector<HTMLElement>("[data-card] > button")?.focus();
  };

  return (
    <Fold open={shown}>
      <section ref={root} aria-label={tx("The start")} className={styles.strip}>
        <div>
          <span role="status" className={styles.sub} {...tooltipAttrs(say, undefined, true)}>
            {say}
          </span>
          <span className={styles.grow} />
          {accepted && (
            <Button
              ref={found}
              variant="ghost"
              aria-expanded={foundShown}
              onClick={() => useSetup.setState({ foundShown: !foundShown })}
            >
              {tx("What Was Found")}
              <Icon name={foundShown ? "chevron-up" : "chevron-down"} size={12} />
            </Button>
          )}
          <Button
            ref={undo}
            variant="ghost"
            aria-haspopup="dialog"
            // Not `disabled`: the keyboard reaches the reason too.
            aria-disabled={!possible || undefined}
            aria-description={reason}
            className={possible ? undefined : styles.off}
            onClick={() => possible && setAsking(true)}
            {...tooltipAttrs(reason, undefined, true)}
          >
            Undo the Start…
          </Button>
          <IconButton icon="close" title="Dismiss" onClick={putAway} />
        </div>
        <Fold open={foundShown && !!accepted}>{accepted && <Facts setup={accepted} readOnly />}</Fold>
        {asking && <UndoStart onClose={() => setAsking(false)} />}
      </section>
    </Fold>
  );
}
