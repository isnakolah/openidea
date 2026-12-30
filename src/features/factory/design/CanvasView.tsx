/** The tools under the large canvas. */
import { useRef, useState } from "react";
import { formatBinding, isMacHost } from "@/platform/keymap";
import { useTx } from "@/platform/i18n";
import { Button, IconButton, Menu, Toolbar, type MenuItem } from "@/ui";
import { addFiles } from "./addFiles";
import { LARGE_CANVAS } from "./canvasApi";
import { canvasOf, type CanvasControls } from "./canvasStore";
import { useDesign } from "./state";
import styles from "./Canvas.module.css";

export function zoomItems(): MenuItem[] {
  const run = (f: (c: CanvasControls) => void) => () => {
    const canvas = canvasOf(LARGE_CANVAS);
    if (canvas) f(canvas.controls);
  };
  const key = (name: string) => (isMacHost() ? `${formatBinding("Meta+0").slice(0, -1)}${name}` : `Ctrl+${name}`);
  return [
    { label: "Zoom In", shortcut: key("+"), run: run((c) => c.zoomIn()) },
    { label: "Zoom Out", shortcut: key("−"), run: run((c) => c.zoomOut()) },
    { label: "Actual Size", shortcutAction: "factory.design.actualSize", run: run((c) => c.actualSize()) },
    { kind: "separator" },
    { label: "Fit Width", shortcutAction: "factory.design.fit", run: run((c) => c.fit()) },
    {
      label: "Zoom to the Selection",
      shortcutAction: "factory.design.fitSelection",
      disabled: useDesign.getState().selection.length === 0,
      run: run((c) => c.fitSelection()),
    },
  ];
}

export function addItems(): MenuItem[] {
  return [{ label: "Add From Files…", run: () => void addFiles() }];
}

export function CanvasTools({ zoom }: { zoom: number }) {
  const tx = useTx();
  const tool = useDesign((s) => s.tool);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const percent = Math.round(zoom * 100);
  return (
    <div className={styles.tools} data-canvas-ui="">
      <Toolbar aria-label="Canvas tools">
        <IconButton
          size="large"
          icon="comment-add"
          title="Comment"
          shortcut="C"
          pressed={tool === "comment"}
          onClick={() => useDesign.setState({ tool: tool === "comment" ? "select" : "comment" })}
        />
        <IconButton size="large" icon="plus" title="Add Designs…" onClick={() => void addFiles()} />
        <i className={styles.divider} aria-hidden="true" />
        <Button
          ref={anchor}
          size="small"
          variant="ghost"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={tx`Zoom, ${percent} %`}
          onClick={() => setOpen(true)}
        >
          {`${percent} %`}
        </Button>
        <IconButton
          size="large"
          icon="maximize"
          title="Fit Width"
          onClick={() => canvasOf(LARGE_CANVAS)?.controls.fit()}
        />
      </Toolbar>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="top"
        items={open ? zoomItems() : []}
      />
    </div>
  );
}
