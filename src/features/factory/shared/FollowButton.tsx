/** The viewfinder: from where a member or a task is named to the tab that shows what is done there. */
import type { ComponentProps, MouseEvent } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { shortcutLabel } from "@/platform/keymap";
import { IconButton, type MenuItem } from "@/ui";

/** What the tab opens on; with `atMs` it stands still at that moment. */
export type FollowArg = { task: number; atMs?: number } | { lead: true } | { everyone: true };

export const follow = (arg: FollowArg) => void executeAction("factory.follow.open", arg);

const keys = () => shortcutLabel("agents.toggleFollow");

interface Props extends Pick<ComponentProps<typeof IconButton>, "size" | "iconSize" | "className" | "tabIndex"> {
  to: FollowArg;
  /** Whose work it shows, for whoever hears the button. */
  called: string;
  /** The key would lead to the same. */
  keyed?: boolean;
  /** Its turn to leave a header that is too narrow (`useFold`). */
  "data-folds"?: number;
}

export function FollowButton({ to, called, keyed = false, ...rest }: Props) {
  const tx = useTx();
  return (
    <IconButton
      icon="follow"
      title="Follow"
      aria-label={tx`Follow ${called}`}
      shortcut={keyed ? keys() : undefined}
      onClick={(e: MouseEvent) => {
        e.stopPropagation();
        follow(to);
      }}
      {...rest}
    />
  );
}

export const followItem = (to: FollowArg, keyed = false): MenuItem => ({
  label: "Follow",
  shortcut: keyed ? keys() : undefined,
  run: () => follow(to),
});
