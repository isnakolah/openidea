package ai.openidea.trace;

import java.io.File;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.lang.reflect.Method;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.WeakHashMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * What a request did, one JSON object a line, for the thread that serves it. Called from classes the
 * agent changed, so nothing here may throw. The servlet API, drivers and loggers are read by
 * reflection: they belong to the app's class loader.
 */
public final class Trace {
    private static final long MAX_BYTES = 64L * 1024 * 1024;
    private static final int MAX_TEXT = 16 * 1024;
    private static final Pattern PARENT = Pattern.compile("^[0-9a-fA-F]{2}-([0-9a-fA-F]{32})-[0-9a-fA-F]{16}-.*");
    private static final String BEGAN = "ai.openidea.trace.began";
    private static final String DONE = "ai.openidea.trace.done";
    private static final String ROUTE = "ai.openidea.trace.route";

    private static final class State {
        String trace;
        Object request;
        Object response;
        int requests;
        int queries;
        String sql;
        long sqlBegan;
        String[] source;
        /** A logger called while this one's event is read. */
        boolean logging;
    }

    private static final ThreadLocal<State> STATE = ThreadLocal.withInitial(State::new);
    private static final Map<Object, String> PREPARED = Collections.synchronizedMap(new WeakHashMap<>());
    private static FileChannel out;
    private static Path root;
    private static boolean started;

    private Trace() {}

    static boolean open() {
        try {
            String file = System.getenv("OPENIDEA_TRACE_FILE");
            if (file == null || file.isEmpty()) return false;
            String folder = System.getenv("OPENIDEA_TRACE_ROOT");
            root = Paths.get(folder == null ? "" : folder).toAbsolutePath();
            out = FileChannel.open(Paths.get(file), StandardOpenOption.CREATE, StandardOpenOption.WRITE, StandardOpenOption.APPEND);
            return true;
        } catch (Throwable e) {
            return false;
        }
    }

    static void started() {
        if (started) return;
        started = true;
        write(new Line("start", ""));
    }

    // --- requests

    public static void beginRequest(Object request, Object response) {
        try {
            State s = STATE.get();
            if (s.requests++ > 0) return;
            Object header = call(request, "getHeader", "traceparent");
            Matcher m = header == null ? null : PARENT.matcher(header.toString());
            // Of a request without one, only its end is written.
            s.trace = m != null && m.matches() ? m.group(1) : "";
            s.request = request;
            s.response = response;
            // An async answer and an error page come back as another dispatch of the same request.
            if (call(request, "getAttribute", BEGAN) == null) set(request, BEGAN, System.nanoTime());
        } catch (Throwable ignored) {
        }
    }

    public static void endRequest() {
        finish(null);
    }

    public static void failRequest(Throwable error) {
        finish(error);
    }

    private static void finish(Throwable error) {
        State s = STATE.get();
        if (--s.requests > 0) return;
        s.requests = 0;
        String trace = s.trace;
        Object request = s.request;
        Object response = s.response;
        s.trace = null;
        s.request = s.response = null;
        s.queries = 0;
        if (trace == null) return;
        try {
            Object route = call(request, "getAttribute", ROUTE);
            if (route == null) {
                route = call(request, "getAttribute", "org.springframework.web.servlet.HandlerMapping.bestMatchingPattern");
                if (route != null) set(request, ROUTE, route);
            }
            if (error != null) {
                if (trace.isEmpty()) return;
                Throwable cause = error;
                // Spring and the container wrap what the handler threw.
                while (cause.getCause() != null && cause.getClass().getName().contains("ServletException")) cause = cause.getCause();
                write(new Line("log", trace).add("level", "Error").add("category", "unhandled").add("text", cause.toString())
                    .add("error", stack(cause)));
                return; // The container's error page is the answer, and says the status.
            }
            if (Boolean.TRUE.equals(call(request, "isAsyncStarted")) || call(request, "getAttribute", DONE) != null) return;
            set(request, DONE, true);
            long began = (Long) call(request, "getAttribute", BEGAN);
            Object agent = call(request, "getHeader", "user-agent");
            write(new Line("request", trace).add("ms", millis(began)).add("status", call(response, "getStatus")).add("text", route)
                .add("method", call(request, "getMethod")).add("path", call(request, "getRequestURI"))
                .add("agent", agent == null || agent.toString().length() <= 200 ? agent : agent.toString().substring(0, 200)));
        } catch (Throwable ignored) {
        }
    }

    // --- queries

    public static void prepared(Object statement, String sql) {
        if (statement != null && sql != null) PREPARED.put(statement, sql);
    }

    public static void beginSql(Object statement, String sql) {
        State s = STATE.get();
        if (s.queries++ > 0 || s.trace == null || s.trace.isEmpty()) return;
        s.sql = sql != null ? sql : PREPARED.get(statement);
        s.source = source();
        s.sqlBegan = System.nanoTime();
    }

    public static void endSql() {
        ran(null);
    }

    public static void failSql(Throwable error) {
        ran(error);
    }

    private static void ran(Throwable error) {
        State s = STATE.get();
        if (--s.queries > 0) return;
        s.queries = 0;
        if (s.trace == null || s.trace.isEmpty() || s.sql == null) return;
        Line line = new Line("sql", s.trace).add("ms", millis(s.sqlBegan)).add("text", s.sql);
        if (s.source != null) line.add("file", s.source[0]).add("line", Integer.valueOf(s.source[1]));
        if (error != null) line.add("error", error.getMessage() == null ? error.toString() : error.getMessage());
        s.sql = null;
        write(line);
    }

    private static volatile List<Path> sources;
    private static final Map<String, String> FILES = new ConcurrentHashMap<>();

