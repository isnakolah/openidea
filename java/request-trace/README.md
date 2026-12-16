# Request trace agent for Java

OpenIDEA adds this agent (`-javaagent`) to the Application, Spring Boot and JAR Application
configurations it starts, so the Endpoints window can show what a request did: its queries with
their time and the line of the project that ran them, its log, and its route and status. The
project isn't changed. `"trace": false` in `http/api.json` turns it off.

It adds calls to `Trace` to four places as their classes load: Tomcat's filter chain and
`HttpServlet` (the request), the `Connection` and `Statement` classes of the usual JDBC drivers, and
Logback's and Log4j 2's dispatch. Requests with a W3C `traceparent` are recorded; of any other only
its end is, with its method, path and client. Each record is one JSON object a line in `OPENIDEA_TRACE_FILE`, the format `crates/ide-host/src/api_trace.rs` reads and the
.NET, Node and Python hooks write too. Bound values are never written.

Not followed: WebFlux (a request hops between threads) and work handed to another thread.

ASM is packed inside under another name, so the app can have its own version. The jar is committed
and embedded by `ide-host`. Rebuild it after changing the source:

```sh
python3 build.py --test
python3 build.py
```
