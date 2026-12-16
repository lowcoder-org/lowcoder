import { AxiosError } from "axios";
import { trans } from "i18n";
import { axiosError, failure, rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { ENVIRONMENT_ID, mountMessages, silenceConsole, stubResponseStatus, TARGET_ENVIRONMENT_ID } from "test/environments/environments.test.helpers";
import {
  getManagedObjects,
  getSingleManagedObject,
  isManagedObject,
  ManagedObjectType,
  setManagedObject,
  transferManagedObject,
  unsetManagedObject,
} from "./managed-objects.service";

const OBJECT_URL = "/api/plugins/enterprise/managed-obj";
const LIST_URL = `${OBJECT_URL}/list`;
const OBJECT_GID = "obj-gid";
const MANAGED_ID = "managed-1";
const NO_CONTENT_STATUS = 204;
const MISSING = trans("environments.services_managedObjects_missingRequiredParameters");
const t = (key: string, params?: Record<string, string>) => trans(key, params);
const bodyOf = (request: { body?: unknown }) => JSON.parse(String(request.body));

describe.each([
  ["isManagedObject", isManagedObject],
  ["setManagedObject", setManagedObject],
  ["unsetManagedObject", unsetManagedObject],
  ["getSingleManagedObject", getSingleManagedObject],
])("%s parameter check", (_name, call) => {
  test.each([
    ["object gid", ["", ENVIRONMENT_ID, ManagedObjectType.APP]],
    ["environment id", [OBJECT_GID, "", ManagedObjectType.APP]],
    ["object type", [OBJECT_GID, ENVIRONMENT_ID, ""]],
  ])("a missing %s shows the translated error and throws, without a request", async (_param, args) => {
    const http = stubAxios({});
    const messages = mountMessages();

    await expect((call as (...a: unknown[]) => Promise<unknown>)(...args)).rejects.toThrow(MISSING);

    expect(http.calls()).toEqual([]);
    expect(messages.error).toHaveBeenCalledWith(MISSING);
  });
});

describe("isManagedObject", () => {
  test("asks for the object with its three keys as query parameters", async () => {
    const http = stubAxios({ get: { [OBJECT_URL]: { managed: true } } });

    await expect(isManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.QUERY)).resolves.toBe(true);

    expect(http.callsTo("get", OBJECT_URL)[0].params).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "QUERY" });
  });

  test.each([
    ["false", { managed: false }],
    ["a truthy value that is not exactly true", { managed: "yes" }],
    ["a missing flag", {}],
  ])("%s is not managed", async (_name, body) => {
    stubAxios({ get: { [OBJECT_URL]: body } });

    await expect(isManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toBe(false);
  });

  test("an HTTP 404 means not managed and shows no error", async () => {
    stubAxios({ get: { [OBJECT_URL]: failure(axiosError(404)) } });
    const messages = mountMessages();

    await expect(isManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toBe(false);

    expect(messages.error).not.toHaveBeenCalled();
  });

  test("another HTTP error shows its message and is rethrown", async () => {
    const original = axiosError(500);
    stubAxios({ get: { [OBJECT_URL]: failure(original) } });
    const messages = mountMessages();

    // `failure` hands the code a copy of the error (it gets the request URL), so the same error is compared by content
    await expect(isManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toMatchObject({
      message: original.message,
      response: { status: 500 },
    });

    expect(messages.error).toHaveBeenCalledWith(original.message);
  });

  test("a rejection that is not an Error shows the translated fallback", async () => {
    stubAxios({ get: { [OBJECT_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(isManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_managedObjects_failedToCheckManagedStatus"));
  });
});

describe("setManagedObject", () => {
  test("posts the object keys and answers true for a 200", async () => {
    const http = stubAxios({ post: { [OBJECT_URL]: {} } });

    await expect(setManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.ORG)).resolves.toBe(true);

    expect(bodyOf(http.callsTo("post", OBJECT_URL)[0])).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "ORG" });
  });

  test("a given managed id is part of the body", async () => {
    const http = stubAxios({ post: { [OBJECT_URL]: {} } });

    await setManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.ORG, MANAGED_ID);

    expect(bodyOf(http.callsTo("post", OBJECT_URL)[0])).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "ORG", managedId: MANAGED_ID });
  });

  test("any other success status answers false", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    stubAxios({ post: { [OBJECT_URL]: {} } });

    await expect(setManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.ORG)).resolves.toBe(false);
  });

  test("an Error shows its message and is rethrown", async () => {
    const original = new Error("denied");
    stubAxios({ post: { [OBJECT_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(setManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("denied");
  });

  // COV-DEF-227 (additional symptom): the fallback message of a non-Error rejection cannot be built (plans/coverage-defects.md)
  describe("a rejection that is not an Error", () => {
    let messages: ReturnType<typeof mountMessages>;
    let http: ReturnType<typeof stubAxios>;
    beforeEach(() => {
      http = stubAxios({ post: { [OBJECT_URL]: rejection("x") } });
      messages = mountMessages();
    });

    test("sends the POST with the object keys and then rejects (precondition, holds before and after a fix)", async () => {
      await expect(setManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBeDefined();

      expect(http.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`post ${OBJECT_URL}`]);
      expect(bodyOf(http.callsTo("post", OBJECT_URL)[0])).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "APP" });
    });

    it.failing("COV-DEF-227 is rethrown as it is, after the fallback message names the type", async () => {
      await expect(setManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe("x");

      expect(messages.error).toHaveBeenCalledWith("Failed to set APP as managed");
    });
  });
});

describe("unsetManagedObject", () => {
  test("deletes with the keys as query parameters and answers true for a 200", async () => {
    const http = stubAxios({ delete: { [OBJECT_URL]: {} } });

    await expect(unsetManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.DATASOURCE)).resolves.toBe(true);

    expect(http.callsTo("delete", OBJECT_URL)[0].params).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "DATASOURCE" });
  });

  test("any other success status answers false", async () => {
    stubResponseStatus(NO_CONTENT_STATUS);
    stubAxios({ delete: { [OBJECT_URL]: {} } });

    await expect(unsetManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.DATASOURCE)).resolves.toBe(false);
  });

  test("an Error shows its message and is rethrown", async () => {
    const original = new Error("gone");
    stubAxios({ delete: { [OBJECT_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(unsetManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("gone");
  });

  // COV-DEF-227 (additional symptom): the fallback message of a non-Error rejection cannot be built (plans/coverage-defects.md)
  describe("a rejection that is not an Error", () => {
    let messages: ReturnType<typeof mountMessages>;
    let http: ReturnType<typeof stubAxios>;
    beforeEach(() => {
      http = stubAxios({ delete: { [OBJECT_URL]: rejection("x") } });
      messages = mountMessages();
    });

    test("sends the DELETE with the object keys and then rejects (precondition, holds before and after a fix)", async () => {
      await expect(unsetManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.QUERY)).rejects.toBeDefined();

      expect(http.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`delete ${OBJECT_URL}`]);
      expect(http.callsTo("delete", OBJECT_URL)[0].params).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "QUERY" });
    });

    it.failing("COV-DEF-227 is rethrown as it is, after the fallback message names the type", async () => {
      await expect(unsetManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.QUERY)).rejects.toBe("x");

      expect(messages.error).toHaveBeenCalledWith("Failed to remove QUERY from managed");
    });
  });
});

