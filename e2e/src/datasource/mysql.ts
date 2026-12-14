import { MYSQL, RUN_FLAGS } from "../constants";

/** Where a MySQL data source connects: the sidecar of the run, as the app container reaches it (by the sidecar's network alias). */
export interface MysqlConnection {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

/** The sidecar's host variable is not set: the run did not start the MySQL sidecar. */
export class MysqlSidecarMissingError extends Error {
  constructor() {
    super(`${MYSQL.HOST_ENV} is not set: the MySQL sidecar was not started. Run the suite through e2e/scripts/run-in-docker.sh with ${RUN_FLAGS.INCLUDE_SQL_SIDECARS}=1.`);
    this.name = "MysqlSidecarMissingError";
  }
}

/**
 * The connection to the run's MySQL sidecar from the environment. Throws `MysqlSidecarMissingError` when the run script did not set the host
 * variable (it does so only with `E2E_INCLUDE_SQL_SIDECARS=1`), so a test that was selected without its sidecar fails loudly instead of
 * passing vacuously or connecting to a name that happens to resolve elsewhere. Reads only `env`.
 */
export function mysqlConnection(env: NodeJS.ProcessEnv = process.env): MysqlConnection {
  const host = env[MYSQL.HOST_ENV];
  if (!host) throw new MysqlSidecarMissingError();
  return { host, port: MYSQL.PORT, database: MYSQL.DATABASE, username: MYSQL.USERNAME, password: MYSQL.PASSWORD };
}
