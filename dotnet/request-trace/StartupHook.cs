// The IDE sets DOTNET_STARTUP_HOOKS to this assembly when it starts a web project, and
// OPENIDEA_TRACE_FILE to the file it reads. Nothing here may throw into the app or print. The
// runtime needs this class to have no namespace.

using System.Diagnostics;
using System.Reflection;
using System.Runtime.Loader;
using OpenIdea;

internal static class StartupHook
{
    public static void Initialize()
    {
        HandOn();
        try
        {
            string? file = Environment.GetEnvironmentVariable("OPENIDEA_TRACE_FILE");
            if (string.IsNullOrEmpty(file)) return;
            TraceFile.Path = file;
            DiagnosticListener.AllListeners.Subscribe(new Listeners());
            ActivitySource.AddActivityListener(DriverActivities.Listener);
        }
        catch
        {
            // An app that can't be watched still has to start.
        }
    }

    private const string Hooks = "DOTNET_STARTUP_HOOKS";
    private const string Others = "OPENIDEA_OTHER_HOOKS";

    /// <summary>
    /// `dotnet watch` (SDK 10 and later) starts `dotnet run -e DOTNET_STARTUP_HOOKS=its own`, which
    /// replaces the environment's; the IDE adds another `-e` after it that names this assembly, and
    /// the last one counts. So `dotnet run`, where this hook runs too, tells the app which others
    /// there were, and the app loads them from here: hot reload is one of them.
    /// </summary>
    private static void HandOn()
    {
        try
        {
            string? others = Environment.GetEnvironmentVariable(Others);
            if (!string.IsNullOrEmpty(others))
            {
                Environment.SetEnvironmentVariable(Others, null);
                foreach (string path in others.Split(Path.PathSeparator)) Run(path);
                return;
            }
            string[] args = Environment.GetCommandLineArgs();
            List<string[]> given = args
                .Zip(args.Skip(1))
                .Where(a => a.First is "-e" or "--environment" && a.Second.StartsWith(Hooks + "=", StringComparison.Ordinal))
                .Select(a => a.Second[(Hooks.Length + 1)..].Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries))
                .ToList();
            if (given.Count < 2) return;
            IEnumerable<string> named = given.SkipLast(1).SelectMany(hooks => hooks).Except(given[^1]);
            string found = string.Join(Path.PathSeparator, named);
            if (found.Length > 0) Environment.SetEnvironmentVariable(Others, found);
        }
        catch
        {
            // Without hot reload the app still runs.
        }
    }

    private static void Run(string path)
    {
        try
        {
            AssemblyLoadContext.Default.LoadFromAssemblyPath(path)
                .GetType("StartupHook")
                ?.GetMethod("Initialize", BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic, Type.EmptyTypes)
                ?.Invoke(null, null);
        }
        catch
        {
            // The next one may still load.
        }
    }
}
