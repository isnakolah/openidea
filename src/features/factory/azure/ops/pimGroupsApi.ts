/**
 * PIM for Groups through Microsoft Graph with the IDE's own sign-in. Activate and deactivate write
 * to Azure (`az` can't): call them only from a confirmation that shows the exact request.
 */
import { call, commands } from "@/platform/ipc";
import type { AzPimGroupDone, AzPimGroups, RequestId } from "@/platform/ipc";

export const pimGroupsApi = {
  /** Eligible and active memberships; `signedIn: false` until the person signed in for them. */
  groups: (): Promise<AzPimGroups> => call(commands.azurePimGroups()),
  /** Opens the web browser; ends when it came back. Cancellable. Resolves with the account. */
  signIn: (requestId: RequestId): Promise<string> => call(commands.azurePimGroupsSignIn(requestId)),
  signOut: (): Promise<null> => call(commands.azurePimGroupsSignOut()),
  activate: (groupId: string, accessId: string, hours: number, justification: string): Promise<AzPimGroupDone> =>
    call(commands.azurePimGroupActivate(groupId, accessId, hours, justification)),
  deactivate: (groupId: string, accessId: string, justification: string | null): Promise<AzPimGroupDone> =>
    call(commands.azurePimGroupDeactivate(groupId, accessId, justification)),
};
