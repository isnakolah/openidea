import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands } from "@/platform/ipc";
import { apply, startRun, stepName, troubleOf } from "./runs";
import { fakeBackend, openProject } from "./testProject";

let back: ReturnType<typeof fakeBackend>;
beforeEach(() => {
  back = fakeBackend();
  openProject();
});
afterEach(() => back.restore());

describe("a run that waits before its last request", () => {
  it("goes on once what was asked to happen then has happened", async () => {
    const order: string[] = [];
    const send = commands.httpRun;
    const httpContinue = vi.fn((hold: string) => {
      order.push(`continue ${hold}`);
      return Promise.resolve({ status: "ok" as const, data: null });
    });
    Object.assign(commands, {
      httpContinue,
      httpRun: async (...args: Parameters<typeof send>) => {
        const hold = args[1].hold!;
        apply({ type: "held", run: "r", hold });
        // Another window's run, and one nobody here asked to wait.
        apply({ type: "held", run: "r", hold: "elsewhere" });
        await vi.waitFor(() => expect(httpContinue).toHaveBeenCalledOnce());
        return send(...args);
      },
    });
    await startRun("k", { text: "GET /", only: 0 }, null, () => Promise.resolve(order.push("read")));
    expect(order).toEqual(["read", expect.stringMatching(/^continue k#/)]);
  });

  it("isn't asked to wait otherwise", async () => {
    await startRun("k", { text: "GET /", only: 0 });
    expect(back.sent[0]!.request.hold).toBeNull();
  });
});

describe("why a request could not be sent", () => {
  const say = (error: string | null, status: number | null = null) => troubleOf({ error, status });
  it("tells a stopped API from a certificate and a sign-in", () => {
    expect(say("tcp connect error: Connection refused (os error 61)")).toBe("notRunning");
    expect(say("error sending request for url (http://x/auth/sign-in): tcp connect error")).toBe("notRunning");
    expect(say("invalid peer certificate: UnknownIssuer")).toBe("certificate");
    // The runner's own words (`sign_in.rs`): what is refused here isn't the connection.
    expect(say("Admin: the sign-in was refused (auth.invalid_credentials)")).toBe("signIn");
    expect(say("builder error")).toBeNull();
    expect(say("refused", 500)).toBeNull();
  });
});

it("calls a step what a person calls it", () => {
  const step = { title: null, name: null, method: "GET", url: "/a" };
  expect(stepName(step)).toBe("GET /a");
  expect(stepName({ ...step, name: "readA" })).toBe("readA");
  expect(stepName({ ...step, name: "readA", title: "Read A" })).toBe("Read A");
});
