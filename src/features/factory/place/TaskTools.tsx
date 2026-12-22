/** The three-dot menu of a task, on its page and beside the title of its conversation. */
import { useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import { IconButton, Menu } from "@/ui";
import { useFactory } from "../store";
import { taskMenu } from "../task/menu";

export function TaskTools({ task, size = "small" }: { task: number; size?: "small" | "normal" }) {
  const tx = useTx();
  const detail = useFactory((s) => s.details.get(task));
  const factory = useFactory((s) => s.factory);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  if (!detail || !factory) return null;
  return (
    <>
      <IconButton
        ref={anchor}
        icon="more-horizontal"
        size={size}
        title="More About This Task"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      />
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={open ? taskMenu(detail, factory) : []}
        placement="bottom-end"
        aria-label={tx("More About This Task")}
      />
    </>
  );
}
