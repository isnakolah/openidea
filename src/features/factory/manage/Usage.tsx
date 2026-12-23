/** What the factory uses now, per day and per task, and cleaning up after finished work. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { CleanupLine, CleanupReceipt, FactorySnapshot, UsageDay, UsageKind } from "@/platform/ipc";
import { Button, Dialog, EmptyState, Icon, Spinner, T, tooltipAttrs } from "@/ui";
import { factoryClient } from "../client";
import { bytes, day, dollars, when } from "../shared/format";
import { worded } from "../shared/hostWords";
import { LinkedText, Tag } from "../shared/ui";
import { useFactory } from "../store";
import { openTaskSubView } from "../task/taskViews";
import { meterRows, placesOf, receipts, type MeterRow } from "./limits";
import { Lines, Problem, Section } from "./parts";
import { change, editNow, useManage, useSection } from "./state";
import styles from "./manage.module.css";

const percent = (n: number, of: number) => `${Math.min(100, Math.max(0, (n / of) * 100))}%`;

function MeterLine({ row }: { row: MeterRow }) {
  const tx = useTx();
  const { meter } = row;
  const { limit } = meter;
  return (
    <div className={styles.meterLine}>
      <div>
        <b>{tx(row.name)}</b>
        <span>{row.use}</span>
      </div>
      {limit !== null && limit > 0 && (
        <div className={styles.bar} role="img" aria-label={`${tx(row.name)}: ${row.use}. ${row.more}`}>
          <i className={styles.reserved} style={{ width: percent(Math.max(meter.reserved, meter.used), limit) }} />
          <i
            className={meter.used >= limit ? styles.full : styles.used}
            style={{ width: percent(meter.used, limit) }}
          />
          {row.id !== "spendUsd" && <i className={styles.peak} style={{ left: percent(meter.peak, limit) }} />}
        </div>
      )}
      <p className={styles.muted}>
        {row.more}
        <br />
        {row.held}
      </p>
    </div>
  );
}

/** How many Builders and Testers are at work of those that may be. */
function Places({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  return placesOf(factory).map(({ id, name, used, most }) => (
    <div key={id} className={styles.meterLine}>
      <div>
        <b>{tx(name)}</b>
        <span>{tx`${used} of ${most}`}</span>
      </div>
      <div className={styles.bar} aria-hidden="true">
        <i className={used >= most ? styles.full : styles.used} style={{ width: percent(used, most) }} />
      </div>
      <p className={styles.muted}>
        {used >= most ? <T>The next task waits for a free place.</T> : <T>How many may work at once.</T>}
      </p>
    </div>
  ));
}

export function Meters({ factory }: { factory: FactorySnapshot }) {
  return (
    <div className={styles.meters}>
      {meterRows(factory.usage, factory.host).map((row) => (
        <MeterLine key={row.id} row={row} />
      ))}
      <Places factory={factory} />
      <div className={styles.legend}>
        <span>
          <i className={styles.used} />
          <T>In use</T>
        </span>
        <span>
          <i className={styles.reserved} />
          <T>Reserved for running tasks</T>
        </span>
        <span>
          <i className={styles.peakMark} />
          <T>Peak today</T>
        </span>
      </div>
    </div>
  );
}

/** What waits for room, in the factory's own words. */
function Held({ factory }: { factory: FactorySnapshot }) {
  const held = factory.columns.flatMap((c) => (c.held ? [c.held] : []));
  if (held.length === 0) return null;
  return (
    <div className={styles.box}>
      <Lines
        icon="pause"
        items={held.map((text) => (
          <LinkedText key={text}>{text}</LinkedText>
        ))}
      />
      <span className={styles.muted}>
        <T>It starts by itself when a task ends and frees room.</T>
      </span>
    </div>
  );
}

function Costs({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { byTask, suggestion } = factory.usage;
  const done = byTask.filter((t) => t.done);
  const open = byTask.filter((t) => !t.done);
  const versionOf = new Map(factory.cards.map((c) => [c.id, c.version]));
  return (
    <Section title="Cost of finished tasks">
      {done.length > 0 ? (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{tx("Task")}</th>
              <th>{tx("Version")}</th>
              <th data-end="">{tx("Cost")}</th>
            </tr>
          </thead>
          <tbody>
            {done.map((t) => (
              <tr key={t.task}>
                <td>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() => void openTaskSubView(t.task, "usage")}
                    {...tooltipAttrs("Show what used the tokens and the time")}
                  >
                    #{t.task} {t.title}
                  </button>
                </td>
                <td>{versionOf.get(t.task) ?? ""}</td>
                <td data-end="">
                  {t.usd === null ? (
                    <span className={styles.muted}>{tx("Unknown")}</span>
                  ) : t.estimate ? (
                    tx`At least $${t.usd.toFixed(2)}`
                  ) : (
                    `$${t.usd.toFixed(2)}`
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className={styles.muted}>
          <T>No task is finished yet.</T>
        </p>
      )}
      <p className={styles.muted}>
        <T>A running task shows its cost when it is built and tested.</T>
      </p>
      {suggestion ? (
        <p className={styles.estimate}>
          <Tag tone="quiet">Estimate</Tag>
          <span>
            <LinkedText>{suggestion}</LinkedText>
          </span>
        </p>
      ) : (
        open.some((t) => t.usd !== null) && (
          <p className={styles.estimate}>
            <Tag tone="quiet">Estimate</Tag>
            <span>
              {open
                .filter((t) => t.usd !== null)
                .map((t) => tx`#${t.task}: about ${dollars(t.usd!)}`)
                .join(" · ")}
            </span>
          </p>
        )
      )}
    </Section>
  );
}

function Days({ days }: { days: readonly UsageDay[] }) {
  const tx = useTx();
  const most = Math.max(...days.map((d) => d.usd), 0.01);
  if (days.length === 0)
    return (
      <p className={styles.muted}>
        <T>The first day is written when the first task has run.</T>
      </p>
    );
  const cell = (n: number) => String(Math.round(n * 10) / 10);
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th>{tx("Day")}</th>
          <th className={styles.wide}>{tx("Spend")}</th>
          <th data-end="">{tx("Peak cores")}</th>
          <th data-end="">{tx("Peak memory")}</th>
          <th data-end="">{tx("Peak disk")}</th>
        </tr>
      </thead>
      <tbody>
        {[...days].reverse().map((d) => (
          <tr key={d.day}>
            <td className={styles.nowrap}>{day(new Date(`${d.day}T12:00`).getTime())}</td>
            <td>
              <span className={styles.dayBar}>
                <i style={{ width: `${(d.usd / most) * 60}%` }} aria-hidden="true" />
                <span>{dollars(d.usd)}</span>
              </span>
            </td>
            <td data-end="">{cell(d.peakCpu)}</td>
            <td data-end="">{tx`${cell(d.peakMemoryGb)} GB`}</td>
            <td data-end="">{tx`${cell(d.peakDiskGb)} GB`}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const KINDS: Record<UsageKind, string> = {
  wait: "pause",
  cleanup: "trash",
  limitReached: "warning",
  limitChanged: "edit",
  peak: "toolwindow-profiler",
  start: "run",
};

function Lost({ title, icon, lines }: { title: string; icon: string; lines: readonly CleanupLine[] }) {
  if (lines.length === 0) return null;
  return (
    <Section title={title}>
      <ul className={styles.rows}>
        {lines.map((l) => (
          <li key={`${l.what}:${l.why}`}>
            <Icon name={icon} size={14} />
            <span className={styles.what}>{worded(l.what)}</span>
            <span className={styles.why}>{worded(l.why)}</span>
            {l.bytes !== null && <span className={styles.muted}>{bytes(l.bytes)}</span>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function Receipt({ receipt }: { receipt: CleanupReceipt }) {
  const tx = useTx();
  return (
    <article className={styles.receipt} aria-label={tx`Cleanup, ${when(receipt.atMs)}`}>
      <p>
        <b>{tx`Cleanup, ${when(receipt.atMs)}`}</b>{" "}
        <span className={styles.muted}>{tx`${bytes(receipt.freedBytes)} freed`}</span>
      </p>
      <Lost title="Reclaimed" icon="trash" lines={receipt.reclaimed} />
      <Lost title="Kept" icon="check" lines={receipt.kept} />
      <Lost title="Left alone" icon="lock" lines={receipt.leftAlone} />
    </article>
  );
}

export function UsageSection({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { usage } = factory;
  const details = useFactory((s) => s.details);
  const written = useMemo(() => receipts(details), [details]);
  const part = useSection((s) => s.part);
  const byDay = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (part !== "days") return;
    useSection.setState({ part: null });
    const el = byDay.current;
    const land = () => el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: "start" });
    land();
    // The editor area focuses the tab it has just opened: the focus goes on to where the link leads.
    const host = el?.closest("[data-editor-focus]");
    host?.addEventListener("focus", land, { once: true });
    setTimeout(() => host?.removeEventListener("focus", land), 1000);
  }, [part]);
  return (
    <div className={styles.pane}>
      <div className={styles.two}>
        <div>
          <Section
            title="In use now"
            action={
              <Button size="small" onClick={() => editNow("limits")}>
                Change Limits…
              </Button>
            }
          >
            <Meters factory={factory} />
          </Section>
          <Held factory={factory} />
          <Section
            title="Cleaning up"
            action={
              <Button size="small" onClick={() => useManage.setState({ cleaning: true })}>
                Clean Up…
              </Button>
            }
          >
            <p className={styles.muted}>
              <T>Finished tasks leave their worktree behind. Versions, proof and conversations are always kept.</T>
            </p>
            {written.map(({ task, receipt }) => (
              <Receipt key={`${task}:${receipt.atMs}`} receipt={receipt} />
            ))}
          </Section>
        </div>
        <div ref={byDay} className={styles.landing} role="group" aria-label={tx("By Day and Task")} tabIndex={-1}>
          <Section title="By day">
            <Days days={usage.days} />
          </Section>
          <Costs factory={factory} />
        </div>
      </div>
      <Section title="Record">
        {usage.record.length === 0 ? (
          <p className={styles.muted}>
            <T>Nothing yet. Waits, peaks, cleanups and changed limits are written here.</T>
          </p>
        ) : (
          <ul className={styles.rows}>
            {[...usage.record].reverse().map((r, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- a record has no id
              <li key={i}>
                <Icon name={KINDS[r.kind]} size={14} />
                <time>{when(r.atMs)}</time>
                <span className={styles.grow}>
                  <LinkedText>{r.text}</LinkedText>
                </span>
                {r.bytes !== null && <span className={styles.muted}>{tx`${bytes(r.bytes)} freed`}</span>}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}

/** What a cleanup would take, before it takes anything. */
export function CleanupDialog({ factory, onClose: close }: { factory: FactorySnapshot; onClose: () => void }) {
  const tx = useTx();
  const { revision } = factory;
  // Of one revision only: work that ended or began meanwhile changes what can go.
  const [looked, setLooked] = useState<{ at: number; preview?: CleanupReceipt; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let left = false;
    factoryClient()
      .cleanupPreview()
      .then(
        (preview) => !left && setLooked({ at: revision, preview }),
        (e: unknown) => !left && setLooked({ at: revision, error: e instanceof Error ? e.message : String(e) }),
      );
    return () => void (left = true);
  }, [revision]);
  const { preview = null, error = null } = looked?.at === revision ? looked : {};
  const clean = async () => {
    setBusy(true);
    if (await change({ type: "cleanUp" }).catch(() => false)) close();
    else setBusy(false);
  };
  const some = preview !== null && preview.reclaimed.length > 0;
  return (
    <Dialog
      open
      title="Clean up finished work?"
      width={560}
      onClose={close}
      buttons={[
        { label: "Cancel", role: "cancel" },
        {
          label: some && preview.freedBytes > 0 ? tx`Clean Up ${bytes(preview.freedBytes)} Now` : "Clean Up Now",
          role: "default",
          disabled: busy || !some,
          onClick: () => void clean(),
        },
      ]}
    >
      <div className={styles.form}>
        {error ? (
          <Problem>{error}</Problem>
        ) : !preview ? (
          <EmptyState title="Measuring what can go…">
            <Spinner size={14} />
          </EmptyState>
        ) : (
          <>
            {some ? (
              <Lost title="Can go" icon="trash" lines={preview.reclaimed} />
            ) : (
              <p>
                <T>Nothing can go now.</T>
              </p>
            )}
            <Lost title="Stays" icon="check" lines={preview.kept} />
            <Lost title="Left alone" icon="lock" lines={preview.leftAlone} />
            <p className={styles.muted}>
              <T>Versions, proof and conversations are always kept. A receipt lists what went.</T>
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}
