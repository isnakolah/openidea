/** "Ask the Agent About This Request" in the browser's Network tool window: an editable draft for the agent. */
import { appendToComposer } from "./store";

/** The `arg` of `agents.askAboutNetworkRequest`. */
export interface NetworkRequestDraft {
  draft: string;
  /** Files to reference (absolute, 1-based line): the code that handled the request. */
  paths?: { path: string; line?: number }[];
}

export function isNetworkRequestDraft(arg: unknown): arg is NetworkRequestDraft {
  const a = arg as Partial<NetworkRequestDraft> | null;
  return !!a && typeof a.draft === "string" && (a.paths === undefined || Array.isArray(a.paths));
}

/** Appends the request to the agent message typed last and opens it; the user reviews it and sends it. */
export function askAboutNetworkRequest(request: NetworkRequestDraft): void {
  const targets = (request.paths ?? []).map((p) => ({
    path: p.path,
    lines: p.line ? { from: p.line, to: p.line } : undefined,
  }));
  appendToComposer((mentions) => [request.draft, mentions.join(" ")].filter(Boolean).join("\n\n"), targets);
}
