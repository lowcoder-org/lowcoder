package org.lowcoder.plugin.sql;

import jakarta.annotation.Nonnull;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.tuple.Pair;
import org.lowcoder.sdk.exception.PluginException;
import org.lowcoder.sdk.models.QueryExecutionResult;
import org.lowcoder.sdk.plugin.common.sql.JsonSafeIntegers;
import org.lowcoder.sdk.plugin.common.sql.ResultSetParser;
import org.lowcoder.sdk.plugin.common.sql.SqlBasedQueryExecutionContext;
import org.lowcoder.sdk.plugin.sqlcommand.GuiSqlCommand;
import org.lowcoder.sdk.plugin.sqlcommand.GuiSqlCommand.GuiSqlCommandRenderResult;
import org.lowcoder.sdk.plugin.sqlcommand.command.UpdateOrDeleteSingleCommandRenderResult;

import java.math.BigDecimal;
import java.sql.*;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static com.google.common.collect.Lists.newArrayList;
import static com.google.common.collect.Maps.newHashMapWithExpectedSize;
import static java.util.Collections.emptyList;
import static org.lowcoder.sdk.exception.PluginCommonError.PREPARED_STATEMENT_BIND_PARAMETERS_ERROR;
import static org.lowcoder.sdk.exception.PluginCommonError.QUERY_EXECUTION_ERROR;
import static org.lowcoder.sdk.util.ExceptionUtils.wrapException;
import static org.lowcoder.sdk.util.JsonUtils.toJson;
import static org.lowcoder.sdk.util.MustacheHelper.*;

@Slf4j
public class GeneralSqlExecutor {

    /** The column of the extra result set the SQL Server driver appends to a statement that asks for generated keys. */
    static final String GENERATED_KEYS_COLUMN = "GENERATED_KEYS";

    private final boolean supportGenerateKeys;

    public GeneralSqlExecutor(boolean supportGenerateKeys) {
        this.supportGenerateKeys = supportGenerateKeys;
    }

    public GeneralSqlExecutor() {
        this(true);
    }

    @Nonnull
    public final QueryExecutionResult execute(Connection connection, SqlBasedQueryExecutionContext context) {

        GuiSqlCommand guiSqlCommand = context.getGuiSqlCommand();
        boolean guiMode = guiSqlCommand != null;
        String query = context.getQuery();
        boolean isPreparedStatement = guiMode || !context.isDisablePreparedStatement();
        Map<String, Object> requestParams = new HashMap<>(context.getRequestParams());

        StatementInput statementInput = getSqlExecutionInput(guiSqlCommand, query, isPreparedStatement, requestParams);
        return doExecute(connection, statementInput);
    }

    private QueryExecutionResult doExecute(Connection connection, StatementInput statementInput) {
        Pair<Statement, Boolean> executionResult = getStatementAndExecute(connection, statementInput);

        boolean isResultSet = executionResult.getRight();
        try (Statement statement = executionResult.getLeft()) {
            return parseExecuteResult(statement, isResultSet);
        } catch (SQLException e) {
            throw wrapException(QUERY_EXECUTION_ERROR, "QUERY_EXECUTION_ERROR", e);
        }
    }

    private QueryExecutionResult parseExecuteResult(Statement statement, boolean isResultSet) throws SQLException {

        List<Object> result = newArrayList();
        int updateCount = statement.getUpdateCount();
        do {
            if (isResultSet) {
                try (ResultSet resultSet = statement.getResultSet()) {
                    boolean generatedKeysColumn = isGeneratedKeysColumn(resultSet);
                    List<Map<String, Object>> dataRows = parseDataRows(resultSet);
                    if (!isGeneratedKeysWithNullValue(dataRows) && !(generatedKeysColumn && dataRows.isEmpty())) {
                        result.add(dataRows);
                    }
                }
            } else {
                result.add(getAffectRowsAndGeneratedKeys(statement, updateCount));
            }

            isResultSet = statement.getMoreResults();
            updateCount = statement.getUpdateCount();
        } while (isResultSet || updateCount != -1);

        if (result.size() == 1) {
            return QueryExecutionResult.success(result.get(0));
        }

        return QueryExecutionResult.success(result);
    }