describe("getManagedObjects", () => {
  test("without an environment id it shows the translated error and throws", async () => {
    const http = stubAxios({});
    const messages = mountMessages();
    const message = t("environments.services_managedObjects_missingEnvironmentId");

    await expect(getManagedObjects("")).rejects.toThrow(message);

    expect(http.calls()).toEqual([]);
    expect(messages.error).toHaveBeenCalledWith(message);
  });

  test("with a type the type is a query parameter next to the environment", async () => {
    const rows = [{ id: "1", managedId: "m", objGid: "g", environmentId: ENVIRONMENT_ID, objType: ManagedObjectType.APP }];
    const http = stubAxios({ get: { [LIST_URL]: { data: rows } } });

    await expect(getManagedObjects(ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toEqual(rows);

    expect(http.callsTo("get", LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID, objType: "APP" });
  });

  test("without a type only the environment is sent", async () => {
    const http = stubAxios({ get: { [LIST_URL]: { data: [] } } });

    await getManagedObjects(ENVIRONMENT_ID);

    expect(http.callsTo("get", LIST_URL)[0].params).toEqual({ environmentId: ENVIRONMENT_ID });
  });

  test("an Error shows its message and is rethrown", async () => {
    const original = new Error("timeout");
    stubAxios({ get: { [LIST_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(getManagedObjects(ENVIRONMENT_ID)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("timeout");
  });

  test("a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ get: { [LIST_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(getManagedObjects(ENVIRONMENT_ID)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_managedObjects_failedToFetchManagedObjects"));
  });
});

describe("getSingleManagedObject", () => {
  test("returns the data of the response", async () => {
    const row = { id: "1", managedId: MANAGED_ID, objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: ManagedObjectType.APP };
    const http = stubAxios({ get: { [OBJECT_URL]: { data: row } } });

    await expect(getSingleManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toEqual(row);

    expect(http.callsTo("get", OBJECT_URL)[0].params).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "APP" });
  });

  test("a response without data gives null", async () => {
    stubAxios({ get: { [OBJECT_URL]: {} } });

    await expect(getSingleManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toBeNull();
  });

  test("an HTTP 404 gives null without an error message", async () => {
    stubAxios({ get: { [OBJECT_URL]: failure(axiosError(404)) } });
    const messages = mountMessages();

    await expect(getSingleManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toBeNull();

    expect(messages.error).not.toHaveBeenCalled();
  });

  test("an axios error with another status shows its message and is rethrown", async () => {
    const original = new AxiosError("Network Error", AxiosError.ERR_NETWORK);
    stubAxios({ get: { [OBJECT_URL]: rejection(original) } });
    const messages = mountMessages();

    await expect(getSingleManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe(original);

    expect(messages.error).toHaveBeenCalledWith("Network Error");
  });

  test("a non-Error rejection shows the translated fallback", async () => {
    stubAxios({ get: { [OBJECT_URL]: rejection("x") } });
    const messages = mountMessages();

    await expect(getSingleManagedObject(OBJECT_GID, ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe("x");

    expect(messages.error).toHaveBeenCalledWith(t("environments.services_managedObjects_failedToFetchManagedObject"));
  });
});

describe("transferManagedObject", () => {
  const SOURCE_PARAMS = { objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "APP" };

  test("reads the object in the source environment and writes it, with its managed id, to the target", async () => {
    const row = { id: "1", managedId: MANAGED_ID, objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: ManagedObjectType.APP };
    const http = stubAxios({ get: { [OBJECT_URL]: { data: row } }, post: { [OBJECT_URL]: {} } });

    await expect(transferManagedObject(OBJECT_GID, ENVIRONMENT_ID, TARGET_ENVIRONMENT_ID, ManagedObjectType.APP)).resolves.toBeUndefined();

    expect(http.calls().map((call) => call.method)).toEqual(["get", "post"]);
    expect(http.callsTo("get", OBJECT_URL)[0].params).toEqual(SOURCE_PARAMS);
    expect(bodyOf(http.callsTo("post", OBJECT_URL)[0])).toEqual({
      objGid: OBJECT_GID,
      environmentId: TARGET_ENVIRONMENT_ID,
      objType: "APP",
      managedId: MANAGED_ID,
    });
  });

  // COV-DEF-227 (additional symptom): the "not found" error message cannot be built (plans/coverage-defects.md)
  describe("an object that is not managed in the source", () => {
    let http: ReturnType<typeof stubAxios>;
    let log: jest.SpyInstance;
    beforeEach(() => {
      http = stubAxios({ get: { [OBJECT_URL]: failure(axiosError(404)) } });
      log = silenceConsole("error");
    });

    test("asks the source environment, is rejected with an Error, logged, and nothing is written (precondition, holds before and after a fix)", async () => {
      await expect(transferManagedObject(OBJECT_GID, ENVIRONMENT_ID, TARGET_ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBeInstanceOf(Error);

      expect(http.calls().map((call) => `${call.method} ${call.url}`)).toEqual([`get ${OBJECT_URL}`]);
      expect(http.callsTo("get", OBJECT_URL)[0].params).toEqual({ objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: "APP" });
      expect(log).toHaveBeenCalledWith("Error transferring managed object:", expect.any(Error));
    });

    it.failing("COV-DEF-227 is rejected with an error that names the object gid", async () => {
      await expect(transferManagedObject(OBJECT_GID, ENVIRONMENT_ID, TARGET_ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toThrow(
        `Managed object not found for objGid: ${OBJECT_GID}`
      );
    });
  });

  test("a failing write is logged and rethrown", async () => {
    const row = { id: "1", managedId: MANAGED_ID, objGid: OBJECT_GID, environmentId: ENVIRONMENT_ID, objType: ManagedObjectType.APP };
    const original = new Error("write failed");
    stubAxios({ get: { [OBJECT_URL]: { data: row } }, post: { [OBJECT_URL]: rejection(original) } });
    mountMessages();
    const log = silenceConsole("error");

    await expect(transferManagedObject(OBJECT_GID, ENVIRONMENT_ID, TARGET_ENVIRONMENT_ID, ManagedObjectType.APP)).rejects.toBe(original);

    expect(log).toHaveBeenCalledWith("Error transferring managed object:", original);
  });
});
