package org.lowcoder.plugin.mssql;

import com.zaxxer.hikari.HikariDataSource;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.mssql.model.MssqlDatasourceConfig;
import org.lowcoder.sdk.exception.PluginException;
import org.lowcoder.sdk.models.DatasourceStructure;
import org.lowcoder.sdk.models.DatasourceStructure.Column;
import org.lowcoder.sdk.models.DatasourceStructure.Table;
import org.lowcoder.sdk.models.DatasourceStructure.TableType;
import org.lowcoder.sdk.models.DatasourceTestResult;
import org.lowcoder.sdk.plugin.common.sql.HikariPerfWrapper;
import org.lowcoder.sdk.plugin.common.sql.SqlBasedQueryExecutionContext;

import java.math.BigDecimal;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertAll;
import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.lowcoder.sdk.exception.PluginCommonError.QUERY_EXECUTION_ERROR;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.CONNECTOR;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.EXECUTOR;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.PASSWORD;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.USER;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.config;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.connect;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.destroy;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.execute;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.guiConfig;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.jdbc;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.rows;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.run;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.sql;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.sqlConfig;

/**
 * Unit MS-4 (task L5-5b): {@code MssqlConnector}, {@code MssqlQueryExecutor}, {@code MssqlStructureParser},
 * {@code MssqlResultParser} and the GUI commands against a real SQL Server 2022 (the image pinned in
 * {@code ContainerImages.MSSQL_2022}, the driver of the module's pom), started once per JVM by
 * {@link MssqlContainerSupport}. Heavy-container tag: the default build does not run it (run command in log-L5.md).
 * Each test uses its own tables or schemas in database {@code app}. The self-signed certificate of the image is not
 * trusted, so a pool with usingSsl fails. The driver ignores {@code readOnly}, so a read-only pool rolls every query back
 * instead (BF-025, see {@link #readonlyPoolRollsBackAWriteAndStillAnswersAReadBF025}).
 */
@Tag("heavy-container")
public class MssqlDatabaseTest {

    static final String WRONG_PASSWORD = "not-the-password";
    static final int MSSQL_POOL_SIZE = 50;
    static final String DRIVER = "com.microsoft.sqlserver.jdbc.SQLServerDriver";
    static final String INJECTION = "x'; drop table t_gui; --";
    static final String D4_USER = "d4user";
    static final String D4_PASSWORD = "Str0ng;Pass}word1";
    static final String SEMICOLON_USER = "semiuser";
    static final String SEMICOLON_PASSWORD = "Str0ng;Pass1";
    static final long INIT_TIMEOUT_MILLIS = 10_000;
    /** The type name the driver reports for a rowversion column, and the column's size in bytes. */
    static final String ROWVERSION_TYPE_NAME = "timestamp";
    static final int ROWVERSION_BYTES = 8;
    static final String NEW9_TABLE = "dbo.t_new9";
    static final String NEW9_WRITE_THEN_DUPLICATE = "insert into " + NEW9_TABLE + " values (2); insert into " + NEW9_TABLE + " values (1)";
    static final String NEW9_WRITE_THEN_DIVIDE_BY_ZERO = "insert into " + NEW9_TABLE + " values (2); select 1/0 as boom";
    static final String NEW9_TWO_WRITES = "insert into " + NEW9_TABLE + " values (2); insert into " + NEW9_TABLE + " values (3)";
    static final String DUPLICATE_KEY_TEXT = "PRIMARY KEY";
    static final String DIVIDE_BY_ZERO_TEXT = "Divide by zero";
    static final String DISABLE_PREPARED_KEY = "disablePreparedStatement";

    private static Map<String, Object> keyValues(Object... columnsAndValues) {
        List<Map<String, Object>> comp = new ArrayList<>();
        for (int i = 0; i < columnsAndValues.length; i += 2) {
            comp.add(Map.of("column", columnsAndValues[i], "value", columnsAndValues[i + 1]));
        }
        return Map.of("compType", "KEY_VALUE_PAIRS", "comp", comp);
    }

    private static Map<String, Object> filterOn(String table, String column, boolean allowMultiModify) {
        Map<String, Object> command = new HashMap<>();
        command.put("table", table);
        command.put("allowMultiModify", allowMultiModify);
        command.put("filterBy", List.of(Map.of("column", column, "condition", "=", "value", "{{key}}")));
        return command;
    }

