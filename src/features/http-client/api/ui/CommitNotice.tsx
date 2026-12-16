/** Above the Commit buttons: endpoints this commit adds that no flow covers. A reminder, never a block. */
import { useEffect, useState } from "react";
import { tx } from "@/platform/i18n";
import type { EndpointEntry } from "@/workbench/contributions";
import { Button, Icon } from "@/ui";
import { routeName } from "../cover";
import { createFlowFrom, failed } from "../create";
import { useApi } from "../project";
import { personRule } from "../setup";
import { uncovered } from "../upkeep";
import styles from "./Upkeep.module.css";

export function FlowCommitNotice({ files }: { files: readonly string[] }) {
  const rule = useApi((s) => personRule(s.setup));
  const flows = useApi((s) => s.flows);
  const skipped = useApi((s) => s.setup?.withoutFlow);
  const [list, setList] = useState<readonly EndpointEntry[]>([]);
  useEffect(() => {
    if (rule !== "commit" || !files.length) return;
    let live = true;
    const timer = setTimeout(
      () =>
        void uncovered(files)
          .catch(() => [])
          .then((found) => {
            if (live) setList(found);
          }),
      250,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [files, flows, rule, skipped]);
  if (rule !== "commit" || !files.length || !list.length) return null;
  return (
    <div className={styles.commit} role="status" title={list.map(routeName).join("\n")}>
      <Icon name="warning" size={16} className={styles.warn} />
      <span className={styles.commitText}>
        {list.length === 1 ? tx("1 new endpoint has no flow") : tx`${list.length} new endpoints have no flow`}
      </span>
      <Button size="small" onClick={() => void createFlowFrom(list).catch(failed("Create Flow"))}>
        Create Flow
      </Button>
    </div>
  );
}
