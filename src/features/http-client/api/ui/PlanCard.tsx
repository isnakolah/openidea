/** A plan to look over before Claude builds it. */
import { tx } from "@/platform/i18n";
import { Button, Checkbox, Icon } from "@/ui";
import { buildPlan, dropPlan, tick, type Plan } from "../plans";
import styles from "./Upkeep.module.css";

export function PlanCard({ plan }: { plan: Plan }) {
  const count = plan.flows.length - plan.without.length;
  return (
    <section className={styles.card} aria-label={tx("Plan")} data-api-plan={plan.id}>
      <div className={styles.line}>
        <Icon name="agent-claude" size={16} />
        <span className={styles.cardTitle}>{tx`${plan.flows.length} flows planned`}</span>
      </div>
      {plan.flows.map((f) => (
        <div key={f.title} className={styles.planned}>
          <Checkbox
            className={styles.plannedTitle}
            checked={!plan.without.includes(f.title)}
            onChange={(on) => tick(plan.id, f.title, on)}
            label={<span>{f.title}</span>}
          />
          {f.about && <span className={styles.about}>{f.about}</span>}
        </div>
      ))}
      <div className={styles.buttons}>
        <Button size="small" variant="primary" disabled={!count} onClick={() => void buildPlan(plan.id)}>
          {count === 1 ? tx("Build 1 Flow") : tx`Build ${count} Flows`}
        </Button>
        <Button size="small" onClick={() => dropPlan(plan.id)}>
          Discard
        </Button>
      </div>
    </section>
  );
}
