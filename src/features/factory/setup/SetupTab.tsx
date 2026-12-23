/** The "Factory setup" tab: the one review of a project made from an idea. An existing project is set up on Work. */
import { useEffect, type KeyboardEvent, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { hasPrimaryModifier } from "@/platform/keymap";
import { useTx } from "@/platform/i18n";
import { Button, EmptyState, IconButton, Spinner, T } from "@/ui";
import { worded } from "../shared/hostWords";
import { Note } from "../shared/ui";
import { useFactory } from "../store";
import { makeTitle, useProjectName } from "./page/names";
import { Review, start } from "./Review";
import { cancelReading, isUnaccepted, loadSetup, useSetup } from "./store";
import { wantTab } from "./wanted";
import styles from "./setup.module.css";

/** The tab is still there from the last session, but its review is not: where to go on. */
function Elsewhere({ inSetup }: { inSetup: boolean }) {
  const tx = useTx();
  const project = useProjectName();
  const factory = useFactory((s) => s.factory);
  const lead = (action: string, label: ReactNode) => (
    <Button variant="primary" onClick={() => void executeAction(action)}>
      {label}
    </Button>
  );
  if (factory)
    return <EmptyState title="This project has a factory" actions={lead("factory.board.open", tx("Open the Board"))} />;
  if (inSetup)
    return (
      <EmptyState
        title="This project is set up on the Work tab"
        actions={lead("factory.setup.open", tx("Open the Board"))}
      />
    );
  return (
    <EmptyState
      title="This project has no factory"
      actions={lead("factory.setup.enable", project ? makeTitle(project) : tx("Make This Project a Factory"))}
    />
  );
}

export function SetupTab() {
  const tx = useTx();
  const { setup, moved, busy } = useSetup();
  const review = isUnaccepted(setup) && setup.idea !== null ? setup : null;
  useEffect(() => {
    if (useSetup.getState().setup === undefined) void loadSetup();
  }, []);
  const id = review?.id;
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
  if (!review)
    return (
      <div className={styles.tab}>
        <Elsewhere inSetup={isUnaccepted(setup)} />
      </div>
    );
  if (review.reading)
    return (
      <div className={styles.tab}>
        <EmptyState
          title="The Lead is thinking it through"
          actions={
            <Button disabled={busy} onClick={() => void cancelReading()}>
              Stop
            </Button>
          }
        >
          <Spinner size={14} />
        </EmptyState>
      </div>
    );

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || !hasPrimaryModifier(e.nativeEvent)) return;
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
      {review.error && <Note tone="danger">{worded(review.error)}</Note>}
      <Review setup={review} />
    </div>
  );
}
