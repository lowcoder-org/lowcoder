import { act, screen, waitFor } from "@testing-library/react";
import { customAction } from "lowcoder-core";
import { trans } from "i18n";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { getPromiseAfterDispatch } from "util/promiseUtils";
import { renderPropertyView } from "test/compHarness.test.helpers";
import {
  appDsl,
  gridItem,
  renderApp,
  simpleContainerData,
} from "comps/comps/containerComp/containerFixtures.test.helpers";
import { FormComp } from "./formComp";
import { defaultFormData } from "./formComp";
import { NameGenerator } from "comps/utils/nameGenerator";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { warning: jest.fn(), error: jest.fn(), success: jest.fn(), info: jest.fn(), open: jest.fn(), destroy: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const FORM_ID = "f1";
const FORM_NAME = "form1";
const SUBMITTED_MESSAGE = "submitted";
const NAME_KEY = "fullName";

/** A form with a required text input (data key "fullName"), a number input without a data key, a text and a button. */
function formContainer(overrides: Record<string, unknown> = {}) {
  return {
    showHeader: false,
    showFooter: false,
    body: {
      0: {
        view: {
          layout: {
            i1: { i: "i1", x: 0, y: 0, w: 12, h: 5 },
            i2: { i: "i2", x: 0, y: 5, w: 12, h: 5 },
            i3: { i: "i3", x: 0, y: 10, w: 12, h: 5 },
          },
          items: {
            i1: { compType: "input", name: "nameInput", comp: { formDataKey: NAME_KEY, required: "true", defaultValue: { value: "" } } },
            i2: { compType: "numberInput", name: "ageInput", comp: {} },
            i3: { compType: "text", name: "caption", comp: { text: "CAPTION" } },
          },
        },
      },
    },
    ...overrides,
  };
}

function formValue(overrides: Record<string, unknown> = {}, container: Record<string, unknown> = {}) {
  return {
    container: formContainer(container),
    onEvent: [{ name: "submit", handler: { compType: "message", comp: { text: SUBMITTED_MESSAGE, level: "info" } } }],
    ...overrides,
  };
}

async function renderForm(overrides: Record<string, unknown> = {}, container: Record<string, unknown> = {}, readOnly = false) {
  const rendered = await renderApp(appDsl([gridItem(FORM_ID, "form", FORM_NAME, formValue(overrides, container))]), { readOnly });
  await screen.findByText("CAPTION");
  const form = () => rendered.app.root().children.ui.getAllCompItems()[FORM_ID].children.comp as any;
  const item = (name: string) =>
    Object.values(rendered.app.root().children.ui.getAllCompItems()).find((entry: any) => entry.children.name.getView() === name) as any;
  const call = (methodName: string, params: unknown[] = []) =>
    getPromiseAfterDispatch(form().dispatch, customAction({ type: "execute", methodName, params }, false), {
      notHandledError: "not handled",
    });
  const exposed = () => form().exposingValues;
  return { ...rendered, form, item, call, exposed };
}

describe("form view", () => {
  it.each([false, true])("renders its children (readOnly=%s)", async (readOnly) => {
    await renderForm({}, {}, readOnly);
    expect(screen.getByText("CAPTION")).toBeTruthy();
    expect(document.querySelectorAll("input").length).toBeGreaterThanOrEqual(2);
  });

  it("shows the spinner while it is loading and not otherwise", async () => {
    await renderForm({ loading: "true" });
    expect(document.querySelector(".ant-spin-spinning")).toBeTruthy();
  });

  it("shows no spinner when it is not loading", async () => {
    await renderForm({ loading: "false" });
    expect(document.querySelector(".ant-spin-spinning")).toBeNull();
  });

  it("disables its inputs when the form is disabled", async () => {
    await renderForm({ disabled: "true" });
    const inputs = Array.from(document.querySelectorAll("input"));
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    expect(inputs.map((input) => input.disabled)).toEqual(inputs.map(() => true));
  });

  it("leaves its inputs enabled otherwise", async () => {
    await renderForm({ disabled: "false" });
    const inputs = Array.from(document.querySelectorAll("input"));
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    expect(inputs.map((input) => input.disabled)).toEqual(inputs.map(() => false));
  });

  it("invites to generate a form from a data source when the body is empty, in the editor", async () => {
    await renderApp(appDsl([gridItem(FORM_ID, "form", FORM_NAME, { container: { showHeader: false, showFooter: false } })]));
    expect(await screen.findByText(trans("formComp.openDialogButton"))).toBeTruthy();
  });

  it("shows no such invitation to a viewer of the app", async () => {
    await renderApp(appDsl([gridItem(FORM_ID, "form", FORM_NAME, { container: { showHeader: false, showFooter: false } })]), { readOnly: true });
    await waitFor(() => expect(document.querySelector(".react-grid-layout")).toBeTruthy());
    expect(screen.queryByText(trans("formComp.openDialogButton"))).toBeNull();
  });
});

describe("form exposing", () => {
  it("data is keyed by the data key of each input, or the comp name when the key is empty", async () => {
    const { call, exposed } = await renderForm();
    await act(async () => {
      await call("setData", [{ [NAME_KEY]: "Ada", ageInput: 36 }]);
    });
    await waitFor(() => expect(exposed().data).toEqual({ [NAME_KEY]: "Ada", ageInput: 36 }));
  });

  it("invalid is true while a required input is empty and false once it has a value", async () => {
    const { call, exposed } = await renderForm();
    expect(exposed().invalid).toBe(true);
    await act(async () => {
      await call("setData", [{ [NAME_KEY]: "Ada" }]);
    });
    await waitFor(() => expect(exposed().invalid).toBe(false));
  });

  it("exposes its loading state", async () => {
    const { exposed } = await renderForm({ loading: "true" });
    expect(exposed().loading).toBe(true);
  });
});

describe("form methods", () => {
  it("setData fills the inputs from the data, and the inputs missing in it from the initial data", async () => {
    const { call, exposed } = await renderForm({ initialData: JSON.stringify({ ageInput: 7 }) });
    await act(async () => {
      await call("setData", [{ [NAME_KEY]: "Grace" }]);
    });
    await waitFor(() => expect(exposed().data).toEqual({ [NAME_KEY]: "Grace", ageInput: 7 }));
  });

  it("setData lets the data override the initial data", async () => {
    const { call, exposed } = await renderForm({ initialData: JSON.stringify({ [NAME_KEY]: "Initial", ageInput: 7 }) });
    await act(async () => {
      await call("setData", [{ [NAME_KEY]: "Given" }]);
    });
    await waitFor(() => expect(exposed().data[NAME_KEY]).toBe("Given"));
    expect(exposed().data.ageInput).toBe(7);
  });

  it.each([
    ["no value", [] as unknown[]],
    ["two values", [{}, {}]],
  ])("setData rejects %s", async (_name, params) => {
    const { call } = await renderForm();
    await expect(call("setData", params)).rejects.toBe(trans("formComp.valuesLengthError"));
  });

  it.each([
    ["a number", 5],
    ["a string", "x"],
    ["null", null],
    ["an array", [1, 2]],
  ])("setData rejects %s as the data", async (_name, value) => {
    const { call } = await renderForm();
    await expect(call("setData", [value])).rejects.toBe(trans("formComp.valueTypeError"));
  });

  it("clear empties every input", async () => {
    const { call, exposed } = await renderForm();
    await act(async () => {
      await call("setData", [{ [NAME_KEY]: "Ada", ageInput: 3 }]);
    });
    await waitFor(() => expect(exposed().data[NAME_KEY]).toBe("Ada"));
    await act(async () => {
      await call("clear");
    });
    await waitFor(() => expect(exposed().data[NAME_KEY]).toBe(""));
  });

  it("reset puts every input back to the initial data of the form, not to empty", async () => {
    const DEFAULT_NAME = "Initial name";
    const { call, exposed } = await renderForm({ initialData: JSON.stringify({ [NAME_KEY]: DEFAULT_NAME }) });
    await act(async () => {
      await call("setData", [{ [NAME_KEY]: "Ada" }]);
    });
    await waitFor(() => expect(exposed().data[NAME_KEY]).toBe("Ada"));
    await act(async () => {
      await call("reset");
    });
    await waitFor(() => expect(exposed().data[NAME_KEY]).toBe(DEFAULT_NAME));
  });
});

describe("form submit", () => {
  const FILLED = { [NAME_KEY]: "Ada" };

  async function filled(overrides: Record<string, unknown> = {}) {
    const rendered = await renderForm(overrides);
    await act(async () => {
      await rendered.call("setData", [FILLED]);
    });
    await waitFor(() => expect(rendered.exposed().invalid).toBe(false));
    return rendered;
  }

  it("runs the submit event when every input is valid", async () => {
    const { call } = await filled();
    await act(async () => {
      await call("submit");
    });
    expect(messageInstance.info).toHaveBeenCalledTimes(1);
    expect((messageInstance.info as jest.Mock).mock.calls[0][0]).toBe(SUBMITTED_MESSAGE);
  });

  it("keeps the values after a submit unless the form resets after submit", async () => {
    const { call, exposed } = await filled();
    await act(async () => {
      await call("submit");
    });
    expect(exposed().data[NAME_KEY]).toBe("Ada");
  });

  it("resets the inputs after a submit when the form is set to", async () => {
    const { call, exposed } = await filled({ resetAfterSubmit: true });
    await act(async () => {
      await call("submit");
    });
    await waitFor(() => expect(exposed().data[NAME_KEY]).toBe(""));
    expect(messageInstance.info).toHaveBeenCalledTimes(1);
  });

  it("rejects and shows the default error while an input is invalid, without running the event", async () => {
    const { call } = await renderForm();
    await expect(call("submit")).rejects.toBe("formComp.notValidForm");
    expect(messageInstance.error).toHaveBeenCalledWith(trans("formComp.notValidForm"));
    expect(messageInstance.info).not.toHaveBeenCalled();
  });

  it("shows the configured message when the form is invalid", async () => {
    const { call } = await renderForm({ invalidFormMessage: "Please fix the form" });
    await expect(call("submit")).rejects.toBe("formComp.notValidForm");
    expect(messageInstance.error).toHaveBeenCalledWith("Please fix the form");
  });

  it.each([
    ["the form is disabled", { disabled: "true" }],
    ["submitting is disabled", { disableSubmit: "true" }],
  ])("rejects without running anything when %s", async (_name, overrides) => {
    const { call } = await filled(overrides);
    await expect(call("submit")).rejects.toBe("disableSubmit");
    expect(messageInstance.info).not.toHaveBeenCalled();
    expect(messageInstance.error).not.toHaveBeenCalled();
  });
});

describe("form initial data", () => {
  it("is applied to the inputs a second after it changes, when it has keys", async () => {
    jest.useFakeTimers();
    try {
      const { form, exposed } = await renderForm();
      await act(async () => {
        form().children.initialData.dispatchChangeValueAction(JSON.stringify({ [NAME_KEY]: "FromInitial" }));
        await jest.advanceTimersByTimeAsync(999);
      });
      expect(exposed().data[NAME_KEY]).toBe("");
      await act(async () => {
        await jest.advanceTimersByTimeAsync(2);
      });
      await waitFor(() => expect(exposed().data[NAME_KEY]).toBe("FromInitial"));
    } finally {
      jest.useRealTimers();
    }
  });

  it("leaves the inputs alone when the new initial data is empty", async () => {
    jest.useFakeTimers();
    try {
      const { call, form, exposed } = await renderForm();
      await act(async () => {
        await call("setData", [{ [NAME_KEY]: "Typed" }]);
      });
      await act(async () => {
        form().children.initialData.dispatchChangeValueAction("{}");
        await jest.advanceTimersByTimeAsync(1500);
      });
      expect(exposed().data[NAME_KEY]).toBe("Typed");
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("form property view", () => {
  const probe = () => ({
    resetAfterSubmit: screen.queryAllByText(trans("formComp.resetAfterSubmit")).length > 0,
    disableSubmit: screen.queryAllByText(trans("formComp.disableSubmit")).length > 0,
    initialData: screen.queryAllByText(trans("formComp.initialData")).length > 0,
    bodyStyle: screen.queryAllByText("Body Style").length > 0,
  });

  it.each([
    ["logic", { resetAfterSubmit: true, disableSubmit: true, initialData: true, bodyStyle: false }],
    ["layout", { resetAfterSubmit: true, disableSubmit: false, initialData: false, bodyStyle: true }],
    ["both", { resetAfterSubmit: true, disableSubmit: true, initialData: true, bodyStyle: true }],
  ] as const)("in %s mode it shows the controls of that mode", async (editorModeStatus, expected) => {
    await renderPropertyView(FormComp, formValue() as any, { editorModeStatus });
    console.log(`[form] mode ${editorModeStatus}: ${JSON.stringify(probe())}`);
    expect(probe()).toEqual(expected);
  });

  it("shows the style sections of the areas that are shown", async () => {
    await renderPropertyView(FormComp, formValue({}, { showHeader: true, showFooter: true }) as any, { editorModeStatus: "layout" });
    expect(screen.getByText("Header Style")).toBeTruthy();
    expect(screen.getByText("Body Style")).toBeTruthy();
    expect(screen.getByText("Footer Style")).toBeTruthy();
  });

  it("omits the style section of an area that is off", async () => {
    await renderPropertyView(FormComp, formValue({}, { showHeader: false, showBody: false, showFooter: false }) as any, { editorModeStatus: "layout" });
    expect(screen.queryByText("Header Style")).toBeNull();
    expect(screen.queryByText("Footer Style")).toBeNull();
  });

  it("its on-event property view is the event handler list with the given title", async () => {
    const { mounted } = await renderPropertyView(FormComp, formValue() as any, { editorModeStatus: "both" });
    expect(mounted.comp().onEventPropertyView("Title")).toBeTruthy();
  });
});

describe("defaultFormData", () => {
  it("is a header with a title text and a footer with a submit button wired to the form", () => {
    const data = defaultFormData("form7", new NameGenerator()) as any;
    expect(data.container.showHeader).toBe(true);
    expect(data.container.showFooter).toBe(true);
    const header = Object.values(data.container.header.items)[0] as any;
    const footer = Object.values(data.container.footer.items)[0] as any;
    expect(header.compType).toBe("text");
    expect(header.name).toBe("formTitle1");
    expect(footer.compType).toBe("button");
    expect(footer.comp).toMatchObject({ type: "submit", form: "form7" });
    expect(footer.name).toBe("formButton1");
  });
});
