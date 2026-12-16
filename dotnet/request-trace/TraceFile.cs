using System.Diagnostics;
using System.Text.Json;

namespace OpenIdea;

/// <summary>One JSON object per line, each with the trace id of the request it belongs to.</summary>
internal static class TraceFile
{
    private const long MaxBytes = 64 * 1024 * 1024;
    private const int MaxText = 16 * 1024;
    private static readonly object Gate = new();
    private static FileStream? stream;

    public static string Path { get; set; } = "";

    public static void Write(string kind, ActivityTraceId trace, Action<Utf8JsonWriter> fields)
    {
        try
        {
            using MemoryStream line = new();
            using (Utf8JsonWriter json = new(line))
            {
                json.WriteStartObject();
                json.WriteString("kind", kind);
                json.WriteString("trace", trace.ToHexString());
                json.WriteNumber("at", (DateTime.UtcNow - DateTime.UnixEpoch).TotalMilliseconds);
                fields(json);
                json.WriteEndObject();
            }
            line.WriteByte((byte)'\n');
            lock (Gate)
            {
                stream ??= new FileStream(Path, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
                if (stream.Length > MaxBytes) stream.SetLength(0);
                line.WriteTo(stream);
                stream.Flush();
            }
        }
        catch
        {
            // A full disk or a removed folder loses the trace, not the request.
        }
    }

    public static string Short(string? text) =>
        text is null ? "" : text.Length <= MaxText ? text : text[..MaxText] + "…";
}
