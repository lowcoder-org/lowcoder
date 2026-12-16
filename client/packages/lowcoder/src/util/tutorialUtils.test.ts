import { getDatasourceTutorial, QueryTutorials } from "util/tutorialUtils";

describe("tutorial links", () => {
  it("has fixed documentation links for Google Sheets and the query kinds that document an API", () => {
    expect(getDatasourceTutorial("googleSheets")).toBe("https://docs.lowcoder.cloud/connect-your-data/apis-as-datasource/google-sheets");
    expect(QueryTutorials.es).toBe("https://www.elastic.co/guide/en/elasticsearch/reference/current/rest-apis.html");
    expect(QueryTutorials.redis).toBe("https://redis.io/commands/");
  });

  it("has one link per Google Sheets action, except delete which has none", () => {
    const links = QueryTutorials.googleSheets;
    expect(links.readData).toContain("spreadsheets.values/get");
    expect(links.appendData).toContain("spreadsheets.values/append");
    expect(links.updateData).toContain("spreadsheets.values/update");
    expect(links.clearData).toContain("spreadsheets.values/clear");
    expect(links.deleteData).toBeUndefined();
  });

  it("answers undefined for a datasource type that has no tutorial", () => {
    expect(getDatasourceTutorial("snowflake")).toBeUndefined();
    expect(getDatasourceTutorial("restApi")).toBeUndefined();
  });

  // COV-DEF-060: the keys `datasourceTutorial.*` and `queryTutorial.*` that these tables translate do not exist in the English
  // locale (de.ts spreads `en.datasourceTutorial`, which is undefined), so the tutorial links are empty strings
  // (plans/coverage-defects.md)
  it.failing("COV-DEF-060 has a tutorial link for the SQL and document databases", () => {
    for (const type of ["mysql", "mongodb", "postgres", "redis", "es", "smtp", "clickHouse"] as const) {
      expect(getDatasourceTutorial(type)).toMatch(/^https?:\/\//);
    }
  });
});