    protected List<Map<String, Object>> parseDataRows(ResultSet resultSet) throws SQLException {
        return ResultSetParser.parseRows(resultSet);
    }

    private Map<String, Object> getAffectRowsAndGeneratedKeys(Statement statement, int updateCount) throws SQLException {
        Map<String, Object> result = newHashMapWithExpectedSize(2);
        result.put("affectedRows", updateCount);

        ResultSet generatedKeys = getGeneratedKeys(statement);
        if (generatedKeys == null) {
            return result;
        }

        try (generatedKeys) {
            List<Object> generatedIds = getGeneratedIds(generatedKeys);
            if (generatedIds.isEmpty() && reportsEmptyGeneratedKeysAsNull()) {
                generatedIds.add(null);
            }
            if (!generatedIds.isEmpty()) {
                result.put("generatedKeys", generatedIds);
            }
        }
        return result;
    }

    private ResultSet getGeneratedKeys(Statement statement) throws SQLException {
        // Oracle will throw exception here in some cases, so we catch the exception here
        try {
            return statement.getGeneratedKeys();
        } catch (Exception e) {
            if (e instanceof SQLException sqlException && isQueryFailure(sqlException)) {
                throw sqlException;
            }
            return null;
        }
    }

    /**
     * Whether a {@link SQLException} that {@link Statement#getGeneratedKeys()} throws reports a failure of the query itself
     * rather than that no keys can be read (NEW-9: SQL Server raises the error of the next statement of a batch there). A
     * failure is rethrown and fails the query as QUERY_EXECUTION_ERROR; anything else means "no keys". The default is
     * false: every exception means "no keys", as Oracle needs.
     * <p>Limits: only the exception of {@code getGeneratedKeys} is asked (a failure surfacing from {@code getMoreResults}
     * already fails the query); any other exception type always means "no keys"; whether other drivers lose errors the same
     * way was not examined.
     */
    protected boolean isQueryFailure(SQLException e) {
        return false;
    }

    /**
     * Whether {@code resultSet} has the single column {@value #GENERATED_KEYS_COLUMN} that the SQL Server driver appends as an
     * extra result set when keys are requested. Driver 10.2.1 filled it with one row holding null, which
     * {@link #isGeneratedKeysWithNullValue} drops; driver 13.6.2 leaves it empty, which an empty result set of that shape
     * must be dropped for as well. Limits: a query of the user's own that returns a single column of that name, with no row
     * or with one row, is dropped too (it already was with one row).
     */
    private static boolean isGeneratedKeysColumn(ResultSet resultSet) throws SQLException {
        ResultSetMetaData metaData = resultSet.getMetaData();
        return metaData.getColumnCount() == 1 && GENERATED_KEYS_COLUMN.equalsIgnoreCase(metaData.getColumnLabel(1));
    }

    /**
     * Whether a generated-keys result set that has no row is reported as a single null key ({@code "generatedKeys": [null]}).
     * SQL Server driver 10.2.1 answered a statement that created no key (an update, a delete, an insert into a table without
     * an identity column) with one row holding null, and apps read that answer; driver 13.6.2 answers with no row. The
     * default is false: no row means no keys. Limits: it applies only when the driver hands back a generated-keys result set,
     * not when it throws or returns none (then there are no keys, as before).
     */
    protected boolean reportsEmptyGeneratedKeysAsNull() {
        return false;
    }

    private static boolean isGeneratedKeysWithNullValue(List<Map<String, Object>> dataRows) {
        if (dataRows.size() != 1) {
            return false;
        }
        Map<String, Object> map = dataRows.get(0);
        if (map.size() == 1) {
            return map.containsKey(GENERATED_KEYS_COLUMN);
        }
        return false;
    }

