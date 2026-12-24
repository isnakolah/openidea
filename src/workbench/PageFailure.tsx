/** In place of a page of the editor area that could not be drawn: what failed, and the way to try again. */
import { Button, EmptyState } from "@/ui";
import { useTx } from "@/platform/i18n";
import styles from "./PageFailure.module.css";

export function PageFailure({ error, onReload }: { error: Error; onReload: () => void }) {
  const tx = useTx();
  const said = (error.message || String(error)).split("\n")[0];
  return (
    <div role="alert" tabIndex={-1} className={styles.page} data-page-failure="">
      <EmptyState
        className={styles.said}
        title="This page could not be displayed"
        actions={
          <Button
            variant="primary"
            onClick={(e) => {
              // The button goes with the error: the keyboard stays where the page comes back.
              const around = e.currentTarget.closest("[data-page-failure]")?.parentElement;
              onReload();
              around?.closest<HTMLElement>("[tabindex]")?.focus({ preventScroll: true });
            }}
          >
            {tx("Reload")}
          </Button>
        }
      >
        {said}
      </EmptyState>
      {error.stack && (
        <details className={styles.details}>
          <summary>{tx("Details")}</summary>
          <pre>{error.stack}</pre>
        </details>
      )}
    </div>
  );
}

export const pageFailure = (error: Error, retry: () => void) => <PageFailure error={error} onReload={retry} />;
