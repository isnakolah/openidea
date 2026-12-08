using Todos.Api.Common;

namespace Todos.Api.Features.Todos.Queries;

public sealed record GetTodoQuery(int Id);

public sealed class GetTodoQueryHandler(TodoStore store) : IRequestHandler<GetTodoQuery, Todo?>
{
    public Task<Todo?> HandleAsync(GetTodoQuery request, CancellationToken cancellationToken) =>
        Task.FromResult(store.Find(request.Id));
}