    private Pair<Statement, Boolean> getStatementAndExecute(Connection connection, StatementInput statementInput) {

        if (statementInput instanceof UpdateOrDeleteSingleRowStatementInput comboInput) {
            StatementInput selectInput = comboInput.getSelectInput();
            QueryExecutionResult selectResult = doExecute(connection, selectInput);
            int selectCount = getSelectCount(selectResult);
            if (selectCount > 1) {
                throw new PluginException(QUERY_EXECUTION_ERROR, "AFFECT_MORE_THAN_ONE_ROWS_FOR_SINGLE_COMMAND");
            }
        }

        try {
            if (statementInput.isPreparedStatement()) {
                String sql = statementInput.getSql();
                // A copy: the sort rewrite below removes params, and the input list may be immutable (BF-048: the default
                // getPreparedStatementInput builds it with Stream.toList(), so a sort map failed on MySQL, MSSQL and Oracle).
                List<Object> params = newArrayList(statementInput.getParams());
                List<String> paramNames = newArrayList(statementInput.getParamNames()); // BF-123: removed with their values

                int orderByIndex;
                String sortValue;
                do {
                    orderByIndex = -1;
                    sortValue = null;
                    for (int i = 0; i < params.size(); i++) {
                        Object param = params.get(i);
                        if (param instanceof Map<?, ?> map && map.containsKey("sort")) {
                            orderByIndex = i; // Index of the ? to replace (0-based)
                            sortValue = String.valueOf(map.get("sort")); // e.g., "ASC" or "DESC"
                            break;
                        }
                    }

                    if (orderByIndex >= 0 && sortValue != null) {
                        // Validate sortValue to prevent SQL injection
                        if (!sortValue.equalsIgnoreCase("ASC") && !sortValue.equalsIgnoreCase("DESC")) {
                            sortValue = "ASC"; // Default to ASC if invalid
                        }

                        // Split the SQL at the ? placeholders
                        String[] sqlParts = sql.split("\\?", -1);
                        if (orderByIndex < sqlParts.length - 1) {
                            // Rebuild the SQL, replacing the ? at orderByIndex with sortValue
                            StringBuilder newSql = new StringBuilder();
                            for (int i = 0; i < sqlParts.length; i++) {
                                newSql.append(sqlParts[i]);
                                if (i < sqlParts.length - 1) {
                                    if (i == orderByIndex) {
                                        newSql.append(sortValue); // Insert ASC or DESC
                                    } else {
                                        newSql.append("?"); // Keep other placeholders
                                    }
                                }
                            }
                            sql = newSql.toString();

                            // Remove the Map from params since it's no longer a bind parameter
                            params.remove(orderByIndex);
                            if (orderByIndex < paramNames.size()) {
                                paramNames.remove(orderByIndex);
                            }
                        }
                    }
                } while(orderByIndex >= 0);

                var statement = connection.prepareStatement(sql,
                        statementInput.returnsGeneratedKeys() ? Statement.RETURN_GENERATED_KEYS : Statement.NO_GENERATED_KEYS);

                bindPreparedStatementParams(statement, params, paramNames);
                var isResultSet = statement.execute();
                return Pair.of(statement, isResultSet);
            }

            var statement = connection.createStatement();
            boolean isResultSet;
            if (supportGenerateKeys) {
                isResultSet = statement.execute(statementInput.getSql(), Statement.RETURN_GENERATED_KEYS);
            } else {
                isResultSet = statement.execute(statementInput.getSql());
            }
            return Pair.of(statement, isResultSet);
        } catch (Exception e) {
            throw wrapException(QUERY_EXECUTION_ERROR, "QUERY_EXECUTION_ERROR", e);
        }
    }

    @SuppressWarnings("unchecked")
    private static int getSelectCount(QueryExecutionResult queryExecutionResult) {
        List<Map<String, Object>> selectResult = (List<Map<String, Object>>) queryExecutionResult.getData();
        if (selectResult.get(0).get("count") instanceof Number count) {
            return count.intValue();
        }
        throw new PluginException(QUERY_EXECUTION_ERROR, "FAIL_TO_GET_AFFECTED_ROW_COUNT");
    }

