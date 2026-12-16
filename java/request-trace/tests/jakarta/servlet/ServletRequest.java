package jakarta.servlet;

public interface ServletRequest {
    String getHeader(String name);
    Object getAttribute(String name);
    void setAttribute(String name, Object value);
    boolean isAsyncStarted();
}
