import http from "http";
import { AddressInfo } from "net";
import nock from "nock";
import { ServiceError } from "../../common/error";
import gitlabPlugin from "../gitlab";
import shopifyPlugin from "../shopify";
import { runGraphQL } from "./run";
import { runPluginQuery } from "../../services/plugin";
import { runWithOutbound } from "../../common/outbound";

/**
 * GraphQL plugins: runGraphQL (graphql-request) and the gitlab and shopify plugins on top of it.
 * runGraphQL, gitlab and shopify (configurable endpoint) use a local http server on an ephemeral
 * port; nock only blocks every other host. Nothing leaves the process. console.info (runGraphQL logs
 * every error) is silenced.
 */

const STATUS_OK = 200;
const STATUS_BAD_REQUEST = 400;
const STATUS_SERVER_ERROR = 500;
const QUERY = "query Q($id: ID!) { thing(id: $id) { name } }";
const OPERATION_NAME = "Q"; // graphql-request adds the parsed operation name
const DATA = { thing: { name: "n" } };
const GITLAB_TOKEN = "glpat-123";
const SHOPIFY_TOKEN = "shpat_ds";
const PROXY_ENV_KEYS = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy"];
const CTX = { languages: ["en"] } as any;

type Captured = { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: any };
let server: http.Server;
let endpoint: string;
let captured: Captured[];
let respond: (req: http.IncomingMessage, res: http.ServerResponse) => void;
let infoSpy: jest.SpyInstance;
const savedEnv: Record<string, string | undefined> = {};

const jsonReply = (status: number, body: unknown) => (_req: http.IncomingMessage, res: http.ServerResponse) => {
  res.statusCode = status;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(body));
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      captured.push({ method: req.method, url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) });
      respond(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  captured = [];
  respond = jsonReply(STATUS_OK, { data: DATA });
  for (const k of PROXY_ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  infoSpy = jest.spyOn(console, "info").mockImplementation(() => undefined);
  nock.disableNetConnect();
  nock.enableNetConnect("127.0.0.1"); // only the local test server; any other host fails instead of reaching the network
});

