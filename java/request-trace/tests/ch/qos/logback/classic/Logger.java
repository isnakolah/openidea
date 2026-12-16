package ch.qos.logback.classic;

public class Logger {
    public static final class Event {
        public String getLoggerName() { return "todos"; }
        public String getLevel() { return "WARN"; }
        public String getFormattedMessage() { return "making \"a todo\"\n✓"; }
        public Object getThrowableProxy() { return null; }
    }

    public void warn() {
        callAppenders(new Event());
    }

    private void callAppenders(Event event) {}
}
