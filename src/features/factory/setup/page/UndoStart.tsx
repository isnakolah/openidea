/** Taking the start back: what goes and what stays, before anything does. */
import { useEffect, useState } from "react";
import { tx as txNow, useTx } from "@/platform/i18n";
import type { StartUndo, StartUndoLine } from "@/platform/ipc";
import { Dialog, Spinner } from "@/ui";
import { notifications } from "@/workbench/contributions";
import { factoryClient } from "../../client";
import { worded } from "../../shared/hostWords";
import { withNames } from "../../shared/names";
import { CodeText } from "../../shared/ui";
import { undoStart, useSetup } from "../store";
import { projectName } from "./names";
import styles from "./page.module.css";

/** Names of what stays that fit into the dialog; the rest is counted. */
const NAMED = 5;

const words = (text: string) => withNames(worded(text));

/** The one path in the host's lines, as code. */
const asCode = (text: string) => text.replace(".openidea/factory", "`.openidea/factory`");

function Lines({ lines }: { lines: readonly StartUndoLine[] }) {
  return (
    <ul>
      {lines.map((line) => (
        <li key={`${line.kind}:${line.text}`}>
          <CodeText>{asCode(words(line.text))}</CodeText>
          {line.meta && !line.text.includes(line.meta) && <small>{words(line.meta)}</small>}
        </li>
      ))}
    </ul>
  );
}

export function UndoStart({ onClose }: { onClose: () => void }) {
  const tx = useTx();
  const [preview, setPreview] = useState<StartUndo | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useSetup((s) => s.busy);
  useEffect(() => {
    let left = false;
    factoryClient()
      .undoStartPreview()
      .then((p) => !left && setPreview(p))
      .catch((e) => !left && setProblem(words(e instanceof Error ? e.message : String(e))));
    return () => {
      left = true;
    };
  }, []);

  const go = async () => {
    setProblem(null);
    const project = projectName();
    if (!(await undoStart())) return setProblem(useSetup.getState().error);
    onClose();
    notifications().notify({
      level: "info",
      title: txNow`The factory is gone. ${project} is as it was.`,
      tone: "ok",
      key: "factory.setup",
    });
  };

  const refused = preview && !preview.possible;
  const kept = preview?.keptFiles ?? [];
  const n = kept.length - NAMED;
  return (
    <Dialog
      open
      title="Undo the start?"
      width={440}
      onClose={onClose}
      buttons={
        refused
          ? [{ label: "Close", role: "cancel", autoFocus: true }]
          : [
              { label: "Cancel", role: "cancel", autoFocus: true, disabled: busy },
              { label: "Undo the Start", role: "default", disabled: busy || !preview, onClick: () => void go() },
            ]
      }
    >
      <div className={styles.undo}>
        {!preview && !problem && <Spinner size={14} />}
        {refused && <p>{preview.whyNot ? words(preview.whyNot) : tx("The start can't be undone any more.")}</p>}
        {preview?.possible && (
          <dl>
            <dt>{tx("Removed")}</dt>
            <dd>
              <Lines lines={preview.removes} />
            </dd>
            <dt>{tx("Stays")}</dt>
            <dd>
              <Lines lines={preview.stays} />
              {kept.length > 0 && (
                <>
                  <p>{tx("These stay too, because they may be yours:")}</p>
                  <ul>
                    {kept.slice(0, NAMED).map((path) => (
                      <li key={path}>
                        <code>{path}</code>
                      </li>
                    ))}
                    {n > 0 && <li>{tx`${n} more`}</li>}
                  </ul>
                </>
              )}
            </dd>
          </dl>
        )}
        {problem && (
          <p role="alert" className={styles.failed}>
            {words(problem)}
          </p>
        )}
      </div>
    </Dialog>
  );
}
