/**
 * Every change to Azure asks first. The dialog says what the change does and shows the exact
 * command; on yes it runs in a terminal tab of the IDE, as the person, and the tab stays open with
 * what `az` answered. `askFirst` works from anywhere: the dialog is an overlay of the workbench.
 */
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import { useProject } from "@/platform/project";
import { copyText, Dialog, Icon, IconButton } from "@/ui";
import type { AzPlan } from "../plans";
import styles from "./parts.module.css";

interface Asking {
  plan: AzPlan;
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
    useAsking.setState({ asking: { plan, prod: !!options.prod, resolve } });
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
  return asking ? <Confirm key={asking.plan.display} asking={asking} /> : null;
}

function Confirm({ asking }: { asking: Asking }) {
  const tx = useTx();
  const { plan, prod } = asking;
  const close = (ran: boolean) => {
    if (useAsking.getState().asking === asking) useAsking.setState({ asking: null });
    asking.resolve(ran);
  };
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
