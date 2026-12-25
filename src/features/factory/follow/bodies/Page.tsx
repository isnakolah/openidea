/** The page as the Tester's browser returned it: a picture with its time, in which nothing can be pressed. */
import { useTx } from "@/platform/i18n";
import { Spinner } from "@/ui";
import { useRead } from "../../task/proof";
import { followClient } from "../client";
import type { WorkStep } from "../types";
import styles from "../follow.module.css";

const srcOf = (mime: string, base64: string) => (mime.startsWith("image/") ? `data:${mime};base64,${base64}` : null);

export function Page({ step }: { step: WorkStep }) {
  const tx = useTx();
  const { id, task, picture, endedMs, object } = step;
  const read = useRead(picture ? `${task ?? "lead"}:${id}:${endedMs ?? "runs"}` : null, () =>
    followClient().picture(task, id),
  );
  if (picture && read.state === "loading")
    return (
      <div className={styles.empty}>
        <Spinner size={16} />
      </div>
    );
  const src = read.state === "ready" && read.data ? srcOf(read.data.mime, read.data.base64) : null;
  if (!src)
    return (
      <div className={styles.empty}>
        <span>{tx("No picture yet")}</span>
        {object && <span className={styles.mono}>{object}</span>}
      </div>
    );
  return (
    <div className={styles.page}>
      <img src={src} alt={object ? tx`The page at ${object}` : tx("The page")} draggable={false} />
    </div>
  );
}
