/** Reviewing what Claude proposes: what a flow does, what it would catch, what it leaves out. */
import { useState } from "react";
import clsx from "clsx";
import { isImeKey } from "@/platform/ime";
import { tx } from "@/platform/i18n";
import { maybeAgentsService } from "@/workbench/contributions";
import { Button, EmptyState, Icon, IconButton, Input, Spinner, SplitGroup, SplitHandle, SplitPanel, T } from "@/ui";
import { tellChat, type ApiContext } from "../claude";
import { useEndpoints } from "../../endpointsWindow/store";
import { endpointOf } from "../cover";
import { failed } from "../create";
import { checkLabel, parseFlow, type FlowStep } from "../flowFile";
import { covers, isProven } from "../good";
import { uncoveredErrors } from "../openapi";
import { openFlow, useReviewing } from "../open";
import { entries, useApi } from "../project";
import {
  change,
  discard,
  keep,
  keptText,
  MAX_TRIES,
  startOver,
  toReview,
  useProposals,
  whyNot,
  type Proposal,
} from "../proposals";
import { usePlans } from "../plans";
import { effectOf, savedText } from "../results";
import { useTrace } from "../trace";
import { Banner, Method, parts, Section, useStateFor } from "./Parts";
import { PlanCard } from "./PlanCard";
import { SourceEditor } from "./SourceEditor";
import form from "./Form.module.css";
import styles from "./Review.module.css";
import upkeep from "./Upkeep.module.css";

const contextOf = (p: Proposal): ApiContext => {
  const body = `The proposed flow "${p.title}" (not saved yet):\n\`\`\`http\n${keptText(p)}\n\`\`\``;
  // A new flow has no file to point at yet.
  return { label: p.title, path: p.before === null ? undefined : p.path, body };
};

const tell = (p: Proposal, text: string) => {
  startOver(p.id);
  void tellChat(contextOf(p), `${text} Then call propose_flow again with the same title.`, p.agent).catch(
    failed("Ask Claude"),
  );
};

function Trouble({ p }: { p: Proposal }) {
  if (p.state === "bug")
    return (
      <Banner
        tone="bad"
        icon="error"
        actions={
          <>
            <Button
              size="small"
              onClick={() => tell(p, "The API answers wrong here. Find the cause in the code and fix it.")}
            >
              Fix the Code
            </Button>
            <Button
              size="small"
              onClick={() =>
                tell(
                  p,
                  "The API is right and its documentation is wrong. Correct the OpenAPI annotations, and the flow's check.",
                )
              }
            >
              The Docs Are Wrong
            </Button>
          </>
        }
      >
        <b>
          <T>Possible bug in your API</T>
        </b>
        <div>{p.proof?.apiBug}</div>
        <div className={parts.muted}>
          <T>If you keep the flow, it is kept as failing.</T>
        </div>
      </Banner>
    );
  if (p.state === "help")
    return (
      <Banner
        tone="warn"
        icon="warning"
        actions={
          <Button size="small" onClick={() => discard(p.id)}>
            Leave It Out
          </Button>
        }
      >
        <b>{p.proof?.blocked ? tx("It couldn’t be tried") : tx("It needs your help")}</b>
        <div>{p.proof?.blocked ?? whyNot(p)}</div>
        {!p.proof?.blocked && (
          <div className={parts.muted}>
            {tx`It isn't good after ${MAX_TRIES} tries, so Claude stopped. Answer below to go on.`}
          </div>
        )}
      </Banner>
    );
  return null;
}

/** What the step did when it was tried: the rows it wrote, or the error it answers with. */
function Effect({ step, trace: id }: { step: FlowStep; trace: string | null }) {
  const trace = useTrace(id);
  return (
    <span className={styles.effect} title={savedText(trace?.changes ?? []) ?? undefined}>
      {effectOf(step.method, step.checks, trace)}
    </span>
  );
}

