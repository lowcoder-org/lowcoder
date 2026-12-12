import { ListedConfig, SQLConfig } from "api/datasourceApi";
import { DatasourceRequest } from "constants/datasourceConstants";

/** The list withholds the password as `null`; what create, test and update take does not accept `null` (checked by `tsc`, which runs on this file). */
const SQL_CONFIG: SQLConfig = {
  host: "h",
  port: "1",
  database: "d",
  username: "u",
  password: "p",
  usingSsl: false,
  enableTurnOffPreparedStatement: false,
};

describe("the types of the datasource configs", () => {
  test("a listed config may hold a withheld password, a written one may not", () => {
    const listed: ListedConfig<SQLConfig> = { ...SQL_CONFIG, password: null };
    // @ts-expect-error a written config takes no null password
    const written: DatasourceRequest = { datasourceConfig: { ...SQL_CONFIG, password: null } };
    const omitted: DatasourceRequest = { datasourceConfig: { ...SQL_CONFIG } };
    console.log("[datasourceApi.types]", JSON.stringify({ listed, written, omitted }));
    expect(listed.password).toBeNull();
    expect(omitted.datasourceConfig).toEqual(SQL_CONFIG);
  });
});
