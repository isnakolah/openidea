package org.h2.jdbc;

public class JdbcStatement {
    private final String sql;

    JdbcStatement(String sql) {
        this.sql = sql;
    }

    public long executeQuery() {
        return execute() ? 1L : 0L;
    }

    public boolean execute() {
        if (sql.contains("nope")) throw new IllegalArgumentException("no such table");
        return true;
    }
}
