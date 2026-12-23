/** A project without a factory: what is there, and the one button that reads it. */
import clsx from "clsx";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { executeAction } from "@/platform/actions";
import { t, tx, useTx } from "@/platform/i18n";
import {
  call,
  commands,
  IpcError,
  isCancelled,
  nextRequestId,
  type FirstCommitFile,
  type RequestId,
  type SetupLook,
} from "@/platform/ipc";
import { Button, Icon, Kbd, ProgressBar } from "@/ui";
import { FilePickDialog, type PickedFiles } from "@/ui/FilePickDialog";
import { maybeEditorService, usePaneShown } from "@/workbench/contributions";
import { BOARD } from "../../board/tabs";
import { factoryClient } from "../../client";
import { worded } from "../../shared/hostWords";
import { lookAtProject, makeRepository, useSetup } from "../store";
import { putAway, useAsked } from "./begun";
import { joined, useProjectName } from "./names";
import { readOn } from "./reading";
import styles from "./page.module.css";

/** What the one button does first, before the project is read. */
type Step = "repository" | "commit" | "install" | "read";

/** The agent the factory works with, as `agentCliInstall` knows it. */
const PROVIDER = "claude";
/** The host's reason for a folder that can't be part of this repository. */
const OWN_REPOSITORY = "A repository of its own";
const AGENTS_PAGE = "agents.list";
const TRACKER_PAGES: Readonly<Record<string, string>> = {
  Jira: "vcs.jira",
  "Azure DevOps": "vcs.azureDevOps",
  GitHub: "vcs.github",
};

function stepOf(look: SetupLook | null): Step {
  if (look?.git === "noRepository") return "repository";
  if (look?.git === "noCommit") return "commit";
  return look?.agent && !look.agentInstalled && look.agentInstall ? "install" : "read";
}

function labelOf(step: Step, look: SetupLook | null): string {
  switch (step) {
    case "repository":
      return tx("Create a Repository and Continue");
    case "commit":
      return tx("Make the First Commit and Continue");
    case "install":
      return tx`Install ${look?.agent ?? ""} and Continue`;
    case "read":
      return tx("Make It a Factory");
  }
}

interface Row {
  id: string;
  icon: "check" | "warning" | "window";
  text: string;
  more?: string;
  act?: { label: string; run: () => void };
}

function stackLine({ stacks, branches }: SetupLook): string | null {
  const names = stacks.length ? joined(stacks) : null;
  const open = branches ? t("factory.setup.branches", { count: branches }) : null;
  return names && open ? t("factory.setup.stacks", { stacks: names, branches: open }) : (names ?? open);
}

function rowsOf(look: SetupLook, picked: PickedFiles | null, choose: () => void): Row[] {
  const rows: Row[] = [];
  const { git, agent, agentInstalled, agentInstall, host, trackers, leftOut } = look;
  if (git !== "ready") {
    const count = picked?.files.length ?? look.firstCommitFiles;
    const without = picked ? [] : leftOut;
    rows.push({
      id: "git",
      icon: "warning",
      text: git === "noRepository" ? tx("Not in Git") : tx("Nothing is committed yet"),
      more: [
        git === "noRepository"
          ? tx("The team works in copies, which need a repository.")
          : tx("The team works in copies, which start from a commit."),
        without.length
          ? t("factory.setup.firstCommitWithout", { count, left: joined(without) })
          : t("factory.setup.firstCommit", { count }),
      ].join(" "),
      act: { label: tx("Choose Files…"), run: choose },
    });
  }
  if (agent && !agentInstalled)
    rows.push({
      id: "agent",
      icon: "warning",
      text: host ? tx`${agent} is not installed on ${host}` : tx`${agent} is not installed`,
      more: agentInstall
        ? host
          ? tx("It is installed for your user there. You sign in once in the browser.")
          : tx("It is installed for your user. You sign in once in the browser.")
        : tx("The team can't work without it. You can still read the project."),
      act: { label: tx("Another Agent…"), run: () => void executeAction("file.settings", AGENTS_PAGE) },
    });
  if (host)
    rows.push({
      id: "host",
      icon: "window",
      text: tx`On ${host} over SSH`,
      more: tx("The team lives there and goes on while this computer sleeps."),
    });
  const stack = stackLine(look);
  if (stack) rows.push({ id: "stack", icon: "check", text: stack });
  if (trackers.length) {
    const names = joined(trackers);
    const page = trackers.length === 1 ? TRACKER_PAGES[trackers[0]!] : undefined;
    rows.push(
      look.trackersSignedIn
        ? { id: "trackers", icon: "check", text: tx`${names}, signed in` }
        : {
            id: "trackers",
            icon: "warning",
            text: tx`${names}, not signed in`,
            more: tx("Without it the plan has no tickets. You can sign in later."),
            act: page ? { label: tx("Sign In…"), run: () => void executeAction("file.settings", page) } : undefined,
          },
    );
  }
  if (agent && agentInstalled) rows.push({ id: "agent", icon: "check", text: tx`${agent} is installed` });
  return rows;
}

