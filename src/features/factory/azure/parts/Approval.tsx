/**
 * A pipeline approval that waits: which run and stage it holds, who may give it, a note, and
 * Approve… and Reject…, which show the exact command first and run it in the terminal. A rejection
 * says why: Reject… waits for a note.
 */
import { useState } from "react";
import { useTx } from "@/platform/i18n";
import type { AdoApproval } from "@/platform/ipc";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Button, Input } from "@/ui";
import { clockOrDay } from "../../shared/format";
import { envOfStage } from "../delivery";
import { approve, reject } from "../plans";
import { refreshWaits, useAzure } from "../store";
import { msOf } from "../timeline";
import { askFirst } from "./Confirm";
import { InLink } from "./InLink";
import { Mark, azStateWord } from "./Mark";
import opsStyles from "../ops/ops.module.css";
import styles from "./parts.module.css";

/** The approvals are read again after a decision, once Azure DevOps has had time to take it. */
const AFTER_MS = 20_000;

interface ApprovalRowProps {
  approval: AdoApproval;
  /** Opens the run it holds; none where the run is shown already. */
  onRun?: (run: number) => void;
}

export function ApprovalRow({ approval, onRun }: ApprovalRowProps) {
  const tx = useTx();
  const devops = useProjectWorkflow((s) => s.workflow?.azureDevops ?? null);
  const envs = useAzure((s) => s.config?.environments ?? null);
  const stage = approval.stageName;
  const names = envs?.map((e) => e.name) ?? [];
  const envName = stage ? envOfStage({ name: stage, identifier: null }, names) : null;
  const prod = !!envs?.find((e) => e.name === envName)?.prod;
  const asked = msOf(approval.createdOn);
  const approvers = approval.approvers.join(", ");
  const name = [approval.pipelineName, stage].filter(Boolean).join(" · ") || tx("A pipeline run");
  const [note, setNote] = useState("");
  const said = note.trim();
  const decide = async (yes: boolean) => {
    if (!devops || (!yes && !said)) return;
    const plan = yes ? approve(devops, approval, said) : reject(devops, approval, said);
    if (await askFirst(plan, { prod })) {
      setNote("");
      setTimeout(() => void refreshWaits(), AFTER_MS);
    }
  };
  const { runId } = approval;
  return (
    <div className={styles.gate} data-approval={approval.id}>
      <Mark state="waits" iconOnly size={12} label={azStateWord("waits")} />
      <div className={styles.gateBody}>
        <b className={styles.gateName}>{name}</b>
        <span className={styles.gateMeta}>
          {asked !== null && tx`Asked at ${clockOrDay(asked)}`}
          {approvers && ` · ${tx`Can approve: ${approvers}`}`}
          {runId !== null && onRun && (
            <>
              {" · "}
              <InLink onOpen={() => onRun(runId)} opens={tx`Opens run ${runId} in Pipelines`}>
                {`#${runId}`}
              </InLink>
            </>
          )}
        </span>
        {approval.instructions && <span className={styles.gateText}>{approval.instructions}</span>}
        <span className={styles.gateActions}>
          <Input
            className={opsStyles.note}
            value={note}
            maxLength={500}
            placeholder={tx("A note for the run; a rejection needs one")}
            aria-label={tx`Note on ${name}`}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button size="small" disabled={!devops} onClick={() => void decide(true)}>
            Approve…
          </Button>
          <Button
            size="small"
            disabled={!devops || !said}
            title={said ? undefined : tx("Type a note to say why first")}
            onClick={() => void decide(false)}
          >
            Reject…
          </Button>
        </span>
      </div>
    </div>
  );
}
