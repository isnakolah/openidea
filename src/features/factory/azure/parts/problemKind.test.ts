import { describe, expect, it } from "vitest";
import { problemKind, resourceOf } from "./problemKind";

describe("problemKind", () => {
  it("tells a network rule from a missing role and an ended sign-in", () => {
    expect(
      problemKind(
        "Access to this resource is governed by a network access policy. The client IP address fails to meet the criteria for access.",
      ),
    ).toBe("network");
    expect(
      problemKind(
        "kvordersnonprodeus001: your sign-in can't list its secrets. It needs a Key Vault data role on the vault",
      ),
    ).toBe("role");
    expect(problemKind("The client 'x' does not have authorization to perform action")).toBe("role");
    expect(problemKind("Please run 'az login' to setup account.")).toBe("signIn");
    expect(problemKind("Too Many Requests (429)")).toBe("busy");
    expect(problemKind("The query has a syntax error")).toBe("other");
  });

  it("finds the resource a message starts with", () => {
    expect(resourceOf("kvordersnonprodeus001: your sign-in can't list its secrets")).toBe("kvordersnonprodeus001");
    expect(resourceOf("Access to this resource is governed by a policy")).toBeNull();
  });
});
