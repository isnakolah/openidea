using Todos.Api.Common;

namespace Todos.Api.Features.Todos.Commands;

public sealed record DeleteTodoCommand(int Id);

public sealed class DeleteTodoCommandHandler(TodoStore store) : IRequestHandler<DeleteTodoCommand, bool>
{
    public Task<bool> HandleAsync(DeleteTodoCommand request, CancellationToken cancellationToken) =>
        Task.FromResult(store.Remove(request.Id));
}
