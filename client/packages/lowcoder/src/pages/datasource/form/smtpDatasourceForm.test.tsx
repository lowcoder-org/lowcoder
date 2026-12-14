import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { default as Form, FormInstance } from "antd/es/form";
import React from "react";
import { SMTPDatasourceForm } from "./smtpDatasourceForm";

/** The TLS mode select of the SMTP data source form: its options and the value it starts at and saves. */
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

const OPTIONS = ["STARTTLS (when offered)", "STARTTLS (required)", "SSL/TLS (implicit)"];

let form: FormInstance;

function Harness({ tlsMode }: { tlsMode?: string }) {
  [form] = Form.useForm();
  const datasource = { name: "d", datasourceConfig: { host: "h", port: 25, tlsMode } };
  return <SMTPDatasourceForm form={form} datasource={datasource as any} onFormReadyStatusChange={() => undefined} />;
}

const openSelect = (container: HTMLElement) => fireEvent.mouseDown(container.querySelector(".ant-select-selector")!);

describe("SMTPDatasourceForm TLS mode", () => {
  test("offers the three modes", () => {
    const { container } = render(<Harness />);
    openSelect(container);
    const shown = Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent);
    console.log("[smtpDatasourceForm] options", shown);
    expect(shown).toEqual(OPTIONS);
  });

  test("a data source without a mode starts at opportunistic STARTTLS", () => {
    render(<Harness />);
    expect(form.getFieldValue("tlsMode")).toBe("STARTTLS");
  });

  test("a stored mode is shown and saved again", () => {
    const { container } = render(<Harness tlsMode="SSL_TLS" />);
    expect(form.getFieldValue("tlsMode")).toBe("SSL_TLS");
    expect(container.querySelector(".ant-select-selection-item")).toHaveTextContent(OPTIONS[2]!);
  });

  test("choosing another mode changes the form value", () => {
    const { container } = render(<Harness />);
    openSelect(container);
    fireEvent.click(screen.getByText(OPTIONS[1]!));
    expect(form.getFieldValue("tlsMode")).toBe("STARTTLS_REQUIRED");
  });
});
