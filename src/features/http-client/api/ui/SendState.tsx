/** What stands between a request and its answer, and the one press that gets past it. */
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { tx } from "@/platform/i18n";
import { executeAction } from "@/platform/actions";
import type { HttpStepResult } from "@/platform/ipc";
import { notifications, type EndpointEntry } from "@/workbench/contributions";
import { Button, Input, Menu, Select, Spinner, T, type MenuItem } from "@/ui";
import { endpointContext, tellChat } from "../claude";
import { endpointOf, routeName } from "../cover";
import { entries, useApi, webConfig } from "../project";
import { openProfiles, openRequest } from "../open";
import { debugAndSend } from "../debug";
import { errorCode } from "../results";
import { latestFor, stepName, stopRun, troubleOf, useRuns, type Run, type Trouble } from "../runs";
import {
  allowLocalCertificate,
  answerAsk,
  answerFrom,
  deletesListed,
  draftOf,
  existing,
  NotStarted,
  sendAs,
  sendDraft,
  startAndSend,
  startApi,
  takenOf,
  takenValues,
  takeValue,
  useDrafts,
  type Draft,
  type Existing,
} from "../send";
import { hostLabel, SIGNED_OUT } from "../setup";
import { Banner } from "./Parts";
import styles from "./Form.module.css";

/** The newest answer (or try) of an endpoint, whoever sent it. */
export function useLatest(route: string): { run: Run; step: number } | null {
  const runs = useRuns((s) => s.runs);
  return useMemo(() => {
    const all = entries();
    return latestFor(runs, (s) => {
      const e = endpointOf(all, s.method, s.url);
      return !!e && routeName(e) === route;
    });
  }, [runs, route]);
}

/** Seconds since `from`, while something is under way. */
export function Elapsed({ from }: { from: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, []);
  return <>{(Math.max(0, now - from) / 1000).toFixed(1)} s</>;
}

const failed = (e: unknown) =>
  e instanceof NotStarted ||
  notifications().notify({
    level: "error",
    title: tx("Cannot send the request"),
    body: e instanceof Error ? e.message : String(e),
    key: "api-send",
  });

export const send = (route: string, options?: Parameters<typeof sendDraft>[1]) =>
  void sendDraft(route, options).catch(failed);

/** Sends an endpoint from a menu. */
export function sendEntry(entry: EndpointEntry, debug = false): void {
  const { route } = draftOf(entry);
  if (debug) void debugAndSend(route).catch(failed);
  else send(route);
}

/** "Use an Existing Todo": the API's own, to pick one from. */
function UseExisting({
  draft,
  name,
  noun,
  label,
  onPicked,
}: {
  draft: Draft;
  name: string;
  noun: string;
  label?: string;
  onPicked: () => void;
}) {
  const [list, setList] = useState<Existing[] | "reading" | "none" | null>(null);
  const title = noun.replace(/^./, (c) => c.toUpperCase());
  const read = () => {
    setList("reading");
    void existing(draft.route, name).then((l) => setList(l?.length ? l : "none"));
  };
  const take = (value: string) => {
    takeValue(draft.route, name, value);
    onPicked();
  };
  if (list === null)
    return (
      <Button size="small" onClick={read}>
        {label ?? tx`Use an Existing ${title}`}
      </Button>
    );
  if (list === "reading") return <Spinner size={14} />;
  if (list === "none") return <TypeValue label={name} onDone={take} />;
  return (
    <Select
      value={null}
      placeholder={tx`Choose a ${noun}`}
      aria-label={name}
      options={list.map((l) => ({
        value: l.value,
        label: l.label,
        verbatim: true,
        detail: l.label === l.value ? undefined : l.value,
        verbatimDetail: true,
      }))}
      onChange={take}
    />
  );
}

function TypeValue({ label, onDone }: { label: string; onDone: (value: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <>
      <Input
        autoFocus
        mono
        value={value}
        aria-label={label}
        placeholder={label}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && value.trim()) onDone(value.trim());
        }}
      />
      <Button size="small" disabled={!value.trim()} onClick={() => onDone(value.trim())}>
        Use
      </Button>
    </>
  );
}

function AskBanner({ draft }: { draft: Draft }) {
  const ask = draft.asks[0]!;
  const [typing, setTyping] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const items: MenuItem[] = entries()
    .filter((e) => routeName(e) !== draft.route)
    .map((e: EndpointEntry) => ({
      id: routeName(e),
      label: routeName(e),
      verbatim: true,
      run: () => answerFrom(draft.route, ask.name, e),
    }));
  return (
    <Banner
      icon="edit"
      actions={
        typing ? (
          <TypeValue label={ask.name} onDone={(v) => answerAsk(draft.route, ask.name, v)} />
        ) : (
          <>
            <Button
              size="small"
              aria-haspopup="menu"
              onClick={(e: MouseEvent<HTMLButtonElement>) => setAnchor(e.currentTarget)}
            >
              Pick a Request
            </Button>
            <Button size="small" onClick={() => setTyping(true)}>
              Type a Value
            </Button>
            <Button
              size="small"
              icon="agent-claude"
              onClick={() =>
                void tellChat(
                  endpointContext(draft.entry),
                  `What should \`${ask.name}\` be in \`${ask.url}\`? Find where the value comes from in the code, write it in ${draft.path} (a request that gives it and \`# @needs\`, or \`@${ask.name} = …\`), and send the request.`,
                )
              }
            >
              Ask Claude
            </Button>
            <Menu
              open={!!anchor}
              anchor={anchor}
              items={items}
              onClose={() => setAnchor(null)}
              aria-label="Pick a Request"
            />
          </>
        )
      }
    >
      {tx`What should ${ask.name} be in ${ask.url}?`}
    </Banner>
  );
}

