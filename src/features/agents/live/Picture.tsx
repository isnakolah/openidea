/** A screenshot a call brought back, fitted into the room there is. */
import { useLayoutEffect, useRef } from "react";
import type { AgentImage } from "@/bindings";
import { fromBase64 } from "@/platform/base64";
import { useTx } from "@/platform/i18n";
import { imageSrc } from "../imageActions";
import styles from "./Live.module.css";

export function Picture({ image }: { image: AgentImage }) {
  const tx = useTx();
  const element = useRef<HTMLImageElement>(null);
  const { data, mimeType } = image;
  // Megabytes of text in `src` would go through every render.
  useLayoutEffect(() => {
    const img = element.current!;
    let url: string;
    try {
      url = URL.createObjectURL(new Blob([fromBase64(data) as Uint8Array<ArrayBuffer>], { type: mimeType }));
    } catch {
      img.src = imageSrc({ data, mimeType, name: null });
      return;
    }
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [data, mimeType]);
  return (
    <img ref={element} className={styles.picture} alt={image.name ?? tx("Screenshot of the page")} draggable={false} />
  );
}
