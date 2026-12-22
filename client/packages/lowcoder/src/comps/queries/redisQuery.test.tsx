import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { changeValueAction, CompAction } from "lowcoder-core";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { drawnLabels } from "test/queries/queryPanel.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { resetQueryApiTokens, timeoutControl, withGlobalSettings } from "test/queries/queries.test.helpers";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
// loaded first, as the application does: the comp modules import each other in a cycle
import "./queryComp";
import { QueryComp } from "./queryComp";
import { mountComp } from "test/compHarness.test.helpers";
import { RedisQuery } from "./redisQuery";

const LOG = "[redisQuery]";
const COLD_RENDER_TIMEOUT_MS = 20000;
const EXECUTE_URL = "query/execute";

/** What the editor asks for with each Redis command. */
const FIELDS_OF_COMMAND: Record<string, string[]> = {
  RAW: [trans("redisQuery.command")],
  GET: ["Key"],
  SET: ["Key", "Value"],
  DEL: ["Key"],
  KEYS: ["Pattern"],
  MGET: ["Keys"],
  HGET: ["Key", "Field"],
  HMGET: ["Key", "Fields"],
  HGETALL: ["Key"],
  HSET: ["Key", "Field", "Value"],
  HSETNX: ["Key", "Field", "Value"],
  HLEN: ["Key"],
  HDEL: ["Key", "Field"],
  HKEYS: ["Key"],
  HVALS: ["Key"],
  LINDEX: ["Key", "Index"],
  LLEN: ["Key"],
  LPUSH: ["Key", "Value"],
  LREM: ["Key", "Count", "Value"],
  RPOPLPUSH: ["Source", "Destination"],
  LRANGE: ["Key", "Start", "Stop"],
  SADD: ["Key", "Member"],
  SCARD: ["Key"],
  SMEMBERS: ["Key"],
  SISMEMBER: ["Key", "Member"],
  SRANDMEMBER: ["Key", "Count"],
  SREM: ["Key", "Member"],
  ZADD: ["Key", "Score", "Member"],
  ZCARD: ["Key"],
  ZCOUNT: ["Key", "Min", "Max"],
  ZRANGE: ["Key", "Start", "Stop"],
  ZRANGEBYSCORE: ["Key", "Min", "Max"],
  ZRANK: ["Key", "Member"],
  ZREM: ["Key", "Member"],
  ZSCORE: ["Key", "Member"],
};
/** The commands that change what is stored (Redis documentation); a query that runs one of them must not run on its own. */
const WRITE_COMMANDS = ["SET", "DEL", "HSET", "HSETNX", "HDEL", "LPUSH", "LREM", "RPOPLPUSH", "SADD", "SREM", "ZADD", "ZREM"];

const redis = (compType: string, comp: Record<string, unknown> = {}) =>
  new RedisQuery({ dispatch: () => undefined, value: { compType, comp } } as any);

