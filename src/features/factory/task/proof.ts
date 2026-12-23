/** Recorded evidence, read once per window. */
import { useEffect, useState } from "react";
import { create } from "zustand";
import type { FactoryProofData, Proof } from "@/platform/ipc";
import { factoryClient } from "../client";
import { worded } from "../shared/hostWords";

/** The evidence that was asked for: its check brings it into view once, then this is `null` again. */
export const usePickedProof = create<{ digest: string | null }>(() => ({ digest: null }));

export type Loaded<T> = { state: "loading" } | { state: "ready"; data: T } | { state: "failed"; why: string };

/** Reads with `read` whenever `key` changes; nothing while it is `null`. */
export function useRead<T>(key: string | null, read: () => Promise<T>): Loaded<T> {
  const [result, setResult] = useState<{ key: string; loaded: Loaded<T> } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    read().then(
      (data) => live && setResult({ key, loaded: { state: "ready", data } }),
      (e: unknown) =>
        live &&
        setResult({ key, loaded: { state: "failed", why: worded(e instanceof Error ? e.message : String(e)) } }),
    );
    return () => {
      live = false;
    };
    // `key` names what `read` reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return result && result.key === key ? result.loaded : { state: "loading" };
}

/** Pictures are kept: the same candidate is drawn in several places. */
const kept = new Map<string, Promise<FactoryProofData>>();
const KEEP = 40;

export function readProof(digest: string): Promise<FactoryProofData> {
  const known = kept.get(digest);
  if (known) return known;
  const read = factoryClient().proof(digest);
  kept.set(digest, read);
  read.catch(() => kept.delete(digest));
  if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return read;
}

export const useProof = (proof: Proof | undefined): Loaded<FactoryProofData> =>
  useRead(proof?.available ? proof.digest : null, () => readProof(proof!.digest));

/** The address an `img` or `video` shows it from; `null` when it is text or something else. */
export function mediaSource(data: FactoryProofData): { type: "image" | "video"; src: string } | null {
  const type = data.mime.startsWith("video/") ? "video" : data.mime.startsWith("image/") ? "image" : null;
  if (type && data.base64) return { type, src: `data:${data.mime};base64,${data.base64}` };
  // An SVG is text; as an image source it runs no scripts and loads nothing.
  if (data.text?.startsWith("<svg "))
    return { type: "image", src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(data.text)}` };
  return null;
}
