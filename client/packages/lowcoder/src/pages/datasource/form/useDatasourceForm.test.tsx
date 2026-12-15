import "@testing-library/jest-dom";
import { render, waitFor } from "@testing-library/react";
import { default as Form } from "antd/es/form";
import { default as Input } from "antd/es/input";
import { act } from "react-dom/test-utils";
import React from "react";
import log from "loglevel";
import { AxiosError } from "axios";
import { apiFailureResponseInterceptor } from "api/apiUtils";
import { DatasourceApi } from "api/datasourceApi";
import { createMessage, ERROR_0, ERROR_500, SERVER_API_TIMEOUT_ERROR } from "constants/messages";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import {
  badGatewayAxiosError,
  datasourceRequest,
  literalServerErrorAxiosError,
  noResponseAxiosError,
  SECRET_MARKER,
  timeoutAxiosError,
  whileOffline,
} from "api/datasourceFailureFixtures";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { useDatasourceForm } from "./useDatasourceForm";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

// the prefix `mock` lets the factory refer to it; the jest configuration resets its implementation before each test
const mockDispatch = jest.fn();

jest.mock("react-redux", () => ({
  useSelector: () => ({ currentOrgId: "org", connections: [] }),
  useDispatch: () => mockDispatch,
}));

// antd's grid asks the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

beforeEach(() => {
  // resetMocks clears spies before each test, so they are created here; the interceptor logs unanswered requests
  jest.spyOn(log, "error").mockImplementation(() => undefined);
});

const SUCCESS_CODE = 1;
const FAILURE_CODE = 0;
const SERVER_FAILURE_MESSAGE = "bad host";

let form: ReturnType<typeof useDatasourceForm>;

function Harness() {
  form = useDatasourceForm();
  return null;
}

/** Calls `resolveTest` with the API mocked by `mockApi`, and waits until the test finished loading. */
async function runTest(mockApi: (api: jest.SpyInstance) => void) {
  mockApi(jest.spyOn(DatasourceApi, "testDatasource"));
  render(<Harness />);
  await act(async () => {
    form.resolveTest(datasourceRequest());
  });
  await waitFor(() => expect(form.testLoading).toBe(false));
  console.log(
    "[useDatasourceForm] error calls",
    JSON.stringify((messageInstance.error as jest.Mock).mock.calls),
    "success calls",
    JSON.stringify((messageInstance.success as jest.Mock).mock.calls)
  );
}

/** The API call settles exactly as the real failure interceptor settles it: it resolves or rejects on its own terms. */
function settlesLike(error: AxiosError) {
  return (api: jest.SpyInstance) => api.mockImplementation(() => apiFailureResponseInterceptor(error));
}

function expectOnlyError(text: string) {
  expect(messageInstance.error).toHaveBeenCalledTimes(1);
  expect(messageInstance.error).toHaveBeenCalledWith(text);
  expect(JSON.stringify((messageInstance.error as jest.Mock).mock.calls)).not.toContain(SECRET_MARKER);
  expect(messageInstance.success).not.toHaveBeenCalled();
}

describe("Test connection", () => {
  test("a timeout shows the timeout text only", async () => {
    await runTest(settlesLike(timeoutAxiosError()));
    expectOnlyError(createMessage(SERVER_API_TIMEOUT_ERROR));
  });

  test("a 502 shows the busy-service text only", async () => {
    await runTest(settlesLike(badGatewayAxiosError()));
    expectOnlyError(createMessage(ERROR_500));
  });

  test("offline shows the offline text only", async () => {
    await whileOffline(() => runTest(settlesLike(noResponseAxiosError())));
    expectOnlyError(createMessage(ERROR_0));
  });

  test("a resolved error without a response shows the offline text, without a TypeError", async () => {
    await runTest(settlesLike(noResponseAxiosError()));
    expectOnlyError(createMessage(ERROR_0));
  });

  test("a success code shows the success text", async () => {
    await runTest((api) => api.mockResolvedValue({ data: { code: SUCCESS_CODE } }));
    expect(messageInstance.success).toHaveBeenCalledTimes(1);
    expect(messageInstance.success).toHaveBeenCalledWith(trans("query.connectSuccessfully"));
    expect(messageInstance.error).not.toHaveBeenCalled();
  });

  test("a server failure shows the server message", async () => {
    await runTest((api) =>
      api.mockResolvedValue({ data: { code: FAILURE_CODE, message: SERVER_FAILURE_MESSAGE } })
    );
    expectOnlyError(SERVER_FAILURE_MESSAGE);
  });

  test("a literal 500 response shows the server message", async () => {
    await runTest(settlesLike(literalServerErrorAxiosError(SERVER_FAILURE_MESSAGE)));
    expectOnlyError(SERVER_FAILURE_MESSAGE);
  });
});

describe("Test connection, malformed answers", () => {
  test.each([
    ["no message", { code: FAILURE_CODE }],
    ["an empty message", { code: FAILURE_CODE, message: "" }],
    ["a message that is not text", { code: FAILURE_CODE, message: { html: "<html>502</html>" } }],
    ["a null message", { code: FAILURE_CODE, message: null }],
    ["a whitespace-only message", { code: FAILURE_CODE, message: "  " }],
  ])("a failure with %s shows the localized generic text", async (_name, data) => {
    await runTest((api) => api.mockResolvedValue({ data }));
    expectOnlyError(createMessage(ERROR_0));
  });
});

