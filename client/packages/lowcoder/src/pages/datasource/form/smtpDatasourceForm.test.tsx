import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { default as Form, FormInstance } from "antd/es/form";
import React from "react";
import { trans } from "i18n";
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

const TRUST_ALL_LABEL = "Trust any server certificate (no verification)";
const TRUST_ALL_TOOLTIP = "Turns off the check of the mail server's certificate: any certificate is accepted, self-signed, expired, from an unknown issuer or for another host.";
const WARNING_TITLE = "Certificate verification is off";
const WARNING_SENTENCE = "This data source accepts ANY server certificate.";
const WARNING_INTERCEPTION = "Anyone who can intercept the connection can read the login and every mail sent through it.";

function TrustAllHarness({ trustAll }: { trustAll?: boolean }) {
  [form] = Form.useForm();
  const datasourceConfig = trustAll === undefined ? { host: "h", port: 25 } : { host: "h", port: 25, trustAllCertificates: trustAll };
  return <SMTPDatasourceForm form={form} datasource={{ name: "d", datasourceConfig } as any} onFormReadyStatusChange={() => undefined} />;
}

/** The warning notice, found by its title (antd's field error messages also have role="alert"): null while it is not shown. */
const notice = () => screen.queryAllByRole("alert").find((element) => element.textContent?.includes(WARNING_TITLE)) ?? null;
const checkbox = () => screen.getByRole("checkbox") as HTMLInputElement;

describe("SMTPDatasourceForm trust any certificate", () => {
  test("a data source without the option starts unchecked, false, and shows no notice", () => {
    render(<TrustAllHarness />);
    console.log("[smtpDatasourceForm] no option: checked=" + checkbox().checked + " value=" + form.getFieldValue("trustAllCertificates") + " notice=" + (notice() !== null));
    expect(checkbox().checked).toBe(false);
    expect(form.getFieldValue("trustAllCertificates")).toBe(false);
    expect(notice()).toBeNull();
  });

  test("ticking the box shows the notice and clearing it hides the notice again", async () => {
    render(<TrustAllHarness />);
    console.log("[smtpDatasourceForm] before ticking: notice=" + (notice() !== null));
    expect(notice()).toBeNull();

    fireEvent.click(checkbox());
    await waitFor(() => expect(notice()).not.toBeNull());
    console.log("[smtpDatasourceForm] ticked: value=" + form.getFieldValue("trustAllCertificates") + " notice=" + notice()?.textContent);
    expect(form.getFieldValue("trustAllCertificates")).toBe(true);
    expect(notice()).toHaveTextContent(WARNING_TITLE);
    expect(notice()).toHaveTextContent(WARNING_SENTENCE);
    expect(notice()).toHaveTextContent(WARNING_INTERCEPTION);

    fireEvent.click(checkbox());
    await waitFor(() => expect(notice()).toBeNull());
    expect(form.getFieldValue("trustAllCertificates")).toBe(false);
  });

  test("a stored true opens checked with the notice shown", async () => {
    render(<TrustAllHarness trustAll={true} />);
    await waitFor(() => expect(notice()).not.toBeNull());
    expect(checkbox().checked).toBe(true);
    expect(form.getFieldValue("trustAllCertificates")).toBe(true);
    expect(notice()).toHaveTextContent(WARNING_SENTENCE);
  });

  test("a stored false stays false without a notice", async () => {
    render(<TrustAllHarness trustAll={false} />);
    // useWatch reports after the first render: give a wrongly shown notice the time to appear
    await waitFor(() => expect(form.getFieldValue("trustAllCertificates")).toBe(false));
    expect(checkbox().checked).toBe(false);
    expect(notice()).toBeNull();
  });

  test("the label and the tooltip are the English texts", () => {
    render(<TrustAllHarness />);
    expect(screen.getByText(TRUST_ALL_LABEL)).toBeInTheDocument();
    expect(trans("query.smtpTrustAllCertificates")).toBe(TRUST_ALL_LABEL);
    expect(trans("query.smtpTrustAllCertificatesTooltip")).toBe(TRUST_ALL_TOOLTIP);
    expect(trans("query.smtpTrustAllCertificatesWarningTitle")).toBe(WARNING_TITLE);
  });
});
