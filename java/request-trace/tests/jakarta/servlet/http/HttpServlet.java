package jakarta.servlet.http;

import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;

public abstract class HttpServlet {
    public void service(ServletRequest request, ServletResponse response) throws Exception {
        // A branch and a handler of its own: the agent's frames must fit between them.
        try {
            handle(request);
        } catch (IllegalStateException e) {
            if (e.getMessage() == null) return;
            throw e;
        }
    }

    protected abstract void handle(ServletRequest request) throws Exception;
}
