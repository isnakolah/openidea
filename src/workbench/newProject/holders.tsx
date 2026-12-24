/** What holds the form of a new project where it stands alone: a dialog in the page, or a part of a page. */
import {
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { tx } from "@/platform/i18n";
import type { ProjectKind } from "@/workbench/contributions";
import { confirm } from "@/workbench/messages";
import { Dialog, DialogButtons, type DialogButton, type IconName } from "@/ui";
import { NO_FRAME, PaneHost, pressDefault, type PaneFrame } from "./Pane";
import styles from "./Pane.module.css";

/** A Cancel without a handler closes; Escape and the close button ask before something typed is lost. */
export const withCancel = (buttons: readonly DialogButton[], close: () => void): DialogButton[] =>
  buttons.map((b) => (b.role === "cancel" && !b.onClick ? { ...b, onClick: close } : b));

export async function closeUnlessUnsaved(title: string, unsaved: boolean, close: () => void): Promise<void> {
  const loses = { title: tx`Close ${tx(title)}?`, message: "What you entered here is not kept.", ok: "Close" };
  if (!unsaved || (await confirm(loses))) close();
}

/** The form of one kind. It is drawn again only for props of its own, not for the buttons it hands out. */
export const KindForm = memo(function KindForm({
  kind,
  text,
  title,
  icon,
  onClose,
  onShow,
  onFrame,
}: {
  kind: ProjectKind;
  text: string;
  /** On a page: in place of the form's own heading. */
  title?: string;
  icon?: IconName;
  onClose: () => void;
  onShow: (kind: string) => void;
  onFrame: (kind: string, frame: PaneFrame) => void;
}) {
  const Form = kind.component;
  return (
    <PaneHost
      text={text}
      heading={title && icon ? { title, icon } : undefined}
      onClose={onClose}
      onShow={onShow}
      onFrame={(frame) => onFrame(kind.id, frame)}
    >
      <Form />
    </PaneHost>
  );
});

/** One form in a dialog of the page, without the list of kinds. */
export function PaneDialog({
  title = "New Project",
  text,
  onClose,
  onShow,
  children,
}: {
  title?: string;
  text?: string;
  onClose: () => void;
  onShow: (kind: string) => void;
  children: ReactNode;
}) {
  const [frame, setFrame] = useState<PaneFrame>(NO_FRAME);
  return (
    <Dialog
      open
      title={title}
      width={880}
      className={styles.dialog}
      primaryEnter
      onClose={frame.onCancel ?? (() => void closeUnlessUnsaved(title, !!frame.unsaved, onClose))}
      buttons={withCancel(frame.buttons, onClose)}
      footerStart={frame.note && <span className={styles.note}>{frame.note}</span>}
    >
      <PaneHost text={text} onClose={onClose} onShow={onShow} onFrame={setFrame}>
        {children}
      </PaneHost>
    </Dialog>
  );
}

export interface EmbeddedPane {
  /** Presses the form's default button. */
  submit(): void;
}

/** The form of `kind` as a part of the page, with its buttons under it. */
export function KindPane({
  ref,
  kind,
  text,
  title,
  icon,
  onClose,
  onShow,
}: {
  ref?: Ref<EmbeddedPane>;
  kind: ProjectKind;
  text: string;
  title: string;
  icon: IconName;
  onClose: () => void;
  onShow: (kind: string) => void;
}) {
  const [frame, setFrame] = useState<PaneFrame>(NO_FRAME);
  // The form is not drawn again for another handler of the page.
  const done = useRef(onClose);
  useLayoutEffect(() => {
    done.current = onClose;
  });
  const close = useCallback(() => done.current(), []);
  const onFrame = useCallback((_: string, to: PaneFrame) => setFrame(to), []);
  useImperativeHandle(ref, () => ({ submit: () => pressDefault(frame) }), [frame]);
  return (
    <>
      <KindForm kind={kind} text={text} title={title} icon={icon} onClose={close} onShow={onShow} onFrame={onFrame} />
      <footer className={styles.foot}>
        {frame.note && <span className={styles.note}>{frame.note}</span>}
        {/* There is nothing to cancel on a page, unless work is going on. */}
        <DialogButtons buttons={frame.buttons.filter((b) => b.role !== "cancel" || b.onClick)} />
      </footer>
    </>
  );
}
