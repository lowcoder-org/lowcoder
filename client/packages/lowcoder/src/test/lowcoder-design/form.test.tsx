import { render, screen, waitFor } from "@testing-library/react";
import { default as Form } from "antd/es/form";
import {
  DatasourceForm,
  FormCheckboxItem,
  FormInputItem,
  FormInputPasswordItem,
  FormKeyValueItem,
  FormNumberInputItem,
  FormRadioItem,
  FormSection,
  FormSectionLabel,
  FormSelectItem,
  FormTextAreaItem,
} from "lowcoder-design/src/components/form";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import userEvent from "@testing-library/user-event";
import { setupUser } from "test/user.test.helpers";

const STAR_ICON = "icon-star.svg";
/**
 * `setupUser()` for antd forms. Every pointer action of user-event walks the computed style of the target's ancestors
 * (`pointer-events` check), which is slow with the large style sheet styled-components builds in jsdom. The check and the
 * per-step delay are switched off here; `setupUser()` runs first so that its clipboard restoration stays registered.
 */
function setupFastUser() {
  setupUser();
  return userEvent.setup({ pointerEventsCheck: 0, delay: null });
}

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(300);
});

/** Renders `items` in an antd form with a submit button and returns the spy that receives the submitted values. */
function renderForm(items: React.ReactNode) {
  const onFinish = jest.fn();
  render(
    <Form onFinish={onFinish}>
      {items}
      <button type="submit">submit</button>
    </Form>
  );
  return { onFinish };
}

async function submit(user: ReturnType<typeof setupFastUser>) {
  await user.click(screen.getByRole("button", { name: "submit" }));
}

function starOf(label: string) {
  return screen.getByText(label).closest("div")!.parentElement!.querySelector("svg") as SVGElement;
}

describe("[form] FormInputItem", () => {
  it("submits the typed text under its name, starting from initialValue", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormInputItem name="host" label="Host" initialValue="localhost" placeholder="host name" />);
    const input = screen.getByPlaceholderText("host name");
    expect(input).toHaveValue("localhost");
    await user.clear(input);
    await user.type(input, "db.example");
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ host: "db.example" });
  });

  it("blocks the submit and shows the message of a failing rule", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(
      <FormInputItem name="host" label="Host" placeholder="host name" rules={[{ required: true, message: "Host is required" }]} />
    );
    await submit(user);
    expect(await screen.findByText("Host is required")).toBeInTheDocument();
    expect(onFinish).not.toHaveBeenCalled();
    await user.type(screen.getByPlaceholderText("host name"), "x");
    await waitFor(() => expect(screen.queryByText("Host is required")).not.toBeInTheDocument());
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
  });

  it("marks required fields with a visible star, by the required prop or by a required rule", () => {
    renderForm(
      <>
        <FormInputItem name="a" label="Plain" />
        <FormInputItem name="b" label="ByProp" required />
        <FormInputItem name="c" label="ByRule" rules={[{ required: true }]} />
        <FormInputItem name="d" label="OtherRule" rules={[{ min: 2 }]} />
      </>
    );
    expect(starOf("Plain")).toHaveStyle({ visibility: "hidden" });
    expect(starOf("ByProp")).toHaveStyle({ visibility: "visible" });
    expect(starOf("ByRule")).toHaveStyle({ visibility: "visible" });
    expect(starOf("OtherRule")).toHaveStyle({ visibility: "hidden" });
  });

  it("shows no label row without a label, and the extra hint when given", () => {
    renderForm(<FormInputItem name="a" extra="a hint" placeholder="free" />);
    expect(screen.queryByText(STAR_ICON)).not.toBeInTheDocument();
    expect(screen.getByText("a hint")).toBeInTheDocument();
  });

  it("is not editable when disabled", () => {
    renderForm(<FormInputItem name="a" label="Host" disabled placeholder="host name" />);
    expect(screen.getByPlaceholderText("host name")).toBeDisabled();
  });

  it("shows the help text of the label as a tooltip", async () => {
    const user = setupFastUser();
    renderForm(<FormInputItem name="a" label="Host" help="the server address" />);
    await user.hover(screen.getByText("Host"));
    expect(await screen.findByText("the server address")).toBeInTheDocument();
  });

  it("gives the label the requested width", () => {
    renderForm(<FormInputItem name="a" label="Host" labelWidth={200} />);
    expect(screen.getByText("Host").closest("div")!.parentElement).toHaveStyle({ width: "200px" });
  });
});

describe("[form] FormNumberInputItem", () => {
  it("submits a number", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormNumberInputItem name="port" label="Port" placeholder="port" initialValue={5432} />);
    const input = screen.getByPlaceholderText("port");
    expect(input).toHaveValue("5432");
    await user.clear(input);
    await user.type(input, "3306");
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ port: 3306 });
  });

  it("works without a label", () => {
    renderForm(<FormNumberInputItem name="port" placeholder="port" disabled />);
    expect(screen.getByPlaceholderText("port")).toBeDisabled();
  });
});

describe("[form] FormInputPasswordItem and FormTextAreaItem", () => {
  it("masks the password, shows the default placeholder and submits it", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormInputPasswordItem name="secret" label="Secret" />);
    const input = screen.getByPlaceholderText("••••••••••••");
    expect(input).toHaveAttribute("type", "password");
    await user.type(input, "hunter2");
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ secret: "hunter2" });
  });

  it("uses a given placeholder for the password", () => {
    renderForm(<FormInputPasswordItem name="secret" label="Secret" placeholder="enter secret" />);
    expect(screen.getByPlaceholderText("enter secret")).toBeInTheDocument();
  });

  it("submits multi line text", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormTextAreaItem name="notes" label="Notes" placeholder="notes" />);
    await user.type(screen.getByPlaceholderText("notes"), "line one{Enter}line two");
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ notes: "line one\nline two" });
  });
});

