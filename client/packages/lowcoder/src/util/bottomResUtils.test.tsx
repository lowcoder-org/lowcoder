import { render } from "@testing-library/react";
import { ReactElement } from "react";
import {
  AlasqlIcon,
  ClickHouseIcon,
  DataResponderIcon,
  DeleteApiIcon,
  EsIcon,
  FileFolderIcon,
  GetApiIcon,
  GoogleSheetsIcon,
  GraphqlIcon,
  HeadApiIcon,
  JSIcon,
  MariaDBIcon,
  MongoIcon,
  MSSQLIcon,
  MysqlIcon,
  OptionsApiIcon,
  OracleIcon,
  PatchApiIcon,
  PostApiIcon,
  PostgresIcon,
  PutApiIcon,
  QueryLibraryIcon,
  RedisIcon,
  RestApiIcon,
  SMTPIcon,
  SnowflakeIcon,
  StreamApiIcon,
  TempStateIcon,
  TraceApiIcon,
  TransformerIcon,
} from "lowcoder-design";
import { HttpMethod } from "api/api";
import { BottomResTypeEnum } from "types/bottomRes";
import { getBottomResIcon } from "util/bottomResUtils";

const NODE_SERVICE_URL = "https://node.example";
const API_SERVICE_URL = "https://api.example";
const PLUGIN_ICON_PATH = "node-service/plugin-icons";

// the jest transform turns every svg into an <svg> that holds its own file name, so two icons never render alike
const markup = (element: ReactElement) => render(element).container.innerHTML;
const iconOf = (element: ReactElement) => render(element).container.firstElementChild as HTMLElement;
const wrapperOf = (element: ReactElement) => iconOf(element);

describe("getBottomResIcon: the icon for each resource type", () => {
  it.each([
    [BottomResTypeEnum.TempState, TempStateIcon],
    [BottomResTypeEnum.Transformer, TransformerIcon],
    [BottomResTypeEnum.DateResponder, DataResponderIcon],
    [BottomResTypeEnum.Folder, FileFolderIcon],
    ["mysql", MysqlIcon],
    ["mongodb", MongoIcon],
    ["streamApi", StreamApiIcon],
    ["sseHttpApi", StreamApiIcon],
    ["alasql", AlasqlIcon],
    ["restApi", RestApiIcon],
    ["postgres", PostgresIcon],
    ["js", JSIcon],
    ["redis", RedisIcon],
    ["es", EsIcon],
    ["mssql", MSSQLIcon],
    ["smtp", SMTPIcon],
    ["oracle", OracleIcon],
    ["clickHouse", ClickHouseIcon],
    ["googleSheets", GoogleSheetsIcon],
    ["graphql", GraphqlIcon],
    ["snowflake", SnowflakeIcon],
    ["mariadb", MariaDBIcon],
  ])("%s", (type, Icon) => {
    expect(markup(getBottomResIcon(type as any))).toContain(markup(<Icon />));
  });

  it("the library query icon is the library icon, wrapped for its own stroke colour", () => {
    const rendered = markup(getBottomResIcon("libraryQuery"));
    expect(rendered).toContain(markup(<QueryLibraryIcon />).replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, ""));
  });

  it("every resource type has an icon of its own (no two types are mixed up), except the stream pair", () => {
    const types = ["mysql", "mongodb", "postgres", "redis", "es", "mssql", "oracle", "clickHouse", "snowflake", "mariadb", "js", "smtp", "graphql", "googleSheets", "alasql", "restApi"];
    const rendered = types.map((type) => markup(getBottomResIcon(type as any)));
    expect(new Set(rendered).size).toBe(types.length);
  });

  it("an unknown type without an icon url shows the REST icon", () => {
    expect(markup(getBottomResIcon("somethingNew" as any))).toContain(markup(<RestApiIcon />));
  });
});

describe("getBottomResIcon: REST api icons by http method", () => {
  it.each<[HttpMethod, () => ReactElement]>([
    ["GET", () => <GetApiIcon />],
    ["POST", () => <PostApiIcon />],
    ["PUT", () => <PutApiIcon />],
    ["PATCH", () => <PatchApiIcon />],
    ["DELETE", () => <DeleteApiIcon />],
    ["HEAD", () => <HeadApiIcon />],
    ["OPTIONS", () => <OptionsApiIcon />],
    ["TRACE", () => <TraceApiIcon />],
  ])("%s", (method, expected) => {
    expect(markup(getBottomResIcon("restApi", undefined, undefined, method))).toContain(markup(expected()));
  });

  it("the method is ignored for other resource types", () => {
    expect(markup(getBottomResIcon("mysql", undefined, undefined, "GET"))).toContain(markup(<MysqlIcon />));
    expect(markup(getBottomResIcon("mysql", undefined, undefined, "GET"))).not.toContain(markup(<GetApiIcon />));
  });
});

