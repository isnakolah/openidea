/** How Built is filled: by the browser, by the Tester's pictures, or by a command of the project. */
import { useId, useState, type RefObject } from "react";
import { useTx } from "@/platform/i18n";
import type { DesignBook, DesignBuiltBy } from "@/platform/ipc";
import { Button, Input, Popup, RadioGroup } from "@/ui";
import { change } from "./state";
import styles from "./Filling.module.css";

const WAYS: readonly { value: DesignBuiltBy; label: string; detail: string }[] = [
  {
    value: "browser",
    label: "The browser",
    detail: "Draws the listed screens of a product with web pages. Needs a window on a Mac.",
  },
  {
    value: "pictures",
    label: "The Tester’s pictures",
    detail: "For a native app, a game or a command line tool.",
  },
  { value: "command", label: "A command", detail: "For a project with a capture of its own." },
];

export function BuiltBy({
  book,
  anchor,
  onClose,
}: {
  book: DesignBook;
  anchor: RefObject<HTMLElement | null>;
  onClose: (why?: "escape" | "outside" | "action") => void;
}) {
  const tx = useTx();
  const [by, setBy] = useState<DesignBuiltBy>(book.builtBy ?? "pictures");
  const [command, setCommand] = useState(book.capture ?? "");
  const [busy, setBusy] = useState(false);
  const hint = useId();
  const line = command.trim();
  const lacks = by === "command" && !line;

  const save = async () => {
    if (busy || lacks) return;
    const capture = by === "command" ? line : null;
    if (by === book.builtBy && (by !== "command" || capture === book.capture)) return onClose();
    setBusy(true);
    const receipt = await change({ type: "designBuiltBySet", by, capture });
    setBusy(false);
    if (receipt) onClose();
  };
  return (
    <Popup
      open
      onClose={onClose}
      anchor={anchor}
      placement="bottom-start"
      role="dialog"
      aria-label={tx("How Built Is Filled")}
      trapFocus
      closeOnDeactivate={false}
      className={styles.box}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <h3>{tx("How Built Is Filled")}</h3>
        <RadioGroup aria-label="How Built Is Filled" value={by} options={WAYS} onChange={setBy} />
        {by === "browser" && book.opening?.scheme === null && (
          <p className={styles.quiet}>{tx("Follows the IDE’s theme until the first capture.")}</p>
        )}
        {by === "command" && (
          <div className={styles.command}>
            <Input
              mono
              aria-label="Capture command"
              aria-describedby={hint}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
            />
            <p id={hint} className={styles.quiet}>
              <code>{"{frames}"}</code> {tx("stands for the screens that are asked for.")}
            </p>
          </div>
        )}
        <div className={styles.buttons}>
          <Button variant="ghost" onClick={() => onClose()}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={busy || lacks}>
            Save
          </Button>
        </div>
      </form>
    </Popup>
  );
}
