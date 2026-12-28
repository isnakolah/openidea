/** The viewfinder: from where a member or a task is named to the tab that shows what is done there. */
import type { ComponentProps, MouseEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { IconButton, type MenuItem } from "@/ui";

/** What the tab opens on; with `atMs` it stands still at that moment. */
export type FollowArg = { task: number; atMs?: number } | { lead: true } | { everyone: true };

export const follow = (arg: FollowArg) => void executeAction("factory.follow.open", arg);

interface Props extends Pick<ComponentProps<typeof IconButton>, "size" | "iconSize" | "className" | "tabIndex"> {
  to: FollowArg;
  /** Whose work it shows, for whoever hears the button. */
  called: string;
  /** Its turn to leave a header that is too narrow (`useFold`). */
  "data-folds"?: number;
}

export function FollowButton({ to, called, ...rest }: Props) {
  const tx = useTx();
  return (
    <IconButton
      icon="follow"
      title="Follow"
      aria-label={tx`Follow ${called}`}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        follow(to);
      }}
      {...rest}
    />
  );
}

export const followItem = (to: FollowArg): MenuItem => ({
  label: "Follow",
  run: () => follow(to),
});
