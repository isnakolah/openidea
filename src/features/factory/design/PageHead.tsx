/** Over the canvas: what the page is, where it stands and what comes next, and what is wrong with its files. */
import { useMemo, useRef } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignPage } from "@/platform/ipc";
import { Button, Icon, IconButton, StatusMark, tooltipAttrs } from "@/ui";
import { worded } from "../shared/hostWords";
import { LinkedText } from "../shared/ui";
import { useFactory } from "../store";
import { MakeTask } from "./MakeTask";
import { openBookFile } from "./Picture";
import { besideStanding, nextSteps, standingOf, stepTip } from "./standing";
import { openPage, settleCopy, useDesign } from "./state";
import styles from "./Design.module.css";

/** Marks the steps: a design approved from a menu has its box at the last one. */
const HEAD = "data-page-steps";

export function PageHead({ book, page }: { book: DesignBook; page: DesignPage }) {
  // Said again in another language when that changes.
  useTx();
  // Approve is off while several are being approved.
  useDesign((s) => s.approving);
  // And while there is no factory to approve it for.
  useFactory((s) => s.factory === null);
  const standing = standingOf(page);
  const beside = besideStanding(book, page);
  return (
    <header className={styles.pageHead}>
      <h2 {...tooltipAttrs(page.title, undefined, true)}>{page.title}</h2>
      {page.standing !== null && (
        <span className={styles.stands} {...tooltipAttrs(standing.text, undefined, true)}>
          <StatusMark kind={standing.icon} label={standing.text} iconOnly tip={null} />
          <span className={styles.standWords}>
            <LinkedText>{standing.text}</LinkedText>
          </span>
        </span>
      )}
      {beside && (
        <span className={styles.beside} {...tooltipAttrs(beside, undefined, true)}>
          {beside}
        </span>
      )}
      <span className={styles.grow} />
      <span className={styles.steps} {...{ [HEAD]: "" }}>
        {nextSteps(book, page).map((step) =>
          step.approves ? (
            <IconButton
              key={step.label}
              size="small"
              icon={step.icon}
              aria-label={step.label}
              aria-disabled={step.why !== undefined || undefined}
              aria-description={step.why ?? step.tip}
              onClick={(e) => step.why === undefined && step.run(e.currentTarget)}
              {...tooltipAttrs(stepTip(step), undefined, true)}
            />
          ) : (
            <Button
              key={step.label}
              size="small"
              icon={step.icon}
              // It keeps the keyboard and says why, which a disabled one can't.
              aria-disabled={step.why !== undefined || undefined}
              aria-description={step.why}
              onClick={(e) => step.why === undefined && step.run(e.currentTarget)}
              {...tooltipAttrs(step.why, undefined, true)}
            >
              <span>{step.label}</span>
            </Button>
          ),
        )}
      </span>
    </header>
  );
}

/** The box a design is approved in, at the button that asked for it. */
export function Making({ book }: { book: DesignBook }) {
  const making = useDesign((s) => s.making);
  const root = useRef<HTMLSpanElement>(null);
  const anchor = useMemo(
    () => ({
      // Looked up when it is placed: the page may only just have been opened.
      get current(): HTMLElement | null {
        if (making?.anchor?.isConnected) return making.anchor;
        const view = root.current?.parentElement;
        return view?.querySelector<HTMLElement>(`[${HEAD}] button:last-child`) ?? view ?? null;
      },
    }),
    [making],
  );
  const page = book.pages.find((p) => p.id === making?.page);
  return (
    <>
      <span ref={root} hidden />
      {making && page && (
        <MakeTask
          key={page.id}
          page={page}
          anchor={anchor}
          onClose={() =>
            useDesign.setState((s) => ({
              making: null,
              // A button of the list goes with the pointer; the list itself takes the keyboard.
              toList: s.toList + (making.toList || making.anchor?.closest("[role=tree]") ? 1 : 0),
            }))
          }
        />
      )}
    </>
  );
}

/** What is wrong with the files, and that a page is there twice. */
export function Notices({ book, page }: { book: DesignBook; page: DesignPage | undefined }) {
  const tx = useTx();
  const other = page && book.pages.find((p) => p.id === page.copyOf || p.copyOf === page.id);
  const trouble = book.trouble.filter((t) => t.page === null || (t.page === page?.id && page.problem === null));
  return (
    <>
      {page && other && (
        <div className={styles.notice} role="status">
          <Icon name="warning" size={14} />
          <span>{tx("This page was changed here and on disk. Both are kept.")}</span>
          {[page, other].map((p) => (
            <button
              key={p.id}
              type="button"
              className={styles.link}
              aria-current={p === page || undefined}
              onClick={() => openPage(p.id)}
            >
              {p.title}
            </button>
          ))}
          <span className={styles.grow} />
          <IconButton
            size="small"
            icon="check"
            title="Keep Both"
            onClick={() => void settleCopy(page.copyOf === null ? other.id : page.id)}
          />
        </div>
      )}
      {trouble.slice(0, 3).map((t) => (
        <div key={`${t.path}:${t.text}`} className={styles.notice} role="status">
          <Icon name="warning" size={14} />
          <span>{worded(t.text)}</span>
          <span className={styles.path} {...tooltipAttrs(t.path, undefined, true)}>
            {t.path.slice(t.path.lastIndexOf("/") + 1)}
          </span>
          <Button size="small" variant="ghost" onClick={() => openBookFile(t.path)}>
            Open File
          </Button>
        </div>
      ))}
    </>
  );
}