afterEach(() => {
  for (const k of PROXY_ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  nock.cleanAll();
  nock.enableNetConnect();
  infoSpy.mockRestore();
});

const kv = (key: string, value: unknown) => ({ key, value });
const actionOf = (overrides: Record<string, unknown> = {}) => ({ actionName: "query", query: QUERY, variables: [kv("id", "7")], headers: [], ...overrides } as any);

describe("runGraphQL", () => {
  test("posts query and variables with the headers and returns data", async () => {
    const result = await runGraphQL(endpoint, QUERY, { id: "7" }, { "X-Custom": "c" });
    expect(result).toEqual(DATA);
    expect(captured).toHaveLength(1);
    expect(captured[0].method).toBe("POST");
    expect(captured[0].url).toBe("/graphql");
    expect(captured[0].body).toEqual({ operationName: OPERATION_NAME, query: QUERY, variables: { id: "7" } });
    expect(captured[0].headers["x-custom"]).toBe("c");
    expect(captured[0].headers["content-type"]).toMatch(/application\/json/);
  });

  test("a GraphQL error response becomes a 400 ServiceError carrying its message", async () => {
    respond = jsonReply(STATUS_OK, { errors: [{ message: "Cannot query field \"nope\"" }] });
    const error: any = await runGraphQL(endpoint, QUERY, {}, {}).catch((e: any) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error.code).toBe(STATUS_BAD_REQUEST);
    expect(error.message).toContain("Cannot query field \"nope\"");
  });

  test("a non-2xx GraphQL error response is also a 400", async () => {
    respond = jsonReply(STATUS_SERVER_ERROR, { errors: [{ message: "internal" }] });
    const error: any = await runGraphQL(endpoint, QUERY, {}, {}).catch((e: any) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error.code).toBe(STATUS_BAD_REQUEST);
    expect(error.message).toContain("internal");
  });

  test("a network failure is re-thrown and is not a 400 ServiceError", async () => {
    respond = (req) => req.socket.destroy();
    const error: any = await runGraphQL(endpoint, QUERY, {}, {}).catch((e: any) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(ServiceError);
    expect(infoSpy).toHaveBeenCalled();
  });
});

describe("gitlab", () => {
  const dataSource = (headers: unknown[] = []) => ({ endpoint, token: GITLAB_TOKEN, headers } as any);

  test("posts to the endpoint with the variables and returns data", async () => {
    await expect(gitlabPlugin.run(actionOf(), dataSource(), CTX)).resolves.toEqual(DATA);
    expect(captured[0].body).toEqual({ operationName: OPERATION_NAME, query: QUERY, variables: { id: "7" } });
    expect(captured[0].headers["private-token"]).toBe(GITLAB_TOKEN);
  });

  test("headers: data source defaults, then query headers, then PRIVATE-TOKEN; later sources override earlier ones, the token always wins", async () => {
    // the data source's headers arrive through the running call's settings, not through run (common/outbound.ts)
    await runWithOutbound({ datasourceHeaders: { "X-Shared": "from-default", "X-Default": "d" }, queryHeaders: {} }, () =>
      gitlabPlugin.run(
        actionOf({ headers: [kv("X-Shared", "from-query"), kv("X-Query", "q"), kv("PRIVATE-TOKEN", "user-supplied"), kv("X-Blank", "")] }),
        dataSource(),
        CTX
      )
    );
    const headers = captured[0].headers;
    expect(headers["x-default"]).toBe("d");
    expect(headers["x-query"]).toBe("q");
    expect(headers["x-shared"]).toBe("from-query");
    expect(headers["x-blank"]).toBeUndefined();
    expect(headers["private-token"]).toBe(GITLAB_TOKEN);
  });

  // kvToRecord used to drop every falsy value, so the variables 0 and false never reached the server
  test("B41: GraphQL variables 0 and false are sent", async () => {
    await gitlabPlugin.run(actionOf({ variables: [kv("offset", 0), kv("flag", false)] }), dataSource(), CTX);
    expect(captured[0].body.variables).toEqual({ offset: 0, flag: false });
  });

  test("a query header whose value is the number 0 is sent as \"0\"", async () => {
    await gitlabPlugin.run(actionOf({ headers: [kv("X-Zero", 0), kv("X-Blank", "")] }), dataSource(), CTX);
    expect(captured[0].headers["x-zero"]).toBe("0");
    expect(captured[0].headers["x-blank"]).toBeUndefined();
  });

  test("a GraphQL error response is a 400", async () => {
    respond = jsonReply(STATUS_OK, { errors: [{ message: "401 Unauthorized" }] });
    await expect(gitlabPlugin.run(actionOf(), dataSource(), CTX)).rejects.toMatchObject({ code: STATUS_BAD_REQUEST });
  });
});

describe("shopify", () => {
  const dataSource = () => ({ endpoint } as any);

  test("posts to the endpoint with the variables and returns data", async () => {
    await expect(shopifyPlugin.run(actionOf(), dataSource(), CTX)).resolves.toEqual(DATA);
    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe("/graphql");
    expect(captured[0].body).toEqual({ operationName: OPERATION_NAME, query: QUERY, variables: { id: "7" } });
  });

  test("a GraphQL error response is a 400", async () => {
    respond = jsonReply(STATUS_OK, { errors: [{ message: "Throttled" }] });
    await expect(shopifyPlugin.run(actionOf(), dataSource(), CTX)).rejects.toMatchObject({ code: STATUS_BAD_REQUEST });
  });

  test("B18: shopify forwards the query headers", async () => {
    await shopifyPlugin.run(actionOf({ headers: [kv("X-Shopify-Access-Token", "shpat_1")] }), dataSource(), CTX);
    expect(captured[0].headers["x-shopify-access-token"]).toBe("shpat_1");
  });

  test("an empty query header value is not sent", async () => {
    await shopifyPlugin.run(actionOf({ headers: [kv("X-A", "a"), kv("X-Blank", "")] }), dataSource(), CTX);
    expect(captured[0].headers["x-a"]).toBe("a");
    expect(captured[0].headers["x-blank"]).toBeUndefined();
  });

  test("the data source accessToken is sent as X-Shopify-Access-Token and wins over a query header in any case", async () => {
    await shopifyPlugin.run(
      actionOf({ headers: [kv("x-shopify-access-token", "from-query")] }),
      { endpoint, accessToken: SHOPIFY_TOKEN } as any,
      CTX
    );
    expect(captured[0].headers["x-shopify-access-token"]).toBe(SHOPIFY_TOKEN);
  });

  test("no accessToken sends no token header", async () => {
    await shopifyPlugin.run(actionOf(), dataSource(), CTX);
    expect(captured[0].headers["x-shopify-access-token"]).toBeUndefined();
  });

  test("an empty data-source accessToken leaves a query-level token header untouched", async () => {
    await shopifyPlugin.run(
      actionOf({ headers: [kv("X-Shopify-Access-Token", "from-query")] }),
      { endpoint, accessToken: "" } as any,
      CTX
    );
    expect(captured[0].headers["x-shopify-access-token"]).toBe("from-query");
  });
});

describe("custom headers of the data source and the query", () => {
  /** The saved form of a query of both plugins: the action's params under `action`, the generic query headers beside it. */
  const savedQuery = (headers: ReturnType<typeof kv>[], actionHeaders: ReturnType<typeof kv>[] = []) => ({
    actionName: "query",
    action: { query: QUERY, variables: [kv("id", "7")], headers: actionHeaders },
    headers,
  });

  test("GitLab: the token beats the action's header, which beats the generic query header, which beats the data source's", async () => {
    await runPluginQuery(
      "gitlab",
      savedQuery(
        [kv("X-Query", "from-query"), kv("X-Shared", "from-query"), kv("X-Action", "from-query"), kv("private-token", "from-query")],
        [kv("X-Action", "from-action")]
      ),
      [],
      {
        endpoint,
        token: GITLAB_TOKEN,
        headers: [kv("X-Datasource", "from-datasource"), kv("X-Shared", "from-datasource"), kv("PRIVATE-TOKEN", "from-datasource")],
      },
      CTX
    );
    expect(captured).toHaveLength(1);
    expect(captured[0].headers["x-query"]).toBe("from-query");
    expect(captured[0].headers["x-shared"]).toBe("from-query");
    expect(captured[0].headers["x-action"]).toBe("from-action");
    expect(captured[0].headers["x-datasource"]).toBe("from-datasource");
    expect(captured[0].headers["private-token"]).toBe(GITLAB_TOKEN);
  });

  test("Shopify: both lists are sent, and the access token beats a user X-Shopify-Access-Token", async () => {
    await runPluginQuery(
      "shopify",
      savedQuery([kv("X-Query", "from-query"), kv("x-shopify-access-token", "from-query")]),
      [],
      { endpoint, accessToken: SHOPIFY_TOKEN, headers: [kv("X-Datasource", "from-datasource"), kv("X-Shopify-Access-Token", "from-datasource")] },
      CTX
    );
    expect(captured).toHaveLength(1);
    expect(captured[0].headers["x-datasource"]).toBe("from-datasource");
    expect(captured[0].headers["x-query"]).toBe("from-query");
    expect(captured[0].headers["x-shopify-access-token"]).toBe(SHOPIFY_TOKEN);
  });
});

describe("runGraphQL with the headers of the running call", () => {
  test("adds them below the request's own, and never the content type", async () => {
    await runWithOutbound({ datasourceHeaders: { "X-Direct": "d", "X-Own": "u", "Content-Type": "text/plain" }, queryHeaders: {} }, () =>
      runGraphQL(endpoint, QUERY, {}, { "x-own": "own" })
    );
    expect(captured[0].headers["x-direct"]).toBe("d");
    expect(captured[0].headers["x-own"]).toBe("own");
    expect(captured[0].headers["content-type"]).toContain("application/json");
  });
});
