/** Over the page: what keeps the task from going on by itself or the page from being true, and what can be done. */
import { useState, type ReactNode } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Button, Icon, tooltipAttrs } from "@/ui";
import { clock, useNow } from "../shared/format";
import { FileLabel } from "../shared/FileLabel";
import { LinkedText } from "../shared/ui";
import { inOneVoice } from "../shared/voice";
import { act, refreshFactory, useFactory } from "../store";
import { giveToAnother } from "./doing";
import type { TicketRead } from "./jira";
import { mergeAsked, ROLE_WORDS, type Trouble } from "./standing";
import { readAt } from "./TaskHeader";
import { openTaskSubView } from "./taskViews";
import { signInToJira } from "./ticket";
import { agoIn } from "./ticketModel";
import styles from "./Trouble.module.css";

/** A button that is off while what it started runs. */
function Do({ run, children }: { run: () => Promise<unknown>; children: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="small"
      variant="secondary"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void run().finally(() => setBusy(false));
      }}
    >
      {children}
    </Button>
  );
}

/** A window opened on the server reconnects itself; elsewhere the factory's own link is asked. */
async function reconnect() {
  if (getAction("remote.reconnect")) await executeAction("remote.reconnect");
  await refreshFactory();
}

function Strip({
  role = "status",
  children,
  action,
}: {
  role?: "status" | "alert";
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={styles.trouble} role={role}>
      <Icon name="warning" size={14} />
      <div>
        {children}
        {action && <div className={styles.actions}>{action}</div>}
      </div>
    </section>
  );
}

function Merge({ detail, what }: { detail: TaskDetail; what: Extract<Trouble, { kind: "merge" }> }) {
  const tx = useTx();
  const { id } = detail.card;
  const { branch, files, atMs, withPerson } = what.conflict;
  const now = useNow();
  const decisions = useFactory((s) => s.factory?.decisions) ?? [];
  const answered = mergeAsked(detail, decisions, "answered");
  const merged = !withPerson && answered?.answer === "merged" && (answered.answeredMs ?? 0) >= atMs;
  if (merged)
    return (
      <Strip>
        <p>{tx`You brought ${branch} and this task together. It is checked again before it lands.`}</p>
      </Strip>
    );
  // The question in the activity has the answers, and the way into the merge with them.
  const asked = !!mergeAsked(detail, decisions);
  return (
    <Strip
      action={
        !asked &&
        detail.workspace.state === "ready" && (
          <Do run={() => executeAction("factory.task.merge", { task: id })}>{tx("Open the Merge")}</Do>
        )
      }
    >
      <p>
        {agoIn(atMs, now, {
          fresh: () => tx`${branch} just changed the same lines as this task.`,
          ago: (age) => tx`${branch} changed the same lines as this task, ${age} ago.`,
          on: (date) => tx`${branch} changed the same lines as this task (${date}).`,
        })}{" "}
        {asked || withPerson ? tx("Which ones stay?") : tx("The Builder is bringing both together.")}
      </p>
      {files.length > 0 && (
        <div className={styles.files}>
          {files.map((path) => (
            <FileLabel key={path} path={path} onOpen={() => void openTaskSubView(id, "changes", { path })} />
          ))}
        </div>
      )}
    </Strip>
  );
}

/** What keeps the task, with what can be done about it. */
export function TroubleStrip({ detail, what }: { detail: TaskDetail | null; what: Trouble }) {
  const tx = useTx();
  if (what.kind === "offline")
    return (
      <Strip action={<Do run={reconnect}>{tx("Reconnect")}</Do>}>
        <p>{tx`${what.host} is not connected. This is what was here last.`}</p>
      </Strip>
    );
  if (!detail) return null;
  const { id } = detail.card;
  const restart = (label = "Restart It Now") => (
    <Do run={() => executeAction("factory.task.restart", { task: id })}>{tx(label)}</Do>
  );
  const another = (role: "builder" | "tester") => (
    <Do run={() => giveToAnother(id, role)}>
      {role === "tester" ? tx("Give It to Another Tester") : tx("Give It to Another Builder")}
    </Do>
  );
  switch (what.kind) {
    case "merge":
      return <Merge detail={detail} what={what} />;
    case "silent": {
      const who = tx(ROLE_WORDS[what.role]);
      const since = clock(what.silence.sinceMs);
      return (
        <Strip
          action={
            <>
              {restart()}
              {(what.role === "builder" || what.role === "tester") && another(what.role)}
            </>
          }
        >
          <p>
            {tx`The ${who} has not answered since ${since}. I restart it from its last saved step, so you can simply wait. Nothing is lost.`}
          </p>
        </Strip>
      );
    }
    case "held": {
      const { reason, text } = what.hold;
      return (
        <Strip
          action={
            reason === "setAside" ? (
              <Do run={() => act({ type: "takeBack", task: id })}>{tx("Go On with It")}</Do>
            ) : (
              <>
                {restart(reason === "missingRunner" ? "Try Again" : undefined)}
                {reason === "failedRestarts" &&
                  another(detail.candidates.at(-1)?.state === "testing" ? "tester" : "builder")}
              </>
            )
          }
        >
          <p>
            <LinkedText>{inOneVoice(text)}</LinkedText>
          </p>
        </Strip>
      );
    }
  }
}

/** Getting a repository ready for the team did not work. The question under it is asked again. */
export function RepositoryStrip({
  name,
  why,
  off,
  onAgain,
}: {
  name: string;
  why: string;
  off: boolean;
  onAgain: () => Promise<unknown>;
}) {
  const tx = useTx();
  return (
    <Strip
      role="alert"
      action={
        <Button size="small" disabled={off} onClick={() => void onAgain()}>
          {tx("Try Again")}
        </Button>
      }
    >
      <p>
        <b>{tx`${name} is not ready for the team.`}</b>{" "}
        <span className={styles.why}>
          <LinkedText>{why}</LinkedText>
        </span>
      </p>
    </Strip>
  );
}

/** What Jira says when it wants the person to sign in; anything else passes, or is not for them to mend. */
const SIGNED_OUT = /sign(?:ed)? in|settings ›/i;

/** Jira is out of reach: what is shown is what was read last. */
export function JiraStrip({ read, onAgain }: { read: TicketRead; onAgain: () => void }) {
  const tx = useTx();
  const now = useNow();
  const { failed, dossier, reading } = read;
  if (!failed) return null;
  const signedOut = SIGNED_OUT.test(failed);
  return (
    <Strip
      role="alert"
      action={
        <>
          {signedOut && (
            <Button size="small" onClick={() => void signInToJira()}>
              {tx("Sign In to Jira")}
            </Button>
          )}
          <Button size="small" aria-busy={reading || undefined} onClick={onAgain}>
            {tx("Try Again")}
          </Button>
        </>
      }
    >
      <p {...tooltipAttrs(failed, undefined, true)}>
        <b>{tx("Jira can't be read right now.")}</b>{" "}
        {signedOut || !dossier ? failed : tx`Cards show what was read at ${readAt(dossier.readMs, now)}.`}
      </p>
    </Strip>
  );
}