    private StatementInput getSqlExecutionInput(GuiSqlCommand guiSqlCommand, String query, boolean isPreparedStatement,
            Map<String, Object> requestParams) {
        if (isPreparedStatement) {
            return getPreparedStatementSqlInput(guiSqlCommand, query, requestParams);
        }
        String renderedSql = renderMustacheString(query, requestParams);
        return StatementInput.fromSql(false, renderedSql, emptyList());
    }

    private StatementInput getPreparedStatementSqlInput(GuiSqlCommand guiSqlCommand, String query, Map<String, Object> requestParams) {
        if (guiSqlCommand != null) {
            GuiSqlCommandRenderResult renderResult = guiSqlCommand.render(requestParams);
            if (renderResult instanceof UpdateOrDeleteSingleCommandRenderResult updateOrDeleteSingle) {
                return StatementInput.fromUpdateOrDeleteSingleRowSql(updateOrDeleteSingle);
            }

            return StatementInput.fromRenderResult(renderResult);
        }

        return getPreparedStatementInput(query, requestParams);
    }

    protected StatementInput getPreparedStatementInput(String query, Map<String, Object> requestParams) {
        List<String> mustacheKeysInOrder = extractMustacheKeysInOrder(query);
        String preparedSql = doPrepareStatement(query, mustacheKeysInOrder, requestParams);
        List<Object> bindParams = mustacheKeysInOrder.stream()
                .map(requestParams::get)
                .toList();
        return StatementInput.fromSql(true, preparedSql, bindParams, mustacheKeysInOrder);
    }

    private void bindPreparedStatementParams(PreparedStatement preparedQuery, List<Object> bindParams, List<String> paramNames) {
        try {
            for (int index = 0; index < bindParams.size(); index++) {
                Object value = bindParams.get(index);
                bindParam(index + 1, value, preparedQuery, bindKeyName(paramNames, index));
            }
        } catch (Exception e) {
            throw wrapException(PREPARED_STATEMENT_BIND_PARAMETERS_ERROR, "PREPARED_STATEMENT_BIND_PARAMETERS_ERROR", e);
        }
    }

    /** Before the 1-based position of a parameter that has no mustache key, in a bind error: {@code #2}. */
    static final String UNNAMED_PARAMETER_PREFIX = "#";

    /**
     * The name a bind error (PS_BIND_ERROR) gives the parameter at {@code index} (BF-123: it was always the empty string): its
     * mustache key, or, when the statement has no keys (a GUI statement, whose render result carries values only), its
     * 1-based position among the placeholders after {@link #UNNAMED_PARAMETER_PREFIX}.
     */
    static String bindKeyName(List<String> paramNames, int index) {
        return index < paramNames.size() ? paramNames.get(index) : UNNAMED_PARAMETER_PREFIX + (index + 1);
    }

    private List<Object> getGeneratedIds(ResultSet generatedKeys) throws SQLException {
        if (generatedKeys == null) {
            return emptyList();
        }
        List<Object> array = newArrayList();
        while (generatedKeys.next()) {
            array.add(JsonSafeIntegers.toJsonSafe(generatedKeys.getObject(1)));
        }
        return array;
    }

