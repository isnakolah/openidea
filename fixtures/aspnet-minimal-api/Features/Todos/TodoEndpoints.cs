using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Mvc;
using Todos.Api.Common;
using Todos.Api.Features.Todos.Commands;
using Todos.Api.Features.Todos.Queries;

namespace Todos.Api.Features.Todos;

public static class TodoEndpoints
{
    public static IServiceCollection AddTodoHandlers(this IServiceCollection services) =>
        services
            .AddScoped<IRequestHandler<ListTodosQuery, IReadOnlyList<Todo>>, ListTodosQueryHandler>()
            .AddScoped<IRequestHandler<GetTodoQuery, Todo?>, GetTodoQueryHandler>()
            .AddScoped<IRequestHandler<CreateTodoCommand, Todo>, CreateTodoCommandHandler>()
            .AddScoped<IRequestHandler<CompleteTodoCommand, Todo?>, CompleteTodoCommandHandler>()
            .AddScoped<IRequestHandler<DeleteTodoCommand, bool>, DeleteTodoCommandHandler>()
            .AddScoped<IRequestHandler<PurgeCompletedCommand, int>, PurgeCompletedCommandHandler>();

    public static RouteGroupBuilder MapTodoEndpoints(this RouteGroupBuilder api)
    {
        RouteGroupBuilder todos = api.MapGroup("").WithTags("Todos");

        // GET api/v1/todos
        todos.MapGet(Routes.Todos.Collection, async (
                [FromServices] IRequestHandler<ListTodosQuery, IReadOnlyList<Todo>> handler,
                [AsParameters] ListTodosQuery request,
                CancellationToken cancellationToken) =>
                TypedResults.Ok(await handler.HandleAsync(request, cancellationToken)))
            .WithName(nameof(ListTodosQuery));

        // GET api/v1/todos/{id}
        todos.MapGet(Routes.Todos.Item, async Task<Results<Ok<Todo>, NotFound>> (
                [FromServices] IRequestHandler<GetTodoQuery, Todo?> handler,
                [AsParameters] GetTodoQuery request,
                CancellationToken cancellationToken) =>
                await handler.HandleAsync(request, cancellationToken) is { } todo ? TypedResults.Ok(todo) : TypedResults.NotFound())
            .WithName("GetTodoQuery");

        // POST api/v1/todos
        todos.MapPost(Routes.Todos.Collection, async Task<Results<Created<Todo>, ValidationProblem>> (
                [FromServices] IRequestHandler<CreateTodoCommand, Todo> handler,
                CreateTodoCommand request,
                CancellationToken cancellationToken) =>
            {
                if (string.IsNullOrWhiteSpace(request.Title))
                    return TypedResults.ValidationProblem(new Dictionary<string, string[]> { ["title"] = ["A title is required."] });

                var todo = await handler.HandleAsync(request, cancellationToken);
                return TypedResults.Created($"/{Routes.Api}/{Routes.Todos.Collection}/{todo.Id}", todo);
            })
            .WithName("CreateTodoCommand");

        // POST api/v1/todos/{id}/complete
        todos.MapPost(Routes.Todos.Complete, async Task<Results<Ok<Todo>, NotFound>> (
                [FromServices] IRequestHandler<CompleteTodoCommand, Todo?> handler,
                [AsParameters] CompleteTodoCommand request,
                CancellationToken cancellationToken) =>
                await handler.HandleAsync(request, cancellationToken) is { } todo ? TypedResults.Ok(todo) : TypedResults.NotFound())
            .WithName("CompleteTodoCommand");

        // DELETE api/v1/todos/{id}
        todos.MapDelete(Routes.Todos.Item, async Task<Results<NoContent, NotFound>> (
                [FromServices] IRequestHandler<DeleteTodoCommand, bool> handler,
                [AsParameters] DeleteTodoCommand request,
                CancellationToken cancellationToken) =>
                await handler.HandleAsync(request, cancellationToken) ? TypedResults.NoContent() : TypedResults.NotFound())
            .WithName("DeleteTodoCommand");

        // DELETE api/v1/admin/completed
        var admin = todos.MapGroup("admin");
        admin.MapDelete("completed", async (
                [FromServices] IRequestHandler<PurgeCompletedCommand, int> handler,
                CancellationToken cancellationToken) =>
                TypedResults.Ok(await handler.HandleAsync(new PurgeCompletedCommand(), cancellationToken)))
            .WithName(nameof(PurgeCompletedCommand));

        return api;
    }
}
