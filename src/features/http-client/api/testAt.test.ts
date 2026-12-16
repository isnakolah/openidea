import { expect, it } from "vitest";
import { testAt } from "./testAt";

const journey = `public sealed class TodoJourney(Factory factory) : IntegrationTestBase(factory)
{
    [Fact(DisplayName = "Completes a todo")]
    public async Task Complete_Todo()
    {
        // Step 1: create it
        var created = await Client.PostAsJsonAsync(Routes.Todos.Create, new { title = "x" });
    }

    [Fact]
    public void Maps_Names()
    {
        Assert.Equal("a", "a");
    }
}`;

it("finds the xUnit test the caret is in", () => {
  const found = testAt("/p/TodoJourney.cs", journey, 6);
  expect(found).toMatchObject({ name: "Complete_Todo", line: 3 });
  expect(found?.body).toContain("Step 1: create it");
  expect(found?.body).not.toContain("Maps_Names");
});

it("offers nothing for a test that sends no request, or outside any test", () => {
  expect(testAt("/p/TodoJourney.cs", journey, 12)).toBeNull();
  expect(testAt("/p/TodoJourney.cs", journey, 0)).toBeNull();
});

it("knows pytest, JUnit and Jest tests", () => {
  expect(testAt("/p/test_todo.py", "def test_create(client):\n    client.post('/todos')\n", 1)?.name).toBe(
    "test_create",
  );
  expect(testAt("/p/TodoTest.java", '@Test\nvoid creates() {\n  mockMvc.perform(post("/todos"));\n}', 2)?.name).toBe(
    "creates",
  );
  expect(
    testAt("/p/todo.test.ts", 'it("creates a todo", async () => {\n  await client.post("/todos");\n});', 1)?.name,
  ).toBe("creates a todo");
});
