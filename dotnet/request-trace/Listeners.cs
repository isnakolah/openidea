using System.Data.Common;
using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using System.Runtime.CompilerServices;

namespace OpenIdea;

/// <summary>Follows the listeners that say what a request does.</summary>
internal sealed class Listeners : IObserver<DiagnosticListener>
{
    public void OnNext(DiagnosticListener source)
    {
        IObserver<KeyValuePair<string, object?>>? observer = source.Name switch
        {
            "Microsoft.Extensions.Hosting" => new Hosting(),
            "Microsoft.EntityFrameworkCore" => new EntityFramework(),
            "SqlClientDiagnosticListener" => new SqlClient(),
            "Microsoft.AspNetCore" => new Requests(),
            _ => null,
        };
        if (observer is Requests) source.Subscribe(observer, Requests.Wants);
        else if (observer is not null) source.Subscribe(observer);
    }

    public void OnCompleted() { }
    public void OnError(Exception error) { }
}

internal abstract class Observer : IObserver<KeyValuePair<string, object?>>
{
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<(Type, string), PropertyInfo?> Properties = new();

    public void OnNext(KeyValuePair<string, object?> value)
    {
        try
        {
            if (value.Value is not null) Handle(value.Key, value.Value);
        }
        catch
        {
            // Another version of the framework: that event is skipped.
        }
    }

    protected abstract void Handle(string name, object payload);

    protected static object? Get(object payload, string property) =>
        Properties.GetOrAdd((payload.GetType(), property), static key => key.Item1.GetProperty(key.Item2))?.GetValue(payload);

    public void OnCompleted() { }
    public void OnError(Exception error) { }
}

/// <summary>The host tells when it is being built: the moment its logging can be listened to.</summary>
internal sealed class Hosting : Observer
{
    protected override void Handle(string name, object payload)
    {
        if (name == "HostBuilding") Logs.Listen(payload);
        else if (name == "HostBuilt") TraceFile.Write("start", default, json => json.WriteNumber("pid", Environment.ProcessId));
    }
}

/// <summary>EF Core's commands, with the line of the app that ran them.</summary>
internal sealed class EntityFramework : Observer
{
    /// <summary>Set while EF runs a command, so the driver's own report of it isn't a second one.</summary>
    public static readonly AsyncLocal<bool> Running = new();
    private static readonly ConditionalWeakTable<DbCommand, Source> Sources = new();

    private sealed record Source(string File, int Line);

    protected override void Handle(string name, object payload)
    {
        switch (name)
        {
            case "Microsoft.EntityFrameworkCore.Database.Command.CommandExecuting":
                Running.Value = true;
                if (Activity.Current is not null && Get(payload, "Command") is DbCommand starting && Caller() is { } from)
                    Sources.AddOrUpdate(starting, from);
                break;
            case "Microsoft.EntityFrameworkCore.Database.Command.CommandExecuted":
            case "Microsoft.EntityFrameworkCore.Database.Command.CommandError":
                Running.Value = false;
                if (Activity.Current is not { } activity || Get(payload, "Command") is not DbCommand command) return;
                Sources.TryGetValue(command, out Source? source);
                double ms = Get(payload, "Duration") is TimeSpan duration ? duration.TotalMilliseconds : 0;
                string? error = (Get(payload, "Exception") as Exception)?.Message;
                Sql.Write(activity.TraceId, command.CommandText, ms, source?.File, source?.Line ?? 0, error, command.Parameters);
                break;
        }
    }

    /// <summary>
    /// The nearest frame with source on this machine; generated files aren't anyone's code. A project's own
    /// extension methods (<c>query.FirstOrNotFound()</c>) are passed over for the code that called them.
    /// </summary>
    private static Source? Caller()
    {
        Source? helper = null;
        foreach (StackFrame frame in new StackTrace(2, fNeedFileInfo: true).GetFrames())
        {
            string? file = frame.GetFileName();
            if (file is null || file.EndsWith(".g.cs", StringComparison.Ordinal) || !File.Exists(file)) continue;
            Source found = new(file, frame.GetFileLineNumber());
            if (!IsHelper(frame)) return found;
            helper ??= found;
        }
        return helper;
    }

    private static bool IsHelper(StackFrame frame)
    {
        Type? type = frame.GetMethod()?.DeclaringType;
        // An async method runs in a type nested in the one that declares it.
        while (type?.DeclaringType is { } outer) type = outer;
        return type?.IsDefined(typeof(ExtensionAttribute), inherit: false) == true;
    }
}

/// <summary>SQL Server without EF Core (Dapper, plain ADO.NET).</summary>
internal sealed class SqlClient : Observer
{
    private static readonly ConditionalWeakTable<DbCommand, Stopwatch> Started = new();

