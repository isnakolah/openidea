/** After a chat's last message: what its turn still owes the API, the flows it proposes and the requests it sent. */
import { useState } from "react";
import clsx from "clsx";
import { tx } from "@/platform/i18n";
import type { AgentTask } from "@/bindings";
import { Button, Icon, IconButton, Spinner, T } from "@/ui";
import { pick, sentBy } from "../agentRequests";
import { endpointOf } from "../cover";
import { shortUrl } from "../form";
import { parseFlow } from "../flowFile";
import { openAgentRequests, openReview } from "../open";
import { entries } from "../project";
import { toReview, useProposals } from "../proposals";
import { useRuns, wentWell } from "../runs";
import { finishWithout, isDone, tryAgain, useGates, type Covering, type Gate } from "../upkeep";
import { usePlans } from "../plans";
import { Method, parts } from "./Parts";
import { PlanCard } from "./PlanCard";
import styles from "./Upkeep.module.css";

type Mark = "ok" | "bad" | "busy" | "todo";
function Line({ mark, label, note }: { mark: Mark; label: string; note?: string | null }) {
  return (
    <div className={styles.line}>
      {mark === "busy" ? (
        <Spinner size={14} />
      ) : mark === "todo" ? (
        <span className={styles.dot} />
      ) : (
        <Icon name={mark === "ok" ? "check" : "error"} size={16} className={mark === "ok" ? parts.ok : parts.bad} />
      )}
      <span>{label}</span>
      <span className={parts.spacer} />
      <span className={styles.lineNote} title={note ?? undefined}>
        {note}
      </span>
    </div>
  );
}

/** `CS0117, line 31` out of a compiler's message. */
export const compilerNote = (text: string | null): string | null => {
  const code = /\berror ([A-Z]+\d+)\b/.exec(text ?? "")?.[1];
  const line = /\((\d+),\d+\)|:(\d+)(?::\d+)?:/.exec(text ?? "");
  return code ? (line ? tx`${code}, line ${line[1] ?? line[2]}` : code) : (text?.split("\n")[0] ?? null);
};

function Checklist({ item, gate }: { item: Covering; gate: Gate }) {
  const now = (done: boolean, ready: boolean): Mark =>
    done ? "ok" : ready ? (gate.state === "open" ? "busy" : "bad") : "todo";
  return (
    <>
      <div className={styles.route}>
        <Icon name="api-flow" size={16} className={parts.muted} />
        <b className={parts.ellipsis}>{item.route}</b>
      </div>
      <Line
        mark={now(item.flow, true)}
        label={tx("Flow covers it")}
        note={item.flow ? tx`${item.title ?? ""}, ${item.steps} steps` : null}
      />
      <Line
        mark={now(item.flowPassed, item.flow)}
        label={tx("Flow passes")}
        note={item.flow && !item.flowPassed ? item.problem?.split("\n")[0] : null}
      />
      {gate.rule === "test" && (
        <>
          <Line
            mark={now(item.testCompiles, !!item.test)}
            label={item.test && !item.testCompiles && item.problem ? tx("Test doesn’t compile") : tx("Test compiles")}
            note={item.testCompiles ? item.test : item.test ? (compilerNote(item.problem) ?? item.test) : null}
          />
          <Line
            mark={now(item.testPassed, item.testCompiles)}
            label={tx("Test passes")}
            note={item.testCompiles && !item.testPassed ? item.problem?.split("\n")[0] : null}
          />
        </>
      )}
    </>
  );
}

function GateCard({ gate }: { gate: Gate }) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const left = gate.items.filter((i) => !isDone(i, gate.rule));
  if (!gate.items.length || gate.state === "waived") return null;
  const decide = gate.state === "blocked" || gate.state === "stuck";
  const done = gate.state === "done";
  const title = done
    ? gate.items.length === 1
      ? gate.rule === "test"
        ? tx`${gate.items[0]!.route} has a flow and a test`
        : tx`${gate.items[0]!.route} has a flow`
      : gate.rule === "test"
        ? tx`${gate.items.length} endpoints have a flow and a test`
        : tx`${gate.items.length} endpoints have a flow`
    : gate.state === "blocked"
      ? tx`Not tested: ${gate.reason ?? tx("the API can’t run here")}`
      : gate.state === "stuck"
        ? tx`Still not done after ${gate.tries} tries`
        : gate.tries > 1
          ? tx("Can’t finish yet")
          : tx("Before it finishes, it needs a flow and a test");
  return (
    <section className={styles.card} aria-label={tx("Flow and test")} data-api-gate={gate.state}>
      <button type="button" className={styles.cardHead} aria-expanded={!done || open} onClick={() => setOpen(!open)}>
        <Icon
          name={done ? "check" : "api-flow"}
          size={16}
          className={done ? parts.ok : decide ? parts.warn : gate.tries > 1 ? parts.bad : parts.muted}
        />
        <span className={clsx(styles.cardTitle, decide && parts.warn, !decide && !done && gate.tries > 1 && parts.bad)}>
          {title}
        </span>
        {gate.state === "open" && gate.tries > 1 && <span className={styles.lineNote}>{tx`try ${gate.tries}`}</span>}
      </button>
      {decide ? (
        <>
          {gate.state === "stuck" && left.map((i) => <Checklist key={i.route} item={i} gate={gate} />)}
          <div className={styles.buttons}>
            <Button
              size="small"
              variant="primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void tryAgain(gate.taskId).finally(() => setBusy(false));
              }}
            >
              Try Again
            </Button>
            <Button size="small" onClick={() => finishWithout(gate.taskId)}>
              Finish Without Tests
            </Button>
          </div>
        </>
      ) : (
        (!done || open) && gate.items.map((i) => <Checklist key={i.route} item={i} gate={gate} />)
      )}
    </section>
  );
}

