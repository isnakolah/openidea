/** A task moved on while the person was in it: an offer to go along, which moves nothing by itself. */
import { useLayoutEffect, useState } from "react";
import { create } from "zustand";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Kbd } from "@/ui";
import { personLabel, stateWord } from "../shared/ui";
import { useFactory } from "../store";
import { openTask } from "./open";
import { workerOf } from "./places";
import styles from "./task.module.css";

interface Offer {
  task: number;
  state: "testing" | "building";
  member: string | null;
  candidate: string | null;
}

export const useOffer = create<{ offer: Offer | null }>(() => ({ offer: null }));

/** What `now` offers to someone who was with the task as it was `before`. */
export function offerFor(before: TaskDetail | undefined, now: TaskDetail): Offer | null {
  const { state } = now.card;
  if (!before || before.card.state === state || (state !== "testing" && state !== "building")) return null;
  if (before.card.state !== "building" && before.card.state !== "testing") return null;
  return { task: now.card.id, state, member: workerOf(now)?.name ?? null, candidate: now.card.candidate };
}

export function watchHandoffs(): () => void {
  return useFactory.subscribe((s, was) => {
    if (s.openTask === null || s.openTask !== was.openTask) {
      if (useOffer.getState().offer) useOffer.setState({ offer: null });
      return;
    }
    if (s.details === was.details) return;
    const now = s.details.get(s.openTask);
    const offer = now && offerFor(was.details.get(s.openTask), now);
    if (offer) useOffer.setState({ offer });
  });
}

export function HandoffOffer() {
  const tx = useTx();
  const offer = useOffer((s) => s.offer);
  const member = useFactory((s) => s.factory?.members.find((m) => m.name === offer?.member));
  const [at, setAt] = useState<{ right: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    if (!offer) return;
    const area = document.querySelector("[data-editor-area]");
    if (!area) return;
    const place = () => {
      const r = area.getBoundingClientRect();
      setAt({ right: window.innerWidth - r.right + 12, bottom: window.innerHeight - r.bottom + 12 });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(area);
    return () => watch.disconnect();
  }, [offer]);
  if (!offer || !at) return null;
  const name = offer.member ? personLabel(offer.member, member) : null;
  const close = () => useOffer.setState({ offer: null });
  const keys = shortcutLabel("agents.toggleFollow");
  return (
    <section className={styles.offer} style={at} role="status">
      <b>{tx`#${offer.task} moved to ${tx(stateWord(offer.state))}`}</b>
      {name && offer.candidate && offer.state === "testing" && (
        <p>{tx`${name} picked up candidate ${offer.candidate}.`}</p>
      )}
      <p>{tx("Your cursor stays where it is.")}</p>
      <div>
        <Button
          size="small"
          onClick={() => {
            close();
            void openTask(offer.task);
          }}
        >
          {name ? tx`Follow ${name}` : tx("Go There")}
          {keys && <Kbd>{keys}</Kbd>}
        </Button>
        <Button size="small" variant="ghost" onClick={close}>
          Not Now
        </Button>
      </div>
    </section>
  );
}
