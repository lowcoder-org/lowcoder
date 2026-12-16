// A module that imports the production store (`redux/store/store`) is tested against the harness's store: the mock
// factory is inline in this file, so that babel-plugin-jest-hoist hoists it above the imports, and it only asks the
// helper for the module's body (P0c §3.3 item 11). The consumer is a real one, `shareAppAction`.
import { act, render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import { shareAppAction } from "comps/comps/preLoadComp/actions/appConfiguration";
import { getAppPermissionInfo } from "redux/selectors/applicationSelector";
import { reduxStore, useSelector } from "redux/store/store";
import StoreRegistry from "redux/store/storeRegistry";
import { stubApi } from "test/httpBoundary.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { runTeardown } from "test/teardown.test.helpers";
import { updateAppPermissionInfo } from "redux/reduxActions/applicationActions";

jest.mock("redux/store/store", () =>
  require("test/pageHarness.test.helpers").createSingletonStoreModule({
    ui: {
      application: {
        appPermissionInfo: {
          orgName: "org one",
          creatorId: "u1",
          permissions: [],
          invitationCodes: [],
          publicToAll: false,
          publicToMarketplace: false,
        },
      },
    },
  })
);

const PRELOAD_ID = "app-77";
const APPLICATION_ID = "77";
const PUBLIC_TO_ALL_URL = `/applications/${APPLICATION_ID}/public-to-all`;
const PUBLIC_TO_MARKETPLACE_URL = `/applications/${APPLICATION_ID}/public-to-marketplace`;
const SUCCESS = { success: true };

function PermissionView() {
  const info = useSelector(getAppPermissionInfo);
  return <span>public:{String(info?.publicToAll)}</span>;
}

async function runShareAction() {
  await act(async () => {
    await shareAppAction.execute({
      editorState: { rootComp: { preloadId: PRELOAD_ID } },
      actionPayload: {},
      suppressSuccessNotifications: true,
    } as any);
  });
}

describe("the singleton store module as the harness provides it", () => {
  it("is the registry store, and a Provider given it shows the preloaded state", () => {
    render(
      <Provider store={reduxStore}>
        <PermissionView />
      </Provider>
    );
    expect(StoreRegistry.getStore()).toBe(reduxStore);
    expect(screen.getByText("public:false")).toBeInTheDocument();
  });

  it("is changed by a real consumer that dispatches on the singleton, and a rendered selector sees it", async () => {
    const api = stubApi({
      put: { [PUBLIC_TO_ALL_URL]: SUCCESS, [PUBLIC_TO_MARKETPLACE_URL]: SUCCESS },
    });
    render(
      <Provider store={reduxStore}>
        <PermissionView />
      </Provider>
    );
    expect(screen.getByText("public:false")).toBeInTheDocument();
    await runShareAction();
    expect(api.callsTo("put", PUBLIC_TO_ALL_URL)[0].body).toEqual({ publicToAll: true });
    expect(screen.getByText("public:true")).toBeInTheDocument();
    expect(getAppPermissionInfo(reduxStore.getState())?.publicToAll).toBe(true);
  });

  it("is back to its initial state in the next test", () => {
    console.log(`[pageHarness.singleton] publicToAll at the start of the next test: ${getAppPermissionInfo(reduxStore.getState())?.publicToAll}`);
    expect(getAppPermissionInfo(reduxStore.getState())?.publicToAll).toBe(false);
  });

  it("renderPage given the singleton drives the page from it", () => {
    renderPage(<PermissionView />, { store: reduxStore });
    expect(screen.getByText("public:false")).toBeInTheDocument();
    act(() => {
      reduxStore.dispatch(updateAppPermissionInfo({ publicToAll: true }));
    });
    expect(screen.getByText("public:true")).toBeInTheDocument();
  });

  it("is reset by runTeardown() itself, not only by the next test starting", () => {
    reduxStore.dispatch(updateAppPermissionInfo({ publicToAll: true }));
    expect(getAppPermissionInfo(reduxStore.getState())?.publicToAll).toBe(true);
    runTeardown();
    expect(getAppPermissionInfo(reduxStore.getState())?.publicToAll).toBe(false);
  });
});
