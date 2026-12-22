import { act, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { UserEvent } from "@testing-library/user-event";
import { trans } from "i18n";
import { fetchEnvironmentsSuccess } from "redux/reduxActions/enterpriseActions";
import { setupUser } from "test/user.test.helpers";
import {
  componentFailing,
  componentTest,
  destroyStaticModalsAfterTest,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
  TARGET_ENVIRONMENT_ID,
} from "test/environments/environments.test.helpers";
import { DeployableItemConfig, DeployField } from "../types/deployable-item.types";
import DeployItemModal from "./DeployItemModal";

const SOURCE = makeEnvironment({ environmentId: "env-1", environmentName: "Staging", environmentType: "TEST" });
const TARGET = makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID, environmentName: "Production", environmentType: "PROD" });
const UNLICENSED = makeEnvironment({ environmentId: "env-3", environmentName: "Locked", isLicensed: false });
const ITEM = { id: "item-1", name: "Invoices" };
const LABEL = "Gadget";

const credentialField: DeployField = { name: "deployCredential", label: "Overwrite credentials", type: "checkbox", defaultValue: false };
const flagField: DeployField = { name: "publishOnTarget", label: "Publish on target", type: "checkbox", defaultValue: false };

const label = (key: string) => trans(key);

const makeConfig = (fields: DeployField[] = [], execute: jest.Mock = jest.fn().mockResolvedValue(true)) => {
  const prepareParams = jest.fn((item, values, source, target) => ({ itemId: item.id, values, from: source.environmentId, to: target.environmentId }));
  const config: DeployableItemConfig = { deploy: { singularLabel: LABEL, fields, prepareParams, execute } };
  return { config, prepareParams, execute };
};

/** The modal under test plus two buttons outside it that hide and show it again, as the deploy-modal context does. */
function ReopenableModal({ visible: initiallyVisible, item, config, onClose, onSuccess }: { visible: boolean; item: unknown; config: DeployableItemConfig; onClose: () => void; onSuccess: () => void }) {
  const [visible, setVisible] = useState(initiallyVisible);
  return (
    <>
      <button onClick={() => setVisible(false)}>hide-modal</button>
      <button onClick={() => setVisible(true)}>show-modal</button>
      <DeployItemModal visible={visible} item={item} sourceEnvironment={SOURCE} config={config} onClose={onClose} onSuccess={onSuccess} />
    </>
  );
}

const renderModal = (
  options: {
    config?: DeployableItemConfig;
    item?: unknown;
    visible?: boolean;
    environments?: ReturnType<typeof makeEnvironment>[];
    loading?: boolean;
  } = {}
) => {
  destroyStaticModalsAfterTest();
  const onClose = jest.fn();
  const onSuccess = jest.fn();
  const config = options.config ?? makeConfig().config;
  const view = renderEnvironmentsPage(
    <ReopenableModal visible={options.visible ?? true} item={options.item === undefined ? ITEM : options.item} config={config} onClose={onClose} onSuccess={onSuccess} />,
    { environments: options.environments ?? [SOURCE, TARGET, UNLICENSED], environmentsLoading: options.loading }
  );
  return { ...view, onClose, onSuccess };
};

/** The modal under test (the confirm dialogs of the credential flow are separate `.ant-modal-confirm` dialogs). */
const dialog = () => {
  const dialogs = screen.getAllByRole("dialog").filter((element) => !element.classList.contains("ant-modal-confirm"));
  expect(dialogs).toHaveLength(1);
  return dialogs[0];
};
const deployButton = () => within(dialog()).getByRole("button", { name: label("environments.deployModal_deploy") });

async function chooseTarget(user: UserEvent, name: string) {
  await user.click(within(dialog()).getByLabelText(label("environments.deployModal_targetEnvironment")));
  await user.click(await screen.findByText(name, { selector: ".ant-select-item-option-content .ant-space-item" }));
}

/**
 * Clicks a button of the static confirm dialog with this title (they are not inside the modal under test). A dialog that was
 * just closed can still be in the DOM (its close animation never ends in jsdom), so the dialog is found by its title and, of
 * the dialogs with that title, the last one is the one that was opened last.
 */
