/** The frame of the pull request cards: header (title, caption, state, "updated by the agent"), body, buttons. */
import clsx from "clsx";
import type { ReactNode } from "react";
import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import type { ChatCardProps } from "@/workbench/contributions";
import styles from "./Cards.module.css";

const NONE: readonly string[] = [];

export function Frame({
  props,
  title,
  caption,
  buttons,
  own = NONE,
  children,
}: {
  props: ChatCardProps;
  title: ReactNode;
  caption?: ReactNode;
  /** The renderer's own buttons, before the agent's. */
  buttons?: ReactNode;
  /** Ids of agent buttons the renderer draws itself (left out of the agent's). */
  own?: readonly string[];
  children?: ReactNode;
}) {
  const t = useTx();
  const { card, runAction } = props;
  const active = card.state === "active";
  const agentButtons = active ? (card.actions ?? []).filter((a) => !own.includes(a.id)) : [];
  return (
    <section
      className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)}
      data-workflow-card={card.kind}
      aria-label={typeof title === "string" ? title : undefined}
    >
      <header className={styles.head}>
        <span className={styles.title}>{title}</span>
        {caption !== undefined && <span className={styles.caption}>{caption}</span>}
        <span className={styles.spacer} />
        {card.state === "done" && <span className={styles.caption}>{t("Done")}</span>}
        {card.state === "dismissed" && <span className={styles.caption}>{t("Dismissed")}</span>}
        <ChatCardUpdated updatedMs={card.updatedMs} />
      </header>
      {children}
      {((active && buttons) || agentButtons.length > 0) && (
        <div className={styles.actions}>
          {active && buttons}
          {agentButtons.map((a) => (
            <Button
              key={a.id}
              size="small"
              variant={a.primary ? "primary" : "secondary"}
              onClick={() => runAction(a.id)}
            >
              {a.label}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
