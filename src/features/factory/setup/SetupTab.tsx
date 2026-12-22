/** The "Factory setup" tab: reading, checking and the one review of a project without a factory. */
import { useEffect, type KeyboardEvent } from "react";
import { executeAction } from "@/platform/actions";
import { hasPrimaryModifier } from "@/platform/keymap";
import { useTx } from "@/platform/i18n";
import { Button, EmptyState, IconButton, Spinner, T } from "@/ui";
import { Note } from "../shared/ui";
import { useFactory } from "../store";
import { Findings } from "./Findings";
import { Reading } from "./Reading";
import { Review, start } from "./Review";
import { loadSetup, startSetup, useSetup, type SetupStep } from "./store";
import { wantTab } from "./tabFollows";
import styles from "./setup.module.css";

const closeTab = () => void executeAction("factory.setup.background");

export function SetupTab() {
  const tx = useTx();
  const { setup, step, moved, busy, error } = useSetup();
  const factory = useFactory((s) => s.factory);
  useEffect(() => {
    if (useSetup.getState().setup === undefined) void loadSetup();
  }, []);
  const id = setup?.id;
  useEffect(() => {
    if (id) wantTab(id);
  }, [id]);

  if (setup === undefined)
    return (
      <div className={styles.tab}>
        <EmptyState title="Opening the review…">
          <Spinner size={14} />
        </EmptyState>
      </div>
    );
  if (setup === null)
    return (
      <div className={styles.tab}>
        {factory ? (
          <EmptyState
            title="This project has a factory"
            actions={
              <Button variant="primary" onClick={() => void executeAction("factory.board.open")}>
                Open the Board
              </Button>
            }
          />
        ) : (
          <EmptyState
            title="Enable Factory"
            actions={
              <Button variant="primary" disabled={busy} onClick={() => void enable()}>
                Read This Project
              </Button>
            }
          >
            <T>The factory reads commits, worktrees, past agent sessions and connected trackers. It writes nothing.</T>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </EmptyState>
        )}
      </div>
    );

  const shown: SetupStep = setup.reading ? "read" : step;
  const onKeyDown = (e: KeyboardEvent) => {
    if (shown !== "review" || e.key !== "Enter" || !hasPrimaryModifier(e.nativeEvent)) return;
    e.preventDefault();
    e.stopPropagation();
    void start();
  };
  return (
    <div className={styles.tab} onKeyDown={onKeyDown}>
      {moved && (
        <Note
          tone="warning"
          action={
            <IconButton
              icon="close"
              size="small"
              title={tx("Dismiss")}
              onClick={() => useSetup.setState({ moved: false })}
            />
          }
        >
          <T>The review changed while you were looking at it. This is the newer one; your last change was not made.</T>
        </Note>
      )}
      {setup.external === "inspect" && (
        <Note tone="info">
          <T>Another tool already runs this project. The factory can show its work, but it changes nothing.</T>
        </Note>
      )}
      {setup.error && <Note tone="danger">{setup.error}</Note>}
      {shown === "read" && <Reading setup={setup} onBackground={closeTab} />}
      {shown === "check" && <Findings setup={setup} />}
      {shown === "review" && <Review setup={setup} />}
    </div>
  );
}

/** Reads everything that is connected; a reading stopped earlier continues. */
export const enable = () => startSetup({ idea: null, kind: null, sources: null, host: null });
