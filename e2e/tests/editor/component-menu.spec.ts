import type { Page } from "@playwright/test";
import { createApp, createModule, publishApp, type RegisteredUser } from "../../src/api/client";
import { appDsl, button, moduleInstance, stackItems } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectCountStays } from "../../src/logic/helpers";
import { scenarioModuleDsl } from "../../src/modules/moduleScenario";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";

/** The documentation entries of a component's menu in the editor. No entry is clicked: they open external pages. */
const DOCUMENTATION = "View Documentation";
const PLAYGROUND = "View interactive Playground";

async function openMenuOf(page: Page, apiUser: RegisteredUser, componentName: string): Promise<PropertyPanel> {
  const { appId: moduleId } = await createModule(page.request, { orgId: apiUser.orgId, name: "e2e-menu-module", dsl: scenarioModuleDsl() });
  await publishApp(page.request, moduleId);
  const items = stackItems([moduleInstance({ id: "m", name: "module1", moduleId }), button({ id: "b", name: "button1", text: "Button", testId: "b" })]);
  const { appId } = await createApp(page.request, { orgId: apiUser.orgId, name: "e2e-menu", dsl: appDsl(items) });
  const editor = new EditorPage(page);
  await editor.open(appId);
  await editor.selectInComponentList(componentName);
  const panel = new PropertyPanel(page);
  await panel.openComponentMenu();
  await expect(panel.componentMenuEntries.getByText(DOCUMENTATION, { exact: true }), "control: the menu offers the documentation").toBeVisible();
  return panel;
}

test("a module's component menu offers its documentation and no playground", async ({ page, apiUser }) => {
  const panel = await openMenuOf(page, apiUser, "module1");

  await expectCountStays(page, panel.componentMenuEntries.getByText(PLAYGROUND, { exact: true }), 0, "a module has no playground");
});

test("a button's component menu offers its documentation and a playground", async ({ page, apiUser }) => {
  const panel = await openMenuOf(page, apiUser, "button1");

  await expect(panel.componentMenuEntries.getByText(PLAYGROUND, { exact: true })).toBeVisible();
});
