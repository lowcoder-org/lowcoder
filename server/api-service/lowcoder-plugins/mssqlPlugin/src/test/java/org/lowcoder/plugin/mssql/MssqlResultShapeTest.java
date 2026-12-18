package org.lowcoder.plugin.mssql;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.lowcoder.plugin.mssql.model.MssqlDatasourceConfig;
import org.lowcoder.sdk.plugin.common.sql.HikariPerfWrapper;

import java.sql.Connection;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertAll;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.config;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.connect;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.destroy;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.execute;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.jdbc;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.run;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.sqlConfig;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.USER;
import static org.lowcoder.plugin.mssql.MssqlContainerSupport.PASSWORD;

/**
 * The shape of the answer of a SQL-mode query for each kind of statement, against a real SQL Server 2022 (the image of
 * {@code ContainerImages.MSSQL_2022}) and the {@code mssql-jdbc} driver of this module's pom. The driver appends a result set
 * named {@code GENERATED_KEYS} to a statement that asks for generated keys; the answers below are those of driver 10.2.1,
 * which the executor must keep giving whatever that result set holds: a query's own rows alone (no extra empty list), and
 * {@code generatedKeys: [null]} for a statement that created no key.
 * <p>Limits: the cases run on one connection each, in prepared and in plain mode; SQL Server's other statement kinds (DDL,
 * {@code MERGE}, batches with a failing statement) are not pinned here. Heavy-container tag: the default build does not run
 * it (run it with {@code -Dheavy.excluded= -Dgroups=heavy-container}).
 */
@Tag("heavy-container")
public class MssqlResultShapeTest {

    static final String AFFECTED_ROWS = "affectedRows";
    static final String GENERATED_KEYS = "generatedKeys";
    static final String DISABLE_PREPARED_KEY = "disablePreparedStatement";
    static final String TABLE_WITH_IDENTITY = "dbo.t_shape_identity";
    static final String TABLE_WITHOUT_IDENTITY = "dbo.t_shape_plain";
    static final String PROCEDURE_WITH_ROWS = "dbo.p_shape_rows";
    static final String PROCEDURE_WITHOUT_ROWS = "dbo.p_shape_none";

    /** One statement, the rows to seed first, and the answer the executor must give prepared and plain. */
    private record Case(String label, List<String> seed, String sql, Object prepared, Object plain) {
        Case(String label, String sql, Object expected) {
            this(label, List.of(), sql, expected, expected);
        }
    }

    private static List<Object> listOf(Object... values) {
        return new ArrayList<>(Arrays.asList(values));
    }

    private static Map<String, Object> written(int affectedRows, List<Object> generatedKeys) {
        return Map.of(AFFECTED_ROWS, affectedRows, GENERATED_KEYS, generatedKeys);
    }

    private static Map<String, Object> writtenWithoutKeys(int affectedRows) {
        return Map.of(AFFECTED_ROWS, affectedRows);
    }

    private static final List<String> ONE_ROW = List.of("insert into " + TABLE_WITH_IDENTITY + " (v) values ('s')");

