/** "Claude's requests": what an agent sends, one under the other, the newest opening by itself. */
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import { Button, EmptyState, Icon, IconButton, Spinner, T } from "@/ui";
import { formatMs } from "../../format";
import {
  followAgain,
  pick,
  saveAgentFlow,
  sentBy,
  shownAgent,
  summary,
  useFollowing,
  byRun,
  type Sent,
} from "../agentRequests";
import { endpointOf } from "../cover";
import { failed } from "../create";
import { entries } from "../project";
import { effectOf, savedText } from "../results";
import { ownSteps, useRuns, wentWell } from "../runs";
import { shortUrl } from "../form";
import { useTrace } from "../trace";
import { useGates } from "../upkeep";
import { Host, Method, parts, useStateFor } from "./Parts";
import { ResultView } from "./ResultView";
import form from "./Form.module.css";
import styles from "./Agent.module.css";

function Row({ sent, on, onPick }: { sent: Sent; on: boolean; onPick: () => void }) {
  const info = sent.run.info.steps[sent.step]!;
  const result = sent.run.results[sent.step];
  const trace = useTrace(result?.traceId);
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (on) row.current?.scrollIntoView({ block: "nearest" });
  }, [on]);
  const effect = effectOf(info.method, [], trace);
  const url = endpointOf(entries(), info.method, info.url)?.url ?? shortUrl(info.url);
  return (
    <button
      ref={row}
      type="button"
      data-sent={sent.key}
      className={clsx(styles.row, on && styles.on)}
      aria-expanded={on}
      onClick={onPick}
    >
      <Icon name={on ? "chevron-down" : "chevron-right"} size={16} className={parts.muted} />
      <Method method={info.method} className={styles.verb} />
      <span className={styles.path} title={url}>
        {url}
      </span>
      <span className={styles.effect} title={savedText(trace?.changes ?? []) ?? undefined}>
        {effect}
      </span>
      {result ? (
        <>
          <span className={clsx(styles.status, wentWell(result) ? parts.ok : parts.bad)}>
            {result.status ?? tx("not sent")}
          </span>
          <span className={styles.ms}>{result.status === null ? "" : formatMs(result.totalMs)}</span>
        </>
      ) : (
        <Spinner size={14} />
      )}
    </button>
  );
}

/** The requests of one run; a flow's are under its name, and fold away once the next one starts. */
function Group({ sent, current, children }: { sent: Sent[]; current: boolean; children: ReactNode }) {
  const [chosen, setOpen] = useStateFor<boolean | null>(current ? "now" : "then", null);
  const { run } = sent[0]!;
  if (run.info.only !== null) return children;
  const steps = ownSteps(run);
  const skipped = steps.filter((i) => run.results[i]?.state === "skipped").length;
  const open = chosen ?? current;
  return (
    <div role="group" aria-label={run.info.title}>
      <button type="button" data-sent className={styles.row} aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={16} className={parts.muted} />
        <Icon name="api-flow" size={16} className={parts.muted} />
        <b className={styles.path}>{run.info.title}</b>
        <span className={styles.effect}>
          {steps.length === 1 ? tx("1 step") : tx`${steps.length} steps`}
          {skipped > 0 && <>, {tx`${skipped} not sent`}</>}
        </span>
        {run.done ? (
          <Icon name={run.passed ? "check" : "test-failed"} size={16} className={run.passed ? parts.ok : parts.bad} />
        ) : (
          <Spinner size={14} />
        )}
        <span className={styles.ms}>{run.done ? formatMs(run.totalMs) : ""}</span>
      </button>
      {open && <div className={styles.steps}>{children}</div>}
    </div>
  );
}

