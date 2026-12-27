import { describe, expect, it } from "vitest";
import {
  acrPurge,
  ADO_RESOURCE,
  alertAcknowledge,
  alertClose,
  approve,
  cancelRun,
  commandLine,
  configRestore,
  configSet,
  isoHours,
  pimActivate,
  pimDeactivate,
  pimExtend,
  pimReason,
  quoteArg,
  refOf,
  reject,
  retryStage,
  runPipeline,
  revisionRestart,
  trafficSet,
  type PimRole,
} from "./plans";

const api = { app: "ca-orders-api", resourceGroup: "rg-orders-nonprod" };

const role: PimRole = {
  scope: "/subscriptions/0000/resourceGroups/rg-orders-prod",
  scopeName: "rg-orders-prod",
  roleName: "Contributor",
  roleDefinitionId: "/subscriptions/0000/providers/Microsoft.Authorization/roleDefinitions/b24988ac",
  principalId: "11111111-2222-3333-4444-555555555555",
  eligibilityScheduleId: "/subscriptions/0000/providers/Microsoft.Authorization/roleEligibilitySchedules/e1",
};

const bodyOf = (args: readonly string[]) => JSON.parse(args[args.indexOf("--body") + 1]!) as unknown;

describe("command lines", () => {
  it("quotes only what a shell would read otherwise", () => {
    expect(quoteArg("r-0f3a2=100")).toBe("r-0f3a2=100");
    expect(quoteArg("https://management.azure.com/x?api-version=1&newState=New")).toBe(
      "'https://management.azure.com/x?api-version=1&newState=New'",
    );
    expect(quoteArg("it's")).toBe("'it'\\''s'");
    expect(quoteArg("")).toBe("''");
    expect(commandLine("az", ["appconfig", "kv", "set", "--value", "a b"])).toBe("az appconfig kv set --value 'a b'");
  });
});

describe("Container Apps", () => {
  it("splits the traffic, and takes it back to the split before", () => {
    const plan = trafficSet(
      { ...api, subscription: "sub-1" },
      [
        { revision: "r-8c1d4", weight: 100 },
        { revision: "r-0f3a2", weight: 0 },
      ],
      [{ revision: "r-0f3a2", weight: 100 }],
    );
    expect(plan.program).toBe("az");
    expect(plan.args).toEqual([
      "containerapp",
      "ingress",
      "traffic",
      "set",
      "--name",
      "ca-orders-api",
      "--resource-group",
      "rg-orders-nonprod",
      "--revision-weight",
      "r-8c1d4=100",
      "r-0f3a2=0",
      "--subscription",
      "sub-1",
    ]);
    expect(plan.display).toBe(
      "az containerapp ingress traffic set --name ca-orders-api --resource-group rg-orders-nonprod --revision-weight r-8c1d4=100 r-0f3a2=0 --subscription sub-1",
    );
    expect(plan.summary).toBe("Send the traffic of ca-orders-api to r-8c1d4 100%, r-0f3a2 0%");
    expect(plan.undo).toContain("--revision-weight r-0f3a2=100");
  });

  it("refuses a split that does not add up to 100", () => {
    expect(() => trafficSet(api, [{ revision: "a", weight: 60 }])).toThrow(/100/);
    expect(() => trafficSet(api, [])).toThrow();
  });

  it("restarts one revision, with nothing to undo", () => {
    const plan = revisionRestart(api, "r-0f3a2");
    expect(plan.display).toBe(
      "az containerapp revision restart --name ca-orders-api --resource-group rg-orders-nonprod --revision r-0f3a2",
    );
    expect(plan.summary).toBe("Restart revision r-0f3a2 of ca-orders-api");
    expect(plan.undo).toBeUndefined();
  });
});

