import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { componentTest, makeEnvironment, renderEnvironmentsPage, silenceConsole } from "test/environments/environments.test.helpers";
import CreateEnvironmentModal from "./CreateEnvironmentModal";

// The existing CreateEnvironmentModal.test.tsx covers the secret-free logging of a failed save; this file covers the form.

const label = (key: string) => trans(key);
const field = (key: string) => screen.getByLabelText(label(key)) as HTMLInputElement;
const createButton = () => screen.getByRole("button", { name: label("environments.modal_createEnvironment") });

const renderModal = (environments = [makeEnvironment({ isMaster: false })], props: Partial<React.ComponentProps<typeof CreateEnvironmentModal>> = {}) => {
  const onSave = jest.fn().mockResolvedValue(undefined);
  const onClose = jest.fn();
  const view = renderEnvironmentsPage(<CreateEnvironmentModal visible onClose={onClose} onSave={onSave} {...props} />, { environments });
  return { ...view, onSave, onClose };
};

describe("CreateEnvironmentModal form", () => {
  componentTest("opens empty, with the stage DEV preselected and the master switch off", () => {
    renderModal();

    expect(field("environments.modal_environmentName")).toHaveValue("");
    expect(screen.getByText(label("environments.modal_development"))).toBeInTheDocument();
    expect(screen.getByRole("switch")).not.toBeChecked();
    expect(screen.queryByText(label("environments.modal_willBeMaster"))).not.toBeInTheDocument();
  });

  componentTest("is not shown when not visible", () => {
    renderModal([], { visible: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  componentTest("saving hands the entered values with isMaster=false to onSave, then resets the form and closes", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal();

    await user.type(field("environments.modal_environmentName"), "Staging");
    await user.type(field("environments.modal_frontendUrl"), "https://app.example.com");
    await user.click(createButton());

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0]).toMatchObject({ environmentName: "Staging", environmentType: "DEV", environmentFrontendUrl: "https://app.example.com", isMaster: false });
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(field("environments.modal_environmentName")).toHaveValue("");
  });

  componentTest("a missing name is reported and nothing is saved", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal();

    await user.click(createButton());

    expect(await screen.findByText(label("environments.modal_pleaseEnterName"))).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  componentTest("a one-character name is rejected with the minimum length message", async () => {
    const user = setupUser();
    const { onSave } = renderModal();

    await user.type(field("environments.modal_environmentName"), "a");
    await user.click(createButton());

    expect(await screen.findByText(label("environments.modal_nameMinLength"))).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  componentTest("an invalid URL is rejected for each of the three URL fields", async () => {
    const user = setupUser();
    const { onSave } = renderModal();

    await user.type(field("environments.modal_environmentName"), "Staging");
    await user.type(field("environments.modal_frontendUrl"), "not a url");
    await user.type(field("environments.modal_apiServiceUrl"), "also not");
    await user.type(field("environments.modal_nodeServiceUrl"), "nor this");
    await user.click(createButton());

    await waitFor(() => expect(screen.getAllByText(label("environments.modal_pleaseEnterValidUrl"))).toHaveLength(3));
    expect(onSave).not.toHaveBeenCalled();
  });

  componentTest("a failing save keeps the modal open and the entered values", async () => {
    const user = setupUser();
    const log = silenceConsole("error");
    const { onClose, onSave } = renderModal();
    onSave.mockRejectedValue(new Error("exists"));

    await user.type(field("environments.modal_environmentName"), "Staging");
    await user.click(createButton());

    await waitFor(() => expect(log).toHaveBeenCalledWith("Form validation or submission error:", expect.objectContaining({ message: "exists" })));
    expect(onClose).not.toHaveBeenCalled();
    expect(field("environments.modal_environmentName")).toHaveValue("Staging");
  });

  componentTest("cancel resets the form and closes without saving", async () => {
    const user = setupUser();
    const { onSave, onClose } = renderModal();
    await user.type(field("environments.modal_environmentName"), "Draft");
    await user.click(screen.getByRole("switch"));

    await user.click(screen.getByRole("button", { name: label("environments.modal_cancel") }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
    expect(field("environments.modal_environmentName")).toHaveValue("");
    expect(screen.getByRole("switch")).not.toBeChecked();
  });

  componentTest("the loading prop puts the create button into its loading state", () => {
    renderModal([], { loading: true });

    expect(screen.getByText(label("environments.modal_createEnvironment")).closest("button")).toHaveClass("ant-btn-loading");
  });

  describe("master switch", () => {
    componentTest("without a master the switch turns on with a note and the flag is saved, then it is off again", async () => {
      const user = setupUser();
      const { onSave } = renderModal([makeEnvironment({ isMaster: false })]);

      await user.click(screen.getByRole("switch"));
      expect(screen.getByRole("switch")).toBeChecked();
      expect(screen.getByText(label("environments.modal_willBeMaster"))).toBeInTheDocument();
      await user.type(field("environments.modal_environmentName"), "Primary");
      await user.click(createButton());

      await waitFor(() => expect(onSave).toHaveBeenCalled());
      expect(onSave.mock.calls[0][0].isMaster).toBe(true);
      await waitFor(() => expect(screen.getByRole("switch")).not.toBeChecked());
    });

    componentTest("with an existing master the switch is disabled and the environment is saved as non-master", async () => {
      const user = setupUser();
      const { onSave } = renderModal([makeEnvironment({ isMaster: true, environmentName: "Primary" })]);

      expect(screen.getByRole("switch")).toBeDisabled();
      await user.click(screen.getByRole("switch"));
      expect(screen.getByRole("switch")).not.toBeChecked();
      await user.type(field("environments.modal_environmentName"), "Second");
      await user.click(createButton());

      await waitFor(() => expect(onSave).toHaveBeenCalled());
      expect(onSave.mock.calls[0][0].isMaster).toBe(false);
    });
  });
});