/** Why nothing was sent, with what helps. */
export function TroubleBanner({
  trouble,
  error,
  profile,
  start,
  onStart,
  onDebug,
  onAgain,
  onSignedOut,
}: {
  trouble: NonNullable<Trouble>;
  error: string | null;
  profile: string | null;
  start: string;
  onStart: () => void;
  onDebug?: () => void;
  onAgain: () => void;
  onSignedOut?: () => void;
}) {
  const address = useApi((s) => s.address);
  const [certificateOff, setCertificateOff] = useState(false);
  if (trouble === "notRunning") {
    const config = webConfig();
    return (
      <Banner
        tone="info"
        icon="info"
        actions={
          config ? (
            <>
              <Button size="small" variant="primary" onClick={onStart}>
                {start}
              </Button>
              {onDebug && (
                <Button size="small" onClick={onDebug}>
                  Debug and Send
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {config
          ? tx`${config.name} isn't running. Start it and send this request once it answers.`
          : tx`Nothing answers at ${hostLabel(address)}. Start the API, then send again.`}
      </Banner>
    );
  }
  if (trouble === "certificate")
    return (
      <Banner
        tone="warn"
        icon="warning"
        actions={
          <>
            {entries()[0]?.framework === "ASP.NET Core" && (
              <Button
                size="small"
                disabled={certificateOff}
                onClick={() => {
                  setCertificateOff(true);
                  void executeAction("terminal.runCommand", {
                    program: "dotnet",
                    args: ["dev-certs", "https", "--trust"],
                    keepOpen: true,
                  });
                }}
              >
                Trust Certificate
              </Button>
            )}
            <Button size="small" onClick={() => void allowLocalCertificate().then(onAgain, failed)}>
              Allow for localhost
            </Button>
          </>
        }
      >
        <T>The development certificate for localhost isn’t trusted, so nothing was sent.</T>
      </Banner>
    );
  return (
    <Banner
      tone="bad"
      icon="error"
      actions={
        <>
          <Button size="small" onClick={() => openProfiles(profile ?? undefined)}>
            Edit Profile
          </Button>
          {onSignedOut && (
            <Button size="small" onClick={onSignedOut}>
              Send Signed Out
            </Button>
          )}
        </>
      }
    >
      {profile && error
        ? tx`Couldn't sign in as ${profile}: ${error.replace(/^[^:]+:\s*(?:the sign-in was refused\s*)?/i, "").replace(/^\((.*)\)$/, "$1")}.`
        : error}{" "}
      <T>The request wasn’t sent.</T>
    </Banner>
  );
}

/** A flow's step that couldn't be sent. */
export function RunTrouble({
  result,
  profile,
  run,
}: {
  result: HttpStepResult;
  profile: string | null;
  run: () => void;
}) {
  const trouble = troubleOf(result);
  if (!trouble) return null;
  return (
    <div className={styles.trouble}>
      <TroubleBanner
        trouble={trouble}
        error={result.error}
        profile={profile}
        start={tx("Start and Run")}
        onStart={() => void startApi().then(run, failed)}
        onAgain={run}
      />
    </div>
  );
}

/** Everything between the form and the answer. Null when the answer itself is what to show. */
export function useSendState(draft: Draft | null): {
  node: React.ReactNode;
  sending: boolean;
  latest: ReturnType<typeof useLatest>;
} {
  const route = draft?.route ?? "";
  const latest = useLatest(route);
  const sending = useRuns((s) => s.sending[route] !== undefined);
  const starting = useDrafts((s) => !!s.starting[route]);
  const confirming = useDrafts((s) => s.confirming[route]);
  const profiles = useApi((s) => s.profiles);
  if (!draft) return { node: null, sending: false, latest };
  const run = latest?.run ?? null;
  const result = latest ? latest.run.results[latest.step] : null;
  const values = takenValues(draft);
  const noun = (name: string) => values.find((v) => v.name === name)?.noun ?? "value";
  let node: React.ReactNode = null;

  if (draft.asks.length) node = <AskBanner key={draft.asks[0]!.name} draft={draft} />;
  else if (confirming !== undefined) {
    const taken = takenOf(draft);
    const made = taken.find((t) => !t.listed);
    const first = deletesListed(draft) ? taken.find((t) => t.listed)! : null;
    const which = first ?? made;
    node = (
      <Banner
        tone="warn"
        icon="warning"
        actions={
          <>
            <Button size="small" onClick={() => send(route, { confirmed: true })}>
              {first ? "Delete It" : made ? "Create and Run" : "Send Anyway"}
            </Button>
            {which && (
              <UseExisting
                draft={draft}
                name={which.name}
                noun={noun(which.name)}
                label={first ? tx("Choose Another") : undefined}
                onPicked={() => send(route)}
              />
            )}
          </>
        }
      >
        {first
          ? tx`This will delete the first ${noun(first.name)} from ${first.from}.`
          : made
            ? tx`This will create a ${noun(made.name)} on ${hostLabel(confirming)}.`
            : tx`This will change data on ${hostLabel(confirming)}.`}
      </Banner>
    );
  } else if (starting)
    node = (
      <div className={styles.sending} role="status">
        <Spinner size={14} />
        {tx`Starting ${webConfig()?.name ?? tx("the API")}…`}
      </div>
    );
  else if (sending)
    node = (
      <div className={styles.sending} role="status">
        <b>
          <T>Sending</T>
        </b>
        {run && !run.done && run.info.startedMs !== null && (
          <span className={styles.elapsed}>
            <Elapsed from={run.info.startedMs} />
          </span>
        )}
        <Spinner size={14} />
      </div>
    );
  else if (!run) node = null;
  else {
    // The request itself, or what stopped it.
    const stoppedAt = run.results.findIndex((r, i) => i < latest!.step && r?.state === "failed");
    const stopper = stoppedAt >= 0 ? run.results[stoppedAt]! : null;
    // A request that never had its turn says nothing about why.
    const at = result && troubleOf(result) ? result : stopper;
    const trouble = troubleOf(at);
    if (trouble)
      node = (
        <TroubleBanner
          trouble={trouble}
          error={at?.error ?? null}
          profile={run.info.steps[latest!.step]?.profile ?? null}
          start={tx("Start and Send")}
          onStart={() => void startAndSend(route)}
          onDebug={() => void debugAndSend(route).catch(failed)}
          onAgain={() => send(route)}
          onSignedOut={() => {
            sendAs(route, SIGNED_OUT);
            send(route);
          }}
        />
      );
    else if (stopper && !result?.exchange) {
      const info = run.info.steps[stoppedAt]!;
      const code = errorCode(stopper.exchange ? (useRuns.getState().exchanges[stopper.exchange] ?? null) : null);
      const taken = takenOf(draft);
      const made = taken.find((t) => !t.listed) ?? taken[0];
      const open = endpointOf(entries(), info.method, info.url);
      node = (
        <Banner
          tone="bad"
          icon="test-failed"
          actions={
            <>
              {open && (
                <Button size="small" onClick={() => openRequest(open)}>
                  Open It
                </Button>
              )}
              {made && (
                <UseExisting draft={draft} name={made.name} noun={noun(made.name)} onPicked={() => send(route)} />
              )}
            </>
          }
        >
          {tx`${stepName(info)} failed: ${[stopper.status, code ?? (stopper.status === null ? stopper.error : null)].filter(Boolean).join(" ")}.`}
        </Banner>
      );
    } else if (result?.status === 401 && !profiles.length && run.info.steps[latest!.step]?.profile !== SIGNED_OUT)
      node = (
        <Banner
          icon="api-person"
          actions={
            <Button size="small" onClick={() => openProfiles()}>
              Set Up Sign-In
            </Button>
          }
        >
          <T>This endpoint needs someone signed in.</T>
        </Banner>
      );
  }
  return { node, sending: sending || starting, latest };
}

/** "featureId is the first one from GET /features/me." with a way to take another. */
export function TakenNotes({ draft }: { draft: Draft }) {
  const list = takenOf(draft).filter((t) => t.listed);
  // A question about sending it says the same.
  const asked = useDrafts((s) => s.confirming[draft.route] !== undefined);
  if (!list.length || asked) return null;
  const nouns = takenValues(draft);
  return (
    <>
      {list.map((t) => (
        <Banner
          key={t.name}
          icon="check"
          actions={
            <UseExisting
              draft={draft}
              name={t.name}
              noun={nouns.find((v) => v.name === t.name)?.noun ?? "value"}
              label={tx("Choose Another")}
              onPicked={() => undefined}
            />
          }
        >
          {tx`${t.name} is the first one from ${t.from}.`}
        </Banner>
      ))}
    </>
  );
}

export function SendButton({
  route,
  sending,
  run,
  disabled,
  quiet,
}: {
  route: string;
  sending: boolean;
  run?: boolean;
  disabled?: boolean;
  /** Something below it is the better press now: starting the API. */
  quiet?: boolean;
}) {
  return sending ? (
    <Button onClick={() => stopRun(route)}>Stop</Button>
  ) : (
    <Button variant={quiet ? undefined : "primary"} disabled={disabled} onClick={() => send(route)}>
      {run ? "Run" : "Send"}
    </Button>
  );
}
