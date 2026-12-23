/** Recorded evidence of no single check, on its own page: what it proves first, the raw record last. */
import { useTx } from "@/platform/i18n";
import type { Proof } from "@/platform/ipc";
import { worded } from "../shared/hostWords";
import { proofInFull, proofName } from "../shared/proof-name";
import { useFactory } from "../store";
import { Card, CheckRow } from "./parts";
import { ProofContent, ProofFacts } from "./ProofContent";
import styles from "./proof.module.css";

/** The checks of the task this is evidence for. */
function Proves({ proof, task }: { proof: Proof; task: number }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(task));
  const checks = detail?.checks.filter((c) => c.proof.some((p) => p.digest === proof.digest)) ?? [];
  if (!checks.length) return null;
  return (
    <Card title={checks.length === 1 ? tx("The check it answers") : tx`The ${checks.length} checks it answers`}>
      <ul className={styles.results}>
        {checks.map((c) => (
          <CheckRow key={c.id} check={c} whole />
        ))}
      </ul>
    </Card>
  );
}

export function ProofPage({ proof, task }: { proof: Proof; task: number }) {
  return (
    <div className={styles.document}>
      <h1 title={proofInFull(proof)}>{worded(proofName(proof))}</h1>
      <ProofFacts proof={proof} />
      {proof.kind !== "log" && <Proves proof={proof} task={task} />}
      <ProofContent proof={proof} />
      {proof.kind === "log" && <Proves proof={proof} task={task} />}
    </div>
  );
}
