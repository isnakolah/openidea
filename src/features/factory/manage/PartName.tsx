/** A place that uses the computer, by who works there: in the popup and on the limits page. */
import { useTx } from "@/platform/i18n";
import type { UsagePart } from "@/platform/ipc";
import { Icon } from "@/ui";
import { RoleFace } from "../shared/RoleFace";
import { taskName } from "../shared/names";
import styles from "./limits.module.css";

/** Who works there and at what. */
function whatOf({ place, member, role, task }: UsagePart, tx: ReturnType<typeof useTx>): string {
  if (place === "ide") return tx("editor, servers");
  if (place === "main") return member ? tx("you and the Lead") : tx("you");
  if (role === "builder") return tx("building");
  if (role === "tester") return tx("testing");
  if (role === "reviewer") return tx("review");
  if (role) return tx("at work");
  return task === null ? tx("you") : tx("nobody at work");
}

/** All about the place, for the tooltip of its row: its task too, with the `title`. */
export function aboutPart(part: UsagePart, title: string | undefined, tx: ReturnType<typeof useTx>): string {
  const { place, task } = part;
  const about = task === null ? null : `${taskName(task)}${title ? ` ${title}` : ""}`;
  const name = place === "main" ? tx`${part.name}, the main checkout` : part.name;
  return [name, about, whatOf(part, tx)].filter(Boolean).join("\n");
}

export function PartName({ part }: { part: UsagePart }) {
  const tx = useTx();
  const { place, role, task } = part;
  const ide = place === "ide";
  const person = place === "main" || (role === null && task === null);
  // The main checkout is known by that name; its folder has the project's.
  const name = place === "main" ? "main" : part.name;
  return (
    <span className={styles.part}>
      <span className={styles.face}>
        {ide ? (
          <Icon name="window" size={14} />
        ) : person ? (
          <RoleFace role="person" size={16} />
        ) : (
          role && <RoleFace role={role} size={16} />
        )}
      </span>
      {/* The tooltip of the row has all of it, not only the cut part. */}
      {ide ? <span>{name}</span> : <code data-no-tooltip="">{name}</code>}
      <span className={styles.what} data-no-tooltip="">
        {whatOf(part, tx)}
      </span>
    </span>
  );
}
