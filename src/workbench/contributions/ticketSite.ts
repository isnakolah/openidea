/**
 * The Jira site that ticket keys link to: the project's own (`[jira] base_url` of `.openidea/workflow.toml`),
 * else the one the person is signed in to, which the Jira feature reads. With neither, a key is plain text.
 */
import { useEffect } from "react";
import { create } from "zustand";
import { useProjectWorkflow } from "@/platform/projectWorkflow";

type ReadSite = () => Promise<string | null>;

/** `account`: the site of the person's sign-in; `undefined` until it is read, which the first key without a project's site asks for. */
const useAccountSite = create<{ read: ReadSite | null; account: string | null | undefined }>(() => ({
  read: null,
  account: undefined,
}));

/** Counts what was forgotten: an answer from before then is dropped. */
let turn = 0;
let reading = -1;

export function provideAccountTicketSite(read: ReadSite): () => void {
  forgetAccountTicketSite();
  useAccountSite.setState({ read });
  return () => {
    if (useAccountSite.getState().read !== read) return;
    forgetAccountTicketSite();
    useAccountSite.setState({ read: null });
  };
}

/** The person signed in or out, or the project changed: the site is read again when a key needs it. */
export function forgetAccountTicketSite(): void {
  turn++;
  useAccountSite.setState({ account: undefined });
}

async function readAccount(read: ReadSite) {
  if (reading === turn) return;
  const mine = (reading = turn);
  const account = await read().catch(() => null);
  if (mine === turn) useAccountSite.setState({ account });
}

/** The site without a trailing slash; `null` when none is known. */
export function useTicketSite(): string | null {
  const project = useProjectWorkflow((s) => s.workflow?.jira?.baseUrl?.trim() || null);
  const { read, account } = useAccountSite();
  const wanted = project === null && account === undefined ? read : null;
  useEffect(() => {
    if (wanted) void readAccount(wanted);
  }, [wanted]);
  return (project ?? account)?.replace(/\/+$/, "") || null;
}

/** The address of the ticket `key` on `site`; `null` without a site. */
export const ticketAddress = (site: string | null, key: string): string | null =>
  site ? `${site.replace(/\/+$/, "")}/browse/${encodeURIComponent(key)}` : null;
