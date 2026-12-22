/** Files and pictures added to a message, recorded by the factory before it is sent. */
import { fromBase64 } from "@/platform/base64";
import { tx } from "@/platform/i18n";
import { call, commands, type Proof } from "@/platform/ipc";
import { invokeLocal } from "@/platform/tauriCore";
import type { TalkSent } from "@/workbench/contributions";
import { bytes } from "./format";

/** What the factory takes in one file (`ATTACHED` of `ops/factory.rs`). */
const MOST_BYTES = 25 * 1024 * 1024;
/** One read of a dropped file; the host gives at most this much at once. */
const PART = 1024 * 1024;

const tooLarge = (size: number) =>
  tx`It is ${bytes(size)}. A message takes files up to 25 MB: add a smaller one, or name its path.`;

const base64Of = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(String(reader.result).split(",")[1] ?? ""));
    reader.addEventListener("error", () => reject(new Error(reader.error?.message ?? tx("It can't be read."))));
    reader.readAsDataURL(file);
  });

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

/** What was added to `message`, as the factory keeps it. Throws with why something can't be sent. */
export async function recorded(message: Pick<TalkSent, "files" | "images">): Promise<Proof[]> {
  const proof: Proof[] = [];
  for (const [i, { name, mimeType, data }] of message.images.entries())
    // oxlint-disable-next-line no-await-in-loop -- one large file in memory at a time
    proof.push(await call(commands.factoryAttach(name ?? `picture-${i + 1}.${mimeType.split("/")[1] ?? "png"}`, data)));
  for (const path of message.files) {
    // oxlint-disable-next-line no-await-in-loop -- one large file in memory at a time
    const file = await readDropped(path);
    if (!file.size) throw new Error(tx("The file is empty."));
    // oxlint-disable-next-line no-await-in-loop -- as above
    proof.push(await call(commands.factoryAttach(path.split(/[\\/]/).pop() || path, await base64Of(file))));
  }
  return proof;
}