    /** The file and line of the project that asked for the query. */
    private static String[] source() {
        try {
            for (StackTraceElement frame : new Throwable().getStackTrace()) {
                String name = frame.getFileName();
                if (name == null || frame.getLineNumber() <= 0 || !(name.endsWith(".java") || name.endsWith(".kt"))) continue;
                String type = frame.getClassName();
                int dot = type.lastIndexOf('.');
                String file = FILES.computeIfAbsent((dot < 0 ? "" : type.substring(0, dot).replace('.', '/') + "/") + name, Trace::find);
                if (!file.isEmpty()) return new String[] {file, Integer.toString(frame.getLineNumber())};
            }
        } catch (Throwable ignored) {
        }
        return null;
    }

    private static String find(String relative) {
        if (sources == null) {
            List<Path> found = new ArrayList<>();
            look(root.toFile(), 0, found);
            sources = found;
        }
        for (Path folder : sources) {
            Path file = folder.resolve(relative);
            if (Files.isRegularFile(file)) return file.toString();
        }
        return "";
    }

    /** `src/main/java` and its like, in every module. */
    private static void look(File folder, int depth, List<Path> found) {
        File[] children = folder.listFiles(File::isDirectory);
        if (children == null || depth > 6) return;
        for (File child : children) {
            String name = child.getName();
            if (name.startsWith(".") || name.equals("node_modules") || name.equals("build") || name.equals("target")) continue;
            boolean source = (name.equals("java") || name.equals("kotlin")) && folder.getParentFile() != null
                && folder.getParentFile().getName().equals("src");
            if (source) found.add(child.toPath());
            else look(child, depth + 1, found);
        }
    }

    // --- log

    public static void log(Object event) {
        State s = STATE.get();
        if (s.trace == null || s.trace.isEmpty() || s.logging) return;
        s.logging = true;
        try {
            Object logger = call(event, "getLoggerName");
            // The queries are written with their time and source.
            if (logger == null || logger.toString().startsWith("org.hibernate.SQL")) return;
            boolean logback = event.getClass().getName().startsWith("ch.qos.logback");
            Object text = logback ? call(event, "getFormattedMessage") : call(call(event, "getMessage"), "getFormattedMessage");
            Object thrown = logback ? call(event, "getThrowableProxy") : call(event, "getThrown");
            if (logback && thrown != null) thrown = call(thrown, "getThrowable");
            write(new Line("log", s.trace).add("level", level(call(event, "getLevel"))).add("category", logger).add("text", text)
                .add("error", thrown instanceof Throwable ? stack((Throwable) thrown) : null));
        } catch (Throwable ignored) {
        } finally {
            s.logging = false;
        }
    }

    private static String level(Object level) {
        switch (String.valueOf(level)) {
            case "TRACE": return "Trace";
            case "DEBUG": return "Debug";
            case "WARN": return "Warning";
            case "ERROR": return "Error";
            case "FATAL": return "Critical";
            default: return "Information";
        }
    }

    // --- helpers

    private static Object call(Object target, String name, Object... args) throws Exception {
        if (target == null) return null;
        Class<?>[] types = new Class<?>[args.length];
        for (int i = 0; i < args.length; i++) types[i] = String.class;
        return method(target.getClass(), name, types).invoke(target, args);
    }

    private static void set(Object request, String name, Object value) throws Exception {
        method(request.getClass(), "setAttribute", String.class, Object.class).invoke(request, name, value);
    }

    /** The method where it is public and can be called: often an interface of a hidden class. */
    private static Method method(Class<?> type, String name, Class<?>... types) throws NoSuchMethodException {
        Method found = type.getMethod(name, types);
        try {
            found.setAccessible(true);
        } catch (RuntimeException ignored) {
            // A named module that doesn't open the package: public is enough when it is exported.
        }
        return found;
    }

    private static double millis(long since) {
        return Math.round((System.nanoTime() - since) / 10_000.0) / 100.0;
    }

    private static String stack(Throwable error) {
        StringWriter text = new StringWriter();
        error.printStackTrace(new PrintWriter(text));
        return text.toString();
    }

    private static final class Line {
        final StringBuilder json = new StringBuilder(256);

        Line(String kind, String trace) {
            double at = System.currentTimeMillis();
            json.append("{\"kind\":\"").append(kind).append("\",\"trace\":\"").append(trace).append("\",\"at\":")
                .append(String.format(Locale.ROOT, "%.0f", at));
        }

        Line add(String name, Object value) {
            if (value == null) return this;
            json.append(",\"").append(name).append("\":");
            if (value instanceof Number) json.append(value);
            else quote(value.toString());
            return this;
        }

        private void quote(String text) {
            if (text.length() > MAX_TEXT) text = text.substring(0, MAX_TEXT) + "…";
            json.append('"');
            for (int i = 0; i < text.length(); i++) {
                char c = text.charAt(i);
                if (c == '"' || c == '\\') json.append('\\').append(c);
                else if (c == '\n') json.append("\\n");
                else if (c < 0x20 || Character.isSurrogate(c)) json.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                else json.append(c);
            }
            json.append('"');
        }
    }

    private static void write(Line line) {
        try {
            byte[] bytes = line.json.append("}\n").toString().getBytes(StandardCharsets.UTF_8);
            synchronized (PARENT) {
                if (out.size() > MAX_BYTES) out.truncate(0);
                ByteBuffer buffer = ByteBuffer.wrap(bytes);
                while (buffer.hasRemaining()) out.write(buffer);
            }
        } catch (Throwable ignored) {
            // A full disk or a removed folder loses the trace, not the request.
        }
    }
}
