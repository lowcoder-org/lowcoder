import type { Locator, Page } from "@playwright/test";
import { TAGS } from "../../src/constants";
import {
  appDsl,
  button,
  component,
  containerOf,
  eventHandler,
  jsQuery,
  setTempState,
  stackItems,
  tempState,
  text,
} from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import { expectTextStays } from "../../src/logic/helpers";
import { containerWithChildren, openSeededApp } from "../../src/simple-components/seed";

/**
 * A form whose fields follow each other: a required input takes its default from a select and from a query result, and
 * a required select takes its default from another select that a JavaScript query sets (the flow of the bug report
 * "the form says it is not valid, the fields look filled in").
 *
 * What a field stores for the form's own validation (`exposingValues`, read when the submit button is pressed) is not
 * what its bound texts show: a text reads the evaluation, the form reads the stored values. A field that replaced its
 * value because its default changed (client `withLinkedDefaultValue`) used to leave the stored values of the evaluation
 * before the change, until some other action made the app evaluate again. The submit of the form is therefore the oracle:
 * it runs the `submit` handler only when every required field is valid in what the fields stored. Client sources:
 * `comps/controls/codeStateControl.tsx`, `comps/comps/formComp/formComp.tsx` (`validateFormItems`).
 */
const FORM_ID = "e2e-linked-form";
const FORM_NAME = "form1";
const SUBMITTED_STATE = "submitted";
const SUBMITTED_ID = "e2e-linked-submitted";
const FORM_INVALID_ID = "e2e-linked-form-invalid";
const FILL_BUTTON_ID = "e2e-linked-fill";
const SUBMIT_BUTTON = "Submit";
/** The message the form shows for a submit while a required field is invalid (`formComp.notValidForm`, `i18n/locales/en.ts`). */
const NOT_VALID_FORM_MESSAGE = "The Form is Not Valid";
const NOT_SUBMITTED = "null";
const SUBMITTED = "yes";

const USER_TYPE = { name: "selUserType", testId: "e2e-linked-user-type", student: "Student", teacher: "Teacher" } as const;
const DISTRICT_STATE = { name: "selDistrictState", testId: "e2e-linked-district-state", illinois: "IL", newYork: "NY" } as const;
const SCHOOL = { name: "selSchool", testId: "e2e-linked-school", first: "School 1", second: "School 2" } as const;
const IMPLEMENTATION = { name: "inpImplementationId", testId: "e2e-linked-implementation", value: "deer465" } as const;

const IMPLEMENTATION_QUERY = "qryImplementation";
const DISTRICT_QUERY = "qryDistrict";
const FILL_QUERY = "qryFill";

/** Stacked fields of the form use the whole width of the form's 24 columns. */
const FIELD_WIDTH_COLUMNS = 24;

const manualOptions = (values: string[]) => ({
  optionType: "manual",
  manual: { manual: values.map((value) => ({ value, label: value })) },
  mapData: { data: "[]" },
});

/**
 * The popup of an open antd select: closed popups stay in the DOM, and one that is closing has not yet received
 * `ant-select-dropdown-hidden` (same locator as `tests/components/choices.spec.ts`).
 */
function openPopup(page: Page): Locator {
  return page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden):not(.ant-slide-up-leave)");
}

/**
 * antd lists every option twice: as a hidden accessibility copy and as the visible item. The options here have the
 * same label and value, so a text match finds both; the visible item's content element is the one to click.
 */
const OPTION_CONTENT = ".ant-select-item-option-content";

async function choose(page: Page, field: Locator, option: string): Promise<void> {
  await field.getByRole("combobox").click();
  await openPopup(page)
    .locator(OPTION_CONTENT)
    .filter({ hasText: new RegExp(`^${option}$`) })
    .click();
}

