/** Other machines among the kinds of New Project. */
import { call, commands, type RemoteTarget } from "@/platform/ipc";
import { isRemoteWindow } from "@/platform/remote";
import { isWebMode } from "@/platform/webBridge";
import { registerProjectKind, REMOTE_KIND } from "@/workbench/contributions";
import { RemotePane } from "./RemotePane";

type Via = RemoteTarget["kind"];

const KINDS: {
  via: Via;
  id: string;
  label: string;
  icon: string;
  keywords: string[];
  offered?: () => boolean | Promise<boolean>;
}[] = [
  { via: "ssh", id: REMOTE_KIND, label: "SSH", icon: "remote", keywords: ["remote development", "server", "host"] },
  {
    via: "iroh",
    id: "remote.iroh",
    label: "P2P (iroh)",
    icon: "remote",
    keywords: ["remote development", "server", "host", "pair"],
    offered: () => !isWebMode(),
  },
  {
    via: "wsl",
    id: "remote.wsl",
    label: "WSL",
    icon: "remote",
    keywords: ["remote development", "windows", "linux"],
    // Without a distribution (or WSL at all) there is nothing to open.
    offered: async () => (await call(commands.wslDistros())).length > 0,
  },
  {
    via: "devContainer",
    id: "remote.devContainer",
    label: "Dev Container",
    icon: "docker-devcontainer",
    keywords: ["remote development", "docker"],
    offered: () => !isRemoteWindow() && !isWebMode(),
  },
];

export function registerRemoteKinds(): () => void {
  const offs = KINDS.map(({ via, ...kind }, i) =>
    registerProjectKind({ ...kind, group: "Remote", order: 30 + i, component: () => <RemotePane via={via} /> }),
  );
  return () => offs.forEach((off) => off());
}
