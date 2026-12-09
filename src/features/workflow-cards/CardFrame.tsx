import { useTx } from "@/platform/i18n";
import { Button } from "@/ui";
import { ChatCardUpdated } from "@/workbench/ChatCardUpdated";
import type { ChatCardProps } from "@/workbench/contributions";
import clsx from "clsx";
import type { ReactNode } from "react";
import styles from "./WorkflowCards.module.css";

/**
 * The frame every card of this feature shares: a header (title, badges, the "updated by the
 * agent" marker), the body, and a footer with the renderer's own buttons followed by the
 * agent's (`card.actions`) while the card is active.
 */
export function CardFrame({
  props,
  title,
  badge,
  caption,
  needsYou,
  buttons,
  own,
  children,
}: {
  props: ChatCardProps;
  title: string;
  /** Before the title: the round of a Back to Build card. */
  badge?: ReactNode;
  /** After the title, muted: "13 checks", "a step opens its file". */
  caption?: ReactNode;
  /** Shows the "Needs you" pill: the card waits for the user. */
  needsYou?: boolean;
  /** The renderer's own buttons, before the agent's. */
  buttons?: ReactNode;
  /** Action ids the renderer draws itself: an agent button with one of them is left out. */
  own?: readonly string[];
  children?: ReactNode;
}) {
  const t = useTx();
  const { card, runAction } = props;
  const active = card.state === "active";
  const agentButtons = active ? (card.actions ?? []).filter((a) => !own?.includes(a.id)) : [];
  return (
    <section
      className={clsx(styles.card, card.state === "dismissed" && styles.dismissed)}
      data-workflow-card={card.kind}
      aria-label={title}
    >
      <header className={styles.head}>
        {badge}
        <span className={styles.title}>{title}</span>
        {needsYou && active && <span className={styles.pill}>{t("Needs you")}</span>}
        {caption !== undefined && <span className={styles.caption}>{caption}</span>}
        <span className={styles.spacer} />
        {card.state === "done" && <span className={styles.caption}>{t("Done")}</span>}
        {card.state === "dismissed" && <span className={styles.caption}>{t("Dismissed")}</span>}
        <ChatCardUpdated updatedMs={card.updatedMs} />
      </header>
      {children}
      {(buttons || agentButtons.length > 0) && (
        <div className={styles.actions}>
          {buttons}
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