function formApp(): object {
  const fields = stackItems([
    component("select", {
      id: "f1",
      testId: USER_TYPE.testId,
      name: USER_TYPE.name,
      w: FIELD_WIDTH_COLUMNS,
      comp: { options: manualOptions([USER_TYPE.student, USER_TYPE.teacher]), required: "true", defaultValue: "", value: "" },
    }),
    component("select", {
      id: "f2",
      testId: DISTRICT_STATE.testId,
      name: DISTRICT_STATE.name,
      w: FIELD_WIDTH_COLUMNS,
      comp: { options: manualOptions([DISTRICT_STATE.illinois, DISTRICT_STATE.newYork]), required: "true", defaultValue: "", value: "" },
    }),
    component("select", {
      id: "f3",
      testId: SCHOOL.testId,
      name: SCHOOL.name,
      w: FIELD_WIDTH_COLUMNS,
      comp: {
        options: manualOptions([SCHOOL.first, SCHOOL.second]),
        required: "true",
        value: "",
        defaultValue: `{{ ${DISTRICT_STATE.name}.value === '${DISTRICT_STATE.illinois}' ? '${SCHOOL.first}' : '' }}`,
      },
    }),
    component("input", {
      id: "f4",
      testId: IMPLEMENTATION.testId,
      name: IMPLEMENTATION.name,
      w: FIELD_WIDTH_COLUMNS,
      comp: {
        required: "true",
        value: "",
        defaultValue: `{{ ${USER_TYPE.name}.value === '${USER_TYPE.student}' ? ${IMPLEMENTATION_QUERY}.data[0].UniqueImplementationId : '' }}`,
      },
    }),
  ]);
  return appDsl(
    stackItems([
      component("form", {
        id: "form",
        testId: FORM_ID,
        name: FORM_NAME,
        onEvent: [eventHandler("submit", setTempState(SUBMITTED_STATE, `'${SUBMITTED}'`))],
        comp: { container: containerWithChildren("form", { body: containerOf(fields) }) },
        h: 60,
      }),
      button({
        id: "fill",
        name: "bFill",
        text: "Fill from the teacher",
        testId: FILL_BUTTON_ID,
        onClickQuery: FILL_QUERY,
      }),
      text({ id: "t1", name: "tSubmitted", testId: SUBMITTED_ID, text: `{{String(${SUBMITTED_STATE}.value)}}` }),
      text({ id: "t2", name: "tFormInvalid", testId: FORM_INVALID_ID, text: `invalid={{${FORM_NAME}.invalid}}` }),
    ]),
    {
      tempStates: [tempState({ id: "s1", name: SUBMITTED_STATE, value: "null" })],
      queries: [
        jsQuery({
          id: "q1",
          name: IMPLEMENTATION_QUERY,
          script: `return [{ UniqueImplementationId: '${IMPLEMENTATION.value}' }]`,
          trigger: "automatic",
          notification: { showSuccess: false },
        }),
        jsQuery({
          id: "q2",
          name: DISTRICT_QUERY,
          script: `return [{ DistrictState: '${DISTRICT_STATE.illinois}' }]`,
          notification: { showSuccess: false },
        }),
        // what the reporter's event handler does: run a query, then set the select from its first row
        jsQuery({
          id: "q3",
          name: FILL_QUERY,
          script: `const rows = await ${DISTRICT_QUERY}.run();\nawait ${DISTRICT_STATE.name}.setValue(rows[0].DistrictState);`,
          notification: { showSuccess: false },
        }),
      ],
    },
  );
}

test.describe("fields that take their default from other fields", () => {
  test("a form submits when its last changed field is an input whose default follows a select and a query", {
    tag: TAGS.CORE,
  }, async ({ page, apiUser }) => {
    const { view } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-linked-default-input", dsl: formApp() });
    const form = view.byTestId(FORM_ID);
    const submit = form.getByRole("button", { name: SUBMIT_BUTTON });
    await expect(view.byTestId(SUBMITTED_ID), "nothing is submitted on load").toHaveText(NOT_SUBMITTED);
    await expect(view.byTestId(FORM_INVALID_ID), "the empty required fields make the form invalid").toHaveText("invalid=true");
    await submit.click();
    await expect(page.getByText(NOT_VALID_FORM_MESSAGE).first(), "control: a submit with empty required fields is refused").toBeVisible();
    await expectTextStays(page, view.byTestId(SUBMITTED_ID), NOT_SUBMITTED, "the refused submit does not run the handler");

    // the district comes from a query and a JavaScript event handler, the school follows it
    await view.buttonByTestId(FILL_BUTTON_ID).click();
    await expect(view.byTestId(DISTRICT_STATE.testId), "the district is set from the query result").toContainText(DISTRICT_STATE.illinois);
    await expect(view.byTestId(SCHOOL.testId), "the school took its default from the district").toContainText(SCHOOL.first);

    // the last change: the user type, which gives the input its default from the query result
    await choose(page, view.byTestId(USER_TYPE.testId), USER_TYPE.student);
    await expect(view.byTestId(IMPLEMENTATION.testId).getByRole("textbox"), "the input shows its new default").toHaveValue(IMPLEMENTATION.value);
    await expect(view.byTestId(FORM_INVALID_ID), "every required field is filled").toHaveText("invalid=false");

    await submit.click();
    await expect(view.byTestId(SUBMITTED_ID), "the form accepted its fields and ran the submit handler").toHaveText(SUBMITTED);
  });

  test("a form submits when its last changed field is a select whose default follows another select", {
    tag: TAGS.CORE,
  }, async ({ page, apiUser }) => {
    const { view } = await openSeededApp(page, page.request, { orgId: apiUser.orgId, name: "e2e-linked-default-select", dsl: formApp() });
    const form = view.byTestId(FORM_ID);
    const submit = form.getByRole("button", { name: SUBMIT_BUTTON });
    await expect(view.byTestId(SUBMITTED_ID), "nothing is submitted on load").toHaveText(NOT_SUBMITTED);

    await choose(page, view.byTestId(USER_TYPE.testId), USER_TYPE.student);
    await expect(view.byTestId(IMPLEMENTATION.testId).getByRole("textbox"), "the input shows its default").toHaveValue(IMPLEMENTATION.value);
    await expect(view.byTestId(FORM_INVALID_ID), "the district and the school are still empty").toHaveText("invalid=true");

    // the last change: the district, set by the JavaScript query, gives the school its default
    await view.buttonByTestId(FILL_BUTTON_ID).click();
    await expect(view.byTestId(DISTRICT_STATE.testId), "the district is set from the query result").toContainText(DISTRICT_STATE.illinois);
    await expect(view.byTestId(SCHOOL.testId), "the school took its default from the district").toContainText(SCHOOL.first);
    await expect(view.byTestId(FORM_INVALID_ID), "every required field is filled").toHaveText("invalid=false");

    await submit.click();
    await expect(view.byTestId(SUBMITTED_ID), "the form accepted its fields and ran the submit handler").toHaveText(SUBMITTED);
  });
});