/** Installs the agent; the words of what went wrong, `null` when it is there. */
async function install(look: SetupLook, request: RequestId): Promise<string | null> {
  try {
    const result = await call(commands.agentCliInstall(PROVIDER, look.agentInstall!, request));
    if (result.status === "installed") return null;
    return result.status === "nodeRequired"
      ? tx("Install Node.js with npm on the project host, then try again.")
      : tx`npm could not complete the operation (${result.code}).`;
  } catch (e) {
    if (isCancelled(e)) return "";
    if (e instanceof IpcError && e.kind === "alreadyExists")
      return tx("An installation for this agent is already running.");
    return e instanceof Error ? worded(e.message) : String(e);
  }
}

export function notNow(): void {
  const editor = maybeEditorService();
  putAway();
  void editor?.closeInput?.(BOARD);
}

/** The first page of the way to a factory. `external`: another tool runs the project, so there is nothing to begin. */
export function StartPage({ external = false }: { external?: boolean }) {
  const tx = useTx();
  const project = useProjectName();
  const { look, busy, error: refused } = useSetup();
  const asked = useAsked((s) => s.asked);
  const shown = usePaneShown();
  const [looked, setLooked] = useState(false);
  const [installing, setInstalling] = useState<RequestId | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedFiles | null>(null);
  const [files, setFiles] = useState<FirstCommitFile[] | null>(null);
  const main = useRef<HTMLButtonElement>(null);
  const looking = useRef<Promise<SetupLook | null>>(Promise.resolve(null));
  const running = useRef<RequestId | null>(null);

  const lookAgain = useCallback(() => {
    looking.current = lookAtProject().finally(() => setLooked(true));
    return looking.current;
  }, []);
  useEffect(() => {
    if (external) return;
    void lookAgain();
    // Something may have been installed or signed in to meanwhile.
    const again = () => void lookAgain();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [external, lookAgain]);
  // Leaving the page stops what it started.
  useEffect(
    () => () => {
      if (running.current !== null) void commands.cancelRequest(running.current);
      useSetup.setState({ error: null });
    },
    [],
  );

  const step = external ? "read" : stepOf(look);
  const seen = useRef(-1);
  useLayoutEffect(() => {
    if (!shown) return;
    const wanted = seen.current !== asked && asked > 0;
    seen.current = asked;
    if (!wanted && document.activeElement !== document.body) return;
    main.current?.focus({ preventScroll: true });
    // The popup the command was chosen in gives the focus back once it is gone.
    const later = requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(later);
  }, [asked, shown, step]);

  const firstCommit = async (): Promise<PickedFiles> => {
    if (picked) return picked;
    const all = await factoryClient().setupFirstCommit();
    return { files: all.filter((f) => f.wanted).map((f) => f.path), message: "Initial commit" };
  };

  const go = async () => {
    if (external || busy || working) return;
    setWorking(true);
    setProblem(null);
    try {
      const now = useSetup.getState().look ?? (await looking.current);
      const todo = stepOf(now);
      // The button said something else when it was pressed.
      if (todo !== step) return;
      let next = now;
      if (todo === "repository" || todo === "commit") {
        const { files: chosen, message } = await firstCommit();
        if (!(await makeRepository(chosen, message))) return;
        next = await lookAgain();
      }
      const then = stepOf(next);
      if (then === "repository" || then === "commit") return;
      if (then === "install" && next) {
        // Installed in the same go only when the page said that it is missing.
        if (!now?.agent || now.agentInstalled) return;
        const request = nextRequestId();
        running.current = request;
        setInstalling(request);
        const wrong = await install(next, request);
        if (running.current !== request) return;
        running.current = null;
        setInstalling(null);
        if (wrong !== null) return setProblem(wrong || null);
        await lookAgain();
      }
      await readOn();
    } catch (e) {
      setProblem(e instanceof Error ? worded(e.message) : String(e));
    } finally {
      setWorking(false);
    }
  };

  const choose = async () => {
    setProblem(null);
    try {
      setFiles(await factoryClient().setupFirstCommit());
    } catch (e) {
      setProblem(e instanceof Error ? worded(e.message) : String(e));
    }
  };

  const said = problem ?? (refused && worded(refused));
  const rows = look && !external ? rowsOf(look, picked, () => void choose()) : [];
  return (
    <section aria-label={tx`Make ${project} a factory`} className={styles.start}>
      <div className={styles.above} />
      <div className={styles.column}>
        <h1>{tx`Make ${project} a factory`}</h1>
        <p>
          {external
            ? tx("Another tool already runs this project. The factory can show its work, but it changes nothing.")
            : tx(
                "A team of agents reads the project and shows you a plan. Reading changes nothing, and nobody starts before you say so.",
              )}
        </p>
        <div className={styles.buttons}>
          {!external && (
            <Button
              ref={main}
              variant="primary"
              // Not `disabled`, which would drop the focus while it works.
              aria-disabled={working || busy || undefined}
              aria-keyshortcuts="Meta+Enter"
              data-setup-go=""
              onClick={() => void go()}
            >
              <span className={styles.label}>{installing === null ? labelOf(step, look) : tx("Installing…")}</span>
              <Kbd binding="Meta+Enter" className={styles.keys} />
            </Button>
          )}
          {installing === null ? (
            <Button ref={external ? main : undefined} variant="ghost" onClick={notNow}>
              Not Now
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => void commands.cancelRequest(installing)}>
              Cancel
            </Button>
          )}
        </div>
        {installing !== null && <ProgressBar value={null} aria-label={tx("Installing…")} />}
        {said && (
          <p role="alert" className={styles.failed}>
            {said}
          </p>
        )}
        {!external && !look && !looked && (
          <div className={styles.looking} aria-hidden="true">
            <i className={clsx(styles.wait, styles.long)} />
            <i className={clsx(styles.wait, styles.middle)} />
            <i className={clsx(styles.wait, styles.short)} />
          </div>
        )}
        {rows.length > 0 && (
          <ul aria-label={tx("What is here")} className={styles.here}>
            {rows.map((row) => (
              <li key={row.id} data-wrong={row.icon === "warning" || undefined}>
                <Icon name={row.icon} size={14} className={row.icon === "check" ? styles.ok : undefined} />
                <span>
                  {row.text}
                  {row.more && <small>{row.more}</small>}
                </span>
                {row.act && (
                  <button type="button" className={styles.link} onClick={row.act.run}>
                    {row.act.label}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {files && (
        <FilePickDialog
          title="First commit"
          confirm="Use These Files"
          before={picked}
          files={files.map((f) => ({
            path: f.path,
            label: f.folder && !f.path.endsWith("/") ? `${f.path}/` : f.path,
            note: f.why && worded(f.why),
            wanted: f.wanted,
            fixed: f.why === OWN_REPOSITORY,
          }))}
          onDone={(chosen) => {
            setFiles(null);
            if (chosen) setPicked(chosen);
          }}
        />
      )}
    </section>
  );
}
