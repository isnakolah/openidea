/** What the host tells of a task that was divided. */
import type { Parts } from "@/platform/ipc";

export type { Parts } from "@/platform/ipc";

/** What of a card says that it is a sub-task, or that it has some. */
export type InParts = { partOf?: number | null; parts?: Parts | null };

/** What of a Jira ticket on the board says the same: the key of the ticket it is a sub-task of. */
export type UnderTicket = { parent?: string | null };
