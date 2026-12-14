import "@testing-library/jest-dom";
import { act, fireEvent, render } from "@testing-library/react";
import { default as Form, FormInstance } from "antd/es/form";
import React from "react";
import { SnowflakeConfig } from "api/datasourceApi";
import { trans } from "i18n";
import { getSnowflakeFormParams, SnowflakeDatasourceForm } from "./snowflakeDatasourceForm";

/** The Snowflake data source form: the Password / Key pair choice and what each mode asks for and sends. */
jest.mock("react-redux", () => ({
  useSelector: () => ({ currentOrgId: "org", connections: [] }),
  useDispatch: () => () => undefined,
}));

// antd's grid asks the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

const PASSWORD_LABEL = "Password";
const KEY_PAIR_LABEL = "Key pair";
const PRIVATE_KEY_FIELD = "privateKey";
const PASSPHRASE_FIELD = "privateKeyPassphrase";
const PASSWORD_FIELD = "password";
const USERNAME_FIELD = "username";
const PEM = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkq\nhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----\n";
const STORED_CONFIG = { host: "xy-12345", database: "db", username: "svc" };

let form: FormInstance;

function Harness({ config }: { config?: Partial<SnowflakeConfig> }) {
  [form] = Form.useForm();
  const datasource = config && { name: "d", datasourceConfig: { ...STORED_CONFIG, ...config } };
  return <SnowflakeDatasourceForm form={form} datasource={datasource as any} onFormReadyStatusChange={() => undefined} />;
}

/** Whether the label of the field shows the required star (the icon is always rendered, hidden when not required). */
const labelHasStar = (name: string) =>
  (document.getElementById(name)?.closest(".taco-form-item-wrapper")?.querySelector("svg") as SVGElement | null)?.style.visibility === "visible";

const fieldNames = () => Array.from(document.querySelectorAll("[id]")).map((element) => element.id);
const hasField = (name: string) => fieldNames().some((id) => id.endsWith(name));

/** What the form sends to the server, as the data source configuration. */
const sentParams = () => getSnowflakeFormParams(form) as Partial<SnowflakeConfig>;

const chooseAuthType = (container: HTMLElement, label: string) => {
  fireEvent.mouseDown(container.querySelector(".ant-select-selector")!);
  const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((item) => item.textContent === label);
  fireEvent.click(option!);
};

/** The names of the fields the validation rejected (empty when it passes). */
const rejectedFields = async (): Promise<string[]> => {
  try {
    await act(async () => {
      await form.validateFields();
    });
    return [];
  } catch (error: any) {
    return error.errorFields.map((field: { name: string[] }) => field.name[0]);
  }
};

describe("SnowflakeDatasourceForm authentication", () => {
  test("a new data source starts in password mode with no key fields", () => {
    render(<Harness />);
    expect(form.getFieldValue("authType")).toBe("PASSWORD");
    expect(hasField(PASSWORD_FIELD)).toBe(true);
    expect(hasField(PRIVATE_KEY_FIELD)).toBe(false);
  });

  test("the choice offers Password and Key pair", () => {
    const { container } = render(<Harness />);
    fireEvent.mouseDown(container.querySelector(".ant-select-selector")!);
    const shown = Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent);
    console.log("[snowflakeDatasourceForm] options", shown);
    expect(shown).toEqual([PASSWORD_LABEL, KEY_PAIR_LABEL]);
  });

  test("creating with a key pair: a pasted multi-line key keeps its line breaks and is sent with the mode", async () => {
    const { container } = render(<Harness />);
    chooseAuthType(container, KEY_PAIR_LABEL);
    expect(hasField(PASSWORD_FIELD)).toBe(false);
    expect(hasField(PRIVATE_KEY_FIELD)).toBe(true);
    expect(hasField(PASSPHRASE_FIELD)).toBe(true);

    const keyBox = container.querySelector(`textarea[id$="${PRIVATE_KEY_FIELD}"]`)!;
    fireEvent.change(keyBox, { target: { value: PEM } });
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: "secret" }));

    expect(form.getFieldValue(PRIVATE_KEY_FIELD)).toBe(PEM);
    const params = sentParams();
    console.log("[snowflakeDatasourceForm] create params", Object.keys(params));
    expect(params).toMatchObject({ authType: "KEY_PAIR", privateKey: PEM, privateKeyPassphrase: "secret" });
    expect(params.privateKey).toContain("\n");
    expect(params).not.toHaveProperty(PASSWORD_FIELD);
  });

  test("a key pair without a key or a user name is rejected for both", async () => {
    const { container } = render(<Harness />);
    chooseAuthType(container, KEY_PAIR_LABEL);
    const rejected = await rejectedFields();
    console.log("[snowflakeDatasourceForm] rejected on create", rejected);
    expect(rejected).toEqual(expect.arrayContaining([PRIVATE_KEY_FIELD, USERNAME_FIELD]));
  });

  test("password mode does not ask for a user name or a key", async () => {
    render(<Harness />);
    act(() => form.setFieldsValue({ name: "n", host: "h", database: "db" }));
    expect(await rejectedFields()).toEqual([]);
  });

  test("switching a stored password data source to key pair requires the first key", async () => {
    const { container } = render(<Harness config={{ authType: "PASSWORD" }} />);
    chooseAuthType(container, KEY_PAIR_LABEL);
    const rejected = await rejectedFields();
    console.log("[snowflakeDatasourceForm] rejected on switch", rejected);
    expect(rejected).toContain(PRIVATE_KEY_FIELD);
    expect(rejected).not.toContain(USERNAME_FIELD);
    expect(labelHasStar(PRIVATE_KEY_FIELD)).toBe(true);

    act(() => form.setFieldsValue({ [PRIVATE_KEY_FIELD]: PEM }));
    expect(await rejectedFields()).toEqual([]);
  });

  test("an untouched edit of a stored key pair data source sends no key and passes validation", async () => {
    const { container } = render(<Harness config={{ authType: "KEY_PAIR" }} />);
    expect(form.getFieldValue("authType")).toBe("KEY_PAIR");
    expect(hasField(PRIVATE_KEY_FIELD)).toBe(true);
    expect(container.querySelector(`textarea[id$="${PRIVATE_KEY_FIELD}"]`)).toHaveAttribute("placeholder", expect.stringContaining("ncrypted"));

    expect(labelHasStar(PRIVATE_KEY_FIELD)).toBe(false);
    expect(await rejectedFields()).toEqual([]);
    const params = sentParams();
    console.log("[snowflakeDatasourceForm] untouched edit params", params);
    expect(params.authType).toBe("KEY_PAIR");
    expect(params.privateKey).toBeUndefined();
    expect(params.privateKeyPassphrase).toBeUndefined();
  });

  test("a stored key pair data source still requires its user name", async () => {
    render(<Harness config={{ authType: "KEY_PAIR", username: "" }} />);
    expect(await rejectedFields()).toEqual([USERNAME_FIELD]);
  });

  test("switching a stored key pair data source back to password sends the explicit mode and no key", async () => {
    const { container } = render(<Harness config={{ authType: "KEY_PAIR" }} />);
    chooseAuthType(container, PASSWORD_LABEL);
    expect(hasField(PRIVATE_KEY_FIELD)).toBe(false);
    const params = sentParams();
    expect(params.authType).toBe("PASSWORD");
    expect(params).not.toHaveProperty(PRIVATE_KEY_FIELD);
  });
});

