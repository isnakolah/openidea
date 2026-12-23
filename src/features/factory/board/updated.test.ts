import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { tableForTwo } from "../sample/table";
import { useFactory } from "../store";
import { keepUpdatedSaid } from "./updated";

const { notify, openExternalUrl, upgraded } = vi.hoisted(() => ({
  notify: vi.fn(),
  openExternalUrl: vi.fn(() => Promise.resolve()),
  upgraded: vi.fn<() => Promise<string | null>>(),
}));
vi.mock("@/workbench/contributions", async (original) => ({
  ...(await original<object>()),
  notifications: () => ({ notify, expire: vi.fn() }),
}));
vi.mock("@/platform/openUrl", async (original) => ({ ...(await original<object>()), openExternalUrl }));
vi.mock("../client", () => ({ factoryClient: () => ({ upgraded }) }));

const COPY = "/data/orders/factory.format1.sqlite3";
const factory = tableForTwo();
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  upgraded.mockResolvedValueOnce(COPY).mockResolvedValue(null);
  useFactory.setState({ factory: undefined });
  stop = keepUpdatedSaid();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

const settled = () => vi.advanceTimersByTimeAsync(2000);

it("says once where the copy is and what is new", async () => {
  useFactory.setState({ factory });
  useFactory.setState({ factory: { ...factory, revision: factory.revision + 1 } });
  await settled();
  expect(upgraded).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(1);
  const said = notify.mock.calls[0]![0];
  expect(said).toMatchObject({ level: "info", system: false, verbatim: true });
  expect(said.title).toBe("This factory was updated. A copy of its record from before is kept.");
  expect(said.body).toContain("Committer");
  expect(said.body.endsWith(COPY)).toBe(true);
  said.actions[0].run();
  expect(openExternalUrl).toHaveBeenCalledWith("https://openidea.sh/en/guide/software-factory/updating");

  stop();
  stop = keepUpdatedSaid();
  await settled();
  expect(notify).toHaveBeenCalledTimes(1);
});

it("says nothing about a factory that was not updated, or on a server that can't tell", async () => {
  upgraded.mockReset();
  upgraded.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("factory_upgraded is not available remotely"));
  useFactory.setState({ factory });
  await settled();
  useFactory.setState({ factory: { ...factory, projectId: "another" } });
  await settled();
  expect(upgraded).toHaveBeenCalledTimes(2);
  expect(notify).not.toHaveBeenCalled();
});

it("doesn't ask without a factory or from an old copy", async () => {
  useFactory.setState({ factory: null });
  await settled();
  useFactory.setState({ factory: { ...factory, host: { ...factory.host, connected: false } } });
  await settled();
  expect(upgraded).not.toHaveBeenCalled();
});
