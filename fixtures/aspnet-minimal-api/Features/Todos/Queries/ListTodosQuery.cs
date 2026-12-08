using Todos.Api.Common;

namespace Todos.Api.Features.Todos.Queries;

public sealed record ListTodosQuery(bool? Done);

public sealed class ListTodosQueryHandler(TodoStore store) : IRequestHandler<ListTodosQuery, IReadOnlyList<Todo>>
{
    public Task<IReadOnlyList<Todo>> HandleAsync(ListTodosQuery request, CancellationToken cancellationToken)
    {
        IReadOnlyList<Todo> todos = [.. store.All().Where(t => request.Done is not { } done || t.Done == done)];
        return Task.FromResult(todos);
    }
}
