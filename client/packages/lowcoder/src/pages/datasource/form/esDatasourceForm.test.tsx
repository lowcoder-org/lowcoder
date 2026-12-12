import "@testing-library/jest-dom";
import { render } from "@testing-library/react";
import { default as Form, FormInstance } from "antd/es/form";
import React from "react";
import { EsDatasourceForm } from "./esDatasourceForm";

jest.mock("react-redux", () => ({
  useSelector: () => ({ currentOrgId: "org", connections: [] }),
  useDispatch: () => () => undefined,
}));

// antd's grid asks the window for media queries, which jsdom lacks
beforeAll(() => {
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

const CONNECTION = "https://es.example.com:9200";
let form: FormInstance;

function Harness({ datasourceConfig }: { datasourceConfig: unknown }) {
  [form] = Form.useForm();
  const datasource = { name: "es", datasourceConfig };
  return <EsDatasourceForm form={form} datasource={datasource as any} onFormReadyStatusChange={() => undefined} />;
}

describe("EsDatasourceForm with a datasource list answer", () => {
  test("shows a stored connection string", () => {
    render(<Harness datasourceConfig={{ connectionString: CONNECTION, username: "u" }} />);
    expect(form.getFieldValue("connectionString")).toBe(CONNECTION);
  });

  test.each([
    ["a withheld connection string (null)", { connectionString: null, username: "u" }],
    ["a withheld config (null)", null],
  ])("renders and starts empty for %s", (_name, datasourceConfig) => {
    const { container } = render(<Harness datasourceConfig={datasourceConfig} />);
    console.log("[esDatasourceForm]", _name, "->", JSON.stringify(form.getFieldValue("connectionString")));
    expect(container.querySelector("input")).toBeInTheDocument();
    expect(form.getFieldValue("connectionString") ?? "").toBe("");
  });
});
