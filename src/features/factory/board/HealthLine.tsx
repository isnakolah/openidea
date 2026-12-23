/** What waits in Health, on one line of the Lead's conversation. */
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import styles from "./lead.module.css";
import { openWorkView } from "./workViews";

export function HealthLine({ count }: { count: number }) {
  const tx = useTx();
  return (
    <p className={styles.health}>
      <Icon name="code-link" size={14} />
      <span>
        {count === 1 ? tx("One suggestion waits in Health.") : tx`${count} suggestions wait in Health.`}{" "}
        <button type="button" className={styles.link} onClick={() => void openWorkView("health")}>
          {tx("Open Health")}
        </button>
      </span>
    </p>
  );
}
