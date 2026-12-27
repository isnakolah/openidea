/**
 * Every change to Azure asks first. The dialog says what the change does and shows the exact
 * command; on yes it runs in a terminal tab of the IDE, as the person, and the tab stays open with
 * what `az` answered. `askFirst` works from anywhere: the dialog is an overlay of the workbench.
 * `askFirstToSend` is the same question for the few changes `az` can't make, which OpenIDEA sends
 * itself: it shows the exact request (method, address, body; never a token) and sends it on yes.
 */
import { useState } from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { readError } from "../api";
import { copyText, Dialog, Icon, IconButton } from "@/ui";
import type { AzPlan } from "../plans";
import styles from "./parts.module.css";

/** A request OpenIDEA sends to Azure itself, as the confirmation shows it. */
export interface AzSend {
  /** What it does, in one sentence. */
  summary: string;
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  /** The JSON body as sent. */
  body?: string;
  /** Sends it; what a rejection says shows in the dialog, which stays open. */
  send: () => Promise<void>;
}

interface Asking {
  plan: AzPlan | null;
  request: AzSend | null;
  /** It changes prod: the dialog says so, and No has the focus. */
  prod: boolean;
  resolve: (ran: boolean) => void;
}

const useAsking = create<{ asking: Asking | null }>(() => ({ asking: null }));

/** Shows `plan` and runs it once the person agrees. True when it was run. */
export function askFirst(plan: AzPlan, options: { prod?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    // One question at a time: an earlier one that is still open counts as No.
    useAsking.getState().asking?.resolve(false);
    useAsking.setState({ asking: { plan, request: null, prod: !!options.prod, resolve } });
  });
}

/** Shows `request` and sends it once the person agrees. True when it was sent and succeeded. */
export function askFirstToSend(request: AzSend, options: { prod?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    useAsking.getState().asking?.resolve(false);
    useAsking.setState({ asking: { plan: null, request, prod: !!options.prod, resolve } });
  });
}

/** Runs `plan` in a new terminal tab that stays open after `az` answered. */
export async function runInTerminal(plan: AzPlan): Promise<void> {
  await executeAction("terminal.runCommand", {
    program: plan.program,
    args: plan.args,
    name: tx("Azure"),
    cwd: useProject.getState().project?.root,
    keepOpen: true,
  });
}

/** The overlay that shows the question `askFirst` asked. */
export function ConfirmHost() {
  const asking = useAsking((s) => s.asking);
  if (asking?.request)
    return <ConfirmSend key={requestText(asking.request)} asking={asking} request={asking.request} />;
  return asking?.plan ? <Confirm key={asking.plan.display} asking={asking} plan={asking.plan} /> : null;
}

const closer = (asking: Asking) => (ran: boolean) => {
  if (useAsking.getState().asking === asking) useAsking.setState({ asking: null });
  asking.resolve(ran);
};

function Confirm({ asking, plan }: { asking: Asking; plan: AzPlan }) {
  const tx = useTx();
  const { prod } = asking;
  const close = closer(asking);
  const run = () => {
    close(true);
    void runInTerminal(plan);
  };
  return (
    <Dialog
      open
      title={plan.summary}
      width={600}
      onClose={() => close(false)}
      buttons={[
        { label: "Cancel", role: "cancel", autoFocus: prod },
        { label: "Run in Terminal", role: "default", autoFocus: !prod, onClick: run },
      ]}
    >
      <div className={styles.confirm}>
        {prod && (
          <p className={styles.confirmProd}>
            <Icon name="warning" size={14} />
            {tx("This changes prod.")}
          </p>
        )}
        <p className={styles.confirmText}>{tx("It runs in a terminal tab, as you, with this command:")}</p>
        <div className={styles.command}>
          <code className={styles.commandText}>{plan.display}</code>
          <IconButton
            icon="copy"
            size="small"
            title="Copy the Command"
            data-tooltip-focus=""
            onClick={() => void copyText(plan.display)}
          />
        </div>
        {plan.undo && (
          <>
            <p className={styles.confirmText}>{tx("To take it back:")}</p>
            <div className={styles.command}>
              <code className={styles.commandText}>{plan.undo}</code>
              <IconButton
                icon="copy"
                size="small"
                title="Copy the Command"
                data-tooltip-focus=""
                onClick={() => void copyText(plan.undo!)}
              />
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** The request as one block to read and copy. */
const requestText = (request: AzSend): string =>
  request.body ? `${request.method} ${request.url}\n\n${request.body}` : `${request.method} ${request.url}`;

function ConfirmSend({ asking, request }: { asking: Asking; request: AzSend }) {
  const tx = useTx();
  const { prod } = asking;
  const close = closer(asking);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const text = requestText(request);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await request.send();
      close(true);
    } catch (e) {
      setError(readError(e));
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={request.summary}
      width={600}
      onClose={() => close(false)}
      buttons={[
        { label: "Cancel", role: "cancel", autoFocus: prod },
        { label: "Send Request", role: "default", autoFocus: !prod, busy, onClick: () => void send() },
      ]}
    >
      <div className={styles.confirm}>
        {prod && (
          <p className={styles.confirmProd}>
            <Icon name="warning" size={14} />
            {tx("This changes prod.")}
          </p>
        )}
        <p className={styles.confirmText}>{tx("OpenIDEA sends this request as you, without a terminal:")}</p>
        <div className={styles.command}>
          <code className={styles.commandText}>{text}</code>
          <IconButton
            icon="copy"
            size="small"
            title="Copy the Request"
            data-tooltip-focus=""
            onClick={() => void copyText(text)}
          />
        </div>
        {error && (
          <p className={styles.confirmProd} role="alert">
            <Icon name="warning" size={14} />
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