async function clickConfirmButton(user: UserEvent, titleKey: string, buttonKey: string) {
  const titles = await screen.findAllByText(label(titleKey));
  const dialogOfTitle = titles[titles.length - 1].closest(".ant-modal-confirm") as HTMLElement;
  await user.click(within(dialogOfTitle).getByRole("button", { name: label(buttonKey) }));
}

describe("DeployItemModal", () => {
  componentTest("is titled with the item kind and name and shows the source environment with its stage", () => {
    renderModal();

    expect(screen.getByText(trans("environments.deployModal_deployTitle", { singularLabel: LABEL, name: ITEM.name }))).toBeInTheDocument();
    expect(within(dialog()).getByText("Staging")).toBeInTheDocument();
    expect(within(dialog()).getByText("TEST")).toBeInTheDocument();
  });

  componentTest("without an item the title has an empty name", () => {
    renderModal({ item: null });

    expect(dialog()).toHaveAccessibleName(trans("environments.deployModal_deployTitle", { singularLabel: LABEL, name: "" }).trim());
  });

  componentTest("is not shown when not visible", () => {
    renderModal({ visible: false });

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // COV-DEF-231: Spin's `tip` is only drawn by a nested or fullscreen Spin, this one is standalone (plans/coverage-defects.md)
  describe("while the environments are loading", () => {
    let modal: HTMLElement;
    beforeEach(() => {
      renderModal({ loading: true });
      modal = dialog();
    });

    componentTest("a spinner replaces the form (precondition, holds before and after a fix)", () => {
      expect(modal.querySelector(".ant-spin")).toBeInTheDocument();
      expect(within(modal).queryByLabelText(label("environments.deployModal_targetEnvironment"))).not.toBeInTheDocument();
    });

    componentFailing("COV-DEF-231 the loading text is visible next to the spinner", () => {
      expect(within(modal).getByText(label("environments.deployModal_loadingEnvironments"))).toBeInTheDocument();
    });
  });

  componentTest("the target list holds the licensed environments except the source", async () => {
    const user = setupUser();
    renderModal();

    await user.click(within(dialog()).getByLabelText(label("environments.deployModal_targetEnvironment")));

    expect(await screen.findByText("Production", { selector: ".ant-select-item-option-content .ant-space-item" })).toBeInTheDocument();
    expect(screen.queryByText("Locked", { selector: ".ant-select-item-option-content .ant-space-item" })).not.toBeInTheDocument();
    expect(screen.queryByText("Staging", { selector: ".ant-select-item-option-content .ant-space-item" })).not.toBeInTheDocument();
  });

  componentTest("deploying without a target is refused with the validation message", async () => {
    const user = setupUser();
    const { config, execute } = makeConfig();
    renderModal({ config });

    await user.click(deployButton());

    expect(await screen.findByText(label("environments.deployModal_selectTargetEnvironmentValidation"))).toBeInTheDocument();
    expect(execute).not.toHaveBeenCalled();
  });

  componentTest("cancel closes without deploying", async () => {
    const user = setupUser();
    const { config, execute } = makeConfig();
    const { onClose } = renderModal({ config });

    await user.click(within(dialog()).getByRole("button", { name: label("environments.deployModal_cancel") }));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(execute).not.toHaveBeenCalled();
  });

  describe("deploying", () => {
    componentTest("prepares the params from item, values and both environments, executes, announces, calls onSuccess and closes", async () => {
      const user = setupUser();
      const { config, execute, prepareParams } = makeConfig([flagField]);
      const view = renderModal({ config });

      await chooseTarget(user, "Production");
      await user.click(within(dialog()).getByRole("checkbox", { name: flagField.label }));
      await user.click(deployButton());

      await waitFor(() => expect(view.onSuccess).toHaveBeenCalledTimes(1));
      const [item, values, source, target] = prepareParams.mock.calls[0];
      expect(item).toBe(ITEM);
      expect(values).toMatchObject({ targetEnvId: TARGET_ENVIRONMENT_ID, publishOnTarget: true });
      expect(source.environmentId).toBe("env-1");
      expect(target.environmentId).toBe(TARGET_ENVIRONMENT_ID);
      expect(execute).toHaveBeenCalledWith({ itemId: ITEM.id, values, from: "env-1", to: TARGET_ENVIRONMENT_ID });
      expect(view.messages.success).toHaveBeenCalledWith(trans("environments.deployModal_deploySuccess", { name: ITEM.name }));
      expect(view.onClose).toHaveBeenCalledTimes(1);
    });

    componentTest("without an onSuccess callback it still closes", async () => {
      const user = setupUser();
      const { config } = makeConfig();
      destroyStaticModalsAfterTest();
      const onClose = jest.fn();
      renderEnvironmentsPage(<DeployItemModal visible item={ITEM} sourceEnvironment={SOURCE} config={config} onClose={onClose} />, { environments: [SOURCE, TARGET] });

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    });

    componentTest("a failing deployment shows the failure message with the lower-cased kind, logs it and stays open", async () => {
      const user = setupUser();
      const log = silenceConsole("error");
      const failure = new Error("target rejected");
      const { config } = makeConfig([], jest.fn().mockRejectedValue(failure));
      const view = renderModal({ config });

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(trans("environments.deployModal_deployFailed", { singularLabel: "gadget" })));
      expect(log).toHaveBeenCalledWith("Deployment error:", failure);
      expect(view.onClose).not.toHaveBeenCalled();
      expect(view.onSuccess).not.toHaveBeenCalled();
      expect(deployButton()).toBeEnabled();
    });

    componentTest("without an item deploying does nothing, even with a valid target chosen", async () => {
      const user = setupUser();
      const { config, execute, prepareParams } = makeConfig();
      const view = renderModal({ config, item: null });
      await chooseTarget(user, "Production");

      await user.click(deployButton());

      expect(prepareParams).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
      expect(view.onSuccess).not.toHaveBeenCalled();
      expect(view.onClose).not.toHaveBeenCalled();
      expect(view.messages.error).not.toHaveBeenCalled();
      expect(view.messages.success).not.toHaveBeenCalled();
    });

    componentTest("a target that disappeared from the licensed list is reported and nothing is executed", async () => {
      const user = setupUser();
      const { config, execute } = makeConfig();
      const view = renderModal({ config });
      await chooseTarget(user, "Production");

      act(() => {
        view.store.dispatch(fetchEnvironmentsSuccess([SOURCE]));
      });
      await user.click(deployButton());

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(label("environments.deployModal_targetEnvironmentNotFound")));
      expect(execute).not.toHaveBeenCalled();
      expect(view.onClose).not.toHaveBeenCalled();
    });

    // COV-DEF-230: a deploy that resolves false is announced as a success (plans/coverage-defects.md)
    describe("a deployment that resolves with false", () => {
      let view: ReturnType<typeof renderModal>;
      let user: ReturnType<typeof setupUser>;
      let execute: jest.Mock;

      beforeEach(async () => {
        user = setupUser();
        execute = jest.fn().mockResolvedValue(false);
        view = renderModal({ config: makeConfig([], execute).config });
        await chooseTarget(user, "Production");
        await user.click(deployButton());
        // ordinary setup: the deployment was executed once for the chosen target, with the chosen target and a false result,
        // and has settled (the Deploy button is no longer loading), independent of any toast
        await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
        expect(execute.mock.calls[0][0]).toMatchObject({ itemId: ITEM.id, from: "env-1", to: TARGET_ENVIRONMENT_ID });
        await expect(execute.mock.results[0].value).resolves.toBe(false);
        await waitFor(() => expect(deployButton()).not.toHaveClass("ant-btn-loading"));
      });

      componentTest("was executed once with the chosen target and resolved false (precondition, holds before and after a fix)", async () => {
        expect(execute.mock.calls[0][0]).toMatchObject({ itemId: ITEM.id, from: "env-1", to: TARGET_ENVIRONMENT_ID });
        await expect(execute.mock.results[0].value).resolves.toBe(false);
      });

      componentFailing("COV-DEF-230 is not announced as a success and the modal stays open", () => {
        expect(view.messages.success).not.toHaveBeenCalled();
        expect(view.onSuccess).not.toHaveBeenCalled();
        expect(view.onClose).not.toHaveBeenCalled();
      });
    });
  });

  describe("form fields of the config", () => {
    const selectField: DeployField = {
      name: "mode",
      label: "Mode",
      type: "select",
      required: true,
      defaultValue: "fast",
      options: [
        { label: "Fast", value: "fast" },
        { label: "Careful", value: "careful" },
      ],
    };
    const inputField: DeployField = { name: "note", label: "Release note", type: "input", required: true, defaultValue: "" };
    const optionalInput: DeployField = { name: "tag", label: "Tag", type: "input", defaultValue: "v1" };
    const unknownField = { name: "mystery", label: "Mystery", type: "slider" } as unknown as DeployField;

    componentTest("select and input fields show their label and default, and their values reach prepareParams", async () => {
      const user = setupUser();
      const { config, prepareParams } = makeConfig([selectField, inputField, optionalInput, unknownField]);
      renderModal({ config });
      expect(within(dialog()).getByText("Fast")).toBeInTheDocument();
      expect(within(dialog()).queryByText("Mystery")).not.toBeInTheDocument();
      expect(within(dialog()).getByPlaceholderText(trans("environments.deployModal_inputFieldPlaceholder", { label: "Tag" }))).toHaveValue("v1");

      await chooseTarget(user, "Production");
      await user.type(within(dialog()).getByPlaceholderText(trans("environments.deployModal_inputFieldPlaceholder", { label: "Release note" })), "hello");
      await user.click(deployButton());

      await waitFor(() => expect(prepareParams).toHaveBeenCalledTimes(1));
      expect(prepareParams.mock.calls[0][1]).toMatchObject({ mode: "fast", note: "hello", tag: "v1" });
    });

    componentTest("a required input left empty blocks the deploy with its validation message", async () => {
      const user = setupUser();
      const { config, execute } = makeConfig([inputField]);
      renderModal({ config });

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      expect(await screen.findByText(trans("environments.deployModal_inputFieldValidation", { label: "Release note" }))).toBeInTheDocument();
      expect(execute).not.toHaveBeenCalled();
    });

    componentTest("a required select without a value blocks the deploy with its validation message", async () => {
      const user = setupUser();
      const { config, execute } = makeConfig([{ ...selectField, defaultValue: undefined }]);
      renderModal({ config });

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      expect(await screen.findByText(trans("environments.deployModal_selectFieldValidation", { label: "Mode" }))).toBeInTheDocument();
      expect(execute).not.toHaveBeenCalled();
    });

    componentTest("a select field without options and a field without a required flag render and deploy", async () => {
      const user = setupUser();
      const { config, execute } = makeConfig([{ name: "kind", label: "Kind", type: "select" }]);
      renderModal({ config });

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    });
  });

  describe("credential overwrite confirmation", () => {
    const credentialCheckbox = () => within(dialog()).getByRole("checkbox", { name: new RegExp(credentialField.label) });

    componentTest("checking asks twice, and only after both confirmations the box stays checked with the 'confirmed' tag", async () => {
      const user = setupUser();
      const { config, execute } = makeConfig([credentialField]);
      renderModal({ config });

      await user.click(credentialCheckbox());
      expect(await screen.findByText(label("environments.credentialConfirmations_firstConfirmation_title"))).toBeInTheDocument();
      await clickConfirmButton(user, "environments.credentialConfirmations_firstConfirmation_title", "environments.credentialConfirmations_firstConfirmation_continueButton");
      expect(await screen.findByText(label("environments.credentialConfirmations_secondConfirmation_title"))).toBeInTheDocument();
      // between the two confirmations the box is checked but the 'confirmed' tag is not shown yet
      expect(credentialCheckbox()).toBeChecked();
      expect(within(dialog()).queryByText(label("environments.deployModal_confirmed"))).not.toBeInTheDocument();
      await clickConfirmButton(user, "environments.credentialConfirmations_secondConfirmation_title", "environments.credentialConfirmations_secondConfirmation_confirmButton");

      await waitFor(() => expect(within(dialog()).getByText(label("environments.deployModal_confirmed"))).toBeInTheDocument());
      expect(credentialCheckbox()).toBeChecked();

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
      expect(execute.mock.calls[0][0].values.deployCredential).toBe(true);
    });

    componentTest("cancelling the first confirmation leaves the box unchecked", async () => {
      const user = setupUser();
      renderModal({ config: makeConfig([credentialField]).config });

      await user.click(credentialCheckbox());
      await clickConfirmButton(user, "environments.credentialConfirmations_firstConfirmation_title", "environments.credentialConfirmations_firstConfirmation_cancelButton");

      await waitFor(() => expect(credentialCheckbox()).not.toBeChecked());
      expect(screen.queryByText(label("environments.credentialConfirmations_secondConfirmation_title"))).not.toBeInTheDocument();
    });

    componentTest("cancelling the second confirmation leaves the box unchecked and without the tag", async () => {
      const user = setupUser();
      renderModal({ config: makeConfig([credentialField]).config });

      await user.click(credentialCheckbox());
      await clickConfirmButton(user, "environments.credentialConfirmations_firstConfirmation_title", "environments.credentialConfirmations_firstConfirmation_continueButton");
      await clickConfirmButton(user, "environments.credentialConfirmations_secondConfirmation_title", "environments.credentialConfirmations_secondConfirmation_cancelButton");

      await waitFor(() => expect(credentialCheckbox()).not.toBeChecked());
      expect(within(dialog()).queryByText(label("environments.deployModal_confirmed"))).not.toBeInTheDocument();
    });

    componentTest("unchecking after a confirmation resets it, so checking again asks again", async () => {
      const user = setupUser();
      renderModal({ config: makeConfig([credentialField]).config });
      await user.click(credentialCheckbox());
      await clickConfirmButton(user, "environments.credentialConfirmations_firstConfirmation_title", "environments.credentialConfirmations_firstConfirmation_continueButton");
      await clickConfirmButton(user, "environments.credentialConfirmations_secondConfirmation_title", "environments.credentialConfirmations_secondConfirmation_confirmButton");
      await waitFor(() => expect(credentialCheckbox()).toBeChecked());

      await user.click(credentialCheckbox());
      await waitFor(() => expect(credentialCheckbox()).not.toBeChecked());
      expect(within(dialog()).queryByText(label("environments.deployModal_confirmed"))).not.toBeInTheDocument();
      await user.click(credentialCheckbox());

      const askedAgain = await screen.findAllByText(label("environments.credentialConfirmations_firstConfirmation_title"));
      expect(askedAgain.length).toBeGreaterThan(0);
    });

    componentTest("a credential field that starts checked is refused until it has been confirmed", async () => {
      const user = setupUser();
      const { config, execute } = makeConfig([{ ...credentialField, defaultValue: true }]);
      const view = renderModal({ config });
      expect(credentialCheckbox()).toBeChecked();

      await chooseTarget(user, "Production");
      await user.click(deployButton());

      await waitFor(() => expect(view.messages.error).toHaveBeenCalledWith(label("environments.deployModal_confirmCredentialOverwrite")));
      expect(execute).not.toHaveBeenCalled();
    });

    componentTest("reopening the modal clears the field and the confirmation", async () => {
      const user = setupUser();
      const view = renderModal({ config: makeConfig([credentialField]).config });
      await user.click(credentialCheckbox());
      await clickConfirmButton(user, "environments.credentialConfirmations_firstConfirmation_title", "environments.credentialConfirmations_firstConfirmation_continueButton");
      await clickConfirmButton(user, "environments.credentialConfirmations_secondConfirmation_title", "environments.credentialConfirmations_secondConfirmation_confirmButton");
      await waitFor(() => expect(within(dialog()).getByText(label("environments.deployModal_confirmed"))).toBeInTheDocument());

      await user.click(screen.getByText("hide-modal"));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await user.click(screen.getByText("show-modal"));

      await waitFor(() => expect(credentialCheckbox()).not.toBeChecked());
      expect(within(dialog()).queryByText(label("environments.deployModal_confirmed"))).not.toBeInTheDocument();
    });

    componentTest("a non-credential checkbox is toggled without any confirmation", async () => {
      const user = setupUser();
      renderModal({ config: makeConfig([flagField]).config });

      await user.click(within(dialog()).getByRole("checkbox", { name: flagField.label }));

      expect(within(dialog()).getByRole("checkbox", { name: flagField.label })).toBeChecked();
      expect(screen.queryByText(label("environments.credentialConfirmations_firstConfirmation_title"))).not.toBeInTheDocument();
    });
  });
});
