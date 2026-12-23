/** The trace of a task: every turn on one timeline, and in an opened turn its calls. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { CallUse, SessionUse } from "@/platform/ipc";
import { Icon, IconButton, isPopupOpen, tooltipAttrs } from "@/ui";
import { clock, duration } from "../shared/format";
import { RoleFace } from "../shared/RoleFace";
import { share, short, tokensOf, traceOf, type TraceTurn } from "./usage";
import { calls, statusWord, toolName, turnCount } from "./usageWords";
import styles from "./UsagePage.module.css";

export interface UsageTraceProps {
  task: number;
  sessions: readonly SessionUse[];
  nameOf: (member: string) => string;
  /** The end of a turn that still runs. */
  now: number;
  onBack: () => void;
}

/** "840 ms", "12 s", then as everywhere: calls are mostly shorter than a minute. */
function took(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return ms < 60_000 ? `${Math.round(ms / 1000)} s` : duration(ms);
}

/** Where something lies on the line from `from` to `to`. */
const placeOn = (at: number, ms: number, from: number, to: number) => ({
  left: at > from ? share(at - from, to - from) : "0%",
  width: share(ms, to - from),
});

function Call({ call, within }: { call: CallUse; within: TraceTurn }) {
  const tx = useTx();
  const [name, time, start] = [toolName(call), took(call.ms), clock(call.atMs)];
  const waited = call.waitMs > 0 ? took(call.waitMs) : null;
  const text = waited
    ? tx`${name} at ${start}: ${time}, ${waited} of it waiting for a permission`
    : tx`${name} at ${start}: ${time}`;
  return (
    <li {...tooltipAttrs(text, undefined, true)}>
      <span className={styles.name}>
        {call.failed && <Icon name="error" size={12} label={tx("Failed")} />}
        <span>{name}</span>
      </span>
      <span className={styles.lane} aria-hidden="true">
        <i
          data-of={call.failed ? "failed" : "cached"}
          style={placeOn(call.atMs, call.ms, within.fromMs, within.toMs)}
        />
      </span>
      <span className={styles.number}>{time}</span>
    </li>
  );
}

function Turn({ of, name, from, to }: { of: TraceTurn; name: string; from: number; to: number }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const { session, turn } = of;
  const all = turn.tools.reduce((n, t) => n + t.calls, 0);
  const [number, start, tokens] = [of.number, clock(of.fromMs), turn.tokens ? short(tokensOf([turn]).all) : "–"];
  return (
    <li>
      <button type="button" className={styles.traceTurn} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
        <span className={styles.who}>
          <RoleFace role={session.role} size={16} />
          <span className={styles.named}>
            {name}
            <small>{tx`turn ${number}, ${start}`}</small>
          </span>
        </span>
        <span className={styles.lane} aria-hidden="true">
          <i data-of="new" style={placeOn(of.fromMs, of.toMs - of.fromMs, from, to)} />
        </span>
        <span className={styles.calls}>{calls(all)}</span>
        <span className={styles.number}>{tokens}</span>
        <span className={styles.number}>{turn.endedMs === null ? tx("Running") : took(of.toMs - of.fromMs)}</span>
      </button>
      {open && (
        <div className={styles.traceCalls}>
          <p className={styles.note}>
            {statusWord(turn)}
            {turn.leftOut > 0 && ` · ${tx`Only the last ${turn.calls.length} of ${all} calls were kept one by one.`}`}
          </p>
          {turn.calls.length > 0 && (
            <ol>
              {turn.calls.map((call, i) => (
                // oxlint-disable-next-line react/no-array-index-key -- two calls can be the same
                <Call key={i} call={call} within={of} />
              ))}
            </ol>
          )}
        </div>
      )}
    </li>
  );
}

export function UsageTrace({ task, sessions, nameOf, now, onBack }: UsageTraceProps) {
  const tx = useTx();
  const { turns, fromMs, toMs } = traceOf(sessions, now);
  const page = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  // One step out is Usage. The task's page would leave for its overview, so this hears the key first,
  // wherever in that page the keyboard is.
  useEffect(() => {
    const around = page.current?.closest<HTMLElement>("[data-factory-task]") ?? page.current;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || isPopupOpen()) return;
      if (e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      e.stopPropagation();
      onBack();
    };
    around?.addEventListener("keydown", onKeyDown);
    return () => around?.removeEventListener("keydown", onKeyDown);
  }, [onBack]);
  return (
    <div ref={page} className={styles.page} data-factory-usage={task}>
      <div className={styles.inner}>
        <div className={styles.toolbar} role="toolbar" aria-label={tx("Trace of the task")}>
          <IconButton ref={back} icon="arrow-left" size="small" title="Back to Usage" onClick={onBack} />
          <h2>{tx("Trace")}</h2>
          <span className={styles.muted}>{turnCount(turns.length)}</span>
          <span className={styles.space} />
          <span className={styles.muted}>
            {clock(fromMs)} – {clock(toMs)}
          </span>
          <IconButton icon="copy" size="small" action="factory.usage.copyTrace" actionArg={{ task }} />
        </div>
        <ol className={styles.trace} aria-label={tx("Trace")}>
          {turns.map((t) => (
            <Turn key={t.key} of={t} name={nameOf(t.session.member)} from={fromMs} to={toMs} />
          ))}
        </ol>
      </div>
    </div>
  );
}
