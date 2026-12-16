import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { takeEvery } from "redux-saga/effects";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { MountedAppRoot } from "test/compHarness.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { createTestStore, PreloadedState } from "test/pageHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { mountEditor, SLOW_UI_TEST_MS, spyOnConsole } from "comps/comps/preLoadComp/preLoadFixtures.test.helpers";
import { AutomatorSetup } from "./GuidedModelSetup";

const ORG_ID = "org-1";
const HOST_ID = "host-1";
const DATASOURCE_ID = "datasource-new";
const EXISTING_ID = "datasource-existing";
const EXISTING_NAME = "Our REST API";
const API_KEY = "sk-test-key";
const MODEL_REPLY_OK = { output: [{ type: "function_call", call_id: "c1", name: "check_connection", arguments: '{"ok":true}' }] };
const MODEL_REPLY_TEXT = { output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Hello" }] }] };
const EXECUTE_URL = "query/execute";

/** The state that gives the user AI Robot access in the workspace (admin, active subscription for this host). */
const ACCESS_STATE: PreloadedState = {
  ui: {
    users: { user: { currentOrgId: ORG_ID, orgRoleMap: new Map([[ORG_ID, "admin"]]), isAnonymous: false, orgDev: false } as any },
    config: { deploymentId: HOST_ID } as any,
    subscriptions: {
      subscriptions: [{ product: SubscriptionProductsEnum.AIROBOT, status: "active", hostId: HOST_ID, orgId: ORG_ID }] as any,
      loadingStates: { fetchSubscriptionsFinished: true, fetchingSubscriptions: false } as any,
      error: undefined,
    } as any,
  },
};

const restDatasource = (id: string, name: string, type = "restApi") => ({ datasource: { id, name, type, organizationId: ORG_ID } });

type DatasourceOutcome = { fail?: boolean };
let created: any[];
let outcome: DatasourceOutcome;
let app: MountedAppRoot;
let onSelect: jest.Mock;
let onClose: jest.Mock;
let user: ReturnType<typeof setupUser>;

/** Stands in for the datasource saga, which would call the server: it answers the create request as the outcome says. */
function* fakeDatasourceSaga() {
  yield takeEvery(ReduxActionTypes.CREATE_DATASOURCE_INIT, function* (action: any) {
    created.push(action.payload);
    if (outcome.fail) {
      action.onErrorCallback();
    } else {
      action.onSuccessCallback({ data: { data: { id: DATASOURCE_ID, name: action.payload.name } } });
    }
  } as any);
}

async function renderSetup(options: { datasources?: unknown[]; accessStatus?: "ready" | "checking" | "unavailable" } = {}) {
  app = await mountEditor();
  const { store } = createTestStore({
    register: true,
    sagas: [fakeDatasourceSaga as any],
    preloadedState: { ...ACCESS_STATE, entities: { datasource: { data: options.datasources ?? [] } } } as any,
  });
  const view = render(app.wrap(<AutomatorSetup onSelect={onSelect} onClose={onClose} accessStatus={options.accessStatus} />, store));
  return { view, store };
}

const queryNames = () => app.editorState().getQueriesComp().getView().map((query: any) => query.children.name.getView());
const queryBy = (name: string) => app.editorState().getQueriesComp().getView().find((query: any) => query.children.name.getView() === name)!;

async function fillKeyAndCreate() {
  await user.type(screen.getByLabelText("API key"), API_KEY);
  await user.click(screen.getByText("Review setup"));
  await user.click(screen.getByText("Create connection & queries"));
  await screen.findByText("One small test before your first app.");
}

beforeEach(() => {
  created = [];
  outcome = {};
  onSelect = jest.fn();
  onClose = jest.fn();
  stubMatchMedia(false);
  user = setupUser();
  spyOnConsole("error");
});

describe("the guided setup against a real editor", () => {
  it("saves the datasource with the key as a header and adds the provider query and the bridge query to the app", async () => {
    await renderSetup();
    await fillKeyAndCreate();

    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      name: "Automator OpenAI",
      type: "restApi",
      organizationId: ORG_ID,
      datasourceConfig: { url: "https://api.openai.com", headers: [{ key: "Authorization", value: `Bearer ${API_KEY}` }] },
    });
    expect(queryNames()).toEqual(["automatorHttp1", "automatorAI1"]);
    const http = queryBy("automatorHttp1").toJsonValue() as any;
    expect(http).toMatchObject({ datasourceId: DATASOURCE_ID, compType: "restApi", triggerType: "manual", comp: { httpMethod: "POST", path: "/v1/responses" } });
    expect(http.comp.body).toContain('"model": "gpt-4.1-mini"');
    const bridge = queryBy("automatorAI1").toJsonValue() as any;
    expect(bridge).toMatchObject({ compType: "js", triggerType: "manual" });
    expect(bridge.comp.script).toContain("automatorHttp1.run(");
    expect(JSON.stringify(app.root().toJsonValue())).not.toContain(API_KEY);
    expect(onSelect).toHaveBeenCalledWith("automatorAI1");
    expect(screen.getByText(/Created automatorHttp1 and automatorAI1/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Manage model connection" })).toHaveAttribute("href", `/datasource/${DATASOURCE_ID}`);
  }, SLOW_UI_TEST_MS);

  it("verifies the connection when the model calls the test tool, and only then lets the user start", async () => {
    stubApi({ post: { [EXECUTE_URL]: { success: true, data: MODEL_REPLY_OK, message: "", queryCode: "SUCCESS", runTime: 1 } } });
    await renderSetup();
    await fillKeyAndCreate();
    expect(screen.getByText("Start building").closest("button")).toBeDisabled();
    await user.click(screen.getByText("Test connection"));
    expect(await screen.findByText("Connection and tool calling verified")).toBeInTheDocument();
    expect(screen.getByText("Test again")).toBeInTheDocument();
    expect(screen.getByText("Start building").closest("button")).toBeEnabled();
    // creating the queries already selected the bridge; starting selects it again and closes the dialog
    expect(onSelect.mock.calls).toEqual([["automatorAI1"]]);
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByText("Start building"));
    expect(onSelect.mock.calls).toEqual([["automatorAI1"], ["automatorAI1"]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  }, SLOW_UI_TEST_MS);

  it("does not verify a model that answers with text but never calls the tool", async () => {
    stubApi({ post: { [EXECUTE_URL]: { success: true, data: MODEL_REPLY_TEXT, message: "", queryCode: "SUCCESS", runTime: 1 } } });
    await renderSetup();
    await fillKeyAndCreate();
    await user.click(screen.getByText("Test connection"));
    expect(await screen.findByText(/tool calling was not verified/)).toBeInTheDocument();
    expect(screen.queryByText("Connection and tool calling verified")).toBeNull();
    expect(screen.getByText("Start building").closest("button")).toBeDisabled();
  });

  it("shows the reason when the provider answers with an error", async () => {
    stubApi({ post: { [EXECUTE_URL]: { success: false, data: { error: { message: "model_not_found" } }, message: "", queryCode: "EXECUTION_ERROR", runTime: 1 } } });
    await renderSetup();
    await fillKeyAndCreate();
    await user.click(screen.getByText("Test connection"));
    expect(await screen.findByText(/The connection test failed/)).toBeInTheDocument();
    expect(await screen.findByText(/model_not_found/)).toBeInTheDocument();
  });

  it("forgets a verification when the test is run again and fails", async () => {
    let reply: unknown = { success: true, data: MODEL_REPLY_OK, message: "", queryCode: "SUCCESS", runTime: 1 };
    stubApi({ post: { [EXECUTE_URL]: () => reply } });
    await renderSetup();
    await fillKeyAndCreate();
    await user.click(screen.getByText("Test connection"));
    await screen.findByText("Connection and tool calling verified");
    reply = { success: true, data: MODEL_REPLY_TEXT, message: "", queryCode: "SUCCESS", runTime: 1 };
    await user.click(screen.getByText("Test again"));
    expect(await screen.findByText(/tool calling was not verified/)).toBeInTheDocument();
    expect(screen.queryByText("Connection and tool calling verified")).toBeNull();
    expect(screen.getByText("Start building").closest("button")).toBeDisabled();
  });

  it("reports a datasource that cannot be saved, creates no query, and lets the user retry", async () => {
    outcome = { fail: true };
    await renderSetup();
    await user.type(screen.getByLabelText("API key"), API_KEY);
    await user.click(screen.getByText("Review setup"));
    await user.click(screen.getByText("Create connection & queries"));
    expect(await screen.findByText(/Setup could not finish/)).toBeInTheDocument();
    expect(queryNames()).toEqual([]);
    expect(onSelect).not.toHaveBeenCalled();
    outcome = {};
    await user.click(screen.getByText("Create connection & queries"));
    await screen.findByText("One small test before your first app.");
    expect(created).toHaveLength(2);
    expect(queryNames()).toEqual(["automatorHttp1", "automatorAI1"]);
  });

  it("does not create queries when the dialog is closed while the datasource is being saved", async () => {
    let finish: (() => void) | undefined;
    const pending = jest.fn();
    function* holdingSaga() {
      yield takeEvery(ReduxActionTypes.CREATE_DATASOURCE_INIT, function* (action: any) {
        pending();
        finish = () => action.onSuccessCallback({ data: { data: { id: DATASOURCE_ID, name: "late" } } });
      } as any);
    }
    app = await mountEditor();
    const { store } = createTestStore({ register: true, sagas: [holdingSaga as any], preloadedState: ACCESS_STATE });
    const view = render(app.wrap(<AutomatorSetup onSelect={onSelect} onClose={onClose} />, store));
    await user.type(screen.getByLabelText("API key"), API_KEY);
    await user.click(screen.getByText("Review setup"));
    await user.click(screen.getByText("Create connection & queries"));
    await waitFor(() => expect(pending).toHaveBeenCalled());
    view.unmount();
    await act(async () => {
      finish!();
    });
    expect(queryNames()).toEqual([]);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("the form of the first step", () => {
  const reviewButton = () => screen.getByText("Review setup").closest("button") as HTMLButtonElement;

  it("needs an API key for OpenAI and a model, and nothing else, to continue", async () => {
    await renderSetup();
    expect(reviewButton()).toBeDisabled();
    await user.type(screen.getByLabelText("API key"), API_KEY);
    expect(reviewButton()).toBeEnabled();
    await user.clear(screen.getByLabelText("Model"));
    expect(reviewButton()).toBeDisabled();
    await user.type(screen.getByLabelText("Model"), "gpt-x");
    expect(reviewButton()).toBeEnabled();
    await user.clear(screen.getByLabelText("API key"));
    await user.type(screen.getByLabelText("API key"), "   ");
    expect(reviewButton()).toBeDisabled();
  }, SLOW_UI_TEST_MS);

  it.each([
    ["a path without a leading slash", "v1/chat"],
    ["a path starting with two slashes", "//v1/chat"],
    ["a path with a space", "/v1/chat completions"],
    ["a path with a query", "/v1/chat?x=1"],
    ["a path with a fragment", "/v1/chat#x"],
  ])("does not continue with %s", async (_label, path) => {
    await renderSetup();
    await user.click(screen.getByLabelText("My own provider / self-hosted"));
    await user.type(screen.getByLabelText("Server base URL"), "http://model-server:11434");
    await user.type(screen.getByLabelText("Model"), "local-model");
    expect(reviewButton()).toBeEnabled();
    fireEvent.change(screen.getByLabelText("API path"), { target: { value: path } });
    expect(reviewButton()).toBeDisabled();
  }, SLOW_UI_TEST_MS);

  it.each([
    ["without a scheme", "model-server:11434"],
    ["with another scheme", "ftp://model-server"],
    ["with credentials", "http://user:pass@model-server"],
    ["with a query", "http://model-server?x=1"],
    ["with a fragment", "http://model-server#x"],
  ])("does not continue with a server address %s", async (_label, url) => {
    await renderSetup();
    await user.click(screen.getByLabelText("My own provider / self-hosted"));
    await user.type(screen.getByLabelText("Model"), "local-model");
    fireEvent.change(screen.getByLabelText("Server base URL"), { target: { value: "http://model-server:11434" } });
    expect(reviewButton()).toBeEnabled();
    fireEvent.change(screen.getByLabelText("Server base URL"), { target: { value: url } });
    expect(reviewButton()).toBeDisabled();
  }, SLOW_UI_TEST_MS);

  it("switches the defaults with the provider and restores the OpenAI ones when switching back", async () => {
    await renderSetup();
    await user.click(screen.getByLabelText("My own provider / self-hosted"));
    expect(screen.getByLabelText("Server base URL")).toHaveValue("");
    expect(screen.getByLabelText("Model")).toHaveValue("");
    expect(screen.getByLabelText("API path")).toHaveValue("/v1/chat/completions");
    await user.click(screen.getByLabelText("OpenAI · guided example"));
    expect(screen.queryByLabelText("Server base URL")).toBeNull();
    expect(screen.getByLabelText("Model")).toHaveValue("gpt-4.1-mini");
    expect(screen.queryByLabelText("API path")).toBeNull();
  });

  it("clears the API key when the provider changes", async () => {
    await renderSetup();
    await user.type(screen.getByLabelText("API key"), API_KEY);
    await user.click(screen.getByLabelText("My own provider / self-hosted"));
    expect(screen.getByLabelText("API key")).toHaveValue("");
  });

  it("follows the API format with a default path, which the user can still edit", async () => {
    await renderSetup();
    await user.click(screen.getByLabelText("My own provider / self-hosted"));
    expect(screen.getByLabelText("API path")).toHaveValue("/v1/chat/completions");
    await user.click(screen.getByRole("combobox", { name: "API format" }));
    await user.click(await screen.findByText("OpenAI Responses", { selector: ".ant-select-item-option-content" }));
    expect(screen.getByLabelText("API path")).toHaveValue("/v1/responses");
    fireEvent.change(screen.getByLabelText("API path"), { target: { value: "/custom/path" } });
    expect(screen.getByLabelText("API path")).toHaveValue("/custom/path");
  }, SLOW_UI_TEST_MS);

  it("goes back from the review to the form with the entries kept", async () => {
    await renderSetup();
    await user.type(screen.getByLabelText("API key"), API_KEY);
    await user.click(screen.getByText("Review setup"));
    expect(screen.getByText("A connection, ready for your first request.")).toBeInTheDocument();
    expect(screen.getByText(/We’ll save a REST datasource for your model/)).toBeInTheDocument();
    await user.click(screen.getByText("Back"));
    expect(screen.getByLabelText("API key")).toHaveValue(API_KEY);
    expect(screen.getByText("Review setup")).toBeInTheDocument();
  });
});

describe("with a datasource the team already has", () => {
  const datasources = [
    restDatasource(EXISTING_ID, EXISTING_NAME),
    restDatasource("#JS_CODE", "Built-in JS"),
    restDatasource("mongo-1", "A database", "mongodb"),
  ];

  it("offers only REST datasources that the user can pick, next to the option to create a new one", async () => {
    await renderSetup({ datasources });
    await user.click(screen.getByRole("combobox", { name: "Connection" }));
    expect(await screen.findByText("Create a new REST datasource", { selector: ".ant-select-item-option-content" })).toBeInTheDocument();
    expect(screen.getByText(EXISTING_NAME, { selector: ".ant-select-item-option-content" })).toBeInTheDocument();
    expect(screen.queryByText("Built-in JS", { selector: ".ant-select-item-option-content" })).toBeNull();
    expect(screen.queryByText("A database", { selector: ".ant-select-item-option-content" })).toBeNull();
  });

  it("reuses the chosen datasource: no new one is saved and the queries point at it", async () => {
    await renderSetup({ datasources });
    await user.click(screen.getByRole("combobox", { name: "Connection" }));
    await user.click(await screen.findByText(EXISTING_NAME, { selector: ".ant-select-item-option-content" }));
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect(screen.getByRole("combobox", { name: "API format" })).toBeInTheDocument();
    expect(screen.getByLabelText("API path")).toHaveValue("/v1/responses");
    await user.click(screen.getByText("Review setup"));
    expect(screen.getByText(/We’ll reuse your selected REST datasource/)).toBeInTheDocument();
    expect(screen.queryByText("Back")).not.toBeNull();
    await user.click(screen.getByText("Create connection & queries"));
    await screen.findByText("One small test before your first app.");
    expect(created).toEqual([]);
    expect((queryBy("automatorHttp1").toJsonValue() as any).datasourceId).toBe(EXISTING_ID);
  }, SLOW_UI_TEST_MS);

  it("offers Back on the review and no longer once the connection is created", async () => {
    await renderSetup();
    await user.type(screen.getByLabelText("API key"), API_KEY);
    await user.click(screen.getByText("Review setup"));
    expect(screen.getByText("Back")).toBeInTheDocument();
    await user.click(screen.getByText("Create connection & queries"));
    await screen.findByText("One small test before your first app.");
    expect(screen.queryByText("Back")).toBeNull();
  });
});

describe("while the subscription access is not confirmed", () => {
  it.each([
    ["checking", "Checking your AI Robot subscription. Your setup entries are kept; actions will be available after access is verified."],
    ["unavailable", "AI Robot access could not be verified. Your setup entries are kept. Check your connection and subscription settings before continuing."],
  ] as const)("says why (%s) and keeps the form blocked", async (status, text) => {
    await renderSetup({ accessStatus: status });
    expect(screen.getByRole("alert", { name: "" }).textContent).toContain(text);
    await user.type(screen.getByLabelText("API key"), API_KEY);
    expect(screen.getByText("Review setup").closest("button")).toBeDisabled();
  });
});
