/** The box an approval is made in: what comes of it, what is left out, and what has to look as drawn. */
import { useMemo, useRef, useState, type RefObject } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignPage, TaskSize } from "@/platform/ipc";
import { Button, Checkbox, Icon, IconButton, Popup, SegmentedControl, Select, StatusMark, tooltipAttrs } from "@/ui";
import { confirm } from "@/workbench/messages";
import { useFactory } from "../store";
import { BOX_WINDOW_HEIGHT, fadedOf, shownOf } from "../shared/designPlace";
import { keyOfStart, useStart } from "../shared/DesignPeek";
import { approve, saidBy, storiesText } from "./approve";
import { DesignWindow } from "./canvasApi";
import { isBig, partsOf, portionsOf, sizeFor, storyOf, type Part, type Wanted } from "./features";
import { framesOn } from "./model";
import { StoryField } from "./StoryField";
import { anotherCopy, blockedBy, featuresText, isElsewhere, standingIn } from "./standing";
import { useDesign } from "./state";
import styles from "./Design.module.css";

const NONE: ReadonlySet<string> = new Set();
/** What Enter means something else in. */
const OWN_ENTER = "button, textarea, [role=radio], [role=combobox], [data-design-window]";

export function MakeTask({
  book,
  wanted,
  anchor,
  onClose,
}: {
  book: DesignBook;
  wanted: Wanted;
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const tx = useTx();
  const approving = useDesign((s) => s.approving);
  const noFactory = useFactory((s) => s.factory === null);
  const [off, setOff] = useState(NONE);
  const [open, setOpen] = useState(NONE);
  const [each, setEach] = useState(false);
  const [size, setSize] = useState<TaskSize | null>(null);
  const [telling, setTelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const main = useRef<HTMLButtonElement>(null);

  const { portions, left } = useMemo(() => {
    const all = portionsOf(book, wanted);
    const left = all.flatMap(({ pages }) =>
      pages.flatMap((page) => {
        const by = blockedBy(book, page);
        return by ? [{ page, by }] : [];
      }),
    );
    const out = new Set(left.map(({ page }) => page.id));
    return {
      portions: all
        .map((p) => ({ ...p, pages: p.pages.filter((x) => !out.has(x.id)) }))
        .filter((p) => p.pages.length > 0),
      left,
    };
    // Said again in another language when that changes.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [book, wanted, tx]);
  const covered = portions.flatMap((p) => p.pages);
  const ticked = covered.filter((p) => !off.has(p.id));
  const start = useStart(covered.map((p) => shownOf(book, p.id)));

  // One design that was asked for by itself has its own name; whatever else is of a feature has that one's.
  const single = wanted.groups.length === 0 && wanted.pages.length === 1;
  const only = portions.length === 1 && portions[0]!.feature.group ? portions[0]!.feature : undefined;
  const several = portions.length > 1;
  const title = single
    ? (covered[0]?.title ?? "")
    : several
      ? featuresText(portions.length)
      : (only?.group?.title ?? tx("Other"));
  const canSplit = only !== undefined && covered.length > 1;
  const split = each && canSplit;

  const taken = portions
    .map((p) => ({ ...p, pages: p.pages.filter((x) => !off.has(x.id)) }))
    .filter((p) => p.pages.length > 0);
  const big = !split && taken.length === 1 && only !== undefined && isBig(only, taken[0]!.pages);
  const anyBig = !split && taken.some((p) => p.feature.group && isBig(p.feature, p.pages));
  // The designs without a feature become stories one by one.
  const stories = split ? ticked.length : taken.reduce((n, p) => n + (p.feature.group ? 1 : p.pages.length), 0);

  const parts: Part[] = several
    ? portions.map(({ feature, pages }) => ({ title: feature.group?.title ?? null, pages }))
    : only && isBig(only, covered)
      ? partsOf(only, covered)
      : [];

  const tick = (pages: readonly DesignPage[], on: boolean) => {
    const next = new Set(off);
    for (const { id } of pages)
      if (on) next.delete(id);
      else next.add(id);
    setOff(next);
  };
  const fold = (name: string) => {
    const next = new Set(open);
    if (!next.delete(name)) next.add(name);
    setOpen(next);
  };

  const send = async () => {
    if (approving || asking || !ticked.length) return;
    setError(null);
    const again = ticked.some(isElsewhere);
    if (again) {
      setAsking(true);
      const agreed = await confirm({ title: tx("Approve"), message: anotherCopy(), ok: "Approve" });
      setAsking(false);
      if (!agreed) return;
    }
    try {
      await approve(
        title,
        {
          groups: [...wanted.groups],
          pages: [...wanted.pages],
          each: split,
          leaveOut: covered.filter((p) => off.has(p.id)).map((p) => p.id),
          size: anyBig ? null : size,
          again,
        },
        onClose,
      );
    } catch (e) {
      setError(saidBy(e));
    }
  };

  const line = (page: DesignPage) => {
    const count = framesOn(book, page).length;
    return (
      <li key={page.id}>
        <Checkbox
          className={styles.pick}
          checked={!off.has(page.id)}
          onChange={(on) => tick([page], on)}
          // The title is the person's own and stays as it is.
          label={<span className={styles.itemName}>{page.title}</span>}
        />
        <span className={styles.beside}>{count === 1 ? tx`${count} screen` : tx`${count} screens`}</span>
      </li>
    );
  };

  const story = only && !single ? storyOf(only) : null;
  return (
    <Popup
      open
      onClose={onClose}
      anchor={anchor}
      placement="bottom-end"
      role="dialog"
      aria-label={tx("Approve")}
      trapFocus
      closeOnDeactivate={false}
      // The question about another copy's task lies over this one.
      closeOnOutsideClick={!asking && !approving}
      className={styles.makeTask}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || (e.target as Element).closest(OWN_ENTER)) return;
          // From a checkbox too, where the browser submits nothing.
          e.preventDefault();
          e.stopPropagation();
          void send();
        }}
      >
        <h3 className={styles.boxTitle}>
          <Icon name="ticket-story" size={14} />
          <span className={styles.itemName}>{title}</span>
        </h3>
        {only && !single && (
          <div className={styles.boxStory}>
            {telling || story === null ? (
              <StoryField
                feature={only}
                autoFocus={telling}
                onEnd={(toButton) => {
                  setTelling(false);
                  if (toButton) main.current?.focus({ preventScroll: true });
                }}
              />
            ) : (
              <>
                <p>{story}</p>
                <IconButton size="small" icon="edit" title="Change the Story" onClick={() => setTelling(true)} />
              </>
            )}
          </div>
        )}
        {canSplit && (
          <SegmentedControl
            aria-label="Stories"
            value={each ? "each" : "one"}
            options={[
              { value: "one", label: "One Story" },
              { value: "each", label: "One for Each Design" },
            ]}
            onChange={(v) => setEach(v === "each")}
          />
        )}
        <p>
          {big
            ? tx`One story with ${partsOf(only!, taken[0]!.pages).length} sub-tasks, each looked at by itself.`
            : stories > 1
              ? storiesText(stories)
              : tx("One story on the board, to be picked up.")}
        </p>
        {start && (
          <div data-design-window="approval">
            <DesignWindow
              key={keyOfStart(start)}
              id="approval"
              start={start}
              height={BOX_WINDOW_HEIGHT}
              label={tx`Design canvas, ${title}`}
              faded={fadedOf(covered, off)}
            />
          </div>
        )}
        <div className={styles.says}>
          {left.length > 0 && (
            <section aria-label={tx("Left out")}>
              <b>{`${tx("Left out")} · ${left.length}`}</b>
              <ul className={styles.lines}>
                {left.map(({ page, by }) => {
                  const standing = standingIn(book, page);
                  const { step } = by;
                  return (
                    <li key={page.id}>
                      <StatusMark kind={standing.icon} label={standing.text} iconOnly size={12} />
                      <span className={styles.leftName}>
                        <span className={styles.itemName} {...tooltipAttrs(page.title, undefined, true)}>
                          {page.title}
                        </span>
                        <span className={styles.beside}>{by.reason}</span>
                      </span>
                      {step && (
                        <IconButton
                          size="small"
                          icon={step.icon}
                          title={step.label}
                          onClick={() => {
                            onClose();
                            step.run(null);
                          }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <section aria-label={tx("Done when these look as drawn")}>
            <b>{tx("Done when these look as drawn")}</b>
            <ul className={styles.lines}>
              {parts.length === 0
                ? covered.map(line)
                : parts.map(({ title: named, pages }) => {
                    const name = named ?? tx("Other");
                    const on = pages.filter((p) => !off.has(p.id)).length;
                    const shown = open.has(name);
                    return (
                      <li key={name} className={styles.part}>
                        <div className={styles.partHead}>
                          <button
                            type="button"
                            className={clsx(styles.fold, shown && styles.folded)}
                            aria-expanded={shown}
                            aria-label={name}
                            onClick={() => fold(name)}
                          >
                            <Icon name="chevron-right" size={12} />
                          </button>
                          <Checkbox
                            className={styles.pick}
                            checked={on === pages.length}
                            indeterminate={on > 0 && on < pages.length}
                            onChange={() => tick(pages, on < pages.length)}
                            label={<span className={styles.itemName}>{name}</span>}
                          />
                          <span className={styles.beside}>{on === pages.length ? on : `${on}/${pages.length}`}</span>
                        </div>
                        {shown && <ul className={styles.lines}>{pages.map(line)}</ul>}
                      </li>
                    );
                  })}
            </ul>
          </section>
        </div>
        {noFactory && (
          <p className={styles.wait}>
            <Icon name="hourglass" size={14} />
            {tx("The approval is kept. The story goes to the board when the factory starts.")}
          </p>
        )}
        {!ticked.length && <p role="status">{tx("Tick at least one design.")}</p>}
        {error !== null && (
          <p role="alert" className={styles.refused}>
            {error}
          </p>
        )}
        <div className={styles.makeTaskRow}>
          {!anyBig && (
            <Select
              aria-label={tx("Size")}
              value={size ?? sizeFor(book, split ? ticked.slice(0, 1) : ticked)}
              onChange={setSize}
              options={[
                { value: "small", label: tx("Small") },
                { value: "medium", label: tx("Medium") },
                { value: "large", label: tx("Large") },
              ]}
            />
          )}
          <span className={styles.grow} />
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            ref={main}
            variant="primary"
            type="submit"
            data-autofocus=""
            disabled={approving || asking || !ticked.length}
          >
            Approve
          </Button>
        </div>
      </form>
    </Popup>
  );
}