function Proposed({ task }: { task: string }) {
  const list = useProposals((s) => s.list).filter((p) => p.agent === task);
  if (!list.length) return null;
  const ready = toReview(list);
  return (
    <section className={styles.card} aria-label={tx("Proposed flows")}>
      {list.map((p) => {
        const steps = parseFlow(p.text).steps.length;
        return (
          <div key={p.id} className={styles.line}>
            {p.state === "proving" || p.state === "fixing" ? (
              <Spinner size={14} />
            ) : (
              <Icon
                name={p.state === "ready" ? "api-flow" : "warning"}
                size={16}
                className={p.state === "ready" ? parts.muted : parts.warn}
              />
            )}
            <span className={styles.flowTitle} title={p.title}>
              {p.title}
            </span>
            <span className={clsx(styles.lineNote, styles.whole)}>
              {p.state === "proving"
                ? tx("trying it")
                : p.state === "fixing"
                  ? tx("fixing it")
                  : p.state === "help"
                    ? tx("needs your help")
                    : p.state === "bug"
                      ? tx("possible bug in your API")
                      : tx`${steps} steps`}
            </span>
            {ready.includes(p) && (
              <Button size="small" onClick={() => openReview(p.id)}>
                Review
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}

const SHOWN = 5;

function Requests({ task, since }: { task: string; since: number }) {
  const runs = useRuns((s) => s.runs);
  const slips = useGates((s) => s.slips[task]);
  const [open, setOpen] = useState(true);
  const list = sentBy(runs, task).filter((s) => (s.run.info.startedMs ?? 0) >= since);
  const left = slips?.filter((s) => !s.sentAgain).length ?? 0;
  if (!list.length && !left) return null;
  // Named only when all of them went as the same person.
  const people = new Set(list.map((s) => s.run.info.steps[s.step]?.profile ?? null));
  const profile = people.size === 1 ? [...people][0] : null;
  const count = list.length === 1 ? tx("1 request") : tx`${list.length} requests`;
  return (
    <section className={styles.card} aria-label={tx("Requests")}>
      <div className={styles.line}>
        <button type="button" className={styles.cardHead} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="toolwindow-endpoints" size={16} className={parts.muted} />
          <span className={styles.cardTitle}>{profile ? tx`${count} as ${profile}` : count}</span>
        </button>
        <IconButton icon="maximize" size="small" title="Open in Editor Tab" onClick={() => openAgentRequests()} />
      </div>
      {open &&
        list.slice(-SHOWN).map((s) => {
          const info = s.run.info.steps[s.step]!;
          const result = s.run.results[s.step];
          return (
            <button
              key={s.key}
              type="button"
              className={styles.request}
              onClick={() => {
                pick(s.key);
                openAgentRequests();
              }}
            >
              <Method method={info.method} className={styles.verb} />
              <span className={styles.url}>
                {endpointOf(entries(), info.method, info.url)?.url ?? shortUrl(info.url)}
              </span>
              {result ? (
                <span className={wentWell(result) ? parts.ok : parts.bad}>{result.status ?? tx("not sent")}</span>
              ) : (
                <Spinner size={12} />
              )}
            </button>
          );
        })}
      {left > 0 && (
        <div className={styles.line}>
          <Icon name="warning" size={16} className={parts.warn} />
          <span>
            {left === 1 ? tx("1 request not sent from Endpoints") : tx`${left} requests not sent from Endpoints`}
          </span>
        </div>
      )}
    </section>
  );
}

export function ChatItems({ task, since }: { task: AgentTask; since?: number | null }) {
  const gate = useGates((s) => s.byTask[task.id]);
  const proposed = useProposals((s) => s.list.some((p) => p.agent === task.id));
  const sent = useRuns((s) => s.runs.some((r) => r.info.agent === task.id));
  const plan = usePlans((s) => s.list.find((p) => p.agent === task.id));
  if (!gate && !proposed && !sent && !plan) return null;
  return (
    <div className={styles.chat} data-api-chat data-transcript-item>
      {gate && <GateCard gate={gate} />}
      {plan && <PlanCard plan={plan} />}
      <Proposed task={task.id} />
      <Requests task={task.id} since={since ?? 0} />
      <span className={styles.hidden} aria-live="polite">
        {gate && gate.state !== "open" && gate.state !== "done" && <T>The agent needs your decision</T>}
      </span>
    </div>
  );
}
