using Todos.Api;
using Todos.Api.Common;
using Todos.Api.Features.Todos;

var builder = WebApplication.CreateBuilder(args);

// Request log lines carry the request's W3C trace id, so the IDE can show a request's server log.
builder.Logging.AddSimpleConsole(options => options.IncludeScopes = true);
builder.Services.AddSingleton<TodoStore>();
builder.Services.AddTodoHandlers();

var app = builder.Build();

app.MapGet("/health", () => TypedResults.Ok("healthy")).WithName("Health");

RouteGroupBuilder api = app.MapGroup(Routes.Api);
api.MapTodoEndpoints();

app.Run();
