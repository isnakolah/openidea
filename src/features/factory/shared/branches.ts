/** The branches the factory's own repository can be worked on from. */
import { useEffect, useState } from "react";
import type { FactoryBranches } from "@/platform/ipc";
import { factoryClient } from "../client";

const ask = async () => factoryClient().branches();

/** As they are when the field opens; `null` until the host has said them. */
export function useBranches(): FactoryBranches | null {
  const [found, setFound] = useState<FactoryBranches | null>(null);
  useEffect(() => {
    let live = true;
    void ask().then(
      (all) => live && setFound(all),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return found;
}
