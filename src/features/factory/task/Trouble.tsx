/**
 * What keeps a task from going on by itself, since when, and what can be done: the Lead says it after all
 * that happened; that the page is not what is there now, or that the task is set aside, stands over it.
 */
import { useState, type ReactNode } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { Decision, TaskDetail } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { clock, duration, useNow } from "../shared/format";
import { FileLabel } from "../shared/FileLabel";
import { Say } from "../shared/Message";
import { LinkedText } from "../shared/ui";
import { inOneVoice } from "../shared/voice";
import { act, refreshFactory, useFactory } from "../store";
import { giveToAnother } from "./doing";
import { openTaskSubView } from "./taskViews";
import { mergeAsked, ROLE_WORDS, type Trouble } from "./standing";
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

/** Whether the Lead says `what` in the activity. A merge that asks the person has its question there already. */
export function saysTrouble(what: Trouble, detail: TaskDetail, decisions: readonly Decision[]): boolean {
  if (what.kind === "offline" || (what.kind === "held" && what.hold.reason === "setAside")) return false;
  return what.kind !== "merge" || !mergeAsked(detail, decisions);
}

/** Over the task: it is not what is there now, or it was put aside. */
export function TroubleStrip({ detail, what }: { detail: TaskDetail; what: Trouble }) {
  const tx = useTx();
  const strip = (text: ReactNode, action: ReactNode) => (
    <section className={styles.trouble} role="status">
      <Icon name="warning" size={14} />
      <div>
        <p>{text}</p>
        <div className={styles.actions}>{action}</div>
      </div>
    </section>
  );
  if (what.kind === "offline")
    return strip(
      tx`${what.host} is not connected. This is what was here last.`,
      <Do run={reconnect}>{tx("Reconnect")}</Do>,
    );
  if (what.kind === "held" && what.hold.reason === "setAside")
    return strip(
      <LinkedText>{inOneVoice(what.hold.text)}</LinkedText>,
      <Do run={() => act({ type: "takeBack", task: detail.card.id })}>{tx("Go On with It")}</Do>,
    );
  return null;
}

function Merge({ detail, what }: { detail: TaskDetail; what: Extract<Trouble, { kind: "merge" }> }) {
  const tx = useTx();
  const { id } = detail.card;
  const { branch, files, atMs, withPerson } = what.conflict;
  const age = duration(useNow() - atMs);
  const decisions = useFactory((s) => s.factory?.decisions);
  const answered = mergeAsked(detail, decisions ?? [], "answered");
  const merged = !withPerson && answered?.answer === "merged" && (answered.answeredMs ?? 0) >= atMs;
  return (
    <Say author="Lead" atMs={answered?.answeredMs ?? atMs}>
      <p className={styles.said}>
        {merged ? (
          tx`You brought ${branch} and this task together. It is checked again before it lands.`
        ) : (
          <>
            {tx`${branch} changed the same lines as this task, ${age} ago.`}{" "}
            {withPerson ? tx("Which ones stay?") : tx("The Builder is bringing both together.")}
          </>
        )}
      </p>
      {!merged && files.length > 0 && (
        <div className={styles.files}>
          {files.map((path) => (
            <FileLabel key={path} path={path} onOpen={() => void openTaskSubView(id, "changes", { path })} />
          ))}
        </div>
      )}
      {!merged && detail.workspace.state === "ready" && (
        <div className={styles.actions}>
          <Do run={() => executeAction("factory.task.merge", { task: id })}>{tx("Open the Merge")}</Do>
        </div>
      )}
    </Say>
  );
}

/** What the Lead says of it, as the last of the activity. */
export function TroubleSaid({ detail, what }: { detail: TaskDetail; what: Trouble }) {
  const tx = useTx();
  const now = useNow();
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
        <Say author="Lead" atMs={now}>
          <p className={styles.said}>
            {tx`The ${who} has not answered since ${since}. I restart it from its last saved step, so you can simply wait. Nothing is lost.`}
          </p>
          <div className={styles.actions}>
            {restart()}
            {(what.role === "builder" || what.role === "tester") && another(what.role)}
          </div>
        </Say>
      );
    }
    case "held": {
      const { reason, text, sinceMs } = what.hold;
      return (
        <Say author="Lead" atMs={sinceMs}>
          <p className={styles.said}>
            <LinkedText>{inOneVoice(text)}</LinkedText>
          </p>
          <div className={styles.actions}>
            {restart(reason === "missingRunner" ? "Try Again" : undefined)}
            {reason === "failedRestarts" &&
              another(detail.candidates.at(-1)?.state === "testing" ? "tester" : "builder")}
          </div>
        </Say>
      );
    }
    case "offline":
      return null;
  }
}
