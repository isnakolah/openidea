/** What runs on this machine, which local addresses answer, and a request of an environment to replay. */
import { call, commands } from "@/platform/ipc";
import type { AzLocalProbe, AzLocalSetup, AzReplayRequest } from "@/platform/ipc";

export const local = {
  setup: (): Promise<AzLocalSetup> => call(commands.azureLocalSetup()),
  probe: (urls: string[]): Promise<AzLocalProbe[]> => call(commands.azureLocalProbe(urls)),
  replayRequest: (env: string, operationId: string): Promise<AzReplayRequest> =>
    call(commands.azureReplayRequest(env, operationId)),
};
