/** Work in a project without a factory: the start page, then the board that fills while the project is read. */
import { useEffect, useLayoutEffect, useState, type KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { hasPrimaryModifier } from "@/platform/keymap";
import type { Setup } from "@/platform/ipc";
import { Button, EmptyState, Spinner } from "@/ui";
import { MotionGroup } from "@/ui/motion";
import { CardPopover } from "../plan/CardPopover";
import { FactPopover } from "../plan/FactPopover";
import { foundCard } from "../plan/foundCard";
import { PlanBoard } from "../plan/PlanBoard";
import { isUnaccepted, loadSetup, lookAtProject, setupPhase, useSetup } from "../store";
import { wantTab } from "../wanted";
import { SetupHead } from "./SetupHead";
import { StartPage } from "./StartPage";
import styles from "./page.module.css";

export { StartedStrip } from "./StartedStrip";

/** More cards than this change places at once. */
const MOST_MOVING = 60;

const closePopover = () => useSetup.setState({ open: null });

/** The popover of a fact or a card, beside what it is about; the finish and the limits have menus. */
function Popovers({ setup, page }: { setup: Setup; page: HTMLElement | null }) {
  const open = useSetup((s) => s.open);
  const [at, setAt] = useState<{ of: typeof open; anchor: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    if (!open || !page) return;
    const find = () => {
      const card = "card" in open ? setup.found.find((f) => f.id === open.card) : undefined;
      const anchor = page.querySelector<HTMLElement>(
        "fact" in open ? `[data-fact="${open.fact}"]` : `[data-card="${card ? foundCard(card).id : ""}"]`,
      );
      if (anchor) setAt((was) => (was?.of === open && was.anchor === anchor ? was : { of: open, anchor }));
      return !!anchor;
    };
    if (find()) return;
    // The board opens Done for a finished card first; a card that is gone has no popover.
    const later = requestAnimationFrame(() => void (find() || closePopover()));
    return () => cancelAnimationFrame(later);
  }, [open, page, setup]);
  if (!open || !page || at?.of !== open) return null;
  return "fact" in open ? (
    <FactPopover key={open.fact} setup={setup} fact={open.fact} anchor={at.anchor} onClose={closePopover} />
  ) : (
    <CardPopover key={open.card} setup={setup} card={open.card} anchor={at.anchor} onClose={closePopover} />
  );
}

export function SetupPage() {
  const setup = useSetup((s) => s.setup);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (useSetup.getState().setup === undefined) void loadSetup();
    return closePopover;
  }, []);

  const phase = setupPhase({ setup });
  const mine = isUnaccepted(setup) && setup.external !== "inspect" ? setup : null;
  const plan = mine?.idea === null ? mine : null;
  const id = plan?.id;
  useEffect(() => {
    if (id) wantTab(id);
  }, [id]);
  const reading = !!plan?.reading;
  useEffect(() => {
    // The menus need to know what the project offers, also after a restart; Start needs to know that it is in Git now.
    if (id && (!reading || !useSetup.getState().look)) void lookAtProject();
  }, [id, reading]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || !hasPrimaryModifier(e.nativeEvent) || e.nativeEvent.isComposing) return;
    // What is typed in a popover or a dialog comes by here too, though it is drawn elsewhere.
    const target = e.target as HTMLElement;
    if (!root?.contains(target) || target.closest('[role="dialog"]')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) root.querySelector<HTMLElement>("[data-setup-go]")?.click();
  };

  if (setup === undefined)
    return (
      <div className={styles.page}>
        <EmptyState title="Looking at the project…">
          <Spinner size={14} />
        </EmptyState>
      </div>
    );
  if (mine && !plan)
    return (
      <div className={styles.page}>
        <EmptyState
          title="A new project is being planned here"
          actions={
            <Button variant="primary" onClick={() => void executeAction("factory.setup.open")}>
              Open the Review
            </Button>
          }
        />
      </div>
    );
  return (
    <div ref={setRoot} className={styles.page} data-setup={phase} onKeyDown={onKeyDown}>
      <MotionGroup
        className={styles.body}
        page={!plan ? "start" : phase === "reading" || phase === "stopped" ? "reading" : "plan"}
        when={setup}
        off={(plan?.found.length ?? 0) > MOST_MOVING}
      >
        {plan ? (
          <>
            <SetupHead setup={plan} />
            <div className={styles.board}>
              <PlanBoard setup={plan} />
            </div>
          </>
        ) : (
          <StartPage external={setup?.external === "inspect"} />
        )}
      </MotionGroup>
      {plan && <Popovers setup={plan} page={root} />}
    </div>
  );
}
