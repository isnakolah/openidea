/**
 * The Azure DevOps Pull Requests tool window: the connection states (no remote, no
 * credential, rejected, error), then the scope tabs in the header and the searchable list.
 * Enter or a double-click opens the selected pull request.
 */
import { useCallback, useEffect, useRef, type MouseEvent } from "react";
import type { AdoPrScope, AdoPrSummary } from "@/platform/ipc";
import { executeAction } from "@/platform/actions";
import {
  Button,
  EmptyState,
  IconButton,
  List,
  ProgressBar,
  SearchField,
  Spinner,
  T,
  Tabs,
  showContextMenu,
  type MenuItem,
} from "@/ui";
import { connect, refreshConnection, useAdoConnection } from "../data/connection";
import { loadMore, reloadList, scopeResult, setScope, setSearch, setSelected, useAdoPrList } from "../data/list";
import { SCOPES, filterPullRequests, scopeLabel } from "../data/model";
import { copyPullRequestUrl, openPullRequest, openPullRequestInBrowser } from "../open";
import { PullRequestRow } from "./PullRequestRow";
import styles from "./PullRequests.module.css";

/** Row height: 4px + the 24px first line + the 16px info line + 5px. */
const ROW_HEIGHT = 49;
/** The next page loads once the scroll passes this share of the list. */
const LOAD_MORE_AT = 0.7;

const SETTINGS_PAGE = "vcs.azureDevOps";

const openSettings = () => void executeAction("file.settings", SETTINGS_PAGE);

function contextMenu(pr: AdoPrSummary): MenuItem[] {
  return [
    { label: "Open in Browser", icon: "external-link", run: () => void openPullRequestInBrowser(pr) },
    { label: "Copy Link", run: () => void copyPullRequestUrl(pr) },
    { kind: "separator" },
    { kind: "action", action: "azureDevOps.pullRequests.refresh", label: "Refresh List" },
  ];
}

function SignInState({ title, message }: { title: string; message: string }) {
  return (
    <div className={styles.center}>
      <EmptyState
        title={title}
        actions={
          <>
            <Button size="small" variant="primary" onClick={openSettings}>
              <T>Set Personal Access Token…</T>
            </Button>
            <Button size="small" onClick={() => void connect()}>
              <T>Retry</T>
            </Button>
          </>
        }
      >
        <div className={styles.message}>{message}</div>
      </EmptyState>
    </div>
  );
}

function ListPanel() {
  const scope = useAdoPrList((s) => s.scope);
  const search = useAdoPrList((s) => s.search);
  const selected = useAdoPrList((s) => s.selected);
  const result = useAdoPrList((s) => scopeResult(s));
  const body = useRef<HTMLDivElement>(null);
  const items = filterPullRequests(result.items, search);

  useEffect(() => {
    if (!scopeResult(useAdoPrList.getState(), scope).loaded) void reloadList(scope);
  }, [scope]);

  const checkScroll = useCallback(() => {
    const list = body.current?.querySelector<HTMLElement>("[role=listbox]");
    if (!list || list.offsetParent === null) return;
    if (list.scrollTop + list.clientHeight >= list.scrollHeight * LOAD_MORE_AT) void loadMore();
  }, []);

  const index = items.findIndex((p) => p.id === selected);
  const onContextMenu = (pr: AdoPrSummary, _i: number, e: MouseEvent) => {
    e.preventDefault();
    setSelected(pr.id);
    showContextMenu(e, contextMenu(pr));
  };

  const empty =
    result.loading || !result.loaded ? (
      <EmptyState title="Loading…" />
    ) : search.trim() ? (
      <EmptyState
        title="No pull requests match the search"
        actions={
          <button type="button" className={styles.emptyLink} onClick={() => setSearch("")}>
            <T>Clear search</T>
          </button>
        }
      />
    ) : (
      <EmptyState title="No pull requests" />
    );

  return (
    <>
      <div className={styles.search}>
        <SearchField
          value={search}
          onChange={setSearch}
          clearable
          placeholder="Search by title, branch, author or !id"
          aria-label="Search pull requests"
        />
      </div>
      <div ref={body} className={styles.body} onScrollCapture={checkScroll}>
        {result.loading && <ProgressBar className={styles.stripe} aria-label="Loading…" />}
        {result.error ? (
          <div className={styles.center}>
            <EmptyState
              title="Can't load pull requests"
              actions={
                <button type="button" className={styles.emptyLink} onClick={() => void reloadList()}>
                  <T>Retry</T>
                </button>
              }
            >
              <div className={styles.message}>{result.error}</div>
            </EmptyState>
          </div>
        ) : (
          <List<AdoPrSummary>
            items={items}
            getKey={(p) => String(p.id)}
            rowHeight={ROW_HEIGHT}
            activeIndex={index}
            onActiveChange={(i) => setSelected(items[i]?.id ?? null)}
            onActivate={(p, _i, e) => {
              if (e.type === "click" && (e as MouseEvent).detail !== 2) return;
              void openPullRequest(p);
            }}
            onContextMenu={onContextMenu}
            aria-label="Pull requests"
            className={styles.list}
            empty={empty}
            renderItem={(p) => <PullRequestRow pr={p} />}
          />
        )}
      </div>
    </>
  );
}

