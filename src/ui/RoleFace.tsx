/** The square faces of the team, told apart by picture and colour, and of people outside it. */
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { Role } from "@/platform/ipc";
import { Icon } from "./icons";
import styles from "./RoleFace.module.css";
import { tooltipAttrs } from "./Tooltip";

const FACES: Record<Role | "person", { name: string; look?: string }> = {
  lead: { name: "Lead", look: styles.lead },
  builder: { name: "Builder", look: styles.builder },
  committer: { name: "Committer", look: styles.committer },
  tester: { name: "Tester", look: styles.tester },
  reviewer: { name: "Reviewer", look: styles.reviewer },
  designer: { name: "Designer" },
  architect: { name: "Architect" },
  specialist: { name: "Specialist" },
  person: { name: "You", look: styles.you },
};

export interface RoleFaceProps {
  /** `person` is the one who directs the team. */
  role: Role | "person";
  size?: number;
  /** Already translated; the role's own name by default. */
  title?: string;
}

/** A flag leads, a hammer builds, a point on a line commits, a flask tests, an eye reviews. */
export function RoleFace({ role, size = 18, title }: RoleFaceProps) {
  const tx = useTx();
  const { name, look } = FACES[role];
  const label = title ?? tx(name);
  return (
    <span
      className={clsx(styles.face, look ?? styles.plain)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
      data-role={role}
      {...tooltipAttrs(label, undefined, true)}
    >
      <Icon name={`role-${role}`} size={size - 5} />
    </span>
  );
}

/** "Ida Holm" → "IH", "ida.holm@example.com" → "IH". */
function initials(name: string): string {
  const words = name
    .split("@")[0]!
    .split(/[\s,._-]+/)
    .filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => [...word][0]!.toUpperCase())
    .join("");
}

export interface PersonFaceProps {
  name: string;
  size?: number;
  /** Where they wrote: Jira is blue, a pull request purple. */
  source?: "jira" | "pullRequest";
}

/** Somebody outside the team, by their initials. */
export function PersonFace({ name, size = 18, source = "jira" }: PersonFaceProps) {
  return (
    <span
      className={clsx(styles.face, source === "jira" ? styles.jira : styles.pullRequest)}
      style={{ width: size, height: size, fontSize: size > 16 ? 10 : 9 }}
      role="img"
      aria-label={name}
      {...tooltipAttrs(name, undefined, true)}
    >
      {initials(name) || "?"}
    </span>
  );
}