describe("SnowflakeDatasourceForm key passphrase", () => {
  const NEW_PASSPHRASE = "new-passphrase";

  /** The messages the validation shows for the passphrase field (empty when it passes). */
  const passphraseErrors = async (): Promise<string[]> => {
    try {
      await act(async () => {
        await form.validateFields();
      });
      return [];
    } catch (error: any) {
      return error.errorFields
        .filter((field: { name: string[] }) => field.name[0] === PASSPHRASE_FIELD)
        .flatMap((field: { errors: string[] }) => field.errors);
    }
  };

  test("a new passphrase without a new key is rejected while a key is stored", async () => {
    render(<Harness config={{ authType: "KEY_PAIR" }} />);
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: NEW_PASSPHRASE }));
    const errors = await passphraseErrors();
    console.log("[snowflakeDatasourceForm] passphrase errors", errors);
    expect(errors).toEqual([trans("snowflake.privateKeyPassphraseNeedsKeyMsg")]);
  });

  test("a new passphrase together with a new key is accepted", async () => {
    render(<Harness config={{ authType: "KEY_PAIR" }} />);
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: NEW_PASSPHRASE, [PRIVATE_KEY_FIELD]: PEM }));
    expect(await passphraseErrors()).toEqual([]);
  });

  test("a blank passphrase is accepted while a key is stored (the stored one is kept)", async () => {
    render(<Harness config={{ authType: "KEY_PAIR" }} />);
    expect(await passphraseErrors()).toEqual([]);
  });

  test.each([
    ["spaces and a line break", "   \n "],
    ["only spaces", "   "],
  ])("a new passphrase with a whitespace-only key (%s) is rejected like a missing key", async (_name, blank) => {
    render(<Harness config={{ authType: "KEY_PAIR" }} />);
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: NEW_PASSPHRASE, [PRIVATE_KEY_FIELD]: blank }));
    const errors = await passphraseErrors();
    console.log("[snowflakeDatasourceForm] whitespace key errors", _name, errors);
    expect(errors).toEqual([trans("snowflake.privateKeyPassphraseNeedsKeyMsg")]);
  });

  test("a new passphrase with a real key typed passes", async () => {
    render(<Harness config={{ authType: "KEY_PAIR" }} />);
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: NEW_PASSPHRASE, [PRIVATE_KEY_FIELD]: `  ${PEM}` }));
    expect(await passphraseErrors()).toEqual([]);
  });

  test("a passphrase without a key is accepted while the key is being entered for the first time", async () => {
    const { container } = render(<Harness />);
    chooseAuthType(container, KEY_PAIR_LABEL);
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: NEW_PASSPHRASE }));
    // the key itself is rejected as missing, the passphrase is not: no key is stored, so the passphrase has nothing to contradict
    expect(await passphraseErrors()).toEqual([]);
    expect(await rejectedFields()).toContain(PRIVATE_KEY_FIELD);
  });

  test("switching a stored password data source to key pair accepts a passphrase", async () => {
    const { container } = render(<Harness config={{ authType: "PASSWORD" }} />);
    chooseAuthType(container, KEY_PAIR_LABEL);
    act(() => form.setFieldsValue({ [PASSPHRASE_FIELD]: NEW_PASSPHRASE }));
    expect(await passphraseErrors()).toEqual([]);
  });
});
