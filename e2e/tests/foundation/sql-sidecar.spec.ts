import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { createMysqlDatasource, mysqlDatasourceBody } from "../../src/api/client";
import { API_OK, API_PATHS, MYSQL, RUN_FLAGS } from "../../src/constants";
import { mysqlConnection, MysqlSidecarMissingError } from "../../src/datasource/mysql";

/** Guards of the opt-in MySQL sidecar. Stack-free: they read the run script and call the helpers; no container is started. */
const E2E_DIR = join(__dirname, "..", "..");
const RUN_SCRIPT = readFileSync(join(E2E_DIR, "scripts", "run-in-docker.sh"), "utf8");
const INIT_SQL = readFileSync(join(E2E_DIR, "fixtures", "mysql", "init.sql"), "utf8");
const CODE_LINES = RUN_SCRIPT.split("\n").filter((line) => !line.trim().startsWith("#"));
const FLAG_BRANCH = "if sql_sidecars_enabled; then";

function functionBody(name: string): string {
  return new RegExp(`^${name}\\(\\) \\{[\\s\\S]*?\\n\\}`, "m").exec(RUN_SCRIPT)?.[0] ?? "";
}

function scriptConstant(name: string): string | undefined {
  return new RegExp(`^readonly ${name}=(?:"([^"]*)"|(\\S+))$`, "m").exec(RUN_SCRIPT)?.slice(1).find((value) => value !== undefined);
}

test.describe("MySQL sidecar: helpers", () => {
  test("mysqlConnection throws a named error without the host variable, and reads the host from it", () => {
    expect(() => mysqlConnection({}), "no variable").toThrow(MysqlSidecarMissingError);
    expect(() => mysqlConnection({ [MYSQL.HOST_ENV]: "" }), "empty variable").toThrow(MysqlSidecarMissingError);
    expect(mysqlConnection({ [MYSQL.HOST_ENV]: "e2e-mysql" })).toEqual({
      host: "e2e-mysql",
      port: MYSQL.PORT,
      database: MYSQL.DATABASE,
      username: MYSQL.USERNAME,
      password: MYSQL.PASSWORD,
    });
  });

  test("createMysqlDatasource posts the mysql datasource body and returns the id", async () => {
    const params = { orgId: "org1", name: "ds", connection: mysqlConnection({ [MYSQL.HOST_ENV]: "e2e-mysql" }) };
    const calls: { url: string; options: unknown }[] = [];
    const request = {
      post: async (url: string, options: unknown) => {
        calls.push({ url, options });
        return { ok: () => true, status: () => 200, text: async () => JSON.stringify({ code: API_OK, success: true, data: { id: "ds1" } }) };
      },
    } as unknown as APIRequestContext;

    expect(await createMysqlDatasource(request, params), "the id").toBe("ds1");
    expect(calls, "one request").toEqual([{ url: API_PATHS.DATASOURCES, options: { data: mysqlDatasourceBody(params) } }]);
    expect(mysqlDatasourceBody(params)).toEqual({
      name: "ds",
      type: "mysql",
      organizationId: "org1",
      datasourceConfig: { ...params.connection, usingSsl: false, extParams: {} },
    });
  });
});

test.describe("MySQL sidecar: the run script", () => {
  test("its constants equal MYSQL, and the init script seeds the table the readiness step reads", () => {
    expect(scriptConstant("MYSQL_PORT"), "port").toBe(String(MYSQL.PORT));
    expect(scriptConstant("MYSQL_DATABASE"), "database").toBe(MYSQL.DATABASE);
    expect(scriptConstant("MYSQL_ROOT_PASSWORD"), "password").toBe(MYSQL.PASSWORD);
    expect(scriptConstant("DEFAULT_MYSQL_IMAGE"), "pinned by tag and digest").toMatch(/^mysql:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
    expect(INIT_SQL, "table").toContain("CREATE TABLE big_numbers");
    expect(INIT_SQL, "row").toContain("VALUES (1, 952445855351957304, 18446744073709551615, 42);");
  });

  test("the container is started, and waited for, only inside the E2E_INCLUDE_SQL_SIDECARS branch", () => {
    const lines = RUN_SCRIPT.split("\n").map((line) => line.trim());
    expect(functionBody("sql_sidecars_enabled"), "the branch asks for the flag").toContain(`[ -n "\${${RUN_FLAGS.INCLUDE_SQL_SIDECARS}:-}" ]`);
    for (const fn of ["start_mysql", "wait_for_mysql"]) {
      const calls = lines.flatMap((line, index) => (line === fn ? [index] : []));
      expect(calls, `${fn} is called exactly once`).toHaveLength(1);
      const at = calls[0] as number;
      expect(lines[at - 1], `${fn} is the first line of the flag's branch`).toBe(FLAG_BRANCH);
      expect(lines[at + 1], `${fn} is the only line of that branch`).toBe("fi");
    }
    expect(functionBody("check_stack_profile"), "the flag is refused on another stack").toMatch(/sql_sidecars_enabled && \[ "\$STACK_PROFILE" != "\$DEFAULT_PROFILE" \]/);
  });

  test("the runner gets the flag and the host name, and the cleanup removes the container", () => {
    expect(functionBody("run_tests"), "the flag is forwarded to the runner").toContain(
      `-e ${RUN_FLAGS.INCLUDE_SQL_SIDECARS}="\${${RUN_FLAGS.INCLUDE_SQL_SIDECARS}:-}"`,
    );
    expect(CODE_LINES.join("\n").match(new RegExp(MYSQL.HOST_ENV, "g")), "the host variable is named once in the script's code").toHaveLength(1);
    expect(functionBody("start_mysql"), "start_mysql appends the runner's host variable").toContain(`SIDECAR_RUNNER_ENV+=(-e "${MYSQL.HOST_ENV}=`);
    expect(functionBody("start_mysql"), "and the --add-host entry").toContain("SIDECAR_ADD_HOST+=(--add-host");
    expect(functionBody("cleanup"), "cleanup removes the container").toMatch(/docker rm -f [^\n]*"\$MYSQL_CONTAINER"/);
    expect(functionBody("wait_for_mysql"), "the server's log is shown on failure").toContain('docker logs --tail "$LOG_TAIL_LINES" "$MYSQL_CONTAINER"');
  });

  test("the readiness loop is bounded by elapsed time, and its probe reads the seeded table over TCP", () => {
    const body = functionBody("wait_for_mysql");
    expect(body, "the start is recorded from the shell's SECONDS").toContain("local waited=0 started=$SECONDS");
    expect(body, "the elapsed time is compared with STARTUP_TIMEOUT before the sleep").toMatch(
      /until [^\n]*; do\n\s+waited=\$\(\(SECONDS - started\)\)\n\s+if \[ "\$waited" -ge "\$STARTUP_TIMEOUT" \]; then\n[\s\S]*?\n\s+fi\n\s+sleep "\$POLL_INTERVAL"\n\s+done\n/,
    );
    expect(body, "no counter that adds up the sleeps only").not.toContain("waited + POLL_INTERVAL");
    expect(body.match(/docker exec/g), "the probe is exactly one docker exec").toHaveLength(1);
    expect(body, "the client is killed after the request limit").toContain('timeout -s KILL "$PROBE_REQUEST_TIMEOUT" mysql');
    expect(body, "over TCP: the temporary init server listens on its socket only").toContain("--protocol=TCP");
    expect(body, "the seeded table is read").toContain("SELECT COUNT(*) FROM big_numbers");
    expect(body, "a probe that succeeds before the init script has run").not.toContain("SELECT 1");
    expect(body, "one row").toContain('= "1" ]');
  });
});
