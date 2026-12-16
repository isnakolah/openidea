/** What is missing around a request, said once, with the press that fixes it. */
import { useMemo, useState } from "react";
import { tx } from "@/platform/i18n";
import type { HttpStepResult } from "@/platform/ipc";
import type { EndpointEntry } from "@/workbench/contributions";
import { Button, T } from "@/ui";
import { failed } from "../create";
import { openSetup } from "../open";
import { operationOf } from "../openapi";
import { useApi } from "../project";
import { useRowChanges } from "../rows";
import { useRuns } from "../runs";
import { seenFields } from "../seen";
import { restart, useKnown } from "../setupParts";
import { useTraces } from "../trace";
import { Banner, parts } from "./Parts";

const KEY = "openidea.api.told.v1";
const told = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};
/** Whether `what` was closed before, in this project. */
function useTold(what: string): [boolean, () => void] {
  const root = useApi((s) => s.root);
  const key = `${root}:${what}`;
  const [closed, setClosed] = useState<string | null>(null);
  return [
    closed === key || told().includes(key),
    () => {
      localStorage.setItem(KEY, JSON.stringify([...told(), key].slice(-100)));
      setClosed(key);
    },
  ];
}

/** The answer came, but not from an API whose SQL and log can be read. */
export function TraceNotice({ result }: { result: HttpStepResult }) {
  const trace = useTraces((s) => (result.traceId ? s.byId[result.traceId] : undefined));
  const known = useKnown();
  const [closed, close] = useTold("trace");
  if (closed || result.status === null || !trace || trace.lines !== null || known.setup?.trace === false) return null;
  const elsewhere = known.trace === "elsewhere";
  return (
    <div className={parts.notice}>
      <Banner
        tone="info"
        icon="info"
        actions={
          <>
            {known.config && (
              <Button size="small" variant="primary" onClick={() => void restart().catch(failed("Restart from Here"))}>
                {elsewhere ? "Restart from Here" : "Restart"}
              </Button>
            )}
            {(elsewhere || known.trace === "unsupported") && (
              <Button size="small" onClick={openSetup}>
                Show How to Add It
              </Button>
            )}
            <Button size="small" variant="ghost" onClick={close}>
              Not Now
            </Button>
          </>
        }
      >
        {elsewhere
          ? tx("SQL needs the API to be started from here.")
          : known.trace === "unsupported"
            ? tx("SQL needs a small change in the API: its log must name each request.")
            : tx("SQL needs the API to be restarted once.")}
      </Banner>
    </div>
  );
}

/** The first time a table is watched there is nothing to compare with. */
export function FirstSendNotice({ traceId }: { traceId: string | null }) {
  const rows = useRowChanges((s) => (traceId ? s.byTrace[traceId] : undefined));
  const [closed, close] = useTold("rows");
  if (closed || !rows || rows.compared || !rows.changes.length) return null;
  return (
    <div className={parts.notice}>
      <Banner
        tone="info"
        icon="info"
        actions={
          <Button size="small" onClick={close}>
            Got It
          </Button>
        }
      >
        <T>Only new values this time. From the next send you’ll see before and after.</T>
      </Banner>
    </div>
  );
}

/** Where the form's fields come from when no document describes them. */
export function SeenNote({ entry, asJson, onJson }: { entry: EndpointEntry; asJson: boolean; onJson: () => void }) {
  const openapi = useApi((s) => s.openapi);
  const runs = useRuns((s) => s.runs);
  const exchanges = useRuns((s) => s.exchanges);
  const seen = useMemo(() => seenFields(entry, runs, exchanges), [entry, runs, exchanges]);
  if (asJson || operationOf(openapi, entry.method, entry.url) || !/^(?:POST|PUT|PATCH)$/.test(entry.method))
    return null;
  return (
    <div className={parts.seen}>
      <span className={parts.muted}>
        {seen.requests === 0
          ? tx("No OpenAPI document describes this, so the form fills in as you use it.")
          : seen.requests === 1
            ? tx("Fields come from your last request. Nothing is marked required.")
            : tx`Fields come from your last ${seen.requests} requests. Nothing is marked required.`}
      </span>
      <Button size="small" onClick={onJson}>
        Edit as JSON
      </Button>
    </div>
  );
}
