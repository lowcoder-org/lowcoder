import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { componentTest, makeEnvironment, renderEnvironmentsPage, silenceConsole } from "test/environments/environments.test.helpers";
import EditEnvironmentModal from "./EditEnvironmentModal";

const label = (key: string) => trans(key);

const renderModal = (props: Partial<React.ComponentProps<typeof EditEnvironmentModal>> = {}, others = [makeEnvironment()]) => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const onClose = jest.fn();
  const view = renderEnvironmentsPage(
    <EditEnvironmentModal visible environment={makeEnvironment()} onClose={onClose} onSave={onSave} {...props} />,
    { environments: others }
  );
  return { ...view, onSave, onClose };
};

const fieldByLabel = (key: string) => screen.getByLabelText(label(key)) as HTMLInputElement;
const saveButton = () => screen.getByRole("button", { name: label("environments.modal_saveChanges") });

describe("EditEnvironmentModal", () => {
  componentTest("opens with the fields of the environment filled in", async () => {
    renderModal({
      environment: makeEnvironment({
        environmentName: "Staging",
        environmentDescription: "desc",
        environmentType: "PREPROD",
        environmentFrontendUrl: "https://front",
        environmentApiServiceUrl: "https://api",
        environmentNodeServiceUrl: "https://node",
        environmentApikey: "secret-key",
      }),
    });

    await waitFor(() => expect(fieldByLabel("environments.modal_environmentName")).toHaveValue("Staging"));
    expect(fieldByLabel("environments.modal_description")).toHaveValue("desc");
    expect(fieldByLabel("environments.modal_frontendUrl")).toHaveValue("https://front");
    expect(fieldByLabel("environments.modal_apiServiceUrl")).toHaveValue("https://api");
    expect(fieldByLabel("environments.modal_nodeServiceUrl")).toHaveValue("https://node");
    expect(fieldByLabel("environments.modal_apiKey")).toHaveValue("secret-key");
    expect(screen.getByText(label("environments.modal_preProduction"))).toBeInTheDocument();
  });

  componentTest("missing optional fields open as empty text", async () => {
    renderModal({
      environment: makeEnvironment({ environmentName: undefined, environmentDescription: undefined, environmentFrontendUrl: undefined, environmentApiServiceUrl: undefined, environmentNodeServiceUrl: undefined, environmentApikey: "" }),
    });

    await waitFor(() => expect(fieldByLabel("environments.modal_environmentName")).toHaveValue(""));
    expect(fieldByLabel("environments.modal_apiKey")).toHaveValue("");
    expect(fieldByLabel("environments.modal_frontendUrl")).toHaveValue("");
  });

  componentTest("is not shown when not visible", () => {
    renderModal({ visible: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  componentTest("saving sends the edited values plus the master flag, then closes", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal({ environment: makeEnvironment({ environmentName: "Staging", environmentType: "TEST", isMaster: false }) });
    await waitFor(() => expect(fieldByLabel("environments.modal_environmentName")).toHaveValue("Staging"));

    await user.clear(fieldByLabel("environments.modal_environmentName"));
    await user.type(fieldByLabel("environments.modal_environmentName"), "Renamed");
    await user.click(saveButton());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ environmentName: "Renamed", environmentType: "TEST", isMaster: false });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  componentTest("an empty name blocks the save and shows the validation message", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal({ environment: makeEnvironment({ environmentName: "Staging" }) });
    await waitFor(() => expect(fieldByLabel("environments.modal_environmentName")).toHaveValue("Staging"));

    await user.clear(fieldByLabel("environments.modal_environmentName"));
    await user.click(saveButton());

    expect(await screen.findByText(label("environments.modal_pleaseEnterName"))).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  componentTest("a failing save keeps the modal open and logs an Error", async () => {
    const user = setupUser();
    const log = silenceConsole("error");
    const failure = new Error("save failed");
    const { onClose, onSave } = renderModal();
    onSave.mockRejectedValue(failure);
    await waitFor(() => expect(fieldByLabel("environments.modal_environmentName")).toHaveValue("Staging"));

    await user.click(saveButton());

    await waitFor(() => expect(log).toHaveBeenCalledWith("Form validation or submission error:", failure));
    expect(onClose).not.toHaveBeenCalled();
    expect(saveButton()).toBeEnabled();
  });

  componentTest("a rejection that is not an Error is not logged", async () => {
    const user = setupUser();
    const log = silenceConsole("error");
    const { onSave } = renderModal();
    onSave.mockRejectedValue("plain");
    await waitFor(() => expect(fieldByLabel("environments.modal_environmentName")).toHaveValue("Staging"));

    await user.click(saveButton());

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(log).not.toHaveBeenCalledWith("Form validation or submission error:", expect.anything());
  });

  componentTest("without an environment saving does nothing", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal({ environment: null });

    await user.click(saveButton());

    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  componentTest("cancel closes without saving", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal();

    await user.click(screen.getByRole("button", { name: label("environments.modal_cancel") }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  componentTest("the loading prop puts the save button into its loading state", () => {
    renderModal({ loading: true });

    // a loading button's accessible name also holds the spinner icon: find it by its text
    expect(screen.getByText(label("environments.modal_saveChanges")).closest("button")).toHaveClass("ant-btn-loading");
  });

  describe("master switch", () => {
    const OTHER_MASTER = makeEnvironment({ environmentId: "other", environmentName: "Primary", isMaster: true });

    componentTest("a master environment shows the switch on, with the note, and it can be switched off and saved", async () => {
      const user = setupUser();
      const mine = makeEnvironment({ isMaster: true });
      const { onSave } = renderModal({ environment: mine }, [mine]);
      expect(screen.getByRole("switch")).toBeChecked();
      expect(screen.getByText(label("environments.modal_currentlyMaster"))).toBeInTheDocument();

      await user.click(screen.getByRole("switch"));
      expect(screen.getByRole("switch")).not.toBeChecked();
      await user.click(saveButton());

      await waitFor(() => expect(onSave).toHaveBeenCalled());
      expect(onSave.mock.calls[0][0].isMaster).toBe(false);
    });

    componentTest("with no master anywhere the switch can be turned on", async () => {
      const user = setupUser();
      const { onSave } = renderModal({}, [makeEnvironment()]);
      expect(screen.getByRole("switch")).toBeEnabled();

      await user.click(screen.getByRole("switch"));
      await user.click(saveButton());

      await waitFor(() => expect(onSave).toHaveBeenCalled());
      expect(onSave.mock.calls[0][0].isMaster).toBe(true);
    });

    componentTest("when another environment is master the switch is disabled and stays off", async () => {
      const user = setupUser();
      const { onSave } = renderModal({ environment: makeEnvironment({ isMaster: false }) }, [makeEnvironment(), OTHER_MASTER]);

      expect(screen.getByRole("switch")).toBeDisabled();
      await user.click(screen.getByRole("switch"));
      await user.click(saveButton());

      await waitFor(() => expect(onSave).toHaveBeenCalled());
      expect(onSave.mock.calls[0][0].isMaster).toBe(false);
    });
  });

  componentTest("the dialog shows the configuration requirements notice", () => {
    renderModal();

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(label("environments.modal_configurationRequirements"))).toBeInTheDocument();
  });
});
