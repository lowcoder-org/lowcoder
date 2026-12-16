import { render, screen, waitFor } from "@testing-library/react";
import DebugNew from "debugNew";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { MODULE_WITH_METHOD_DSL } from "test/appShell/appView.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { appShellTest } from "test/appShell/appShell.test.helpers";

// the page shows the module of this fixed application id
const MODULE_APP_ID = "62cbdabe16718a687626b631";
const VIEW_URL = `/applications/${MODULE_APP_ID}/view`;

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes();
});

describe("debugNew page", () => {
  appShellTest("shows the text for a missing comp, then a module instance view", async () => {
    const api = stubApi({ get: { [VIEW_URL]: { data: { applicationDSL: MODULE_WITH_METHOD_DSL, moduleDSL: {} } } } });
    const app = await mountAppRoot(EMPTY_APP_DSL);

    render(app.wrap(<DebugNew />));

    // the comp is created after the first render: until then the page says so
    expect(screen.getByText("Undefined")).toBeInTheDocument();
    // then the module comp requests the module of the fixed application id and the placeholder text is gone
    await waitFor(() => expect(api.callsTo("get", VIEW_URL).length).toBeGreaterThan(0));
    expect(screen.queryByText("Undefined")).toBeNull();
  });
});