describe("the property view of a Redis query", () => {
  test.each(Object.keys(FIELDS_OF_COMMAND))(
    "the command %s asks for its own fields",
    async (command) => {
      renderControl(RedisQuery, { compType: command, comp: {} }, (comp) => comp.getPropertyView(), { compName: "redis1" });
      await findCodeEditors(1);

      const labels = drawnLabels();
      console.log(LOG, command, "->", JSON.stringify(labels));
      // the first label is the "Method" row of the command chooser
      expect(labels.slice(1)).toEqual(FIELDS_OF_COMMAND[command]);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "choosing a command replaces the fields of the old one",
    async () => {
      const user = setupUser();
      const { comp } = renderControl(RedisQuery, { compType: "GET", comp: { key: "k1" } }, (c) => c.getPropertyView(), { compName: "redis1" });

      await user.click(screen.getByText("GET", { selector: ".ant-select-selection-item *, .ant-select-selection-item" }).closest(".ant-select-selector") as HTMLElement);
      await user.click(
        await waitFor(() => {
          const option = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((o) => o.textContent === "HSET");
          if (!option) {
            throw new Error("no HSET option");
          }
          return option;
        })
      );

      await waitFor(() => expect(comp().children.compType.getView()).toBe("HSET"));
      expect(comp().children.comp.toJsonValue()).not.toHaveProperty("key", "k1");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("a Redis query run", () => {
  beforeEach(() => {
    resetQueryApiTokens();
    withGlobalSettings({ applicationId: "app-1" });
  });

  test("sends the values of the expressions of the command's fields", async () => {
    const api = stubApi({ post: { [EXECUTE_URL]: { success: true, code: 1, message: "", data: "OK", runTime: 1, queryCode: QUERY_EXECUTION_OK } } });
    const comp = evalAndReduce(redis("SET", { key: "user:{{ id }}", value: "{{ name }}" }));

    const result = await (comp.getView() as any)({
      queryId: "id-1",
      applicationId: "app-1",
      applicationPath: [],
      args: { $queryName: "q", id: 7, name: "Ann" },
      variables: {},
      timeout: timeoutControl(1000),
    });

    expect(result).toMatchObject({ success: true, data: "OK" });
    const params = (api.callsTo("post", EXECUTE_URL)[0].body as any).params as { key: string; value: unknown }[];
    expect(params.map((p) => [p.key.trim(), p.value]).sort()).toEqual([["id", 7], ["name", "Ann"]]);
  });
});

describe("what makes a Redis query write", () => {
  const changeTo = (compType: string) => ({ ...changeValueAction({ compType, comp: {} }, true), path: [] }) as CompAction;

  test.each(Object.keys(FIELDS_OF_COMMAND).filter((command) => command !== "RAW"))(
    "switching to %s is a write only for the commands that change data",
    (command) => {
      expect(redis("GET").isWrite(changeTo(command))).toBe(WRITE_COMMANDS.includes(command));
    }
  );

  test("an action without a value is not a write", () => {
    expect(redis("GET").isWrite({ type: "multi", path: [] } as unknown as CompAction)).toBe(false);
  });
});

describe("a raw Redis command that changes data", () => {
  const RAW_WRITE = "INCR counter";
  let comp: () => InstanceType<typeof QueryComp>;

  /** An automatic Redis query in a real comp container, after the command chooser switched it to `compType`. */
  async function switchedTo(compType: string, fields: Record<string, unknown>, command?: string) {
    const mounted = await mountComp(QueryComp, {
      id: "id-1",
      name: "q1",
      compType: "redis",
      comp: { compType: "GET", comp: { key: "k" } },
      triggerType: "automatic",
    } as any);
    expect(mounted.comp().children.triggerType.getView()).toBe("automatic");
    // as the editor does it: the chooser switches the command type, and the fields are filled in by later edits
    (mounted.comp().children.comp as any).dispatchChangeValueAction({ compType, comp: fields });
    if (command !== undefined) {
      (mounted.comp().children.comp as any).children.comp.children.command.dispatchChangeValueAction(command);
    }
    return mounted.comp;
  }

  describe("with the command chosen", () => {
    beforeEach(async () => {
      comp = await switchedTo("RAW", {}, RAW_WRITE);
    }, COLD_RENDER_TIMEOUT_MS);

    test("the raw command is the one the user wrote, whatever the trigger", () => {
      const redisQuery = comp().children.comp as any;
      expect(redisQuery.children.compType.getView()).toBe("RAW");
      expect(redisQuery.children.comp.children.command.toJsonValue()).toBe(RAW_WRITE);
    });

    // COV-DEF-453: a raw Redis command is never a write, unlike the raw command of MongoDB and Elasticsearch (plans/coverage-defects.md)
    it.failing("COV-DEF-453 switching an automatic query to the raw command keeps it from running on its own", () => {
      // `RedisQuery.isWrite` (redisQuery.tsx:263) lists only named commands; the raw command can be `INCR counter`, as its own placeholder says
      expect(comp().children.triggerType.getView()).toBe("manual");
    });
  });

  test(
    "the precondition of the known failure: an automatic query switched to a command that writes turns manual",
    async () => {
      const afterSet = await switchedTo("SET", { key: "k", value: "v" });

      expect(afterSet().children.triggerType.getView()).toBe("manual");
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
