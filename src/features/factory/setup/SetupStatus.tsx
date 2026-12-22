import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { Icon } from "@/ui";
import { useFactory } from "../store";
import { readingLine } from "./Reading";
import { useSetup } from "./store";
import styles from "./setup.module.css";

/** A project on its way to a factory; once it has one, the board's own item says what runs. */
export function SetupStatus() {
  const tx = useTx();
  const setup = useSetup((s) => s.setup);
  const has = useFactory((s) => !!s.factory);
  if (!setup || has) return null;
  return (
    <button type="button" className={styles.statusItem} onClick={() => void executeAction("factory.setup.open")}>
      <Icon name="hot-reload" size={14} />
      {setup.reading ? readingLine(setup) : tx("Factory not started · review saved")}
    </button>
  );
}
