/**
 * Repositories among the kinds of New Project: clones or checks one out into a new folder and opens it as a project.
 * In the New Project window the folder goes to its project window, which opens it.
 */
import { useEffect, useId, useRef, useState } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { Channel } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { executeAction } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { call, callDesktop, commands, isCancelled, isTauri, nextRequestId, onIdeEvent } from "@/platform/ipc";
import { ipcPath, isAbsolutePath } from "@/platform/paths";
import { openProject, useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { Button, Checkbox, IconButton, Input, ProgressBar, T, showContextMenu } from "@/ui";
import {
  notifications,
  REPOSITORY_KIND,
  requestedKind,
  SUBVERSION_KIND,
  useProjectKinds,
  type CloneSourceContribution,
} from "@/workbench/contributions";
import { closeDialogWindow, useDialogWindow } from "@/workbench/dialogWindow";
import { PaneDialog } from "@/workbench/newProject/holders";
import { PaneForm, PaneRow, PlaceFields, usePaneFrame, usePaneHost, useSettled } from "@/workbench/newProject/Pane";
import { setPlace, usePlace } from "@/workbench/newProject/place";
import { openRemoteProject } from "@/workbench/projectWindow";
import { openDialog } from "./dialogs";
import { baseName, progressFraction } from "./model";
import {
  SvnCheckoutOptionsDialog,
  SvnRepositoryTree,
  chooseCheckoutDirectory,
  relativePathOf,
  type SvnCheckoutPlan,
  type SvnTreeSelection,
} from "./svnCheckout";
import styles from "./clone.module.css";

const PARENT_KEY = "openidea.vcs.cloneParent";
const RECENT_URLS_KEY = "openidea.vcs.cloneRecentUrls";
const MAX_RECENT_URLS = 10;

/** Folder name git would pick for `url` (`https://h/o/repo.git` → `repo`, `git@h:o/r` → `r`). */
export function cloneDirName(url: string): string {
  let u = url.trim().replace(/[?#].*$/, "");
  u = u
    .replace(/[/\\]+$/, "")
    .replace(/\.git$/i, "")
    .replace(/[/\\]+$/, "");
  const name =
    u
      .split(/[/\\:]/)
      .filter(Boolean)
      .pop() ?? "";
  return name.replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "");
}

/** The directory a Subversion checkout of `url` gets: the project, not its `trunk`. */
export function checkoutDirName(url: string): string {
  const u = url
    .trim()
    .replace(/[?#].*$/, "")
    .replace(/[/\\]+$/, "");
  const project = u.replace(/\/(trunk|branches\/[^/]+|tags\/[^/]+)$/, "");
  return cloneDirName(project);
}

/** Joins a parent directory and a child name with one separator. */
export function joinPath(parent: string, name: string): string {
  if (!parent) return name;
  return name ? `${parent.replace(/[/\\]+$/, "")}/${name}` : parent;
}

/** Validates the clone form; null when it can be submitted. */
export function validateClone(url: string, dir: string): string | null {
  const u = url.trim();
  if (!u) return "Enter a repository URL";
  if (/\s/.test(u)) return "The URL must not contain spaces";
  if (u.startsWith("-")) return "Invalid repository URL";
  if (!dir.trim()) return "Choose a directory";
  if (!isAbsolutePath(dir.trim())) return "The directory must be an absolute path";
  return null;
}

const HTTPS_HOSTS = new Set(["github.com", "gitlab.com", "bitbucket.org", "codeberg.org"]);

/** The HTTPS address of an SSH `url` on a hosting service that serves both, or null. */
export function httpsCloneUrl(url: string): string | null {
  const u = url.trim();
  const m = /^ssh:\/\/(?:[\w.-]+@)?([\w.-]+)(?::\d+)?\/(.+)$/i.exec(u) ?? /^[\w.-]+@([\w.-]+):(.+)$/.exec(u);
  if (!m) return null;
  const host = (m[1] ?? "").toLowerCase();
  const path = (m[2] ?? "").replace(/^\/+/, "");
  return HTTPS_HOSTS.has(host) && path ? `https://${host}/${path}` : null;
}

/** Whether git's `message` says the SSH key it used was refused or cannot see the repository. */
export function isSshAccessError(message: string): boolean {
  return /Repository not found|Permission denied \(publickey|Could not read from remote repository/i.test(message);
}

/** A valid `git clone --depth` value, or null while the field is invalid. */
export function parseCloneDepth(value: string): number | null {
  const text = value.trim();
  if (!/^\d+$/.test(text)) return null;
  const depth = Number(text);
  return Number.isSafeInteger(depth) && depth > 0 && depth <= 4_294_967_295 ? depth : null;
}

function readParent(): string {
  try {
    return localStorage.getItem(PARENT_KEY) ?? "";
  } catch {
    return "";
  }
}

function writeParent(path: string) {
  try {
    localStorage.setItem(PARENT_KEY, path);
  } catch {
    // remembering the folder is a convenience only
  }
}

function readRecentUrls(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_URLS_KEY) ?? "[]");
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string").slice(0, MAX_RECENT_URLS)
      : [];
  } catch {
    return [];
  }
}

function rememberUrl(url: string) {
  try {
    const urls = [url, ...readRecentUrls().filter((item) => item !== url)].slice(0, MAX_RECENT_URLS);
    localStorage.setItem(RECENT_URLS_KEY, JSON.stringify(urls));
  } catch {
    // URL history is a convenience only
  }
}

const parentOf = (p: string) => p.replace(/[/\\]+$/, "").replace(/[/\\][^/\\]*$/, "");

async function defaultParent(): Promise<string> {
  const saved = readParent();
  if (saved) return saved;
  try {
    const recent = await commands.recentProjects();
    if (recent[0]?.path) return parentOf(recent[0].path);
  } catch {
    // no recents
  }
  return "";
}

/** Sent by the New Project window to its project window with the cloned folder. */
export const CLONED = "openidea://clone/cloned";

/** Clone Repository, among the kinds of New Project; with an address it is filled in. */
export function showCloneDialog(url = "") {
  if (!isTauri()) {
    notifications().notify({
      group: "vcs",
      level: "info",
      title: "Cloning requires the desktop app",
    });
    return;
  }
  const kind =
    requestedKind({ text: url }, useProjectKinds.getState().kinds) === SUBVERSION_KIND
      ? SUBVERSION_KIND
      : REPOSITORY_KIND;
  void executeAction("file.newProject", { kind, ...(url && { text: url }) });
}

/**
 * Runs a Subversion checkout chosen outside New Project (the repository browser's Checkout…):
 * the dialog shows its progress and Stop, then opens the working copy.
 */
export function runSvnCheckout(plan: SvnCheckoutPlan) {
  openDialog((close) => <CheckoutDialog plan={plan} onClose={close} />, undefined, { anywhere: true });
}

function CheckoutDialog({ plan, onClose }: { plan: SvnCheckoutPlan; onClose: () => void }) {
  return (
    <PaneDialog title="Subversion" onClose={onClose} onShow={noKind}>
      <RepositoryPane kind="subversion" checkout={plan} />
    </PaneDialog>
  );
}
const noKind = () => {};

/**
 * Opens a cloned folder as File › Open does, following "Open project in". `remote`: the host it
 * was cloned on, from a remote window.
 */
async function openCloned(dir: string, remote = useRemote.getState().session?.target) {
  const failed = (e: unknown) => {
    if (isCancelled(e)) return;
    notifications().notify({
      group: "vcs",
      level: "error",
      title: "Cloned, but the project could not be opened",
      body: e instanceof Error ? e.message : String(e),
    });
  };
  try {
    // A folder in a WSL distro's share is that distro's project: the remote host knows it by its Linux path.
    const wsl = remote ? await commands.wslResolve(dir).catch(() => null) : null;
    // The phone has one window: the clone opens in it.
    if (import.meta.env.VITE_OPENIDEA_PHONE) await openProject(dir);
    else if (wsl) await openRemoteProject(wsl.target, wsl.path);
    else if (remote) await openRemoteProject(remote, dir);
    else await executeAction("file.openProjectPath", { path: dir, onFailed: failed });
  } catch (e) {
    failed(e);
  }
}

/** Notifies once a clone/checkout that was moved to background finishes. */
export function installCloneFinishedEvents(): () => void {
  return onIdeEvent("cloneFinished", ({ dest, vcs, error, cancelled }) => {
    if (cancelled) return;
    const name = baseName(dest) || dest;
    if (error) {
      notifications().notify({
        group: "vcs",
        level: "error",
        title: vcs === "subversion" ? tx("Checkout failed") : tx("Clone failed"),
        body: error,
      });
      return;
    }
    writeParent(parentOf(dest));
    // Where it was cloned, however the window has changed by the time Open is picked.
    const remote = useRemote.getState().session?.target;
    notifications().notify({
      group: "vcs",
      level: "info",
      title: vcs === "subversion" ? tx`Checked out ${name}` : tx`Cloned ${name}`,
      body: dest,
      actions: [
        {
          label: tx("Open"),
          run: () => {
            const { project, lightEdit } = useProject.getState();
            // On a phone, as a recent project opens there.
            if (import.meta.env.VITE_OPENIDEA_PHONE && (project || lightEdit))
              void executeAction("file.openRecentProject", { path: dest, window: "new" });
            else void openCloned(dest, remote);
          },
        },
      ],
    });
  });
}

/** Opens what the New Project window cloned, here in its project window. */
export function installCloneHandoff(): () => void {
  if (!isTauri()) return () => {};
  let self: ReturnType<typeof getCurrentWebviewWindow>;
  try {
    self = getCurrentWebviewWindow();
  } catch {
    return () => {}; // Not a desktop window (tests).
  }
  let disposed = false;
  let off: (() => void) | undefined;
  void self
    .listen<{ dir: string }>(CLONED, ({ payload }) => {
      void self.setFocus().catch(() => {});
      void openCloned(payload.dir);
    })
    .then((u) => (disposed ? u() : (off = u)));
  return () => {
    disposed = true;
    off?.();
  };
}

const BY_ADDRESS = {
  title: "Repository URL",
  about: "Copies a Git repository to this computer and opens it.",
};
const SUBVERSION = { title: "Subversion", about: "Checks out a Subversion repository." };
const ACCOUNT = "Repositories of the account you are signed in to.";

/** `kind`: Git by its address, Subversion, or a source a feature or plugin contributed. */
export function RepositoryPane({
  kind,
  checkout,
}: {
  kind: "url" | "subversion" | CloneSourceContribution;
  /** A checkout chosen already: runs as the form opens. */
  checkout?: SvnCheckoutPlan;
}) {
  const urlId = useId();
  const svn = kind === "subversion";
  const Source = kind === "url" || svn ? null : kind.component;
  const { text, close } = usePaneHost();
  /** In the New Project window: its project window opens what was cloned. */
  const parentWindow = useDialogWindow((s) => s.parent);
  const [url, setUrl] = useState(svn ? "" : text);
  // What is typed on Welcome, or sent to the open window.
  const [given, setGiven] = useState(text);
  if (given !== text) {
    setGiven(text);
    if (text && !svn) setUrl(text);
  }
  const place = usePlace();
  const [start, setStart] = useState("");
  const parent = place.location ?? start;
  const name = place.name ?? cloneDirName(url);
  /** The path found taken last: something other than an empty folder is there. */
  const [taken, setTaken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [shallow, setShallow] = useState(false);
  const [depthInput, setDepthInput] = useState("1");
  // Subversion: a repository location or one of its folders, then Destination Directory and
  // SVN Checkout Options, as IntelliJ's Get from VCS.
  const [svnSelected, setSvnSelected] = useState<SvnTreeSelection | null>(null);
  const [svnOptions, setSvnOptions] = useState<{ url: string; dir: string; relativePath: string } | null>(null);
  const [progress, setProgress] = useState<{ line: string; fraction: number | null }>({ line: "", fraction: null });
  const [error, setError] = useState<string | null>(null);
  const [httpsRetry, setHttpsRetry] = useState<string | null>(null);
  const request = useRef<number | null>(null);
  const backgrounded = useRef(false);
  const urlField = useRef<HTMLDivElement>(null);
  const [recentUrls] = useState(readRecentUrls);

  useEffect(() => {
    let alive = true;
    void defaultParent().then((p) => alive && setStart(p));
    return () => {
      alive = false;
    };
  }, []);

  const dir = joinPath(parent.trim(), name.trim());
  const isTaken = taken !== null && taken === dir;
  useSettled(
    (live) => {
      if (svn || busy || !name.trim() || !isAbsolutePath(parent.trim())) return;
      call(commands.scaffoldTargetTaken(parent.trim(), name.trim())).then(
        (there) => live() && setTaken(there ? dir : null),
        () => {}, // Cloning says what is wrong there.
      );
    },
    200,
    [dir, busy],
  );
  const depth = shallow ? parseCloneDepth(depthInput) : null;
  const badName =
    name.trim() && /[/\\]|^\.\.?$/.test(name.trim()) ? "The name contains characters a folder name cannot have" : null;
  const invalid =
    validateClone(url, dir) ??
    badName ??
    (name.trim() ? null : "Enter a name") ??
    (isTaken ? "A folder with this name already exists and is not empty" : null) ??
    (shallow && depth === null ? "Enter a positive number of commits" : null);

  const showUrlHistory = () => {
    const rect = urlField.current?.getBoundingClientRect();
    if (!rect || !recentUrls.length) return;
    showContextMenu(
      { x: rect.left, y: rect.bottom },
      recentUrls.map((item) => ({
        label: item,
        verbatim: true,
        run: () => setUrl(item),
      })),
    );
  };

  const browse = async () => {
    const { open } = await import("@/platform/dialog");
    const picked = await open({
      directory: true,
      multiple: false,
      title: "Directory to Clone Into",
      defaultPath: parent || undefined,
    });
    const path = Array.isArray(picked) ? picked[0] : picked;
    if (!path) return;
    setPlace({ location: ipcPath(path) });
  };

  const moveToBackground = () => {
    const id = request.current;
    if (id !== null && !backgrounded.current) {
      backgrounded.current = true;
      void callDesktop("vcs_clone_background", { request: id });
    }
    close();
  };

  const stop = () => {
    if (request.current !== null) void callDesktop("cancel_request", { id: request.current });
  };

  useEffect(() => {
    return () => {
      if (isTauri() && request.current !== null && !backgrounded.current) {
        backgrounded.current = true;
        void callDesktop("vcs_clone_background", { request: request.current });
      }
    };
  }, []);

  useEffect(() => {
    if (!parentWindow || !isTauri()) return;
    // Closing the window moves a running clone/checkout to the background instead of cancelling it.
    let disposed = false;
    let off: (() => void) | undefined;
    void getCurrentWebviewWindow()
      .onCloseRequested(() => {
        const id = request.current;
        if (id !== null && !backgrounded.current) {
          backgrounded.current = true;
          void callDesktop("vcs_clone_background", { request: id });
        }
      })
      .then((u) => (disposed ? u() : (off = u)));
    return () => {
      disposed = true;
      off?.();
    };
  }, [parentWindow]);

  /**
   * Runs `start` under a cancellable request, showing its output, then remembers `parentDir`
   * and opens `target` unless the operation was moved to the background.
   */
  const run = async (
    target: string,
    parentDir: string,
    start: (request: number, onOutput: Channel<string>) => Promise<unknown>,
  ) => {
    backgrounded.current = false;
    setBusy(true);
    setError(null);
    setHttpsRetry(null);
    const id = nextRequestId();
    request.current = id;
    const channel = new Channel<string>();
    channel.onmessage = (line) => {
      const text = line.trim();
      if (text) setProgress({ line: text, fraction: progressFraction(text) });
    };
    try {
      await start(id, channel);
      if (backgrounded.current) return;
      writeParent(parentDir);
      if (parentWindow) {
        await emitTo(parentWindow, CLONED, { dir: target });
        closeDialogWindow();
        return;
      }
      close();
      await openCloned(target);
    } catch (e) {
      if (backgrounded.current) return;
      if (isCancelled(e)) setError(tx("Clone cancelled"));
      else {
        const message = e instanceof Error ? e.message : String(e);
        setError(message);
        if (!svn && isSshAccessError(message)) setHttpsRetry(httpsCloneUrl(url));
      }
    } finally {
      request.current = null;
      setBusy(false);
      setProgress({ line: "", fraction: null });
    }
  };

  const clone = async (picked?: string) => {
    const cloneUrl = picked ?? url;
    const target = joinPath(parent.trim(), (place.name ?? cloneDirName(cloneUrl)).trim());
    if (
      validateClone(cloneUrl, target) ||
      badName ||
      (target === dir && isTaken) ||
      (shallow && depth === null) ||
      busy
    )
      return;
    await run(target, parentOf(target), async (id, onOutput) => {
      await callDesktop("vcs_clone", { request: id, url: cloneUrl.trim(), dest: target, depth, onOutput });
      rememberUrl(cloneUrl.trim());
    });
  };

  /** SVN Checkout Options' OK: `svn checkout --force`, as IntelliJ's. */
  const checkOut = (plan: SvnCheckoutPlan, chosenDir?: string) =>
    run(plan.dest, chosenDir ?? parentOf(plan.dest), (id, onOutput) =>
      callDesktop("svn_checkout", {
        request: id,
        url: plan.url,
        dest: plan.dest,
        onOutput,
        revision: plan.revision,
        depth: plan.depth,
        ignoreExternals: plan.ignoreExternals,
        force: true,
      }),
    );

  const pending = useRef(checkout);
  useEffect(() => {
    const plan = pending.current;
    pending.current = undefined;
    if (plan) void checkOut(plan);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- a checkout handed in runs once
  }, []);

  /** Check Out: Destination Directory, then SVN Checkout Options. */
  const chooseCheckout = async () => {
    if (!svnSelected || busy) return;
    const relativePath = await relativePathOf(svnSelected);
    const chosen = await chooseCheckoutDirectory(parent);
    if (chosen) setSvnOptions({ url: svnSelected.url, dir: chosen, relativePath });
  };

  const go = () => void (svn ? chooseCheckout() : clone());
  const label = svn ? "Check Out" : "Clone";
  usePaneFrame({
    buttons: busy
      ? [
          { label: "Run in Background", role: "extra", onClick: moveToBackground },
          { label: "Stop", role: "cancel", onClick: stop },
          { id: "go", label, role: "default", disabled: true },
        ]
      : [
          { label: "Cancel", role: "cancel" },
          ...(checkout
            ? []
            : [{ id: "go", label, role: "default" as const, disabled: svn ? !svnSelected : !!invalid, onClick: go }]),
        ],
    busy,
    onCancel: busy ? moveToBackground : undefined,
    unsaved: !busy && !svn && url.trim() !== "" && url !== text,
  });

  const heading = svn
    ? SUBVERSION
    : Source
      ? { title: (kind as CloneSourceContribution).label, about: undefined }
      : BY_ADDRESS;
  const about = Source && (kind as CloneSourceContribution).id === "github" ? ACCOUNT : heading.about;
  const wrongName = badName ?? (isTaken ? "A folder with this name already exists and is not empty" : null);
  const wrongPlace = parent.trim() && !isAbsolutePath(parent.trim()) ? "The directory must be an absolute path" : null;
  const wrong = wrongName ?? wrongPlace;
  return (
    <>
      <PaneForm title={heading.title} about={about}>
        {checkout ? null : Source ? (
          <div data-grow className={styles.sourcePane}>
            <Source url={url} onUrl={setUrl} onClone={(u) => void clone(u)} disabled={busy} />
          </div>
        ) : svn ? (
          <div data-grow className={styles.sourcePane}>
            <SvnRepositoryTree
              selected={svnSelected}
              onSelect={setSvnSelected}
              onActivate={() => void chooseCheckout()}
              initialUrl={text || undefined}
              disabled={busy}
            />
          </div>
        ) : (
          <PaneRow label="URL:" htmlFor={urlId}>
            <div ref={urlField} data-grow className={styles.comboField}>
              <Input
                id={urlId}
                data-autofocus
                variant="bare"
                className={styles.fieldInput}
                value={url}
                disabled={busy}
                placeholder="https://example.com/team/repository.git"
                onChange={(e) => setUrl(e.target.value)}
              />
              <IconButton
                icon="chevron-down"
                size="normal"
                className={styles.fieldButton}
                title={recentUrls.length ? "Recent repository URLs" : "No recent repository URLs"}
                disabled={busy || !recentUrls.length}
                onClick={showUrlHistory}
              />
            </div>
          </PaneRow>
        )}

        {!svn && (
          <>
            <PlaceFields
              name={name}
              typed={place.name !== null}
              onName={(to) => setPlace({ name: to })}
              location={parent}
              onLocation={(to) => setPlace({ location: to })}
              onBrowse={() => void browse()}
              disabled={busy}
              error={wrong ? { text: tx(wrong), field: wrongName ? "name" : "location" } : null}
              hint={name.trim() && parent.trim() ? tx`Cloned into ${dir}` : tx("The name follows the URL.")}
            />
            <PaneRow>
              <Checkbox
                checked={shallow}
                disabled={busy}
                onChange={setShallow}
                label={<T>Shallow clone with a history truncated to</T>}
              />
              <div className={styles.depthGroup}>
                <Input
                  aria-label="Clone depth"
                  className={styles.depthInput}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  step={1}
                  value={depthInput}
                  disabled={busy || !shallow}
                  invalid={shallow && depth === null}
                  onChange={(e) => setDepthInput(e.target.value)}
                />
                <T>commits</T>
              </div>
            </PaneRow>
          </>
        )}

        {busy && (
          <div className={styles.progress} aria-live="polite">
            <ProgressBar value={progress.fraction} aria-label="Clone progress" />
            <span className={styles.hint}>{progress.line || tx("Cloning…")}</span>
          </div>
        )}
        {error && <div className={styles.error}>{error}</div>}
        {!svn && !busy && error && httpsRetry && httpsRetry === httpsCloneUrl(url) && (
          <div className={styles.httpsRetry}>
            <span className={styles.hint}>
              <T>
                The SSH key may belong to another account. HTTPS uses the credentials of your Git credential helper,
                such as GitHub CLI.
              </T>
            </span>
            <Button size="small" onClick={() => void clone(httpsRetry)}>
              <T>Clone with HTTPS</T>
            </Button>
          </div>
        )}
        {!svn && !busy && !error && url.trim() && invalid && !wrong && (
          <div className={styles.hint}>
            <T>{invalid}</T>
          </div>
        )}
      </PaneForm>
      {svnOptions && (
        <SvnCheckoutOptionsDialog
          url={svnOptions.url}
          dir={svnOptions.dir}
          relativePath={svnOptions.relativePath}
          onDone={(plan) => {
            const chosen = svnOptions.dir;
            setSvnOptions(null);
            if (plan) void checkOut(plan, chosen);
          }}
        />
      )}
    </>
  );
}