describe("getBottomResIcon: plugin icon urls", () => {
  const original = {
    node: (global as any).REACT_APP_NODE_SERVICE_URL,
    api: (global as any).REACT_APP_API_SERVICE_URL,
  };
  afterEach(() => {
    (global as any).REACT_APP_NODE_SERVICE_URL = original.node;
    (global as any).REACT_APP_API_SERVICE_URL = original.api;
  });

  const imageOf = (node: ReactElement) => render(node).container.querySelector("img") as HTMLImageElement;

  it("uses an absolute url as it is", () => {
    const img = imageOf(getBottomResIcon("somePlugin" as any, undefined, "https://cdn.example/icons/plugin.svg"));
    expect(img).toHaveAttribute("src", "https://cdn.example/icons/plugin.svg");
    expect(img).toHaveAttribute("alt", "");
    expect(img).toHaveStyle({ width: "100%", height: "100%" });
  });

  it("also takes plain http urls", () => {
    expect(imageOf(getBottomResIcon("somePlugin" as any, undefined, "http://cdn.example/p.svg"))).toHaveAttribute("src", "http://cdn.example/p.svg");
  });

  it("completes a relative name with the node service", () => {
    (global as any).REACT_APP_NODE_SERVICE_URL = NODE_SERVICE_URL;
    (global as any).REACT_APP_API_SERVICE_URL = API_SERVICE_URL;
    const img = imageOf(getBottomResIcon("somePlugin" as any, undefined, "plugin.svg"));
    expect(img).toHaveAttribute("src", `${NODE_SERVICE_URL}/${PLUGIN_ICON_PATH}/plugin.svg`);
  });

  it("falls back to the api service when no node service url is configured", () => {
    (global as any).REACT_APP_NODE_SERVICE_URL = "";
    (global as any).REACT_APP_API_SERVICE_URL = API_SERVICE_URL;
    const img = imageOf(getBottomResIcon("somePlugin" as any, undefined, "plugin.svg"));
    expect(img).toHaveAttribute("src", `${API_SERVICE_URL}/${PLUGIN_ICON_PATH}/plugin.svg`);
  });

  it("an icon url does not replace the built-in icon of a known type", () => {
    expect(render(getBottomResIcon("mysql", undefined, "https://cdn.example/x.svg")).container.querySelector("img")).toBeNull();
  });
});

describe("getBottomResIcon: wrapper sizes", () => {
  it("is a 16px square for a normal icon and a 20px square when large", () => {
    expect(wrapperOf(getBottomResIcon("mysql"))).toHaveStyle({ width: "16px", height: "16px" });
    expect(wrapperOf(getBottomResIcon("mysql", "middle"))).toHaveStyle({ width: "16px", height: "16px" });
    expect(wrapperOf(getBottomResIcon("mysql", "large"))).toHaveStyle({ width: "20px", height: "20px" });
  });

  it("a REST icon with a method is wide: 26x13, or 32x16 when large", () => {
    expect(wrapperOf(getBottomResIcon("restApi", undefined, undefined, "GET"))).toHaveStyle({ width: "26px", height: "13px" });
    expect(wrapperOf(getBottomResIcon("restApi", "large", undefined, "GET"))).toHaveStyle({ width: "32px", height: "16px" });
  });

  it("a REST icon without a method is a normal square icon", () => {
    expect(wrapperOf(getBottomResIcon("restApi"))).toHaveStyle({ width: "16px", height: "16px" });
  });

  it("the wide size applies to REST only, not to a method on another type", () => {
    expect(wrapperOf(getBottomResIcon("mysql", undefined, undefined, "GET"))).toHaveStyle({ width: "16px", height: "16px" });
  });

  it("large icons leave more room on the right", () => {
    expect(wrapperOf(getBottomResIcon("mysql"))).toHaveStyle({ marginRight: "4px" });
    expect(wrapperOf(getBottomResIcon("mysql", "large"))).toHaveStyle({ marginRight: "8px" });
  });
});