describe("App Configuration", () => {
  const issuer = { store: "appcs-orders-nonprod", key: "Certificates:Issuer", label: "api" };

  it("sets a key and says how to put the old value back", () => {
    const plan = configSet({ ...issuer, value: "CN=RA Issuing CA", previous: { value: "" } });
    expect(plan.args).toEqual([
      "appconfig",
      "kv",
      "set",
      "--name",
      "appcs-orders-nonprod",
      "--key",
      "Certificates:Issuer",
      "--label",
      "api",
      "--value",
      "CN=RA Issuing CA",
      "--auth-mode",
      "login",
      "--yes",
    ]);
    expect(plan.summary).toBe("Set Certificates:Issuer (api) in appcs-orders-nonprod");
    expect(plan.undo).toBe(
      "az appconfig kv set --name appcs-orders-nonprod --key Certificates:Issuer --label api --value '' --auth-mode login --yes",
    );
  });

  it("deletes a key that was not there to undo it", () => {
    expect(configSet({ ...issuer, value: "x", previous: { value: null } }).undo).toBe(
      "az appconfig kv delete --name appcs-orders-nonprod --key Certificates:Issuer --label api --auth-mode login --yes",
    );
  });

  it("never shows a secret value, nor a secret value before it", () => {
    const plan = configSet({
      ...issuer,
      key: "Db:Password",
      value: "hunter2",
      secret: true,
      previous: { value: "old" },
    });
    expect(plan.args).toContain("hunter2");
    expect(plan.display).not.toContain("hunter2");
    expect(plan.display).toContain("--value ••••••");
    expect(plan.undo).toBeUndefined();
    expect(configSet({ ...issuer, value: "new", previous: { value: "s3cret", secret: true } }).undo).toBeUndefined();
  });

  it("restores a key to a moment of its history", () => {
    const plan = configRestore({ ...issuer, label: null, at: "2026-12-26T10:36:00Z", atText: "10:36" });
    expect(plan.args).toEqual([
      "appconfig",
      "kv",
      "restore",
      "--name",
      "appcs-orders-nonprod",
      "--datetime",
      "2026-12-26T10:36:00Z",
      "--key",
      "Certificates:Issuer",
      "--auth-mode",
      "login",
      "--yes",
    ]);
    expect(plan.summary).toBe("Restore Certificates:Issuer in appcs-orders-nonprod to its value of 10:36");
  });
});

