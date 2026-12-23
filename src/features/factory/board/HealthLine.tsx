/** What waits in Health, on one line of the Lead's conversation. */
import { useT } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import styles from "./lead.module.css";
import { openWorkView } from "./workViews";

export function HealthLine({ count }: { count: number }) {
  const t = useT();
  return (
    <div className={styles.health}>
      <button type="button" onClick={() => void openWorkView("health")} {...tooltipAttrs("Open Health")}>
        <Icon name="idea" size={14} />
        {t("factory.lead.suggestions", { count })}
      </button>
    </div>
  );
}