    protected override void Handle(string name, object payload)
    {
        if (EntityFramework.Running.Value || Activity.Current is not { } activity) return;
        if (Get(payload, "Command") is not DbCommand command) return;
        if (name.EndsWith("WriteCommandBefore", StringComparison.Ordinal)) Started.AddOrUpdate(command, Stopwatch.StartNew());
        else if (name.EndsWith("WriteCommandAfter", StringComparison.Ordinal) || name.EndsWith("WriteCommandError", StringComparison.Ordinal))
        {
            Started.TryGetValue(command, out Stopwatch? watch);
            string? error = (Get(payload, "Exception") as Exception)?.Message;
            Sql.Write(activity.TraceId, command.CommandText, watch?.Elapsed.TotalMilliseconds ?? 0, null, 0, error, command.Parameters);
        }
    }
}

/// <summary>Drivers that report their commands as activities (Npgsql, MySqlConnector, Microsoft.Data.Sqlite).</summary>
internal static class DriverActivities
{
    public static readonly ActivityListener Listener = new()
    {
        ShouldListenTo = source => source.Name is "Npgsql" or "MySqlConnector",
        Sample = (ref ActivityCreationOptions<ActivityContext> options) =>
            options.Parent.TraceId == default || EntityFramework.Running.Value ? ActivitySamplingResult.None : ActivitySamplingResult.AllData,
        ActivityStopped = activity =>
        {
            string? sql = (activity.GetTagItem("db.query.text") ?? activity.GetTagItem("db.statement")) as string;
            if (string.IsNullOrWhiteSpace(sql)) return;
            string? error = activity.Status == ActivityStatusCode.Error ? activity.StatusDescription ?? "error" : null;
            Sql.Write(activity.TraceId, sql, activity.Duration.TotalMilliseconds, null, 0, error);
        },
    };
}

internal static class Sql
{
    private const int MaxValues = 100;
    private const int MaxValue = 200;

    /// <summary>The statement and, when the driver tells them, the values bound to it.</summary>
    public static void Write(ActivityTraceId trace, string sql, double ms, string? file, int line, string? error, DbParameterCollection? values = null) =>
        TraceFile.Write("sql", trace, json =>
        {
            json.WriteString("text", TraceFile.Short(sql));
            json.WriteNumber("ms", Math.Round(ms, 2));
            if (file is not null)
            {
                json.WriteString("file", file);
                json.WriteNumber("line", line);
            }
            if (error is not null) json.WriteString("error", TraceFile.Short(error));
            if (values is not { Count: > 0 }) return;
            json.WriteStartArray("values");
            foreach (DbParameter value in values.Cast<DbParameter>().Take(MaxValues))
            {
                json.WriteStartArray();
                json.WriteStringValue(value.ParameterName is { Length: > 0 } name ? (name[0] is '@' or ':' or '$' ? name : "@" + name) : "?");
                json.WriteStringValue(Text(value.Value));
                json.WriteEndArray();
            }
            json.WriteEndArray();
        });

    private static string? Text(object? value)
    {
        string? text = value switch
        {
            null or DBNull => null,
            byte[] bytes => $"{bytes.Length} bytes",
            DateTime or DateTimeOffset => ((IFormattable)value).ToString("O", CultureInfo.InvariantCulture),
            _ => Convert.ToString(value, CultureInfo.InvariantCulture),
        };
        return text is { Length: > MaxValue } ? text[..MaxValue] + "…" : text;
    }
}

/// <summary>When the request ended, how, and which endpoint served it.</summary>
internal sealed class Requests : Observer
{
    private const string Stop = "Microsoft.AspNetCore.Hosting.HttpRequestIn.Stop";
    private const string Parent = "Microsoft.AspNetCore.Hosting.HttpRequestIn";

    /// <summary>Without the parent and start events ASP.NET Core makes no activity at all.</summary>
    public static readonly Predicate<string> Wants = name =>
        name is Stop or Parent or "Microsoft.AspNetCore.Hosting.HttpRequestIn.Start"
            or "Microsoft.AspNetCore.Diagnostics.UnhandledException"
            or "Microsoft.AspNetCore.Diagnostics.HandledException"
            or "Microsoft.AspNetCore.Hosting.UnhandledException";

    protected override void Handle(string name, object payload)
    {
        if (Activity.Current is not { } activity) return;
        if (name == Stop) Finished.Write(activity, payload);
        else if (name.EndsWith("Exception", StringComparison.Ordinal) && (Get(payload, "exception") ?? Get(payload, "Exception")) is Exception error)
            Logs.Unhandled(activity.TraceId, error);
    }
}
