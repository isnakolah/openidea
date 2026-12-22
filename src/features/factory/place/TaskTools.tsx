/** Beside the title of a task's conversation: the few things that are done to the task itself. */
import { useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { IconButton, Menu, type MenuItem } from "@/ui";
import { act, loadTask, useFactory } from "../store";

export function TaskTools({ task }: { task: number }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(task));
  const connected = useFactory((s) => s.factory?.host.connected ?? false);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (!detail) return null;
  const { card, workspace } = detail;
  const aside = card.hold?.reason === "setAside";
  const items: MenuItem[] = [
    { label: "Linked Work", icon: "code-link", run: () => void executeAction("factory.task.links", { task }) },
    ...(workspace.state === "ready" && workspace.path
      ? [{ label: "Edit There", icon: "edit", run: () => void executeAction("factory.task.worktree", { task }) }]
      : workspace.state === "reclaimed"
        ? [
            {
              label: "Bring Its Files Back",
              icon: "restart",
              disabled: !connected,
              run: () => void act({ type: "recreateWorkspace", task }).then((r) => r && loadTask(task)),
            },
          ]
        : []),
    ...(card.state === "done"
      ? []
      : [
          { kind: "separator" as const },
          aside
            ? { label: "Go On with It", icon: "undo", run: () => void act({ type: "takeBack", task }) }
            : {
                label: "Set It Aside",
                icon: "archive",
                run: () => void act({ type: "setAside", task, reason: tx("Set aside by you") }),
              },
        ]),
  ];
  return (
    <>
      <IconButton
        ref={anchor}
        icon="more-horizontal"
        size="small"
        title="More About This Task"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={items}
        placement="bottom-end"
        aria-label={tx("More About This Task")}
      />
    </>
  );
}
