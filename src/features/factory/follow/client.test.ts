import { expect, it } from "vitest";
import { IpcError, type IdeError } from "@/platform/ipc";
import { isOlderHost } from "./client";

const error = (kind: string, message: string) => new IpcError({ kind, message, data: null } as unknown as IdeError);
const UNKNOWN = "command factory_follow is not available remotely";

it("knows an older host by its words, also when the app has put its own around them", () => {
  expect(isOlderHost(error("protocol", UNKNOWN))).toBe(true);
  expect(isOlderHost(error("unavailable", `The server on atlas is older: ${UNKNOWN}. Update it.`))).toBe(true);
  expect(isOlderHost("Command factory_follow not found")).toBe(true);
});

it("takes nothing else for one", () => {
  expect(isOlderHost(error("notFound", "This project has no factory"))).toBe(false);
  expect(isOlderHost(error("unavailable", "The connection to atlas was lost"))).toBe(false);
  expect(isOlderHost(new Error("not available remotely"))).toBe(false);
});