function Steps({ p, at, onPick }: { p: Proposal; at: number; onPick: (i: number) => void }) {
  const { steps } = parseFlow(p.text);
  return (
    <div role="listbox" aria-label={tx("Steps")}>
      {steps.map((s, i) => {
        const out = p.without.includes(i);
        const status = s.checks.find((c) => c.subject === "status");
        const wanted = status?.op === "is" ? status.value : null;
        const went = p.proof?.went?.[i];
        const bad = went?.state === "failed";
        const good = went?.state === "passed";
        return (
          // oxlint-disable-next-line react/no-array-index-key -- a proposal is replaced as a whole
          <div key={i} className={styles.stepBlock}>
            <div className={clsx(styles.step, i === at && styles.on, out && styles.out)}>
              <button
                type="button"
                role="option"
                aria-selected={i === at}
                className={styles.stepMain}
                onClick={() => onPick(i)}
              >
                <span className={styles.number}>{i + 1}</span>
                <Method method={s.method} className={styles.verb} />
                <span className={styles.name}>{s.title}</span>
                <Effect step={s} trace={p.proof?.traces?.[i] ?? null} />
                <span className={clsx(styles.status, good ? parts.ok : bad ? parts.bad : parts.muted)}>
                  {went?.state === "skipped"
                    ? tx("not sent")
                    : bad && wanted && went.status !== null && String(went.status) !== wanted
                      ? tx`${went.status}, not ${wanted}`
                      : (went?.status ?? status?.value)}
                </span>
              </button>
              <IconButton
                icon={out ? "plus" : "close"}
                size="small"
                className={clsx(!out && i !== at && styles.quiet)}
                title={out ? "Add Step" : "Leave Out"}
                onClick={() => change(p.id, { without: out ? p.without.filter((x) => x !== i) : [...p.without, i] })}
              />
              <Icon
                name={p.state === "proving" ? "run" : good ? "check" : bad ? "error" : "api-uncovered"}
                size={16}
                className={good ? parts.ok : bad ? parts.bad : parts.muted}
              />
            </div>
            {i === at && s.checks.length > 0 && (
              <div className={styles.checks}>
                {s.checks.map((c, n) => {
                  const failed = went?.failed.includes(checkLabel(c));
                  const known = good || bad;
                  return (
                    // oxlint-disable-next-line react/no-array-index-key -- a proposal is replaced as a whole
                    <div key={n} className={parts.check}>
                      <Icon
                        name={!known ? "api-uncovered" : failed ? "close" : "check"}
                        size={16}
                        className={!known ? parts.muted : failed ? parts.bad : parts.ok}
                      />
                      <span className={parts.checkText}>{checkLabel(c)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Error answers the document lists for its endpoints and no step checks. */
function NotCovered({ p }: { p: Proposal }) {
  const openapi = useApi((s) => s.openapi);
  const { steps } = parseFlow(p.text);
  const list = openapi
    ? covers(parseFlow(p.text), entries()).flatMap((e) =>
        uncoveredErrors(
          openapi,
          e.method,
          e.url,
          steps.filter((s) => endpointOf(entries(), s.method, s.url)?.url === e.url && s.method === e.method),
        ).map((x) => ({ ...x, route: `${e.method} ${e.url}` })),
      )
    : [];
  if (!list.length) return null;
  return (
    <Section icon="api-uncovered" title={<T>Documented, not covered</T>} note={`${list.length}`} open={list.length < 5}>
      {list.map((x) => (
        <div key={`${x.route}${x.status}${x.code}`} className={styles.line}>
          <span>{x.status}</span>
          <span className={clsx(parts.mono, parts.ellipsis)} title={x.route}>
            {x.code ?? x.route}
          </span>
          <span className={parts.spacer} />
          <Button
            size="small"
            variant="ghost"
            onClick={() =>
              tell(p, `Add a step that makes \`${x.route}\` answer ${x.status}${x.code ? ` \`${x.code}\`` : ""}.`)
            }
          >
            Ask for This Step
          </Button>
        </div>
      ))}
    </Section>
  );
}

/** "POST, GET, PUT", or how many when two endpoints share a method. */
const coveredNote = (methods: readonly string[]): string =>
  new Set(methods).size === methods.length ? methods.join(", ") : tx`${methods.length} endpoints`;

export function ReviewEditor() {
  const list = useProposals((s) => s.list);
  const plans = usePlans((s) => s.list);
  const asked = useReviewing((s) => s.id);
  useEndpoints((s) => s.endpoints);
  const [file, setFile] = useState(false);
  const [text, setText] = useState("");
  const ready = toReview(list);
  const p = list.find((x) => x.id === asked) ?? ready[0] ?? list[0] ?? null;
  const [at, setAt] = useStateFor(p?.id, 0);
  // A plan comes before the flows it is about.
  if (plans.length && !ready.length)
    return (
      <div className={upkeep.planAlone}>
        {plans.map((plan) => (
          <PlanCard key={plan.id} plan={plan} />
        ))}
      </div>
    );
  if (!p)
    return (
      <EmptyState title="Nothing to review">
        <T>Flows Claude builds wait here once they pass.</T>
      </EmptyState>
    );
  const proof = p.proof;
  const next = () => {
    const rest = ready.filter((x) => x.id !== p.id);
    useReviewing.setState({ id: rest[0]?.id ?? null });
  };
  const send = () => {
    const said = text.trim();
    if (!said) return;
    setText("");
    tell(p, said);
  };
  const kept = parseFlow(p.text).steps.length - p.without.length;
  const seen = proof?.noticed.filter((n) => n.step !== null).length ?? 0;
  const followed = proof?.rules.filter((r) => r.ok).length ?? 0;
  const working = p.state === "proving" || p.state === "fixing";
  const place = ready.indexOf(p) + 1;
  return (
    <div className={form.tab}>
      <div className={form.bar}>
        <Icon name="api-flow" size={16} className={parts.muted} />
        <b className={parts.ellipsis}>{p.title}</b>
        <span className={clsx(parts.muted, parts.ellipsis)} role="status">
          {p.state === "proving"
            ? tx("Trying it on your API…")
            : p.state === "fixing"
              ? tx`Claude is fixing it, try ${p.tries + 1} of ${MAX_TRIES}`
              : ready.length > 1
                ? tx`${place} of ${ready.length} to review`
                : tx("proposed, not saved")}
        </span>
        <span className={parts.spacer} />
        <Button
          onClick={() => {
            next();
            discard(p.id);
          }}
        >
          Discard
        </Button>
        <Button icon="file-http" aria-pressed={file} onClick={() => setFile(!file)}>
          {file ? "Hide File" : "Show File"}
        </Button>
        <Button
          variant="primary"
          disabled={working || !kept}
          onClick={() => {
            const last = ready.every((x) => x.id === p.id);
            next();
            void keep(p.id)
              .then(() => last && openFlow(p.path))
              .catch(failed("Keep"));
          }}
        >
          {p.without.length
            ? kept === 1
              ? "Save 1 Step"
              : tx`Save ${kept} Steps`
            : ready.length > 1
              ? "Keep and Next"
              : "Keep"}
        </Button>
      </div>
      <div className={form.body}>
        {file ? (
          <div className={clsx(form.pane, form.sourceOnly)}>
            <SourceEditor
              value={keptText(p)}
              language="http"
              path={p.path}
              label={tx("Flow source")}
              onChange={(t) => change(p.id, { text: t, without: [], proof: null })}
            />
          </div>
        ) : (
          <SplitGroup orientation="horizontal" storageKey="openidea.api.review.split">
            <SplitPanel id="does" minSize={240} defaultSize="58%">
              <div className={form.pane}>
                <Trouble p={p} />
                {p.summary && <p className={styles.summary}>{p.summary}</p>}
                {p.before !== null && (
                  <p className={clsx(styles.summary, parts.muted)}>{tx`Changes ${p.rel}, which you have already.`}</p>
                )}
                <Steps p={p} at={at} onPick={setAt} />
              </div>
            </SplitPanel>
            <SplitHandle />
            <SplitPanel id="proof" minSize={220}>
              <div className={form.pane}>
                {working && (
                  <div className={styles.line}>
                    <Spinner size={14} />
                    {p.state === "proving"
                      ? tx("Running it from nothing, twice, and trying its checks on broken answers")
                      : whyNot(p)}
                  </div>
                )}
                {proof && !proof.blocked && (
                  <>
                    <Section
                      icon={proof.ranFromNothing && proof.twice ? "check" : "error"}
                      tone={proof.ranFromNothing && proof.twice ? "ok" : "bad"}
                      title={<T>Runs on its own</T>}
                      note={
                        proof.twice
                          ? tx("twice in a row, from nothing")
                          : proof.ranFromNothing
                            ? tx("only works once")
                            : tx("it doesn’t pass yet")
                      }
                    />
                    {proof.noticed.length > 0 && (
                      <Section
                        icon={seen === proof.noticed.length ? "check" : "warning"}
                        tone={seen === proof.noticed.length ? "ok" : "warn"}
                        title={<T>Would catch a bug</T>}
                        note={tx`${seen} of ${proof.noticed.length} noticed`}
                      >
                        {proof.noticed.map((n) => (
                          <div key={n.what} className={styles.line}>
                            <Icon
                              name={n.step === null ? "warning" : "check"}
                              size={16}
                              className={n.step === null ? parts.warn : parts.ok}
                            />
                            <span className={parts.ellipsis}>{n.what}</span>
                            <span className={parts.spacer} />
                            <span className={parts.muted}>
                              {n.step === null ? tx("not noticed") : tx`step ${n.step}`}
                            </span>
                          </div>
                        ))}
                      </Section>
                    )}
                    {proof.rules.length > 0 && (
                      <Section
                        icon={followed === proof.rules.length ? "check" : "warning"}
                        tone={followed === proof.rules.length ? "ok" : "warn"}
                        title={<T>Follows your rules</T>}
                        note={tx`${followed} of ${proof.rules.length}`}
                        open={followed !== proof.rules.length}
                      >
                        {proof.rules.map((r) => (
                          <div key={r.text} className={styles.line}>
                            <Icon
                              name={r.ok ? "check" : "warning"}
                              size={16}
                              className={r.ok ? parts.ok : parts.warn}
                            />
                            <span>{r.text}</span>
                          </div>
                        ))}
                      </Section>
                    )}
                  </>
                )}
                <Section
                  icon="check"
                  tone="ok"
                  title={<T>Covers</T>}
                  note={coveredNote(covers(parseFlow(p.text), entries()).map((e) => e.method))}
                  open={false}
                >
                  {covers(parseFlow(p.text), entries()).map((e) => (
                    <div key={`${e.method}${e.url}`} className={styles.line}>
                      <Method method={e.method} className={styles.verb} />
                      <span className={parts.ellipsis}>{e.url}</span>
                    </div>
                  ))}
                </Section>
                {p.untested.length > 0 && (
                  <Section
                    icon="api-uncovered"
                    title={<T>Doesn’t test</T>}
                    note={p.untested.length === 1 ? tx("1 thing") : tx`${p.untested.length} things`}
                  >
                    <ul className={styles.untested}>
                      {p.untested.map((u) => (
                        <li key={u}>{u}</li>
                      ))}
                    </ul>
                  </Section>
                )}
                {isProven(proof) && <NotCovered p={p} />}
              </div>
            </SplitPanel>
          </SplitGroup>
        )}
      </div>
      {maybeAgentsService() && (
        <div className={styles.ask}>
          <Icon name="agent-claude" size={16} />
          <Input
            variant="bare"
            className={styles.askInput}
            value={text}
            placeholder={p.state === "help" ? tx("Answer Claude…") : tx("Ask for a change…")}
            aria-label={tx("Ask for a change")}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || isImeKey(e.nativeEvent)) return;
              e.preventDefault();
              send();
            }}
          />
          <IconButton icon="send" size="small" title="Send" disabled={!text.trim()} onClick={send} />
        </div>
      )}
    </div>
  );
}
