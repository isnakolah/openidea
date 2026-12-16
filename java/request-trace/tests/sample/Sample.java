package sample;

import ch.qos.logback.classic.Logger;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServlet;
import java.util.HashMap;
import java.util.Map;
import org.h2.jdbc.JdbcConnection;

public class Sample {
    static final String ROUTE = "org.springframework.web.servlet.HandlerMapping.bestMatchingPattern";

    /** Hidden, as a container's own request class often is. */
    private static final class Request implements ServletRequest {
        final Map<String, Object> attributes = new HashMap<>();
        final String trace;

        Request(String trace) { this.trace = trace; }

        public String getHeader(String name) {
            if (name.equals("user-agent")) return "curl/8";
            return trace == null ? null : "00-" + trace + "-1111111111111111-01";
        }
        public String getMethod() { return "POST"; }
        public String getRequestURI() { return "/todos/7"; }
        public Object getAttribute(String name) { return attributes.get(name); }
        public void setAttribute(String name, Object value) { attributes.put(name, value); }
        public boolean isAsyncStarted() { return false; }
    }

    static ServletResponse status(int status) { return () -> status; }

    static final class Todos extends HttpServlet {
        protected void handle(ServletRequest request) {
            request.setAttribute(ROUTE, "/todos/{id}");
            new Logger().warn();
            new JdbcConnection().prepareStatement("select * from todo where id = ?").executeQuery();
            try {
                new JdbcConnection().prepareStatement("select * from nope").executeQuery();
            } catch (IllegalArgumentException expected) {
            }
            System.out.println("served");
        }
    }

    static final class Boom extends HttpServlet {
        protected void handle(ServletRequest request) {
            request.setAttribute(ROUTE, "/boom");
            throw new IllegalStateException("no luck");
        }
    }

    static final class ErrorPage extends HttpServlet {
        protected void handle(ServletRequest request) { request.setAttribute(ROUTE, "/error"); }
    }

    static String repeat(char c) { return new String(new char[32]).replace('\0', c); }

    public static void main(String[] args) throws Exception {
        new Todos().service(new Request(repeat('1')), status(201));
        Request failing = new Request(repeat('2'));
        try {
            new Boom().service(failing, status(200));
        } catch (IllegalStateException e) {
            System.out.println("threw " + e.getMessage());
        }
        new ErrorPage().service(failing, status(500));
        new Todos().service(new Request(null), status(201));
    }
}
