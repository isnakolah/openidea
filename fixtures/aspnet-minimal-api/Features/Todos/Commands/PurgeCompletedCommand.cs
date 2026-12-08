using Todos.Api.Common;

namespace Todos.Api.Features.Todos.Commands;

public sealed record PurgeCompletedCommand;

public sealed class PurgeCompletedCommandHandler(TodoStore store) : IRequestHandler<PurgeCompletedCommand, int>
{
    public Task<int> HandleAsync(PurgeCompletedCommand request, CancellationToken cancellationToken)
    {
        var removed = 0;
        foreach (var todo in store.All().Where(t => t.Done))
        {
            if (store.Remove(todo.Id)) removed++;
        }
        return Task.FromResult(removed);
    }
}
