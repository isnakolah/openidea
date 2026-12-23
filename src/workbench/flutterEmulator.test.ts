import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FlutterEmulator } from "@/platform/ipc";

const launch = vi.hoisted(() => vi.fn(async (_id: string) => ({ status: "ok", data: null })));
vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, commands: { ...real.commands, flutterEmulatorLaunch: launch } };
});

import { provideNotificationService } from "./contributions";
import { launchFlutterEmulator, useFlutterDevices } from "./flutterDevices";

const pixel: FlutterEmulator = { id: "Pixel_8", name: "Pixel 8", platformType: "android" };
const notify = vi.fn();
const connect = () =>
  useFlutterDevices.setState({
    list: {
      status: { kind: "ready" },
      devices: [
        {
          id: "emulator-5554",
          name: pixel.name,
          platformType: "android",
          category: "mobile",
          emulator: true,
          emulatorId: pixel.id,
          unavailable: null,
        },
      ],
    },
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  provideNotificationService({ notify });
});
afterEach(() => {
  useFlutterDevices.setState({ list: null, preferred: null, launching: null });
  vi.useRealTimers();
});

it("says that an emulator did not connect, as something to know and not as an error", async () => {
  const done = launchFlutterEmulator(pixel);
  await vi.advanceTimersByTimeAsync(179_000);
  expect(notify).not.toHaveBeenCalled();
  expect(useFlutterDevices.getState().launching).toBe(pixel);
  await vi.advanceTimersByTimeAsync(1_000);
  await done;
  expect(notify).toHaveBeenCalledExactlyOnceWith({
    group: "run",
    level: "info",
    key: "flutter.emulator",
    title: "Pixel 8 did not connect",
    body: "It may still be starting: it appears in the device list once Flutter sees it.",
  });
  expect(useFlutterDevices.getState()).toMatchObject({ launching: null, preferred: null });
});

it("selects the device of one that connects, without a word", async () => {
  const done = launchFlutterEmulator(pixel);
  await vi.advanceTimersByTimeAsync(5_000);
  connect();
  await done;
  expect(useFlutterDevices.getState()).toMatchObject({ launching: null, preferred: "emulator-5554" });
  await vi.advanceTimersByTimeAsync(180_000);
  expect(notify).not.toHaveBeenCalled();
});

it("says nothing of one that another launch replaced", async () => {
  const done = launchFlutterEmulator(pixel);
  await vi.advanceTimersByTimeAsync(1_000);
  useFlutterDevices.setState({ launching: null });
  await done;
  expect(notify).not.toHaveBeenCalled();
});
