import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import {
  componentTest,
  destroyStaticModalsAfterTest,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
  TARGET_ENVIRONMENT_ID,
} from "test/environments/environments.test.helpers";
import { DeployableItemConfig } from "../types/deployable-item.types";
import { DeployModalProvider, useDeployModal } from "./DeployModalContext";

const SOURCE = makeEnvironment({ environmentId: "env-1", environmentName: "Staging" });
const TARGET = makeEnvironment({ environmentId: TARGET_ENVIRONMENT_ID, environmentName: "Production", environmentType: "PROD" });
const ITEM = { id: "item-1", name: "Invoices" };
const OPEN_BUTTON = "open-deploy-modal";

const makeConfig = (execute: jest.Mock): DeployableItemConfig => ({
  deploy: {
    singularLabel: "Gadget",
    fields: [],
    prepareParams: (item, _values, sourceEnv, targetEnv) => ({ itemId: item.id, from: sourceEnv.environmentId, to: targetEnv.environmentId }),
    execute,
  },
});

function Opener({ config, onSuccess }: { config: DeployableItemConfig; onSuccess?: () => void }) {
  const { openDeployModal } = useDeployModal();
  return <button onClick={() => openDeployModal(ITEM, config, SOURCE, onSuccess)}>{OPEN_BUTTON}</button>;
}

describe("useDeployModal", () => {
  componentTest("outside its provider it throws a descriptive error", () => {
    silenceConsole("error");

    expect(() => renderEnvironmentsPage(<Opener config={makeConfig(jest.fn())} />)).toThrow("useDeployModal must be used within a DeployModalProvider");
  });
});

describe("DeployModalProvider", () => {
  const renderOpener = (execute: jest.Mock, onSuccess?: () => void) =>
    renderEnvironmentsPage(
      <DeployModalProvider>
        <Opener config={makeConfig(execute)} onSuccess={onSuccess} />
      </DeployModalProvider>,
      { environments: [SOURCE, TARGET] }
    );

  componentTest("renders no modal until a deploy is opened", () => {
    renderOpener(jest.fn());

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  componentTest("opening shows the deploy modal for the item with the config's label, and cancel closes it", async () => {
    const user = setupUser();
    renderOpener(jest.fn());

    await user.click(screen.getByText(OPEN_BUTTON));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("environments.deployModal_deployTitle", { singularLabel: "Gadget", name: ITEM.name }))).toBeInTheDocument();
    expect(within(dialog).getByText("Staging")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: trans("environments.deployModal_cancel") }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  componentTest("a successful deploy runs the config with the prepared params, calls onSuccess and closes", async () => {
    destroyStaticModalsAfterTest();
    const user = setupUser();
    const execute = jest.fn().mockResolvedValue(true);
    const onSuccess = jest.fn();
    const view = renderOpener(execute, onSuccess);
    await user.click(screen.getByText(OPEN_BUTTON));
    const dialog = await screen.findByRole("dialog");

    await user.click(within(dialog).getByRole("combobox"));
    await user.click(await screen.findByText("Production", { selector: ".ant-select-item-option-content *, .ant-select-item-option-content" }));
    await user.click(within(dialog).getByRole("button", { name: trans("environments.deployModal_deploy") }));

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(execute).toHaveBeenCalledWith({ itemId: ITEM.id, from: "env-1", to: TARGET_ENVIRONMENT_ID });
    expect(view.messages.success).toHaveBeenCalledWith(trans("environments.deployModal_deploySuccess", { name: ITEM.name }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