const REJECTED_VALUES = { values: { password: SECRET_MARKER, privateKey: SECRET_MARKER } };

describe("a rejected form validation", () => {
  async function runWithRejectedValidation(action: () => void) {
    const api = jest.spyOn(DatasourceApi, "testDatasource");
    render(<Harness />);
    const validate = jest.spyOn(form.form, "validateFields").mockRejectedValue(REJECTED_VALUES);
    const unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    await act(async () => {
      action();
      // let the rejected promise and any unhandled-rejection event settle
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    process.off("unhandledRejection", unhandled);
    console.log("[useDatasourceForm] rejected validation: validate calls", validate.mock.calls.length, "unhandled", unhandled.mock.calls.length);
    expect(validate).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
    return api;
  }

  test("resolveTest swallows the rejection, makes no API call and shows no message", async () => {
    const api = await runWithRejectedValidation(() => form.resolveTest(datasourceRequest()));
    expect(api).not.toHaveBeenCalled();
    expect(form.testLoading).toBe(false);
    expect(messageInstance.error).not.toHaveBeenCalled();
    expect(messageInstance.success).not.toHaveBeenCalled();
    expect(log.error).not.toHaveBeenCalled();
  });

  test("resolveCreate swallows the rejection and dispatches nothing", async () => {
    await runWithRejectedValidation(() => form.resolveCreate({ request: datasourceRequest() }));
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(form.createLoading).toBe(false);
  });
});

describe("resolveCreate with a valid form", () => {
  test.each([
    ["without an id creates", undefined, ReduxActionTypes.CREATE_DATASOURCE_INIT],
    ["with an id updates", "ds-1", ReduxActionTypes.UPDATE_DATASOURCE_INIT],
  ])("%s", async (_name, datasourceId, type) => {
    render(<Harness />);
    await act(async () => {
      form.resolveCreate({ datasourceId, request: datasourceRequest() });
    });
    console.log("[useDatasourceForm] dispatched", JSON.stringify(mockDispatch.mock.calls.map((call) => call[0].type)));
    expect(mockDispatch).toHaveBeenCalledTimes(1);
    expect(mockDispatch.mock.calls[0][0].type).toBe(type);
  });
});

describe("genRequest and blank passwords", () => {
  const EXISTING_ID = "ds-1";
  const TYPED_PASSWORD = "typed";

  function FieldsHarness({ values }: { values: Record<string, unknown> }) {
    form = useDatasourceForm();
    return (
      <Form form={form.form} initialValues={values}>
        {Object.keys(values).map((name) => (
          <Form.Item key={name} name={name}>
            <Input />
          </Form.Item>
        ))}
      </Form>
    );
  }

  const request = (datasourceId?: string) => form.genRequest({ datasourceId, datasourceType: "restApi" });

  test("an edit leaves out a blank password, top-level and in authConfig", () => {
    render(<FieldsHarness values={{ name: "d", url: "https://example.com", authConfigType: "BASIC_AUTH", username: "u", password: "" }} />);
    const config = request(EXISTING_ID).datasourceConfig as Record<string, any>;
    console.log("[useDatasourceForm] edit config", JSON.stringify(config));
    expect(config).not.toHaveProperty("password");
    expect(config.authConfig).not.toHaveProperty("password");
    expect(config.authConfig).toMatchObject({ type: "BASIC_AUTH", username: "u" });
    expect(config.url).toBe("https://example.com");
  });

  test("an edit keeps a typed password", () => {
    render(<FieldsHarness values={{ name: "d", authConfigType: "BASIC_AUTH", username: "u", password: TYPED_PASSWORD }} />);
    const config = request(EXISTING_ID).datasourceConfig as Record<string, any>;
    expect(config.password).toBe(TYPED_PASSWORD);
    expect(config.authConfig.password).toBe(TYPED_PASSWORD);
  });

  test("an SMTP request carries trustAllCertificates as the form boolean", () => {
    // a creation (no id) and an edit (an id) take different paths in genRequest
    const smtpRequest = (trustAll: boolean, datasourceId?: string): Record<string, any> => {
      const { unmount } = render(<FieldsHarness values={{ name: "d", host: "smtp.example.com", trustAllCertificates: trustAll }} />);
      const config = form.genRequest({ datasourceId, datasourceType: "smtp" }).datasourceConfig as Record<string, any>;
      console.log("[useDatasourceForm] smtp config with trustAllCertificates=" + trustAll + " for " + (datasourceId ? "an edit" : "a creation"), JSON.stringify(config));
      unmount();
      return config;
    };
    for (const datasourceId of [undefined, EXISTING_ID]) {
      expect(smtpRequest(false, datasourceId).trustAllCertificates).toBe(false);
      expect(smtpRequest(true, datasourceId).trustAllCertificates).toBe(true);
    }
  });

  test("a creation keeps the blank password entries", () => {
    render(<FieldsHarness values={{ name: "d", authConfigType: "BASIC_AUTH", username: "u", password: "" }} />);
    const config = request().datasourceConfig as Record<string, any>;
    console.log("[useDatasourceForm] create config", JSON.stringify(config));
    expect(config).toHaveProperty("password", "");
    expect(config.authConfig).toHaveProperty("password", "");
  });
});