    private Object gui(String type, Map<String, Object> command, Map<String, Object> params) {
        MssqlDatasourceConfig config = config();
        HikariPerfWrapper pool = connect(config);
        try {
            return run(pool, config, guiConfig(type, command), params);
        } finally {
            destroy(pool);
        }
    }

    private static Object cell(Object data, String column) {
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> rows = (List<Map<String, Object>>) data;
        return rows.get(0).get(column);
    }

    private static List<Object> column(Connection jdbc, String sql, String column) {
        return rows(jdbc, sql).stream().map(row -> row.get(column)).toList();
    }

    private static void createLogin(Connection jdbc, String login, String password) {
        execute(jdbc, "if exists (select 1 from sys.database_principals where name = '" + login + "') drop user " + login,
                "if exists (select 1 from sys.server_principals where name = '" + login + "') drop login " + login);
        execute(jdbc, "create login " + login + " with password = '" + password + "', check_policy = off",
                "create user " + login + " for login " + login, "alter role db_owner add member " + login);
    }

    // ---- connector

    @Test
    public void poolOpensRunsQueriesAndTestConnectionSucceeds() {
        MssqlDatasourceConfig config = config();
        HikariPerfWrapper pool = connect(config);
        try {
            HikariDataSource dataSource = (HikariDataSource) pool.getHikariDataSource();
            assertTrue(dataSource.isRunning());
            assertEquals(DRIVER, dataSource.getDriverClassName());
            assertEquals(MSSQL_POOL_SIZE, dataSource.getMaximumPoolSize());
            assertEquals("jdbc:sqlserver://;serverName={" + MssqlContainerSupport.host() + "};portNumber=" + MssqlContainerSupport.port()
                    + ";databaseName={app};encrypt=false;", dataSource.getJdbcUrl());
            assertEquals(USER, dataSource.getUsername(), "the credentials go to Hikari, not into the URL");
            assertEquals(1, cell(sql(pool, config, "select 1 as one", Map.of()), "one"));
            assertEquals(42, cell(sql(pool, config, "select {{a}} + 1 as r", Map.of("a", 41)), "r"), "a bound parameter reaches the server");
            DatasourceTestResult test = CONNECTOR.testConnection(config).block();
            assertNotNull(test);
            assertTrue(test.isSuccess());
            System.out.println("[MssqlDatabaseTest] pool url (no credentials, BF-027): " + dataSource.getJdbcUrl() + ", test connection succeeded");
        } finally {
            destroy(pool);
        }
    }

    @Test
    public void wrongPasswordIsReportedWithinTheInitTimeout() {
        long start = System.nanoTime();
        RuntimeException thrown = assertThrows(RuntimeException.class, () -> connect(config(USER, WRONG_PASSWORD, false, false)));
        long millis = (System.nanoTime() - start) / 1_000_000;
        System.out.println("[MssqlDatabaseTest] wrong password: " + thrown.getClass().getSimpleName() + " after " + millis + " ms: " + thrown.getMessage());
        assertTrue(thrown.getMessage().contains("Login failed for user 'sa'"), thrown.getMessage());
        assertTrue(millis < INIT_TIMEOUT_MILLIS, "took " + millis + " ms");
    }

