using Todos.Api.Common;

namespace Todos.Api.Features.Todos.Commands;

public sealed record CreateTodoCommand(string Title);

public sealed class CreateTodoCommandHandler(TodoStore store, ILogger<CreateTodoCommandHandler> logger)
    : IRequestHandler<CreateTodoCommand, Todo>
{
    public Task<Todo> HandleAsync(CreateTodoCommand request, CancellationToken cancellationToken)
    {
        var todo = store.Add(request.Title.Trim());
        logger.LogInformation("Created todo {Id}", todo.Id);
        return Task.FromResult(todo);
    }
}
