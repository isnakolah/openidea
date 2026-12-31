import { beforeEach, expect, it, vi } from "vitest";
import { provideFlowTests, type FlowTest } from "@/workbench/contributions";
import { nodeStatus } from "./testing";
import { membersIn, testsIn, testsOf } from "./testLinks";
import { failedIds, flowId, flowOf, flowResults, resetUnitTests, runUnitTests } from "./unitTests";

const TESTS = `namespace Acme.Orders.Tests;

public class OrderServiceTests
{
    private readonly OrderService _service = new();

    [Fact]
    public void Total_AppliesDiscount()
    {
        // Ship() is not called
        var order = new Order("Cancel(");
        Assert.Equal(90, _service.Total(order));
    }

    [Theory]
    [InlineData(1)]
    public async Task Places(int count) => await _service.Place<Cart>(count);

    public void Helper() { Ship(); }
}`;

const CODE = `namespace Acme.Orders;
public sealed class OrderService : IOrderService
{
    public Money Total(Order order)
    {
        return Sum(order);
    }
    public async Task<Order> Place<T>(int count) => await Ship();
}`;

it("reads each test with what it calls, and not what its comments and strings say", () => {
  const tests = testsIn("/repo/tests/OrderServiceTests.cs", TESTS);
  expect(tests.map((t) => [t.className, t.method, t.line])).toEqual([
    ["OrderServiceTests", "Total_AppliesDiscount", 7],
    ["OrderServiceTests", "Places", 16],
  ]);
  expect(tests[0]!.calls.map((c) => c.name)).toEqual(["Order", "Equal", "Total"]);
  expect(tests[1]!.calls.map((c) => c.name)).toEqual(["Place"]);
});

it("finds the tests of a member by its name and its type", () => {
  const tests = testsIn("/repo/tests/OrderServiceTests.cs", TESTS);
  const members = membersIn(CODE);
  expect(members).toEqual([
    { type: "OrderService", name: "Total", line: 3 },
    { type: "OrderService", name: "Place", line: 7 },
  ]);
  expect(members.map((m) => testsOf(tests, m).map((t) => t.method))).toEqual([["Total_AppliesDiscount"], ["Places"]]);
  expect(testsOf(tests, { type: "Invoice", name: "Total" })).toEqual([]);
});

const step = (title: string, status: FlowTest["steps"][number]["status"], output: string[] = []) => ({
  title,
  line: 0,
  endpoint: null,
  status,
  output,
});
const flow: FlowTest = {
  path: "/repo/http/flows/place.http",
  title: "Place an order",
  steps: [step("Sign in", "passed"), step("Read it", "failed", ["404 Not Found"]), step("Delete it", null)],
};
const ran = vi.fn(async () => {});

beforeEach(() => {
  resetUnitTests();
  ran.mockClear();
  provideFlowTests({ load() {}, list: () => [flow], onChange: () => () => {}, run: ran, open() {} });
});

it("shows a flow as a test that fails with its request", () => {
  const results = flowResults([flow]);
  expect(results.roots.map((n) => [n.name, nodeStatus(n)])).toEqual([["API Flows", "failed"]]);
  expect(results.get(flowId(flow.path, 1))).toMatchObject({
    name: "Read it",
    own: "failed",
    output: ["404 Not Found"],
  });
  expect(flowOf(flowId(flow.path, 1))).toEqual({ path: flow.path, step: 1 });
  expect(flowOf("Acme.Orders.Tests")).toBeNull();
});

it("runs the whole flow of a picked request, every flow with nothing picked, and those that failed", async () => {
  await runUnitTests([flowId(flow.path, 1)], "run");
  await runUnitTests([], "run");
  await runUnitTests(failedIds(), "run");
  expect(ran.mock.calls).toEqual([[[flow.path]], [[flow.path]], [[flow.path]]]);
  await runUnitTests([], "debug");
  expect(ran).toHaveBeenCalledTimes(3);
});
