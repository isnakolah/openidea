using System.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace OpenIdea;

// Only touched once an app with the hosting assemblies is being built: their types load then.

internal static class Finished
{
    public static void Write(Activity activity, object payload)
    {
        if (payload is not HttpContext context) return;
        string? route = (context.GetEndpoint() as Microsoft.AspNetCore.Routing.RouteEndpoint)?.RoutePattern.RawText;
        TraceFile.Write("request", activity.TraceId, json =>
        {
            json.WriteNumber("ms", Math.Round(activity.Duration.TotalMilliseconds, 2));
            json.WriteNumber("status", context.Response.StatusCode);
            if (route is not null) json.WriteString("text", route);
            json.WriteString("method", context.Request.Method);
            json.WriteString("path", TraceFile.Short(context.Request.PathBase + context.Request.Path));
            string agent = context.Request.Headers.UserAgent.ToString();
            if (agent.Length > 0) json.WriteString("agent", agent.Length > 200 ? agent[..200] : agent);
        });
    }
}

/// <summary>Listens beside the app's own logger, whichever it is (Serilog replaces the built-in one).</summary>
internal static class Logs
{
    public static void Listen(object host)
    {
        if (host is not IHostBuilder builder) return;
        builder.ConfigureServices(services =>
        {
            ServiceDescriptor? own = services.LastOrDefault(s => s.ServiceType == typeof(ILoggerFactory) && !s.IsKeyedService);
            if (own is null) return;
            services.Remove(own);
            services.Add(ServiceDescriptor.Singleton<ILoggerFactory>(provider => new Factory(
                (ILoggerFactory)(own.ImplementationInstance
                    ?? own.ImplementationFactory?.Invoke(provider)
                    ?? ActivatorUtilities.CreateInstance(provider, own.ImplementationType!)))));
        });
    }

    private static readonly System.Runtime.CompilerServices.ConditionalWeakTable<Exception, object> Told = new();

    /// <summary>An error nobody logged: the server's own report of one that was is left out.</summary>
    public static void Unhandled(ActivityTraceId trace, Exception error)
    {
        if (!Told.TryGetValue(error, out _)) Write(trace, "Error", "Microsoft.AspNetCore", "Unhandled exception", error);
    }

    public static void Write(ActivityTraceId trace, string level, string category, string text, Exception? error)
    {
        if (error is not null) Told.AddOrUpdate(error, trace);
        TraceFile.Write("log", trace, json =>
        {
            json.WriteString("level", level);
            json.WriteString("category", category);
            json.WriteString("text", TraceFile.Short(text));
            if (error is not null) json.WriteString("error", TraceFile.Short(error.ToString()));
        });
    }

    private sealed class Factory(ILoggerFactory inner) : ILoggerFactory
    {
        public ILogger CreateLogger(string categoryName) => new Logger(inner.CreateLogger(categoryName), categoryName);
        public void AddProvider(ILoggerProvider provider) => inner.AddProvider(provider);
        public void Dispose() => inner.Dispose();
    }

    private sealed class Logger(ILogger inner, string category) : ILogger
    {
        // EF Core's commands are written on their own, with their time and source.
        private readonly bool skip = category == "Microsoft.EntityFrameworkCore.Database.Command";

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => inner.BeginScope(state);
        public bool IsEnabled(LogLevel logLevel) => inner.IsEnabled(logLevel);

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            inner.Log(logLevel, eventId, state, exception, formatter);
            if (skip || logLevel == LogLevel.None || Activity.Current is not { } activity || !inner.IsEnabled(logLevel)) return;
            try
            {
                Write(activity.TraceId, logLevel.ToString(), category, formatter(state, exception), exception);
            }
            catch
            {
                // A formatter that only its own logger can call.
            }
        }
    }
}