export function AgentEditor() {
  const runs = useRuns((s) => s.runs);
  const { on, picked, agent: asked, caught } = useFollowing();
  const agent = shownAgent(runs, asked);
  const list = sentBy(runs, agent);
  const slips = useGates((s) => (agent ? s.slips[agent] : undefined));
  const shown = (on ? null : list.find((s) => s.key === picked)) ?? list.at(-1) ?? null;
  const stopped = caught.filter((c) => c.taskId === agent).slice(-3);
  const left = slips?.filter((s) => !s.sentAgain) ?? [];
  const profile = shown?.run.info.steps[shown.step]?.profile ?? null;
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-sent]")];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    const row = rows[at + (e.key === "ArrowDown" ? 1 : -1)];
    row?.focus();
    if (row?.dataset.sent) pick(row.dataset.sent);
  };
  return (
    <div className={form.tab}>
      <div className={form.bar}>
        <Icon name="agent-claude" size={16} />
        <b className={parts.ellipsis}>
          <T>Claude’s requests</T>
        </b>
        {list.length > 0 && (
          <span className={parts.muted} role="status">
            {summary(list)}
          </span>
        )}
        <span className={parts.spacer} />
        <Host />
        {profile && (
          <span className={styles.who}>
            <Icon name="api-person" size={16} />
            {profile}
          </span>
        )}
        <IconButton
          icon="eye"
          size="small"
          title={on ? "Pause Following" : "Follow Claude"}
          pressed={on}
          onClick={() => (on && shown ? pick(shown.key) : followAgain())}
        />
        <Button
          icon="api-flow"
          disabled={!list.some((s) => s.run.results[s.step]?.exchange)}
          onClick={() => void saveAgentFlow(list)}
        >
          Save as Flow
        </Button>
      </div>
      {!on && (
        <div className={styles.notice} role="status">
          <Icon name="eye" size={16} className={parts.muted} />
          <T>Following paused</T>
          <Button size="small" onClick={followAgain}>
            Follow Again
          </Button>
        </div>
      )}
      {stopped.map((c) => (
        <div key={c.at} className={styles.notice}>
          <Icon name="stop" size={16} />
          <code className={styles.command} title={c.command}>
            {c.command}
          </code>
          <span>{c.kind === "notRun" ? tx("Not run") : tx("Stopped")}</span>
          <span className={parts.muted}>
            {c.kind === "notRun"
              ? tx("Sent from Endpoints")
              : c.seen === 1
                ? tx("1 request seen")
                : tx`${c.seen} requests seen`}
          </span>
        </div>
      ))}
      {left.length > 0 && (
        <div className={styles.slips} role="alert">
          <div className={styles.slipHead}>
            <Icon name="warning" size={16} className={parts.warn} />
            {left.length === 1
              ? tx("1 request not sent from Endpoints")
              : tx`${left.length} requests not sent from Endpoints`}
          </div>
          {left.map((s) => (
            <div key={s.traceId} className={styles.slip}>
              <Method method={s.method} className={styles.verb} />
              <span className={styles.path}>{s.path}</span>
              <span className={parts.ok}>{s.status}</span>
              <span className={styles.ms}>{s.ms !== null && formatMs(s.ms)}</span>
            </div>
          ))}
          <div className={parts.muted}>
            <T>
              Seen in the server log while Claude ran a command. Its turn stays open until it sends this again from
              here.
            </T>
          </div>
        </div>
      )}
      {list.length ? (
        // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- the arrows move between its rows
        <div className={styles.list} onKeyDown={onKeyDown}>
          {byRun(list).map((group) => (
            <Group key={group[0]!.run.info.id} sent={group} current={!!shown && group.includes(shown)}>
              {group.map((s) => (
                <div key={s.key}>
                  <Row sent={s} on={s === shown} onPick={() => (s === shown && !on ? followAgain() : pick(s.key))} />
                  {s === shown && s.run.results[s.step] && (
                    <div className={styles.open}>
                      <ResultView
                        run={s.run}
                        step={s.step}
                        wide
                        onSaveAsFlow={() => void saveAgentFlow([s]).catch(failed("Save as Flow"))}
                      />
                    </div>
                  )}
                </div>
              ))}
            </Group>
          ))}
        </div>
      ) : (
        <EmptyState title="Claude hasn't sent anything yet">
          <T>When it tests your API, each request shows here as it is sent.</T>
        </EmptyState>
      )}
    </div>
  );
}
