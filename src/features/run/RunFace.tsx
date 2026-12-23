/** Who a run belongs to, as a face: the person, a member of the team, or an agent by its logo. */
import { useTx } from "@/platform/i18n";
import type { Role, RunOwner } from "@/platform/ipc";
import { Icon } from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import { agentIconOf } from "./agentRuns";
import { starterOf } from "./owner";

const ROLES: readonly string[] = [
  "lead",
  "builder",
  "committer",
  "tester",
  "reviewer",
  "designer",
  "architect",
  "specialist",
];

export function RunFace({ owner }: { owner: RunOwner }) {
  const tx = useTx();
  if (owner.kind === "you") return <RoleFace role="person" size={16} />;
  const who = starterOf(owner);
  if (owner.kind === "member") {
    const role = owner.role && ROLES.includes(owner.role) ? (owner.role as Role) : "specialist";
    return <RoleFace role={role} size={16} title={who || undefined} />;
  }
  return <Icon name={agentIconOf(who || null)} size={16} label={who || tx("An agent")} />;
}
