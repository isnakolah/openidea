/** From a line or a folder of a repository to where it can be read: its folder on this computer, else its page. */
import { executeAction } from "@/platform/actions";
import { openExternalUrl } from "@/platform/openUrl";
import { useProject } from "@/platform/project";
import { editorService } from "@/workbench/contributions";
import { noFolder } from "../../shared/noFolder";
import type { NetworkRepository } from "../../shared/networkTypes";
import { folderOfRepository } from "../../shared/repositoryFolder";
import type { WithRepositories } from "../../shared/repositoryTypes";
import { useFactory } from "../../store";
import { summaryOf } from "./model";

type Remote = Pick<NetworkRepository, "id" | "remote">;

/** `remote` has neither scheme nor the "_git" of Azure DevOps when it comes from the network. */
function pageOfRemote(remote: string): string | null {
  const bare = remote.replace(/^https?:\/\//i, "").replace(/^[^/@]*@/, "");
  const [host = "", ...path] = bare.split("/").filter(Boolean);
  if (host === "dev.azure.com") {
    const [org, project, repository] = path.filter((part) => part !== "_git");
    return repository ? `https://${host}/${org}/${project}/_git/${repository}` : null;
  }
  return host === "github.com" && path.length === 2 ? `https://${host}/${path.join("/")}` : null;
}

/** The repository's own page, where its host is one we know. */
export const webPage = (r: Remote, factory: WithRepositories | null | undefined): string | null =>
  (factory && summaryOf(factory, r.id)?.webUrl) || (r.remote ? pageOfRemote(r.remote) : null);

export const hostName = (page: string): string | null =>
  /^https:\/\/(?:dev\.azure\.com|[^/]+\.visualstudio\.com)\//.test(page)
    ? "Azure DevOps"
    : page.startsWith("https://github.com/")
      ? "GitHub"
      : null;

export interface InRepository {
  /** From the top of the repository; a folder ends with "/". */
  path: string;
  /** From 0, as the network has it. */
  line?: number;
  commit?: string | null;
}

export function webPlace(page: string, { path, line, commit }: InRepository): string | null {
  const parts = path.replace(/\/$/, "").split("/").map(encodeURIComponent).join("/");
  const at = line === undefined ? null : line + 1;
  switch (hostName(page)) {
    case "Azure DevOps": {
      const version = commit ? `&version=GC${commit}` : "";
      const lines = at === null ? "" : `&line=${at}&lineEnd=${at + 1}&lineStartColumn=1&lineEndColumn=1`;
      return `${page}?path=/${parts}${version}${lines}`;
    }
    case "GitHub":
      return `${page}/${path.endsWith("/") ? "tree" : "blob"}/${commit || "HEAD"}/${parts}${at === null ? "" : `#L${at}`}`;
    default:
      return null;
  }
}

const joinedTo = (root: string, path: string) => `${root.replace(/[\\/]$/, "")}/${path.replace(/\/$/, "")}`;

/** Opens it in the editor; a folder is shown in the Project window. What is not here opens on its host. */
export async function openInRepository(r: Pick<NetworkRepository, "id" | "name" | "remote">, at: InRepository) {
  const { root, away } = folderOfRepository(r.id);
  const isFolder = at.path.endsWith("/");
  if (root !== null && !isFolder) {
    const selection = at.line === undefined ? {} : { selection: { line: at.line, col: 0 } };
    return editorService().openFile(joinedTo(root, at.path), { ...selection, focus: true });
  }
  if (root !== null && !away && useProject.getState().project)
    return void (await executeAction("project.reveal", joinedTo(root, at.path)));
  const page = webPage(r, useFactory.getState().factory);
  const url = page && webPlace(page, at);
  if (url) return void openExternalUrl(url);
  noFolder(r.name);
}
