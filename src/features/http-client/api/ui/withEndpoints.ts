import { createElement, useEffect, type ComponentType } from "react";
import { useProject } from "@/platform/project";
import { lazyComponent } from "@/ui";
import { refreshEndpoints, useEndpoints } from "../../endpointsWindow/store";

/** A tab that is restored, or opened from a chat, needs the endpoints though their window was never shown. */
export function withEndpoints<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const View = lazyComponent(load) as ComponentType<P>;
  return function ApiView(props: P) {
    const root = useProject((s) => s.project?.root);
    useEffect(() => {
      const { loaded, loading } = useEndpoints.getState();
      if (root && !loaded && !loading) void refreshEndpoints();
    }, [root]);
    return createElement(View, props);
  };
}
