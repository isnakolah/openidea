import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Icon, tooltipAttrs } from "@/ui";
import { useFactory } from "../store";
import { useProjectName } from "./page/names";
import { isUnaccepted, setupPhase, teamCards, useSetup } from "./store";
import styles from "./setup.module.css";

/** A project on its way to a factory; once it has one, the board's own item says what runs. */
export function SetupStatus() {
  const tx = useTx();
  const project = useProjectName();
  const setup = useSetup((s) => s.setup);
  const has = useFactory((s) => !!s.factory);
  if (!isUnaccepted(setup) || has || setup.external === "inspect") return null;
  const words = () => {
    if (setup.idea !== null)
      return setup.reading ? tx("The Lead is thinking it through") : tx("Factory not started · review saved");
    if (setup.reading) return tx`Reading ${project}`;
    if (setup.error || setupPhase({ setup }) === "stopped") return tx("Reading stopped");
    return teamCards(setup).length ? tx("Plan ready, not started") : tx("Nothing planned yet");
  };
  return (
    <button
      type="button"
      className={styles.statusItem}
      onClick={() => void executeAction(setup.idea === null ? "factory.board.open" : "factory.setup.open")}
      {...tooltipAttrs(setup.idea === null ? tx("Open the Board") : tx("Open the Review"), undefined, true)}
    >
      <Icon name="toolwindow-agents" size={14} />
      {words()}
    </button>
  );
}
