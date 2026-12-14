import type { Page } from "@playwright/test";
import type { RegisteredUser } from "../../src/api/client";
import { NEGATIVE_EVENT_WINDOW_MS } from "../../src/constants";
import { appDsl, component, stackItems, text, type DslItem } from "../../src/dsl/builders";
import { openSeededView } from "../../src/components/scenario";
import { expect, test } from "../../src/fixtures";
import { expectCountStays, expectTextStays } from "../../src/logic/helpers";
import { EditorPage } from "../../src/pages/EditorPage";
import { PropertyPanel } from "../../src/pages/PropertyPanel";
import { openSeededApp } from "../../src/simple-components/seed";

/** The "Allow Custom Tags" switch of the choice components. */
const CUSTOM_VALUE = "e2e-custom";
/** The recorded select's second option and the value it holds. */
const SECOND_OPTION = { label: "Option 2", value: '"2"' } as const;
const CUSTOM_TAGS_LABEL = "Allow Custom Tags";
/** The switch the same validation section renders just before the custom tags switch. */
const SECTION_CONTROL_LABEL = "Show Validation On Empty/Reset";
/** The recorded names of the components that offer the switch, and of those where it has no effect. */
const WITH_SWITCH = ["select1", "multiSelect1"];
const WITHOUT_SWITCH = ["radio1", "segmentedControl1", "tree1", "treeSelect1"];

function boundValue(componentName: string, testId: string): DslItem {
  return text({ id: testId, name: testId, testId, text: `{{JSON.stringify(${componentName}.value)}}` });
}

async function openSelect(page: Page, apiUser: RegisteredUser, compType: "select" | "multiSelect", comp: Record<string, unknown>) {
  const name = `${compType}1`;
  await openSeededView(page, apiUser.orgId, "e2e-custom-tags", stackItems([component(compType, { id: "choice", testId: "choice", comp }), boundValue(name, "value")]));
  const choice = page.getByTestId("choice");
  // a chosen value covers the combobox input, so the list is opened by clicking the visible box (an antd class, no role)
  return { box: choice.locator(".ant-select-selector"), combobox: choice.getByRole("combobox"), value: page.getByTestId("value") };
}

/** Chooses the second option, as the control that the component works at all. */
async function chooseSecond(page: Page, select: Awaited<ReturnType<typeof openSelect>>): Promise<void> {
  await select.box.click();
  // the option list is rendered outside the component, after it: the last match is the option, not a selected value
  await page.getByText(SECOND_OPTION.label, { exact: true }).last().click();
  await expect(select.value, "control: a listed option").toHaveText(SECOND_OPTION.value);
}

/** Types a value that is not an option and presses Enter, once the list offers exactly `offered`. */
async function typeValue(page: Page, select: Awaited<ReturnType<typeof openSelect>>, offered: string[] = [CUSTOM_VALUE]): Promise<void> {
  await select.box.click();
  await select.combobox.fill(CUSTOM_VALUE);
  // antd's option rows have no role in the visible list. Enter before the list is filtered picks a listed option, and the
  // typed value's own row arrives a render after the filtering, through the component's state: wait for the row itself
  const list = page.locator(".ant-select-dropdown:visible");
  if (offered.length === 0) {
    // no option rows is also true before the list is drawn: its "no results" row shows that the filtering happened
    await expect(list.locator(".ant-select-item-empty"), "control: the open list has nothing to offer").toBeVisible();
  }
  await expect(list.locator(".ant-select-item-option"), "control: the list offers what the typed text leaves").toHaveText(offered);
  await page.keyboard.press("Enter");
  // Escape, not Tab: Tab would also choose the option highlighted after Enter
  await page.keyboard.press("Escape");
}

test("a single select with custom tags accepts a typed value", async ({ page, apiUser }) => {
  const select = await openSelect(page, apiUser, "select", { allowCustomTags: true });
  await chooseSecond(page, select);

  await typeValue(page, select);

  await expect(select.value, "the typed value is the component's value").toHaveText(JSON.stringify(CUSTOM_VALUE));
  await expect(page.getByTestId("choice"), "and the select shows it").toContainText(CUSTOM_VALUE);
});

test("a multiselect with custom tags accepts a typed value", async ({ page, apiUser }) => {
  const select = await openSelect(page, apiUser, "multiSelect", { allowCustomTags: true, defaultValue: "[]" });

  await typeValue(page, select);

  await expect(select.value, "the typed value is selected").toContainText(CUSTOM_VALUE);
});

test("a single select without custom tags keeps only listed options", async ({ page, apiUser }) => {
  const select = await openSelect(page, apiUser, "select", { showSearch: true });
  await chooseSecond(page, select);

  await typeValue(page, select, []);

  await expectTextStays(page, select.value, SECOND_OPTION.value, "the value after typing an unlisted one", { windowMs: NEGATIVE_EVENT_WINDOW_MS });
});

test("the custom tags switch is offered by select and multiselect only", async ({ page, apiUser }) => {
  const items = ["select", "multiSelect", "radio", "segmentedControl", "tree", "treeSelect"].map((compType) => component(compType, { id: compType, testId: compType }));
  const { appId } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-custom-tags", dsl: appDsl(stackItems(items)) });
  const editor = new EditorPage(page);
  const panel = new PropertyPanel(page);
  await editor.open(appId);

  for (const name of WITH_SWITCH) {
    await editor.selectInComponentList(name);
    await expect(panel.controlLabel(CUSTOM_TAGS_LABEL), `control: ${name} offers the switch`).toBeVisible();
  }
  for (const name of WITHOUT_SWITCH) {
    await editor.selectInComponentList(name);
    await expect(panel.controlLabel(SECTION_CONTROL_LABEL), `control: ${name} shows its validation section`).toBeVisible();
    await expectCountStays(page, panel.controlLabel(CUSTOM_TAGS_LABEL), 0, `${name} offers no custom tags switch`);
  }
});