describe("Privileged Identity Management", () => {
  it("fills the justification, leaving out a missing ticket", () => {
    expect(pimReason("{ticket} · {action}", "ORD-812", "restart api")).toBe("ORD-812 · restart api");
    expect(pimReason("{ticket} · {action}", null, "restart api")).toBe("restart api");
    expect(pimReason("{action} for {ticket}", "ORD-1", "look")).toBe("look for ORD-1");
  });

  it("writes hours as an ISO duration", () => {
    expect(isoHours(2)).toBe("PT2H");
    expect(isoHours(1.5)).toBe("PT90M");
    expect(() => isoHours(0)).toThrow();
  });

  it("activates an eligible role for a while, with the ticket in the justification", () => {
    const plan = pimActivate(role, { requestName: "guid-1", hours: 2, justification: "ORD-812 · restart api" });
    expect(plan.args.slice(0, 5)).toEqual([
      "rest",
      "--method",
      "put",
      "--url",
      "https://management.azure.com/subscriptions/0000/resourceGroups/rg-orders-prod/providers/Microsoft.Authorization/roleAssignmentScheduleRequests/guid-1?api-version=2020-10-01",
    ]);
    expect(bodyOf(plan.args)).toEqual({
      properties: {
        principalId: role.principalId,
        roleDefinitionId: role.roleDefinitionId,
        requestType: "SelfActivate",
        linkedRoleEligibilityScheduleId: role.eligibilityScheduleId,
        justification: "ORD-812 · restart api",
        scheduleInfo: { expiration: { type: "AfterDuration", duration: "PT2H" } },
      },
    });
    expect(plan.summary).toBe("Activate Contributor on rg-orders-prod for 2 h");
  });

  it("extends and deactivates with requests of their own kind", () => {
    const extended = pimExtend(role, { requestName: "guid-2", hours: 1, justification: "more time" });
    expect((bodyOf(extended.args) as { properties: { requestType: string } }).properties.requestType).toBe(
      "SelfExtend",
    );
    const off = pimDeactivate({ ...role, scope: "subscriptions/0000" }, { requestName: "guid-3" });
    expect(off.args[4]).toMatch(/^https:\/\/management\.azure\.com\/subscriptions\/0000\/providers\//);
    expect(bodyOf(off.args)).toEqual({
      properties: {
        principalId: role.principalId,
        roleDefinitionId: role.roleDefinitionId,
        requestType: "SelfDeactivate",
      },
    });
  });
});

describe("alerts", () => {
  const alert = { id: "/subscriptions/0000/providers/Microsoft.AlertsManagement/alerts/a1", name: "HTTP 5xx" };

  it("acknowledges and closes through changestate, and can set the alert back to new", () => {
    const ack = alertAcknowledge(alert);
    expect(ack.args).toEqual([
      "rest",
      "--method",
      "post",
      "--url",
      "https://management.azure.com/subscriptions/0000/providers/Microsoft.AlertsManagement/alerts/a1/changestate?api-version=2019-05-05-preview&newState=Acknowledged",
    ]);
    expect(ack.summary).toBe("Acknowledge the alert HTTP 5xx");
    expect(ack.undo).toContain("newState=New");
    expect(alertClose(alert).args[4]).toContain("newState=Closed");
  });
});

describe("Azure DevOps approvals", () => {
  const project = { org: "Contoso", project: "Integration Orders" };
  const approval = { id: "ap-1", pipelineName: "build-deploy-code-bff", stageName: "prod" };

  it("approves and rejects with a token for Azure DevOps", () => {
    const yes = approve(project, approval, "ORD-799");
    expect(yes.args).toEqual([
      "rest",
      "--method",
      "patch",
      "--url",
      "https://dev.azure.com/Contoso/Integration%20Orders/_apis/pipelines/approvals?api-version=7.1",
      "--resource",
      ADO_RESOURCE,
      "--body",
      '[{"approvalId":"ap-1","status":"approved","comment":"ORD-799"}]',
    ]);
    expect(yes.summary).toBe("Approve build-deploy-code-bff · prod");
    expect(bodyOf(reject(project, { id: "ap-2", pipelineName: null, stageName: null }).args)).toEqual([
      { approvalId: "ap-2", status: "rejected", comment: "" },
    ]);
    expect(reject(project, { id: "ap-2", pipelineName: null, stageName: null }).summary).toBe("Reject ap-2");
  });
});

describe("Azure DevOps runs", () => {
  const project = { org: "Contoso", project: "Integration Orders" };
  const base = "https://dev.azure.com/Contoso/Integration%20Orders/_apis";
  const run = { id: 4211, definitionName: "build-deploy-code-bff" };

  it("starts a pipeline on a branch, or again on the commit of a run", () => {
    const fresh = runPipeline(project, { id: 37, name: "build-deploy-code-bff" }, "main");
    expect(fresh.args.slice(0, 5)).toEqual([
      "rest",
      "--method",
      "post",
      "--url",
      `${base}/pipelines/37/runs?api-version=7.1`,
    ]);
    expect(bodyOf(fresh.args)).toEqual({ resources: { repositories: { self: { refName: "refs/heads/main" } } } });
    expect(fresh.summary).toBe("Run build-deploy-code-bff on main");
    const again = runPipeline(project, { id: 37, name: "bff" }, "feature/ORD-1", "abcdef1234567");
    expect(bodyOf(again.args)).toEqual({
      resources: { repositories: { self: { refName: "refs/heads/feature/ORD-1", version: "abcdef1234567" } } },
    });
    expect(again.summary).toBe("Run bff again on feature/ORD-1 at abcdef1");
    expect(() => runPipeline(project, { id: 1, name: "x" }, " ")).toThrow();
    expect(refOf("refs/pull/7/merge")).toBe("refs/pull/7/merge");
  });

  it("cancels a run and retries a stage", () => {
    const cancel = cancelRun(project, run);
    expect(cancel.args[4]).toBe(`${base}/build/builds/4211?api-version=7.1`);
    expect(bodyOf(cancel.args)).toEqual({ status: "cancelling" });
    expect(cancel.summary).toBe("Cancel build-deploy-code-bff #4211");
    const retry = retryStage(project, run, { name: "Deploy prod", identifier: "deploy_prod" });
    expect(retry.args[2]).toBe("patch");
    expect(retry.args[4]).toBe(`${base}/build/builds/4211/stages/deploy_prod?api-version=7.1-preview.1`);
    expect(retry.args[6]).toBe(ADO_RESOURCE);
    expect(bodyOf(retry.args)).toEqual({ state: "retry", forceRetryAllJobs: false });
    expect(retry.summary).toBe("Retry Deploy prod in build-deploy-code-bff #4211");
    expect(bodyOf(retryStage(project, run, { name: "Build", identifier: "Build" }, true).args)).toEqual({
      state: "retry",
      forceRetryAllJobs: true,
    });
  });
});

describe("Container Registry", () => {
  const purge = { registry: "acrorders", repository: "orders-api", ago: "30d", keep: 5, untagged: true };

  it("lists first, then deletes", () => {
    const dry = acrPurge({ ...purge, dryRun: true });
    expect(dry.args).toEqual([
      "acr",
      "run",
      "--registry",
      "acrorders",
      "--cmd",
      "acr purge --filter 'orders-api:.*' --ago 30d --keep 5 --untagged --dry-run",
      "/dev/null",
    ]);
    expect(dry.summary).toBe("List what a purge of orders-api in acrorders would delete");
    const real = acrPurge({ ...purge, dryRun: false });
    expect(real.args[5]).not.toContain("--dry-run");
    expect(real.summary).toBe("Delete images of orders-api in acrorders older than 30d");
  });

  it("refuses an age or a filter it cannot pass on safely", () => {
    expect(() => acrPurge({ ...purge, ago: "a month", dryRun: true })).toThrow();
    expect(() => acrPurge({ ...purge, ago: "", dryRun: true })).toThrow();
    expect(() => acrPurge({ ...purge, tags: "x' ; rm", dryRun: true })).toThrow();
    expect(acrPurge({ ...purge, ago: "2d3h", dryRun: true }).args[5]).toContain("--ago 2d3h");
  });
});
