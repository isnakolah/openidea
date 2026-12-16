package org.h2.jdbc;

public class JdbcConnection {
    public JdbcStatement prepareStatement(String sql) {
        return new JdbcStatement(sql);
    }
}
