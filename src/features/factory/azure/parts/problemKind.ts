/**
 * What kind of trouble a failed Azure read is, from what Azure answered, so that the page can say
 * it plainly and offer the way out: the VPN for a resource that answers only from the company
 * network, PIM for a missing role, `az login` for an ended sign-in. Pure.
 */

export type ProblemKind = "network" | "role" | "signIn" | "busy" | "other";

const SIGN_IN =
  /az login|AADSTS(70043|700082|50173|50078|50076)|refresh token has expired|interaction_required|not logged in|sign-in has ended/i;
const NETWORK =
  /network access policy|client ip address|ForbiddenByFirewall|firewall|public network access|IpAuthorization|ip address .* not allowed|private endpoint|privatelink|virtual network|vnet|AuthorizationFailure.*(network|ip)|ENOTFOUND|could not resolve host|connection timed out/i;
const BUSY = /\b429\b|too many requests|throttl/i;
const ROLE =
  /can't list its secrets|AuthorizationFailed|does not have authorization|not authorized|\bforbidden\b|insufficient privileges|access denied|permission|\b403\b|data role/i;

export function problemKind(message: string): ProblemKind {
  if (SIGN_IN.test(message)) return "signIn";
  if (NETWORK.test(message)) return "network";
  if (BUSY.test(message)) return "busy";
  if (ROLE.test(message)) return "role";
  return "other";
}

/** The resource a message names first, as `kvname: …` messages of this view start. */
export function resourceOf(message: string): string | null {
  const named = /^([A-Za-z0-9][\w.-]{2,62}):\s/.exec(message.trim());
  return named ? named[1]! : null;
}
