import { executeAction } from "@/platform/actions";
import { useTx } from "@/platform/i18n";
import { isOpenable, openExternalUrl } from "@/platform/openUrl";
import { isAbsolutePath } from "@/platform/paths";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { editorService } from "@/workbench/contributions";
import { createElement, Fragment, type MouseEvent, type ReactNode } from "react";
import type { FileRef, PrLink, Target } from "./data";
import styles from "./WorkflowCards.module.css";

const DEFAULT_JIRA = "https://jira.example.com";

/** `path` in the session's checkout `cwd`, unless it is absolute already. */
export function resolvePath(cwd: string, path: string): string {
  if (isAbsolutePath(path) || !cwd) return path;
  return `${cwd.replace(/[\\/]+$/, "")}/${path.replace(/^\.\//, "")}`;
}

/** Opens a card's file reference: the file at its line, or a folder in the Project view. */
export function openFileRef(cwd: string, file: FileRef): void {
  const path = resolvePath(cwd, file.path);
  if (/[\\/]$/.test(path)) {
    void executeAction("navigate.selectInProjectView", path.replace(/[\\/]+$/, ""));
    return;
  }
  const selection = file.line ? { line: file.line - 1, col: 0 } : undefined;
  void editorService().openFile(path, { selection, focus: true });
}

/** `path:line` as a card shows it: the file name and line, the whole path in the tooltip. */
export function fileRefLabel(file: FileRef): string {
  const trimmed = file.path.replace(/[\\/]+$/, "");
  const slash = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  const name = trimmed.slice(slash + 1) + (trimmed.length < file.path.length ? "/" : "");
  return file.line ? `${name}:${file.line}` : name;
}

export function FileLink({ cwd, file: ref, onOpen }: { cwd: string; file: FileRef; onOpen?: () => void }) {
  const t = useTx();
  const file = ref.line ? `${ref.path}:${ref.line}` : ref.path;
  return (
    <button
      type="button"
      className={styles.link}
      title={file}
      aria-label={t`Open ${file}`}
      onClick={() => {
        onOpen?.();
        openFileRef(cwd, ref);
      }}
    >
      {fileRefLabel(ref)}
    </button>
  );
}

function openWeb(e: MouseEvent, url: string) {
  e.preventDefault();
  void openExternalUrl(url);
}

export function WebLink({ url, children, label }: { url: string; children: ReactNode; label?: string }) {
  if (!isOpenable(url)) return <span className={styles.code}>{children}</span>;
  return (
    <a className={styles.link} href={url} title={url} aria-label={label} onClick={(e) => openWeb(e, url)}>
      {children}
    </a>
  );
}

/** A link to an issue (`<jira base_url>/browse/<KEY>`) that opens its ticket tab in the editor. */
export function TicketLink({ ticketKey }: { ticketKey: string }) {
  const base = useProjectWorkflow((s) => s.workflow?.jira?.baseUrl) || DEFAULT_JIRA;
  const url = `${base.replace(/\/+$/, "")}/browse/${encodeURIComponent(ticketKey)}`;
  return (
    <a
      className={styles.link}
      href={url}
      title={url}
      onClick={(e) => {
        e.preventDefault();
        void executeAction("jira.ticket.open", { key: ticketKey, url });
      }}
    >
      {ticketKey}
    </a>
  );
}

/** The action that opens an Azure DevOps pull request's tab (the azure-devops feature's). */
const OPEN_ADO_PR = "azureDevOps.pullRequest.open";

/** A pull request link: its tab in the editor when the IDE can open it, else its page. */
export function PrLinkView({ pr }: { pr: PrLink }) {
  const t = useTx();
  const text = t`PR ${pr.id}`;
  const open = (e: MouseEvent) => {
    e.preventDefault();
    void executeAction(OPEN_ADO_PR, { id: pr.id, url: pr.url ?? null }).then((done) => {
      if (!done && pr.url) void openExternalUrl(pr.url);
    });
  };
  if (pr.url && !isOpenable(pr.url)) return <span className={styles.code}>{text}</span>;
  return (
    <a className={styles.link} href={pr.url} title={pr.url} onClick={open}>
      {text}
    </a>
  );
}

export function TargetLink({
  cwd,
  target,
  children,
  label,
}: {
  cwd: string;
  target: Target;
  children?: ReactNode;
  label?: string;
}) {
  if ("url" in target)
    return (
      <WebLink url={target.url} label={label}>
        {children ?? target.url}
      </WebLink>
    );
  if (children === undefined) return <FileLink cwd={cwd} file={target.file} />;
  return (
    <button
      type="button"
      className={styles.link}
      aria-label={label}
      title={target.file.path}
      onClick={() => openFileRef(cwd, target.file)}
    >
      {children}
    </button>
  );
}

const SLOT_MARK = "⁣";
const SLOT = /⁣(\w+)⁣/;

/** A stand-in for a link in translated text; {@link withSlots} puts the link in its place. */
export const slot = (name: string) => `${SLOT_MARK}${name}${SLOT_MARK}`;

/** Translated `text` with each {@link slot} replaced by its node. */
export function withSlots(text: string, nodes: Record<string, ReactNode>): ReactNode {
  const parts = text.split(SLOT).map((part, i) => (i % 2 ? (nodes[part] ?? null) : part));
  // Children as arguments: a fixed sequence, so no keys.
  return createElement(Fragment, null, ...parts);
}
