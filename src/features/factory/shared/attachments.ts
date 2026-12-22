/** Files and pictures added to a message that is still being written, kept by its box like the draft. */
import { create } from "zustand";
import { fromBase64 } from "@/platform/base64";
import { tx } from "@/platform/i18n";
import { call, commands, isTauri, type Proof } from "@/platform/ipc";
import { invokeLocal } from "@/platform/tauriCore";
import { bytes } from "./format";

/** What the factory takes in one file (`ATTACHED` of `ops/factory.rs`). */
export const MOST_BYTES = 25 * 1024 * 1024;
/** One read of a dropped file; the host gives at most this much at once. */
const PART = 1024 * 1024;

export interface Added {
  key: number;
  name: string;
  /** What it became; `null` while it is on its way or when it was refused. */
  proof: Proof | null;
  /** Why it can't be sent. */
  why: string | null;
}

export const useAdded = create<{ by: Readonly<Record<string, readonly Added[]>> }>(() => ({ by: {} }));

const NONE: readonly Added[] = [];
export const addedTo = (place: string) => useAdded.getState().by[place] ?? NONE;

const change = (place: string, to: (list: readonly Added[]) => readonly Added[]) =>
  useAdded.setState((s) => ({ by: { ...s.by, [place]: to(s.by[place] ?? NONE) } }));

export const removeAdded = (place: string, keys: readonly number[]) =>
  change(place, (list) => list.filter((a) => !keys.includes(a.key)));

const tooLarge = (size: number) =>
  tx`It is ${bytes(size)}. A message takes files up to 25 MB: add a smaller one, or name its path.`;

const base64Of = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""));
    reader.addEventListener("error", () => reject(new Error(reader.error?.message ?? tx("It can't be read."))));
    reader.readAsDataURL(file);
  });

let last = 0;

async function add(place: string, name: string, read: () => Promise<Blob>): Promise<void> {
  const key = ++last;
  change(place, (list) => [...list, { key, name, proof: null, why: null }]);
  const settle = (to: Partial<Added>) =>
    change(place, (list) => list.map((a) => (a.key === key ? { ...a, ...to } : a)));
  try {
    if (!isTauri()) throw new Error(tx("Files can be added in the desktop app."));
    const file = await read();
    if (file.size > MOST_BYTES) throw new Error(tooLarge(file.size));
    if (!file.size) throw new Error(tx("The file is empty."));
    settle({ proof: await call(commands.factoryAttach(name, await base64Of(file))) });
  } catch (e) {
    settle({ why: e instanceof Error ? e.message : String(e) });
  }
}

/** Adds picked or pasted files, one after the other: each may be large. */
export async function addFiles(place: string, files: readonly File[]): Promise<void> {
  for (const [i, file] of files.entries())
    // oxlint-disable-next-line no-await-in-loop -- one large file in memory at a time
    await add(place, file.name || `picture-${i + 1}.png`, async () => file);
}

/** A file of this computer that was dropped from outside the window. */
async function readDropped(path: string): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (;;) {
    // oxlint-disable-next-line no-await-in-loop -- the parts come in order
    const part = await invokeLocal<{ data: string; total: number }>("fs_read_range", { path, offset: at, len: PART });
    if (part.total > MOST_BYTES) throw new Error(tooLarge(part.total));
    const some = fromBase64(part.data) as Uint8Array<ArrayBuffer>;
    parts.push(some);
    at += some.length;
    if (!some.length || at >= part.total) return new Blob(parts);
  }
}

export async function addDropped(place: string, paths: readonly string[]): Promise<void> {
  for (const path of paths)
    // oxlint-disable-next-line no-await-in-loop -- one large file in memory at a time
    await add(place, path.split(/[\\/]/).pop() || path, () => readDropped(path));
}