describe("[form] FormCheckboxItem", () => {
  it("submits the checked state and starts from initialValue", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormCheckboxItem name="ssl" label="Use SSL" initialValue={false} />);
    const box = screen.getByRole("checkbox");
    expect(box).not.toBeChecked();
    await user.click(box);
    expect(box).toBeChecked();
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ ssl: true });
  });

  it("starts checked when initialValue is true and is not editable while disabled", () => {
    renderForm(<FormCheckboxItem name="ssl" label="Use SSL" initialValue disabled />);
    const box = screen.getByRole("checkbox");
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
  });
});

const FORM_TEST_TIMEOUT_MS = 20000;

describe("[form] FormRadioItem", () => {
  it("submits the chosen option", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(
      <FormRadioItem
        name="mode"
        label="Mode"
        initialValue="r"
        options={[
          { label: "Read", value: "r" },
          { label: "Write", value: "w" },
        ]}
      />
    );
    expect(screen.getByRole("radio", { name: "Read" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Write" }));
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ mode: "w" });
    // 0.6 s alone; the full suite on 16 workers once exceeded the default 5 s here (first antd form render in a cold worker)
  }, FORM_TEST_TIMEOUT_MS);
});

describe("[form] FormSelectItem", () => {
  const options = [
    { label: "MySQL", value: "mysql" },
    { label: "Postgres", value: "pg" },
  ];

  it("submits the chosen value and reports it through afterChange", async () => {
    const user = setupFastUser();
    const afterChange = jest.fn();
    const { onFinish } = renderForm(
      <FormSelectItem name="db" label="Database" options={options} placeholder="pick" afterChange={afterChange} />
    );
    expect(screen.getByText("pick")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText("Postgres"));
    expect(afterChange).toHaveBeenCalledWith("pg");
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ db: "pg" });
  });

  it("works without a label and without afterChange, with the initial value shown", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormSelectItem name="db" options={options} initialValue="mysql" />);
    expect(document.querySelector(".ant-select-selection-item")).toHaveTextContent("MySQL");
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText("Postgres"));
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ db: "pg" });
  });

  it("collects several values in multiple mode", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormSelectItem name="dbs" label="Databases" mode="multiple" options={options} />);
    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText("MySQL"));
    await user.click(await screen.findByText("Postgres"));
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ dbs: ["mysql", "pg"] });
  });

  it("renders a custom dropdown wrapper around the list", async () => {
    const user = setupFastUser();
    renderForm(
      <FormSelectItem
        name="db"
        options={options}
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        {...({ dropdownRender: (menu: React.ReactNode) => <div>{menu}<i>list footer</i></div> } as any)}
      />
    );
    await user.click(screen.getByRole("combobox"));
    expect(await screen.findByText("list footer")).toBeInTheDocument();
  });
});

describe("[form] FormKeyValueItem", () => {
  it("starts with one empty row and submits the typed pairs", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(<FormKeyValueItem name="headers" label="Headers" />);
    expect(screen.getAllByPlaceholderText("key")).toHaveLength(1);
    await user.type(screen.getByPlaceholderText("key"), "Accept");
    await user.type(screen.getByPlaceholderText("value"), "text/html");
    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ headers: [{ key: "Accept", value: "text/html" }] });
  });

  it("adds rows and deletes a chosen row but never the last one", async () => {
    const user = setupFastUser();
    const { onFinish } = renderForm(
      <FormKeyValueItem
        name="headers"
        label="Headers"
        initialValue={[
          { key: "a", value: "1" },
          { key: "b", value: "2" },
        ]}
      />
    );
    expect(screen.getAllByPlaceholderText("key")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: /Add/ }));
    expect(screen.getAllByPlaceholderText("key")).toHaveLength(3);

    await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);
    expect(screen.getAllByPlaceholderText("key")).toHaveLength(2);
    expect((screen.getAllByPlaceholderText("key")[0] as HTMLInputElement).value).toBe("b");

    await user.click(screen.getAllByText("icon-recycle-bin.svg")[0]);
    expect(screen.getAllByPlaceholderText("key")).toHaveLength(1);
    await user.click(screen.getByText("icon-recycle-bin.svg"));
    expect(screen.getAllByPlaceholderText("key")).toHaveLength(1);

    await submit(user);
    await waitFor(() => expect(onFinish).toHaveBeenCalledTimes(1));
    expect(onFinish.mock.calls[0][0]).toEqual({ headers: [{ key: "", value: "" }] });
  });
});

describe("[form] layout helpers", () => {
  it("FormSectionLabel and FormSection render their content, FormSection indenting the middle size", () => {
    const { container } = render(
      <FormSection $size="middle">
        <FormSectionLabel>Section</FormSectionLabel>
        <div className="taco-form-item-wrapper">inner</div>
      </FormSection>
    );
    expect(screen.getByText("Section")).toBeInTheDocument();
    expect(container.querySelector(".taco-form-item-wrapper")).toHaveStyle({ paddingLeft: "24px" });
  });

  it("FormSection does not indent the small size", () => {
    const { container } = render(
      <FormSection $size="small">
        <div className="taco-form-item-wrapper">inner</div>
      </FormSection>
    );
    expect(container.querySelector(".taco-form-item-wrapper")).toHaveStyle({ paddingLeft: "0" });
  });

  it("DatasourceForm is an antd form", () => {
    render(
      <DatasourceForm>
        <FormInputItem name="a" label="A" placeholder="field" />
      </DatasourceForm>
    );
    expect(document.querySelector("form.ant-form")).not.toBeNull();
    expect(screen.getByPlaceholderText("field")).toBeInTheDocument();
  });
});
