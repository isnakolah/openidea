/** What changed since the person looked: read it, take it back, or say whose word stands. */
import { useRef } from "react";
import { tx as translate, useTx } from "@/platform/i18n";
import { Button, Icon, IconButton, mo } from "@/ui";
import type { Network, NetworkChange } from "../../shared/networkTypes";
import { HOME } from "../../shared/repositoryTypes";
import { LinkedText } from "../../shared/ui";
import { keepFocus, tell } from "../records";
import { ask } from "./ask";
import { newsOf, shortWhen } from "./model";
import styles from "./repositories.module.css";

const ICONS: Readonly<Record<NetworkChange["kind"], string>> = {
  new: "plus",
  edit: "edit",
  gone: "minus",
  learned: "bulb",
  you: "api-person",
};

/** What was taken in without asking can be taken back: a lesson, and a repository that joined by itself. */
export const canUndo = ({ kind, repository, text }: NetworkChange): boolean =>
  kind === "learned" || (kind === "new" && repository !== HOME && /` joined\b/.test(text));

async function settle(change: NetworkChange, keep: "mine" | "code", said: string): Promise<void> {
  if (await ask({ type: "undoKnowledge", change: change.id, keep })) tell(said);
}

export function Changed({ network, fixed }: { network: Network; fixed: boolean }) {
  const tx = useTx();
  const news = newsOf(network);
  const box = useRef<HTMLElement>(null);
  if (!news) return null;
  // The row or the whole box goes: the keyboard goes on in the next row, or at the head of the page.
  const go = (from: HTMLElement, work: () => Promise<unknown>) => {
    const page = from.closest("[data-records], [data-mo-group]") ?? box.current?.parentElement;
    void keepFocus(from, work).then(() =>
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        (box.current?.querySelector<HTMLElement>("button") ?? page?.querySelector<HTMLElement>("h1"))?.focus();
      }),
    );
  };
  return (
    <section ref={box} className={styles.news} aria-label={news.title}>
      <header>
        <h2>{news.title}</h2>
        {!fixed && news.changes.some((c) => !c.seen) && (
          <IconButton
            icon="check"
            size="small"
            iconSize={14}
            title="Seen"
            onClick={(e) => go(e.currentTarget, () => ask({ type: "knowledgeSeen", change: null }))}
          />
        )}
      </header>
      <ul>
        {news.changes.map((c) => (
          <li key={c.id} data-change={c.id} {...mo(`change:${c.id}`, "row")}>
            <Icon name={ICONS[c.conflict ? "you" : c.kind]} size={14} />
            <span className={styles.why}>
              <LinkedText>{c.text}</LinkedText>
            </span>
            {!fixed && c.conflict && (
              <>
                <Button
                  size="small"
                  onClick={(e) =>
                    go(e.currentTarget, () =>
                      settle(c, "mine", translate("Your word stays. It is not asked again.")),
                    )
                  }
                >
                  Keep Mine
                </Button>
                <Button
                  size="small"
                  variant="ghost"
                  onClick={(e) =>
                    go(e.currentTarget, () => settle(c, "code", translate("It is as the code says now.")))
                  }
                >
                  Take the Code’s
                </Button>
              </>
            )}
            <time dateTime={new Date(c.atMs).toISOString()}>{shortWhen(c.atMs)}</time>
            <span className={styles.undo}>
              {!fixed && !c.conflict && canUndo(c) && (
                <IconButton
                  icon="undo"
                  size="small"
                  iconSize={14}
                  title="Undo"
                  aria-label={tx("Undo this change")}
                  onClick={(e) =>
                    go(e.currentTarget, () =>
                      settle(c, "mine", translate("Taken back. The agents no longer read it.")),
                    )
                  }
                />
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
