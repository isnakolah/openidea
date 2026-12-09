/**
 * Terminals this window let go of without ending them when it moved to another project. The backend
 * keeps a checkout's terminals running while the window shows another checkout of the project, so a
 * saved tab reattaches to them when the window comes back; a real close ends them there.
 */
const kept = new Set<number>();

export function keepTerminal(id: number | null | undefined) {
  if (id != null) kept.add(id);
}

/** Whether terminal `id` was let go of by this window and may still be running. */
export function wasKept(id: number | null | undefined): boolean {
  return id != null && kept.has(id);
}
