/** What every pane does with the native page: keep it over its place, and show a picture of it while it is covered. */
import { useEffect, useLayoutEffect, useState } from "react";
import { useProject } from "@/platform/project";
import { clampZoom } from "@/platform/zoom";
import { browserNative } from "./native";

/** Keeps the native view over `placeholder`: position, size, corners, zoom and whether it shows. */
export function useNativeFrame(view: number | null, placeholder: HTMLElement | null, visible: boolean) {
  const zoom = useProject((s) => clampZoom(s.settings?.appearance?.zoom) / 100);
  useLayoutEffect(() => {
    if (view === null || !placeholder) return;
    let frame = 0;
    let last = "";
    const sync = () => {
      frame = 0;
      const r = placeholder.getBoundingClientRect();
      const shown = visible && r.width > 0 && r.height > 0 && placeholder.isConnected;
      const radius = parseFloat(getComputedStyle(placeholder).borderTopLeftRadius) || 0;
      const key = `${r.left},${r.top},${r.width},${r.height},${radius},${zoom},${shown}`;
      if (key === last) return;
      last = key;
      void browserNative
        .setFrame(view, { x: r.left, y: r.top, width: r.width, height: r.height, radius, zoom }, shown)
        .catch(() => {});
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync);
    };
    sync();
    const resize = new ResizeObserver(schedule);
    resize.observe(placeholder);
    resize.observe(document.documentElement);
    window.addEventListener("resize", schedule);
    // Splitters and tool windows move the pane without resizing it.
    const moves = setInterval(schedule, 250);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener("resize", schedule);
      clearInterval(moves);
      // Hidden where it was: a tab behind the selected one keeps its size, so Claude can go on in it.
      const r = placeholder.getBoundingClientRect();
      void browserNative
        .setFrame(view, { x: r.left, y: r.top, width: r.width, height: r.height, zoom }, false)
        .catch(() => {});
    };
  }, [view, placeholder, visible, zoom]);
}

/** The page as a picture while it is hidden for an overlay. */
export function useStill(view: number | null, covered: boolean) {
  const [still, setStill] = useState<{ view: number; src: string } | null>(null);
  useEffect(() => {
    if (!covered || view === null) return;
    let live = true;
    void browserNative
      .snapshot(view, false)
      .then((data) => live && setStill({ view, src: `data:image/jpeg;base64,${data}` }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [covered, view]);
  return covered && still?.view === view ? still.src : null;
}