/** The tool window's content. */
export function AzureDevOpsPullRequestsToolWindow() {
  const detected = useAdoConnection((s) => s.detected);
  const remotes = useAdoConnection((s) => s.remotes);
  const availability = useAdoConnection((s) => s.availability);
  const connecting = useAdoConnection((s) => s.connecting);

  useEffect(() => {
    const s = useAdoConnection.getState();
    if (!s.detected || (s.remotes.length && !s.availability && !s.connecting)) void refreshConnection();
  }, []);

  let content;
  if (!detected || (remotes.length > 0 && !availability)) {
    content = (
      <div className={styles.loading}>
        <Spinner size={14} />
        <T>Connecting to Azure DevOps…</T>
      </div>
    );
  } else if (!remotes.length || availability?.kind === "noRemote") {
    content = (
      <div className={styles.center}>
        <EmptyState title="No Azure DevOps remote">
          <div className={styles.message}>
            <T>None of the project's Git repositories has a remote on dev.azure.com or visualstudio.com.</T>
          </div>
        </EmptyState>
      </div>
    );
  } else if (availability?.kind === "noAuth") {
    content = <SignInState title="Sign in to Azure DevOps" message={availability.message} />;
  } else if (availability?.kind === "unauthorized") {
    content = <SignInState title="Azure DevOps rejected the sign-in" message={availability.message} />;
  } else if (availability?.kind === "error") {
    content = (
      <div className={styles.center}>
        <EmptyState
          title="Can't connect to Azure DevOps"
          actions={
            <Button size="small" disabled={connecting} onClick={() => void connect()}>
              <T>Retry</T>
            </Button>
          }
        >
          <div className={styles.message}>{availability.message}</div>
        </EmptyState>
      </div>
    );
  } else {
    content = <ListPanel />;
  }
  return <div className={styles.root}>{content}</div>;
}

/** Header content: the scope tabs while connected. */
export function AzureDevOpsPullRequestsTabs() {
  const ready = useAdoConnection((s) => s.availability?.kind === "ready");
  const scope = useAdoPrList((s) => s.scope);
  if (!ready) return null;
  return (
    <Tabs
      variant="compact"
      className={styles.tabs}
      aria-label="Pull request scopes"
      activeId={scope}
      onSelect={(id) => setScope(id as AdoPrScope)}
      items={SCOPES.map((s) => ({ id: s, label: scopeLabel(s) }))}
    />
  );
}

/** Header actions: Refresh. */
export function AzureDevOpsPullRequestsHeaderActions() {
  return (
    <IconButton
      icon="refresh"
      size="small"
      title="Refresh Pull Requests List"
      aria-label="Refresh Pull Requests List"
      onClick={() => void executeAction("azureDevOps.pullRequests.refresh")}
    />
  );
}
