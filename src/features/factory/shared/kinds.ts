/** The kinds of software a factory can build, for every menu that offers them. */
import { useEffect, useState } from "react";
import type { FactoryKind } from "@/platform/ipc";
import type { SelectOption } from "@/ui";
import { factoryClient } from "../client";

const ask = async () => factoryClient().kinds();

/** The product's own and those the project describes; empty until the host has said them. */
export function useKinds(): readonly FactoryKind[] {
  const [kinds, setKinds] = useState<readonly FactoryKind[]>([]);
  useEffect(() => {
    let live = true;
    void ask().then(
      (all) => live && setKinds(all),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  return kinds;
}

export const kindOptions = (kinds: readonly FactoryKind[]): SelectOption[] =>
  kinds.map((k) => ({ value: k.id, label: k.title }));
