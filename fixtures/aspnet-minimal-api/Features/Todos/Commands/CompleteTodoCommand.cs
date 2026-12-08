using Todos.Api.Common;

namespace Todos.Api.Features.Todos.Commands;

public sealed record CompleteTodoCommand(int Id);

public sealed class CompleteTodoCommandHandler(TodoStore store) : IRequestHandler<CompleteTodoCommand, Todo?>
{
    public Task<Todo?> HandleAsync(CompleteTodoCommand request, CancellationToken cancellationToken) =>
        Task.FromResult(store.Replace(request.Id, todo => todo with { Done = true }));
}
