using System.Collections.Concurrent;

namespace Todos.Api.Common;

public sealed record Todo(int Id, string Title, bool Done);

public sealed class TodoStore
{
    private readonly ConcurrentDictionary<int, Todo> _todos = new();
    private int _nextId;

    public IReadOnlyList<Todo> All() => [.. _todos.Values.OrderBy(t => t.Id)];

    public Todo? Find(int id) => _todos.GetValueOrDefault(id);

    public Todo Add(string title)
    {
        var todo = new Todo(Interlocked.Increment(ref _nextId), title, false);
        _todos[todo.Id] = todo;
        return todo;
    }

    public Todo? Replace(int id, Func<Todo, Todo> change) =>
        _todos.TryGetValue(id, out var todo) ? _todos[id] = change(todo) : null;

    public bool Remove(int id) => _todos.TryRemove(id, out _);
}
