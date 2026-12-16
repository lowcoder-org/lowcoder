/**
 * @jest-environment-options {"url": "https://app.lowcoder.cloud/apps/app-cloud-1/edit"}
 */
import "@testing-library/jest-dom";
import { waitFor } from "@testing-library/react";
import React from "react";
import { MemoryRouter, Route } from "react-router-dom";
import { mountAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { stubAxios } from "test/httpBoundary.test.helpers";
import { resetEditorLayoutStore, TWO_TEXTS_DSL } from "test/editorShell/editorShell.test.helpers";
import { AppTypeEnum } from "constants/applicationConstants";
import EditorView from "pages/editor/editorView";

jest.mock("pages/common/header", () => ({ __esModule: true, default: () => <div data-testid="header" /> }));
jest.mock("pages/common/help", () => ({ HelpDropdown: () => null }));
jest.mock("pages/editor/LeftContent", () => ({ LeftContent: () => null }));
jest.mock("pages/editor/bottom/BottomPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("pages/editor/bottom/BottomContent", () => ({ BottomSkeleton: () => null }));
jest.mock("pages/editor/right/RightPanel", () => ({ __esModule: true, default: () => null }));
jest.mock("pages/editor/editorHotKeys", () => ({
  CustomShortcutWrapper: (props: any) => <>{props.children}</>,
  EditorGlobalHotKeys: (props: any) => <>{props.children}</>,
  EditorHotKeys: (props: any) => <>{props.children}</>,
}));

const COLD_TEST_TIMEOUT_MS = 20000;
const APP_ID = "app-cloud-1";
const APP_NAME = "Cloud app";
const CLOUD_HOST = "app.lowcoder.cloud";

describe("EditorView on the hosted lowcoder domain", () => {
  beforeEach(async () => {
    stubAxios({});
    resetEditorLayoutStore();
    const app = await mountAppRoot(TWO_TEXTS_DSL as any);
    const { store } = createTestStore({
      preloadedState: {
        ui: {
          application: { currentApplication: { applicationId: APP_ID, applicationType: AppTypeEnum.Application, name: APP_NAME, description: "d" } },
          commonSettings: { settings: {} },
        },
      } as any,
    });
    app.render({
      reduxStore: store,
      views: (root) => (
        <MemoryRouter initialEntries={[`/apps/${APP_ID}/edit`]}>
          <Route path="/apps/:applicationId/:viewMode">
            <React.Suspense fallback={null}>
              <EditorView uiComp={root.children.ui as any} preloadComp={root.children.preload as any} />
            </React.Suspense>
          </Route>
        </MemoryRouter>
      ),
    });
    await waitFor(() => expect(document.title).toBe(APP_NAME), { timeout: 10000 });
  }, COLD_TEST_TIMEOUT_MS);

  it("runs on the hosted domain and still titles the page with the application name", () => {
    expect(window.location.hostname).toBe(CLOUD_HOST);
    expect(document.title).toBe(APP_NAME);
  });

  // COV-DEF-335: `isLowCoderDomain || isLocalhost && [...]` binds as `a || (b && [...])`, so the embedding meta data is only
  // added on localhost and never on the hosted domain it was written for (plans/coverage-defects.md)
  it.failing("COV-DEF-335: adds the embedding meta data on the hosted domain", () => {
    expect(document.querySelector('meta[property="iframely:title"]')).toHaveAttribute("content", APP_NAME);
  });
});
