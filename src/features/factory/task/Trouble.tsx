/** Over the task when it does not go on by itself: what happened, since when, and what can be done. */
import { useState, type ReactNode } from "react";
import { executeAction, getAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import type { TaskDetail } from "@/platform/ipc";
import { Button, Icon } from "@/ui";
import { inOneVoice } from "../shared/voice";
import { clock, duration, useNow } from "../shared/format";
import { FileLabel } from "../shared/FileLabel";
import { LinkedText } from "../shared/ui";
import { act, refreshFactory } from "../store";
import { giveToAnother, mergeQuestion, settleMerge } from "./doing";
import { openTaskSubView } from "./taskViews";
import { ROLE_WORDS, type Trouble as What } from "./standing";
import styles from "./Trouble.module.css";

/** A button that is off while what it started runs. */
function Do({
  run,
  primary,
  children,
}: {
  run: () => Promise<unknown>;
  primary?: boolean;
  children: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="small"
      variant={primary ? "primary" : "secondary"}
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

function Strip({ children, actions }: { children: ReactNode; actions: ReactNode }) {
  return (
    <section className={styles.trouble} role="status">
      <Icon name="warning" size={14} />
      <div>
        <p>{children}</p>
        <div className={styles.actions}>{actions}</div>
      </div>
    </section>
  );
}

function Merge({ detail, what }: { detail: TaskDetail; what: Extract<What, { kind: "merge" }> }) {
  const tx = useTx();
  const now = useNow();
  const { id } = detail.card;
  const { branch, files, atMs, withPerson } = what.conflict;
  const age = duration(now - atMs);
  const asked = !!mergeQuestion(detail);
  return (
    <Strip
      actions={
        <>
          {detail.workspace.state === "ready" && (
            <Do primary run={() => executeAction("factory.task.merge", { task: id })}>
              {tx("Open the Merge")}
            </Do>
          )}
          {asked && <Do run={() => settleMerge(detail, "builder")}>{tx("Let the Builder Do It")}</Do>}
          {asked && <Do run={() => settleMerge(detail, "merged")}>{tx("I Merged It")}</Do>}
        </>
      }
    >
      {tx`${branch} changed the same lines as this task, ${age} ago.`}{" "}
      {withPerson ? tx("Which ones stay?") : tx("The Builder is bringing both together.")}
      {files.length > 0 && (
        <span className={styles.files}>
          {files.map((path) => (
            <FileLabel key={path} path={path} onOpen={() => void openTaskSubView(id, "changes", { path })} />
          ))}
        </span>
      )}
    </Strip>
  );
}

export function Trouble({ detail, what }: { detail: TaskDetail; what: What }) {
  const tx = useTx();
  const { id } = detail.card;
  switch (what.kind) {
    case "offline":
      return (
        <Strip actions={<Do run={reconnect}>{tx("Reconnect")}</Do>}>
          {tx`${what.host} is not connected. This is what was here last.`}
        </Strip>
      );
    case "merge":
      return <Merge detail={detail} what={what} />;
    case "silent": {
      const who = tx(ROLE_WORDS[what.role]);
      const since = clock(what.silence.sinceMs);
      return (
        <Strip
          actions={
            <>
              <Do run={() => executeAction("factory.task.restart", { task: id })}>{tx("Restart It Now")}</Do>
              <Do run={() => giveToAnother(id, what.role)}>{tx("Give It to Someone Else")}</Do>
            </>
          }
        >
          {tx`The ${who} has not answered since ${since}. I restart it from its last saved step, so you can simply wait. Nothing is lost.`}
        </Strip>
      );
    }
    case "held": {
      const { reason, text } = what.hold;
      const role = detail.candidates.at(-1)?.state === "testing" ? "tester" : "builder";
      return (
        <Strip
          actions={
            reason === "setAside" ? (
              <Do run={() => act({ type: "takeBack", task: id })}>{tx("Go On with It")}</Do>
            ) : (
              <>
                <Do run={() => executeAction("factory.task.restart", { task: id })}>
                  {tx(reason === "missingRunner" ? "Try Again" : "Restart It Now")}
                </Do>
                {reason === "failedRestarts" && (
                  <Do run={() => giveToAnother(id, role)}>{tx("Give It to Someone Else")}</Do>
                )}
              </>
            )
          }
        >
          <LinkedText>{inOneVoice(text)}</LinkedText>
        </Strip>
      );
    }
  }
}