    /**
     * The answers are those of driver 10.2.1, observed against the same image before the driver was updated. A plain
     * statement differs from a prepared one where the driver refuses to hand out keys for it (an update, a delete, a common
     * table expression): there are no keys then, as there never were.
     */
    private static List<Case> cases() {
        return List.of(
                new Case("select", "select 'x' as g", List.of(Map.of("g", "x"))),
                new Case("select without a row", "select 'x' as g where 1 = 0", List.of()),
                new Case("select of one column named like the keys column, without a row", "select 'x' as GENERATED_KEYS where 1 = 0", List.of()),
                new Case("insert with an identity column", "insert into " + TABLE_WITH_IDENTITY + " (v) values ('a')", written(1, listOf(new java.math.BigDecimal(1)))),
                new Case("insert of two rows with an identity column", "insert into " + TABLE_WITH_IDENTITY + " (v) values ('a'), ('b')", written(2, listOf(new java.math.BigDecimal(2)))),
                new Case("insert without an identity column", "insert into " + TABLE_WITHOUT_IDENTITY + " (v) values ('a')", written(1, listOf((Object) null))),
                new Case("insert through a common table expression", List.of(),
                        "with t as (select 'q' as v) insert into " + TABLE_WITH_IDENTITY + " (v) select v from t", written(1, listOf(new java.math.BigDecimal(1))), writtenWithoutKeys(1)),
                new Case("insert with an output clause", "insert into " + TABLE_WITH_IDENTITY + " (v) output inserted.id values ('o')", List.of(Map.of("id", 1))),
                new Case("update", ONE_ROW, "update " + TABLE_WITH_IDENTITY + " set v = 'z' where id = 1", written(1, listOf((Object) null)), writtenWithoutKeys(1)),
                new Case("update that matches no row", ONE_ROW, "update " + TABLE_WITH_IDENTITY + " set v = 'z' where id = -1", written(0, listOf((Object) null)), writtenWithoutKeys(0)),
                new Case("delete", ONE_ROW, "delete from " + TABLE_WITH_IDENTITY + " where id = 1", written(1, listOf((Object) null)), writtenWithoutKeys(1)),
                new Case("procedure that returns rows", "exec " + PROCEDURE_WITH_ROWS, List.of(Map.of("n", 1))),
                new Case("procedure that returns nothing", List.of(), "exec " + PROCEDURE_WITHOUT_ROWS, List.of(), writtenWithoutKeys(-1)),
                // Pins today's answer, the same as with driver 10.2.1: the select after the write is read as the write's keys
                // and the query's own select result is lost. Not changed here.
                new Case("write followed by a select", "insert into " + TABLE_WITH_IDENTITY + " (v) values ('c'); select 'x' as g",
                        written(1, listOf("x"))));
    }

    /** Recreates the objects of every case, so a case does not depend on an earlier one (the first identity value is 1). */
    private static void resetObjects(Connection jdbc, List<String> seed) {
        execute(jdbc,
                "drop table if exists " + TABLE_WITH_IDENTITY,
                "create table " + TABLE_WITH_IDENTITY + " (id int identity primary key, v varchar(10))",
                "drop table if exists " + TABLE_WITHOUT_IDENTITY,
                "create table " + TABLE_WITHOUT_IDENTITY + " (v varchar(10))",
                "drop procedure if exists " + PROCEDURE_WITH_ROWS,
                "drop procedure if exists " + PROCEDURE_WITHOUT_ROWS);
        execute(jdbc, "create procedure " + PROCEDURE_WITH_ROWS + " as select 1 as n");
        execute(jdbc, "create procedure " + PROCEDURE_WITHOUT_ROWS + " as begin set nocount on; end");
        execute(jdbc, seed.toArray(String[]::new));
    }

    private static Object answer(MssqlDatasourceConfig config, String sql, boolean plain) {
        Map<String, Object> queryConfig = sqlConfig(sql);
        queryConfig.put(DISABLE_PREPARED_KEY, plain);
        HikariPerfWrapper pool = connect(config);
        try {
            return run(pool, config, queryConfig, Map.of());
        } finally {
            destroy(pool);
        }
    }

    @Test
    public void everyKindOfStatementKeepsItsAnswerAcrossDriverVersions() throws Exception {
        MssqlDatasourceConfig prepared = config();
        MssqlDatasourceConfig plainAllowed = config(USER, PASSWORD, false, false, true);
        try (Connection jdbc = jdbc()) {
            List<org.junit.jupiter.api.function.Executable> checks = new ArrayList<>();
            for (Case testCase : cases()) {
                for (boolean plain : new boolean[] {false, true}) {
                    checks.add(() -> {
                        resetObjects(jdbc, testCase.seed());
                        Object actual = answer(plain ? plainAllowed : prepared, testCase.sql(), plain);
                        System.out.println("[MssqlResultShapeTest] " + (plain ? "plain" : "prepared") + " " + testCase.label() + " -> " + actual);
                        assertEquals(plain ? testCase.plain() : testCase.prepared(), actual, testCase.label() + (plain ? " (plain)" : " (prepared)"));
                    });
                }
            }
            assertAll(checks);
        }
    }
}