    private void bindParam(int bindIndex, Object value, PreparedStatement preparedStatement, String bindKeyName) throws SQLException {
        if (value == null) {
            try {
                ParameterMetaData parameterMetaData = preparedStatement.getParameterMetaData();
                int paramType = parameterMetaData.getParameterType(bindIndex);
                preparedStatement.setNull(bindIndex, paramType);
            } catch(Exception e) {
                preparedStatement.setNull(bindIndex, java.sql.Types.NULL);
            }
            return;
        }
        if (value instanceof Integer intValue) {
            preparedStatement.setInt(bindIndex, intValue);
            return;
        }
        if (value instanceof Long longValue) {
            preparedStatement.setLong(bindIndex, longValue);
            return;
        }
        if (value instanceof Float || value instanceof Double) {
            preparedStatement.setBigDecimal(bindIndex, new BigDecimal(String.valueOf(value)));
            return;
        }
        if (value instanceof BigDecimal bigDecimal) {
            preparedStatement.setBigDecimal(bindIndex, bigDecimal);
            return;
        }

        if (value instanceof Boolean boolValue) {
            preparedStatement.setBoolean(bindIndex, boolValue);
            return;
        }
        if (value instanceof Map<?, ?> || value instanceof Collection<?>) {
            preparedStatement.setString(bindIndex, toJson(value));
            return;
        }
        if (value instanceof String strValue) {
            preparedStatement.setString(bindIndex, strValue);
            return;
        }

        if (value instanceof byte[] bytesValue) {
            preparedStatement.setBytes(bindIndex, bytesValue);
            return;
        }

        if (value instanceof Date date) {
            preparedStatement.setDate(bindIndex, date);
            return;
        }

        if (value instanceof Time time) {
            preparedStatement.setTime(bindIndex, time);
            return;
        }

        if (value instanceof Timestamp timestamp) {
            preparedStatement.setTimestamp(bindIndex, timestamp);
            return;
        }

        throw new PluginException(PREPARED_STATEMENT_BIND_PARAMETERS_ERROR, "PS_BIND_ERROR", bindKeyName, value.getClass().getSimpleName());
    }

    public static class StatementInput {

        private final boolean preparedStatement;
        private final String sql;
        private final List<Object> params;
        private final boolean returnsGeneratedKeys;
        private final List<String> paramNames;

        private StatementInput(boolean preparedStatement, String sql, List<Object> params, boolean returnsGeneratedKeys,
                List<String> paramNames) {
            this.preparedStatement = preparedStatement;
            this.sql = sql;
            this.params = params;
            this.returnsGeneratedKeys = returnsGeneratedKeys;
            this.paramNames = paramNames;
        }

        public static StatementInput fromSql(boolean preparedStatement, String sql, List<Object> params) {
            return fromSql(preparedStatement, sql, params, emptyList());
        }

        /** A statement whose parameters are the mustache keys {@code paramNames}, in placeholder order (BF-123). */
        public static StatementInput fromSql(boolean preparedStatement, String sql, List<Object> params, List<String> paramNames) {
            return new StatementInput(preparedStatement, sql, params, true, paramNames);
        }

        /** A prepared GUI statement; it asks for generated keys only when the render result does (BF-050). */
        public static StatementInput fromRenderResult(GuiSqlCommandRenderResult renderResult) {
            return new StatementInput(true, renderResult.sql(), renderResult.bindParams(), renderResult.returnsGeneratedKeys(), emptyList());
        }

        public static StatementInput fromUpdateOrDeleteSingleRowSql(UpdateOrDeleteSingleCommandRenderResult updateOrDeleteSingle) {
            return new UpdateOrDeleteSingleRowStatementInput(updateOrDeleteSingle.sql(), updateOrDeleteSingle.bindParams(),
                    updateOrDeleteSingle.getSelectQuery(), updateOrDeleteSingle.getSelectBindParams());
        }

        public boolean isPreparedStatement() {
            return preparedStatement;
        }

        public String getSql() {
            return sql;
        }

        public List<Object> getParams() {
            return params;
        }

        /** The mustache key of each parameter, in order; empty when the statement has none (a GUI statement). */
        public List<String> getParamNames() {
            return paramNames;
        }

        /** Whether a prepared statement is created with {@code RETURN_GENERATED_KEYS}. */
        public boolean returnsGeneratedKeys() {
            return returnsGeneratedKeys;
        }

    }

    public static class UpdateOrDeleteSingleRowStatementInput extends StatementInput {

        private final String selectSql;
        private final List<Object> selectParams;

        private UpdateOrDeleteSingleRowStatementInput(String sql, List<Object> params, String selectSql, List<Object> selectParams) {
            super(true, sql, params, true, emptyList());
            this.selectSql = selectSql;
            this.selectParams = selectParams;
        }

        public StatementInput getSelectInput() {
            return StatementInput.fromSql(isPreparedStatement(), selectSql(), selectBindParams());
        }

        public String selectSql() {
            return selectSql;
        }

        public List<Object> selectBindParams() {
            return selectParams;
        }
    }
}