    private void createD4Logins() {
        try (Connection admin = jdbc()) {
            createLogin(admin, D4_USER, D4_PASSWORD);
            createLogin(admin, SEMICOLON_USER, SEMICOLON_PASSWORD);
            assertEquals(1, rows(admin, "select 1 as one from sys.server_principals where name = '" + D4_USER + "'").size(), "the login exists");
        } catch (java.sql.SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * BF-027 (defect D4) as the real driver shows it: logins whose passwords contain {@code ;} and {@code }} connect and
     * run a query, because the password reaches the driver through Hikari's properties, not through the URL.
     */
    @Test
    public void passwordsWithSemicolonAndBraceConnectBF027() {
        createD4Logins();
        for (String[] login : new String[][] {{D4_USER, D4_PASSWORD}, {SEMICOLON_USER, SEMICOLON_PASSWORD}}) {
            MssqlDatasourceConfig config = config(login[0], login[1], false, false);
            HikariPerfWrapper pool = connect(config);
            try {
                Object answer = sql(pool, config, "select suser_name() as login", Map.of());
                System.out.println("[MssqlDatabaseTest] D4 login " + login[0] + " connected: " + answer);
                assertEquals(List.of(Map.of("login", login[0])), answer);
            } finally {
                destroy(pool);
            }
        }
    }

    /**
     * BF-026 c: a failed login with a password containing {@code ;} shows no part of the password in the error text (it
     * was masked by Hikari only up to its first {@code ;} while it was part of the URL).
     */
    @Test
    public void failureTextHasNoPartOfAPasswordWithASemicolonBF026() {
        createD4Logins();
        for (String password : new String[] {D4_PASSWORD + "x", SEMICOLON_PASSWORD + "x"}) {
            RuntimeException thrown = assertThrows(RuntimeException.class, () -> connect(config(D4_USER, password, false, false)));
            String tail = password.substring(password.indexOf(';') + 1);
            System.out.println("[MssqlDatabaseTest] wrong password with ';': " + thrown.getMessage());
            assertTrue(thrown.getMessage().contains("Login failed for user '" + D4_USER + "'"), thrown.getMessage());
            assertFalse(thrown.getMessage().contains(tail), "no password tail in the message: " + thrown.getMessage());
            assertFalse(thrown.getMessage().contains(password.substring(0, password.indexOf(';'))), "no password head: " + thrown.getMessage());
        }
    }

    @Test
    public void sslAgainstTheSelfSignedCertificateFailsAndSslOffWorks() {
        RuntimeException thrown = assertThrows(RuntimeException.class, () -> connect(config(USER, PASSWORD, true, false)));
        System.out.println("[MssqlDatabaseTest] ssl against the self-signed certificate: " + thrown.getMessage());
        assertTrue(thrown.getMessage().contains("could not establish a secure connection"), thrown.getMessage());
        assertTrue(thrown.getMessage().contains("PKIX path building failed"), thrown.getMessage());
        destroy(connect(config(USER, PASSWORD, false, false)));
    }

    /**
     * BF-025: the connector hands {@code readOnly} to Hikari (asserted in {@code MssqlConnectorUrlTest}), but the SQL Server
     * driver treats {@code Connection.setReadOnly} as a hint and sends nothing to the server. {@code MssqlQueryExecutor}
     * therefore runs every query of a read-only pool in a transaction it rolls back: the insert answers its affected rows,
     * but no row is stored, and a read still answers.
     */
    @Test
    public void readonlyPoolRollsBackAWriteAndStillAnswersAReadBF025() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_readonly", "create table dbo.t_readonly (id int)", "insert into dbo.t_readonly values (7)");
            MssqlDatasourceConfig readonly = config(USER, PASSWORD, false, true);
            HikariPerfWrapper pool = connect(readonly);
            try {
                assertTrue(((HikariDataSource) pool.getHikariDataSource()).isReadOnly(), "the connector set read-only on the pool");
                Object result = sql(pool, readonly, "insert into dbo.t_readonly values (1)", Map.of());
                System.out.println("[MssqlDatabaseTest] insert through a read-only pool: " + result);
                assertEquals(1, ((Map<?, ?>) result).get("affectedRows"), "the rolled-back insert still reports its row");
                Object read = sql(pool, readonly, "select id from dbo.t_readonly", Map.of());
                System.out.println("[MssqlDatabaseTest] read through the read-only pool: " + read);
                assertEquals(List.of(Map.of("id", 7)), read);
            } finally {
                destroy(pool);
            }
            assertEquals(List.of(7), column(jdbc, "select id from dbo.t_readonly", "id"), "the write was rolled back");
        }
    }

    /**
     * BF-025: a query that fails on a read-only pool is rolled back too and leaves the pooled connection usable. SQL Server
     * runs the rest of a batch after a statement fails, so without the rollback the second insert would be stored although
     * the query reports the first one's error.
     */
    @Test
    public void readonlyPoolRollsBackAFailingQueryAndKeepsWorkingBF025() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_readonly_fail", "create table dbo.t_readonly_fail (id int primary key)",
                    "insert into dbo.t_readonly_fail values (1)");
            MssqlDatasourceConfig readonly = config(USER, PASSWORD, false, true);
            HikariPerfWrapper pool = connect(readonly);
            try {
                PluginException thrown = assertThrows(PluginException.class, () -> sql(pool, readonly,
                        "insert into dbo.t_readonly_fail values (1); insert into dbo.t_readonly_fail values (2)", Map.of()));
                System.out.println("[MssqlDatabaseTest] failing batch through a read-only pool: " + thrown.getMessage());
                assertEquals(QUERY_EXECUTION_ERROR, thrown.getError());
                assertTrue(thrown.getMessage().contains("PRIMARY KEY"), thrown.getMessage());
                assertEquals(List.of(Map.of("id", 1)), sql(pool, readonly, "select id from dbo.t_readonly_fail", Map.of()),
                        "the next query on the pool runs and sees no row of the failed batch");
            } finally {
                destroy(pool);
            }
            assertEquals(List.of(1), column(jdbc, "select id from dbo.t_readonly_fail", "id"),
                    "the insert after the failing statement was rolled back");
        }
    }

    /**
     * Pins the documented limit of BF-025: the rollback covers what a transaction covers, so a {@code COMMIT} inside the
     * query commits the writes before it. Only the writes after it are rolled back.
     */
    @Test
    public void readonlyPoolKeepsWritesBeforeAnExplicitCommit_pinsTheRollbackLimitBF025() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_readonly_commit", "create table dbo.t_readonly_commit (id int)");
            MssqlDatasourceConfig readonly = config(USER, PASSWORD, false, true);
            HikariPerfWrapper pool = connect(readonly);
            try {
                Object result = sql(pool, readonly,
                        "insert into dbo.t_readonly_commit values (1); commit; insert into dbo.t_readonly_commit values (2)", Map.of());
                System.out.println("[MssqlDatabaseTest] insert, commit, insert through a read-only pool: " + result);
            } finally {
                destroy(pool);
            }
            List<Object> kept = column(jdbc, "select id from dbo.t_readonly_commit", "id");
            System.out.println("[MssqlDatabaseTest] rows kept after the explicit commit: " + kept);
            assertEquals(List.of(1), kept, "the write before COMMIT is kept, the one after it is rolled back");
        }
    }

    // ---- structure

    private static Table table(DatasourceStructure structure, String fullName) {
        return structure.getTables().stream().filter(t -> t.getName().equals(fullName)).findFirst().orElseThrow();
    }

    @Test
    public void structureListsTablesAndViewsWithSchemaNamesAndOrdinalColumnOrder() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop view if exists s_a.v_alpha", "drop table if exists s_a.alpha", "drop table if exists s_b.alpha",
                    "drop schema if exists s_a", "drop schema if exists s_b");
            execute(jdbc, "create schema s_a", "create schema s_b");
            execute(jdbc, "create table s_a.alpha (zeta int not null primary key, alpha nvarchar(20) null, mid datetime2 null, ident int identity(1,1))",
                    "create table s_b.alpha (id int)", "create view s_a.v_alpha as select zeta from s_a.alpha");
        }
        MssqlDatasourceConfig config = config();
        HikariPerfWrapper pool = connect(config);
        try {
            DatasourceStructure structure = EXECUTOR.getStructure(pool, config).block();
            List<String> names = structure.getTables().stream().map(Table::getName).toList();
            System.out.println("[MssqlDatabaseTest] tables: " + names);
            assertTrue(names.containsAll(List.of("s_a.alpha", "s_a.v_alpha", "s_b.alpha")), names.toString());
            assertTrue(names.stream().noneMatch(n -> n.startsWith("sys.") || n.startsWith("INFORMATION_SCHEMA.")), "system schemas are not listed: " + names);
            assertEquals(names.stream().sorted().toList(), names, "the tables come ordered by their schema.table name");
            assertEquals(1, names.stream().filter("s_b.alpha"::equals).count(), "one entry per table");

            Table alpha = table(structure, "s_a.alpha");
            assertEquals(TableType.TABLE, alpha.getType());
            assertEquals("s_a", alpha.getSchema());
            assertEquals(List.of("zeta", "alpha", "mid", "ident"), alpha.getColumns().stream().map(Column::getName).toList(), "columns in ordinal order, not name order");
            assertEquals(List.of("int", "nvarchar", "datetime2", "int"), alpha.getColumns().stream().map(Column::getType).toList());
            assertEquals(List.of(false, false, false, false), alpha.getColumns().stream().map(Column::getIsAutogenerated).toList(), "the parser never marks a column as generated, the identity column included");
            assertEquals(List.of(), alpha.getKeys(), "keys are not read: the primary key of zeta is not listed");
            Table view = table(structure, "s_a.v_alpha");
            assertEquals(TableType.TABLE, view.getType(), "a view is listed as a TABLE");
            assertEquals(List.of("zeta"), view.getColumns().stream().map(Column::getName).toList());
            assertEquals(List.of("id"), table(structure, "s_b.alpha").getColumns().stream().map(Column::getName).toList());
        } finally {
            destroy(pool);
        }
    }

    // ---- results

    @Test
    public void realDriverReturnsWhatTheResultParserAssumes() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_types");
            execute(jdbc, "create table dbo.t_types (c_datetime datetime, c_datetime2 datetime2, c_small smalldatetime, c_date date, c_time time, c_dto datetimeoffset, "
                    + "c_guid uniqueidentifier, c_money money, c_bit bit, c_nv nvarchar(20), c_bin varbinary(4), c_dec decimal(10,2), c_big bigint)");
            execute(jdbc, "insert into dbo.t_types values ('2024-02-29 13:14:15.123', '2024-02-29 13:14:15.1234567', '2024-02-29 13:15:00', '2024-02-29', '13:14:15.123', "
                    + "'2024-02-29 13:14:15.123 +05:30', '123e4567-e89b-12d3-a456-426614174000', 10.5, 1, N'žluťoučký', 0x0001FF, 12345678.12, 9223372036854775807)");
            execute(jdbc, "insert into dbo.t_types (c_nv) values (null)");

            List<String> typeNames = new ArrayList<>();
            try (Statement statement = jdbc.createStatement(); ResultSet resultSet = statement.executeQuery("select * from dbo.t_types")) {
                ResultSetMetaData metaData = resultSet.getMetaData();
                for (int i = 1; i <= metaData.getColumnCount(); i++) {
                    typeNames.add(metaData.getColumnTypeName(i));
                }
            }
            System.out.println("[MssqlDatabaseTest] driver type names: " + typeNames);
            assertEquals(List.of("datetime", "datetime2", "smalldatetime", "date", "time", "datetimeoffset", "uniqueidentifier", "money", "bit",
                    "nvarchar", "varbinary", "decimal", "bigint"), typeNames, "the driver reports lower-case type names, so the case-sensitive match of D16 does not bite for this driver");

            MssqlDatasourceConfig config = config();
            HikariPerfWrapper pool = connect(config);
            try {
                @SuppressWarnings("unchecked")
                List<Map<String, Object>> data = (List<Map<String, Object>>) sql(pool, config, "select * from dbo.t_types", Map.of());
                System.out.println("[MssqlDatabaseTest] parsed rows: " + data);
                Map<String, Object> first = data.get(0);
                assertEquals("2024-02-29 13:14:15", first.get("c_datetime"));
                assertEquals("2024-02-29 13:14:15", first.get("c_datetime2"), "the fraction is dropped");
                assertEquals("2024-02-29 13:15:00", first.get("c_small"));
                assertEquals("2024-02-29", first.get("c_date"));
                assertEquals("13:14:15.1230000", first.get("c_time"));
                assertEquals("2024-02-29T13:14:15.123+05:30", first.get("c_dto"));
                assertEquals("123E4567-E89B-12D3-A456-426614174000", first.get("c_guid"), "the driver gives the guid as upper-case text");
                assertEquals(new BigDecimal("10.5000"), first.get("c_money"));
                assertEquals(true, first.get("c_bit"));
                assertEquals("žluťoučký", first.get("c_nv"));
                assertArrayEquals(new byte[] {0, 1, (byte) 0xFF}, (byte[]) first.get("c_bin"));
                assertEquals(new BigDecimal("12345678.12"), first.get("c_dec"));
                assertEquals("9223372036854775807", first.get("c_big"), "a whole number a browser would round is its digits");
                Map<String, Object> second = data.get(1);
                assertEquals(13, second.size());
                second.forEach((name, value) -> assertNull(value, name));
                assertEquals(new ArrayList<>(first.keySet()), new ArrayList<>(second.keySet()), "column order is the same on every row");
            } finally {
                destroy(pool);
            }
        }
    }

    /**
     * BF-049 fixed (plan section 9 row "timestamp (rowversion) columns cannot be read"): the driver reports a rowversion
     * column as type {@code timestamp}, which {@code MssqlResultParser} read with {@code getTimestamp}, refused by the
     * driver ("The conversion from timestamp to TIMESTAMP is unsupported"), so {@code select *} from such a table failed
     * the whole query. The column now comes back as its 8 bytes, the ones plain JDBC reads, and the other column as before.
     */
    @Test
    public void tableWithARowversionColumnReturnsItsBytesBF049() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_rowversion", "create table dbo.t_rowversion (id int, rv rowversion)", "insert into dbo.t_rowversion (id) values (1)");
            String typeName;
            byte[] expected;
            try (Statement statement = jdbc.createStatement(); ResultSet resultSet = statement.executeQuery("select rv from dbo.t_rowversion")) {
                typeName = resultSet.getMetaData().getColumnTypeName(1);
                resultSet.next();
                expected = resultSet.getBytes(1);
            }
            MssqlDatasourceConfig config = config();
            HikariPerfWrapper pool = connect(config);
            try {
                Object data = sql(pool, config, "select * from dbo.t_rowversion", Map.of());
                Object rv = cell(data, "rv");
                System.out.println("[MssqlDatabaseTest] select * with a rowversion column (driver type " + typeName + "): id " + cell(data, "id")
                        + ", rv " + (rv instanceof byte[] bytes ? java.util.Arrays.toString(bytes) : rv));
                assertEquals(ROWVERSION_TYPE_NAME, typeName, "the driver's name for a rowversion column");
                assertEquals(1, cell(data, "id"));
                assertEquals(ROWVERSION_BYTES, expected.length);
                assertArrayEquals(expected, (byte[]) rv);
            } finally {
                destroy(pool);
            }
        }
    }

    // ---- GUI commands

    @Test
    public void guiCommandsChangeTheRealTableAndAnInjectionValueIsStoredAsText() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_gui", "create table dbo.t_gui (id int primary key, name nvarchar(100))");
            Object inserted = gui("insert", Map.of("table", "dbo.t_gui", "changeSet", keyValues("id", "{{id}}", "name", "{{name}}")), Map.of("id", 1, "name", INJECTION));
            System.out.println("[MssqlDatabaseTest] insert: " + inserted);
            assertEquals(1, ((Map<?, ?>) inserted).get("affectedRows"));
            assertEquals(List.of(Map.of("id", 1, "name", INJECTION)), rows(jdbc, "select id, name from dbo.t_gui"), "the value is stored as text, the table is intact");

            Map<String, Object> updateDetail = filterOn("dbo.t_gui", "id", true);
            updateDetail.put("changeSet", keyValues("name", "{{name}}"));
            gui("UPDATE", updateDetail, Map.of("key", 1, "name", "o'brien"));
            assertEquals(List.of("o'brien"), column(jdbc, "select name from dbo.t_gui where id = 1", "name"));

            gui("BULK_INSERT", Map.of("table", "dbo.t_gui", "records", "[{\"id\":2,\"name\":\"b\"},{\"id\":3,\"name\":\"c\"}]"), Map.of());
            assertEquals(List.of("o'brien", "b", "c"), column(jdbc, "select name from dbo.t_gui order by id", "name"));
            gui("BULK_UPDATE", Map.of("table", "dbo.t_gui", "primaryKey", "id", "records", "[{\"id\":2,\"name\":\"B\"},{\"id\":3,\"name\":\"C\"}]"), Map.of());
            assertEquals(List.of("o'brien", "B", "C"), column(jdbc, "select name from dbo.t_gui order by id", "name"));

            gui("DELETE", filterOn("dbo.t_gui", "id", false), Map.of("key", 3));
            assertEquals(List.of(1, 2), column(jdbc, "select id from dbo.t_gui order by id", "id"));
        }
    }

    /**
     * F01 (GitHub #1641) on a real SQL Server: a bulk update with a filter changes the records' rows that match it; a record whose
     * row the filter excludes keeps its value (the filter used to be ignored, so that row was updated too).
     */
    @Test
    public void guiBulkUpdateWithAFilterLeavesTheRowTheFilterExcludesF01() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_bulk_filter", "create table dbo.t_bulk_filter (id int primary key, name nvarchar(20), status nvarchar(10))",
                    "insert into dbo.t_bulk_filter values (1, 'a', 'open'), (2, 'b', 'closed'), (3, 'c', 'open')");
            Object updated = gui("BULK_UPDATE", Map.of("table", "dbo.t_bulk_filter", "primaryKey", "id",
                    "records", "[{\"id\":1,\"name\":\"A\"},{\"id\":2,\"name\":\"B\"}]",
                    "filterBy", List.of(Map.of("column", "status", "condition", "=", "value", "{{status}}"))), Map.of("status", "open"));
            System.out.println("[MssqlDatabaseTest] F01 bulk update with filter status = open: " + updated);
            assertEquals(List.of("A", "b", "c"), column(jdbc, "select name from dbo.t_bulk_filter order by id", "name"));
        }
    }

    @Test
    public void topOneChangesAndDeletesExactlyOneOfThreeMatchingRows() throws Exception {
        try (Connection jdbc = jdbc()) {
            execute(jdbc, "drop table if exists dbo.t_top", "create table dbo.t_top (id int, grp int, marker nvarchar(10))",
                    "insert into dbo.t_top values (1, 1, 'orig'), (2, 1, 'orig'), (3, 1, 'orig'), (4, 2, 'orig')");

            Map<String, Object> update = filterOn("dbo.t_top", "grp", false);
            update.put("changeSet", keyValues("marker", "changed"));
            Object updated = gui("UPDATE", update, Map.of("key", 1));
            System.out.println("[MssqlDatabaseTest] update top (1): " + updated);
            assertEquals(1, ((Map<?, ?>) updated).get("affectedRows"));
            assertEquals(1, rows(jdbc, "select * from dbo.t_top where marker = 'changed'").size(), "exactly one row changed, the server accepts the double space");

            Object deleted = gui("DELETE", filterOn("dbo.t_top", "grp", false), Map.of("key", 1));
            assertEquals(1, ((Map<?, ?>) deleted).get("affectedRows"));
            assertEquals(3, rows(jdbc, "select * from dbo.t_top").size(), "exactly one of the three matching rows is gone");

            Object all = gui("DELETE", filterOn("dbo.t_top", "grp", true), Map.of("key", 1));
            assertEquals(2, ((Map<?, ?>) all).get("affectedRows"));
            assertEquals(List.of(4), column(jdbc, "select id from dbo.t_top", "id"), "the row of the other group stays");

            Map<String, Object> multiUpdate = filterOn("dbo.t_top", "grp", true);
            multiUpdate.put("changeSet", keyValues("marker", "all"));
            assertEquals(1, ((Map<?, ?>) gui("UPDATE", multiUpdate, Map.of("key", 2))).get("affectedRows"));
            assertEquals(List.of("all"), column(jdbc, "select marker from dbo.t_top", "marker"));
        }
    }

    // ---- NEW-9: an update count followed directly by a failing statement

    /** Drops and recreates {@link #NEW9_TABLE} with the single row 1, so a case does not depend on an earlier one. */
    private static void resetNew9Table(Connection jdbc) {
        execute(jdbc, "drop table if exists " + NEW9_TABLE, "create table " + NEW9_TABLE + " (id int primary key)",
                "insert into " + NEW9_TABLE + " values (1)");
    }

    /** Runs {@code sql} on a fresh pool of {@code config}, prepared or plain; a plain run first proves it really is plain. */
    private static Object runNew9(MssqlDatasourceConfig config, String sql, boolean plain) {
        Map<String, Object> queryConfig = sqlConfig(sql);
        queryConfig.put(DISABLE_PREPARED_KEY, plain);
        SqlBasedQueryExecutionContext context = EXECUTOR.buildQueryExecutionContext(config, queryConfig, Map.of(), null);
        assertEquals(plain, context.isDisablePreparedStatement(), "the query runs " + (plain ? "plain" : "prepared"));
        HikariPerfWrapper pool = connect(config);
        try {
            return run(pool, config, queryConfig, Map.of());
        } finally {
            destroy(pool);
        }
    }

    private static void assertFailsWith(Connection jdbc, String label, Supplier<Object> query, String messagePart, List<Object> idsAfter) {
        resetNew9Table(jdbc);
        PluginException thrown = assertThrows(PluginException.class, query::get, label + ": the failing statement must fail the query");
        System.out.println("[MssqlDatabaseTest] NEW-9 " + label + ": " + thrown.getMessage());
        assertEquals(QUERY_EXECUTION_ERROR, thrown.getError(), label);
        assertTrue(thrown.getMessage().contains(messagePart), label + ": " + thrown.getMessage());
        assertEquals(idsAfter, column(jdbc, "select id from " + NEW9_TABLE + " order by id", "id"), label);
    }

    /**
     * NEW-9: SQL Server raises the error of the statement after an update count from {@code getGeneratedKeys}, which the
     * executor took for "no keys", so the query answered {@code {affectedRows=1}}. It now fails, prepared and plain; the
     * earlier write stays (auto-commit, as for any failing batch), a read-only pool rolls it back. A failure that already
     * surfaced through {@code getMoreResults} (a result set after the write) keeps failing.
     */
    @Test
    public void aFailingStatementAfterAWriteFailsTheQueryNEW9() throws Exception {
        MssqlDatasourceConfig prepared = config();
        MssqlDatasourceConfig plainAllowed = config(USER, PASSWORD, false, false, true);
        MssqlDatasourceConfig readonly = config(USER, PASSWORD, false, true);
        try (Connection jdbc = jdbc()) {
            assertAll(
                    () -> assertFailsWith(jdbc, "prepared", () -> runNew9(prepared, NEW9_WRITE_THEN_DUPLICATE, false), DUPLICATE_KEY_TEXT, List.of(1, 2)),
                    () -> assertFailsWith(jdbc, "plain", () -> runNew9(plainAllowed, NEW9_WRITE_THEN_DUPLICATE, true), DUPLICATE_KEY_TEXT, List.of(1, 2)),
                    () -> assertFailsWith(jdbc, "read-only prepared", () -> runNew9(readonly, NEW9_WRITE_THEN_DUPLICATE, false), DUPLICATE_KEY_TEXT, List.of(1)),
                    () -> assertFailsWith(jdbc, "prepared, result set after the write", () -> runNew9(prepared, NEW9_WRITE_THEN_DIVIDE_BY_ZERO, false),
                            DIVIDE_BY_ZERO_TEXT, List.of(1, 2)));
        }
    }

    /**
     * NEW-9 guard: the driver's own "no keys" exception after an update count (it carries no server error) still means "no
     * keys", prepared and plain, so a batch without a failing statement succeeds. The answer is today's: only the first
     * count, the second is lost (NEW-50, not fixed here); fixing NEW-50 changes the expected value below. Prepared, the
     * answer also carries the null key that every write without a key carries ({@code MssqlQueryExecutor}); with driver
     * 10.2.1 this batch answered without it, because the driver threw there where driver 13.6.2 hands out an empty result set.
     */
    @Test
    public void aWriteBatchWithoutAFailingStatementStillSucceedsNEW9() throws Exception {
        try (Connection jdbc = jdbc()) {
            for (boolean plain : new boolean[] {false, true}) {
                resetNew9Table(jdbc);
                Object answer = runNew9(config(USER, PASSWORD, false, false, plain), NEW9_TWO_WRITES, plain);
                System.out.println("[MssqlDatabaseTest] NEW-9 guard, plain=" + plain + ": two writes -> " + answer);
                Object expected = plain ? Map.of("affectedRows", 1) : Map.of("affectedRows", 1, "generatedKeys", java.util.Arrays.asList((Object) null));
                assertEquals(expected, answer, "plain=" + plain);
                assertEquals(List.of(1, 2, 3), column(jdbc, "select id from " + NEW9_TABLE + " order by id", "id"), "plain=" + plain);
            }
        }
    }
}
