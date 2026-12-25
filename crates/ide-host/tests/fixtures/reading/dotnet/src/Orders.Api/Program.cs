using MassTransit;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddHttpClient<PaymentsClient>(c =>
    c.BaseAddress = new Uri(builder.Configuration["Payments:BaseUrl"]!));
var app = builder.Build();

var tables = app.MapGroup("/tables").RequireAuthorization();
tables.MapGet("/{id:int}", (int id) => Results.Ok(id));
// app.MapGet("/old", () => "gone");
app.MapGet(Paths.For(app), () => "put together");
app.Run();
