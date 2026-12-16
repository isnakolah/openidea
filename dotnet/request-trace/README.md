# Request trace hook for .NET

OpenIDEA adds this startup hook (`DOTNET_STARTUP_HOOKS`) to the web projects it starts, on .NET 8 or
later, so the Endpoints window can show what a request did: its queries with their time and the line
of the project that ran them, its log, and its route and status. The project isn't changed.
`"trace": false` in `http/api.json` turns it off.

It listens to what ASP.NET Core, EF Core and ADO.NET already announce (`DiagnosticListener`), and
beside the app's own `ILoggerFactory`, whichever that is. Each request's end is written with its
method, path (without the query) and client, so the IDE also sees the requests an agent's script
sends past it. Everything is one JSON object a line in `OPENIDEA_TRACE_FILE`, the format
`crates/ide-host/src/api_trace.rs` reads and the Java, Node and Python hooks write too. With a
query go the values bound to it; the reader hides those of columns named like a secret. From SDK 10 on,
`dotnet watch` starts the app with its own startup hooks only: the IDE then also gives this one as
`-e DOTNET_STARTUP_HOOKS=…`, and it starts the ones it took the place of. A hook that fails leaves the app as it would be without it.

The assembly is committed and embedded by `ide-host`. Rebuild it after changing the source:

```sh
./build.sh
```
