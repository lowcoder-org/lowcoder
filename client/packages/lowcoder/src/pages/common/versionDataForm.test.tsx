import { render, screen } from "@testing-library/react";
import { default as Form } from "antd/es/form";
import { trans } from "i18n";
import { stubMatchMedia } from "test/browser.test.helpers";
import { VersionDataForm } from "./versionDataForm";

const FORM_TIMEOUT = 20000;

let formApi: ReturnType<typeof Form.useForm>[0];

function Host(props: { latestVersion?: string }) {
  const [form] = Form.useForm();
  formApi = form;
  return <VersionDataForm form={form} preserve={false} latestVersion={props.latestVersion} />;
}

beforeEach(() => {
  stubMatchMedia(false);
});

describe("VersionDataForm", () => {
  it(
    "offers v1.0.0 and v0.1.0 when there is no published version and preselects the minor one",
    () => {
      render(<Host />);
      expect(screen.getByText(trans("queryLibrary.version"))).toBeInTheDocument();
      expect(screen.getByText(trans("queryLibrary.desc"))).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: "v1.0.0" })).not.toBeChecked();
      expect(screen.getByRole("radio", { name: "v0.1.0" })).toBeChecked();
      expect(formApi.getFieldValue("tag")).toBe("v0.1.0");
    },
    FORM_TIMEOUT
  );

  it(
    "offers the next major, minor and patch of the latest version and preselects the next minor",
    () => {
      render(<Host latestVersion="v1.2.3" />);
      expect(screen.getByRole("radio", { name: "v2.0.0" })).not.toBeChecked();
      expect(screen.getByRole("radio", { name: "v1.3.0" })).toBeChecked();
      expect(screen.getByRole("radio", { name: "v1.2.4" })).not.toBeChecked();
      expect(formApi.getFieldValue("tag")).toBe("v1.3.0");
    },
    FORM_TIMEOUT
  );

  it(
    "has an input for the commit message",
    () => {
      render(<Host />);
      expect(screen.getByRole("textbox")).toBeInTheDocument();
      expect(formApi.getFieldValue("commitMessage")).toBeUndefined();
    },
    FORM_TIMEOUT
  );
});
