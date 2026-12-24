/**
 * Picks the ticket a session is grouped under: the one its branch names, tickets of other
 * sessions, what registered ticket search providers find for the typed text, or a typed key
 * (`CRT-123`). The session header's Ticket ▾ and Sessions' Group under ticket… use it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentTask } from "@/bindings";
import { useTx } from "@/platform/i18n";
import { jiraStage } from "@/platform/jiraStatus";
import { useProjectWorkflow } from "@/platform/projectWorkflow";
import { Popup, Select, SelectListbox, type PopupAnchor, type SelectOption } from "@/ui";
import { useTicketSearchProviders, type TicketSearchResult } from "@/workbench/contributions";
import { useAgents } from "../store";
import { branchTicket, recentTicketKeys, ticketKeyOf, ticketOf } from "./workflowModel";
import styles from "./Sessions.module.css";

/** The value of No ticket among the options. */
export const NO_TICKET = "";
const INVALID = "\u0000invalid";
const SEARCH_DELAY_MS = 200;

/** What the providers found for the text typed so far, newest query only. */
function useTicketSearch(): { results: TicketSearchResult[]; search: (query: string) => void } {
  const providers = useTicketSearchProviders((s) => s.providers);
  const [results, setResults] = useState<TicketSearchResult[]>([]);
  const pending = useRef<{ timer?: ReturnType<typeof setTimeout>; abort?: AbortController }>({});
  useEffect(
    () => () => {
      clearTimeout(pending.current.timer);
      pending.current.abort?.abort();
    },
    [],
  );
  const search = (query: string) => {
    clearTimeout(pending.current.timer);
    pending.current.abort?.abort();
    const q = query.trim();
    if (!q || !providers.size) return setResults([]);
    const abort = new AbortController();
    pending.current = {
      abort,
      timer: setTimeout(() => {
        void Promise.allSettled([...providers.values()].map((p) => p.search(q, abort.signal))).then((all) => {
          if (abort.signal.aborted) return;
          const seen = new Set<string>();
          setResults(
            all
              .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
              .filter((r) => !seen.has(r.key) && !!seen.add(r.key)),
          );
        });
      }, SEARCH_DELAY_MS),
    };
  };
  return { results, search };
}

/** The options of `task`'s ticket picker, and the search that adds to them as the user types. */
function useTicketOptions(task: AgentTask) {
  const tx = useTx();
  const tasks = useAgents((s) => s.tasks);
  const { results, search } = useTicketSearch();
  const [query, setQuery] = useState("");
  const typed = ticketKeyOf(query);
  const current = ticketOf(task);
  const suggested = branchTicket(task);
  const options = useMemo(() => {
    const recent = recentTicketKeys(tasks.values(), task.id).filter((k) => k !== suggested);
    const offered = new Set([suggested, ...recent]);
    const found = results.filter((r) => !offered.has(r.key));
    const out: SelectOption[] = [{ value: NO_TICKET, label: "No ticket" }];
    const section = (id: string, label: string) => out.push({ value: `\u0000${id}`, label, section: true });
    if (suggested) {
      section("suggested", "From the branch");
      out.push({
        value: suggested,
        label: suggested,
        verbatim: true,
        detail: task.branch ?? undefined,
        verbatimDetail: true,
      });
    }
    if (recent.length) {
      section("recent", "Other sessions");
      for (const key of recent) out.push({ value: key, label: key, verbatim: true });
    }
    if (found.length) {
      section("found", "Search results");
      for (const r of found)
        out.push({
          value: r.key,
          label: r.key,
          verbatim: true,
          detail: r.summary || undefined,
          verbatimDetail: true,
          status: r.status ? { kind: jiraStage({ name: r.status, category: r.category }), label: r.status } : undefined,
          // Found for the typed text, which may be in the summary only.
          keywords: r.summary ?? undefined,
        });
    }
    // A current ticket no list names still shows as chosen.
    if (current && !out.some((o) => o.value === current))
      out.splice(1, 0, { value: current, label: current, verbatim: true });
    // A typed key comes first, so Enter takes it rather than a longer key it also matches.
    if (typed && !out.some((o) => o.value === typed))
      out.unshift({ value: typed, label: typed, verbatim: true, detail: tx("Typed key"), icon: "plus" });
    return out;
  }, [tasks, task.id, task.branch, suggested, current, results, typed, tx]);
  // Text that isn't a key says what a key looks like.
  const customOption = typed
    ? undefined
    : (): SelectOption => ({ value: INVALID, label: "Type a key such as CRT-123", disabled: true });
  const onQueryChange = (text: string) => {
    setQuery(text);
    search(text);
  };
  return { options, current: current ?? NO_TICKET, customOption, search: onQueryChange };
}

const keyOfChoice = (value: string) => (value === NO_TICKET ? null : ticketKeyOf(value));

/** The session header's Ticket ▾. */
export function TicketSelect({ task, onChoose }: { task: AgentTask; onChoose: (key: string | null) => void }) {
  const tx = useTx();
  const { options, current, customOption, search } = useTicketOptions(task);
  // A review of someone's pull request without a ticket sits in the workflow's review group.
  const reviewGroup = useProjectWorkflow((s) => s.workflow?.review?.group?.trim() || null);
  const group = current === NO_TICKET && task.workflow?.tag === "review" ? reviewGroup : null;
  return (
    <Select
      variant="ghost"
      aria-label="Ticket"
      title={tx("Group this chat under a ticket")}
      value={current}
      options={options}
      searchable
      customOption={customOption}
      onQueryChange={search}
      renderValue={() => (current === NO_TICKET ? (group ?? tx("No ticket")) : current)}
      onChange={(value) => {
        if (value !== INVALID) onChoose(keyOfChoice(value));
      }}
    />
  );
}

/** Group under ticket… › Other Ticket…: the picker next to the row it was asked for. */
export function TicketPickerPopup({
  task,
  anchor,
  onChoose,
  onClose,
}: {
  task: AgentTask;
  anchor: PopupAnchor;
  onChoose: (key: string | null) => void;
  onClose: () => void;
}) {
  const tx = useTx();
  const { options, current, customOption, search } = useTicketOptions(task);
  return (
    <Popup open anchor={anchor} placement="right-start" onClose={onClose} aria-label={tx("Group under Ticket")}>
      <div className={styles.ticketPicker}>
        <SelectListbox
          value={current}
          options={options}
          searchable
          searchLabel={tx("Ticket key or search")}
          customOption={customOption}
          onQueryChange={search}
          aria-label="Ticket"
          onChoose={(value) => {
            if (value === INVALID) return;
            onChoose(keyOfChoice(value));
            onClose();
          }}
        />
      </div>
    </Popup>
  );
}
