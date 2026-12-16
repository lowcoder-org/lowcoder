import "@testing-library/jest-dom";
import { act, screen, waitFor } from "@testing-library/react";
import Modal from "antd/es/modal";
import { trans } from "i18n";
import { evalAndReduce } from "comps/utils";
import { QUERY_EXECUTION_OK } from "constants/queryConstants";
import { findCodeEditors, renderControl } from "test/controls/controls.test.helpers";
import { setupUser } from "test/user.test.helpers";
// loaded first, as the application does: the comp modules import each other in a cycle
import "../queryComp";
import { QueryConfirmationModal } from "./queryConfirmationModal";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { open: jest.fn(), destroy: jest.fn(), error: jest.fn(), success: jest.fn() },
  notificationInstance: {},
  // the confirmation dialog is antd's own static modal
  modalInstance: jest.requireActual("antd/es/modal").default,
}));

const COLD_RENDER_TIMEOUT_MS = 20000;
const RESULT = { success: true, data: "ran", code: QUERY_EXECUTION_OK };

const confirmation = (value: Record<string, unknown>) => evalAndReduce(new QueryConfirmationModal({ dispatch: () => undefined, value } as any));
const run = (value: Record<string, unknown>, isManual: boolean, onConfirm = jest.fn().mockResolvedValue(RESULT)) => ({
  onConfirm,
  promise: confirmation(value).getView()(onConfirm, isManual),
});

// the dialogs are static antd modals that live outside the rendered tree: close what a test left open
afterEach(() => {
  act(() => Modal.destroyAll());
});

describe("the confirmation before a manual run", () => {
  test("a query without the confirmation runs at once", async () => {
    const { promise, onConfirm } = run({ showConfirmationModal: false, confirmationMessage: "" }, true);

    await expect(promise).resolves.toEqual(RESULT);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  test("a query that does not run by hand never asks, even with the confirmation on", async () => {
    const { promise, onConfirm } = run({ showConfirmationModal: true, confirmationMessage: "Sure?" }, false);

    await expect(promise).resolves.toEqual(RESULT);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Sure?")).not.toBeInTheDocument();
  });

  test(
    "a manual run asks with the message, and runs the query when the user confirms",
    async () => {
      const user = setupUser();
      const { promise, onConfirm } = run({ showConfirmationModal: true, confirmationMessage: "Delete all rows?" }, true);

      expect(await screen.findByText("Delete all rows?")).toBeInTheDocument();
      expect(onConfirm).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: trans("ok") }));

      await expect(promise).resolves.toEqual(RESULT);
      expect(onConfirm).toHaveBeenCalledTimes(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "without a message of its own it asks the standard question",
    async () => {
      run({ showConfirmationModal: true, confirmationMessage: "" }, true);

      expect(await screen.findByText(trans("query.confirmationMessage"))).toBeInTheDocument();
    },
    COLD_RENDER_TIMEOUT_MS
  );

  test(
    "when the user cancels, the query is not run",
    async () => {
      const user = setupUser();
      const { promise, onConfirm } = run({ showConfirmationModal: true, confirmationMessage: "Run it?" }, true);
      const settled = jest.fn();
      promise.then(settled, settled);

      await screen.findByText("Run it?");
      await user.click(screen.getByRole("button", { name: trans("cancel") }));
      await act(async () => {
        await Promise.resolve();
      });

      await waitFor(() => expect(screen.queryByText("Run it?")).not.toBeInTheDocument());
      expect(onConfirm).not.toHaveBeenCalled();
      expect(settled).not.toHaveBeenCalled();
    },
    COLD_RENDER_TIMEOUT_MS
  );
});

describe("the settings of the confirmation", () => {
  test(
    "the message field appears once the confirmation is switched on",
    async () => {
      const user = setupUser();
      const { comp } = renderControl(QueryConfirmationModal, { showConfirmationModal: false, confirmationMessage: "" }, (c) => c.getPropertyView(), { compName: "q1" });
      await screen.findByText(trans("query.showConfirmationModal"));
      expect(screen.queryByText(trans("query.confirmationMessageLabel"))).not.toBeInTheDocument();

      await user.click(document.querySelector('input[type="checkbox"]') as HTMLElement);

      await waitFor(() => expect(comp().children.showConfirmationModal.getView()).toBe(true));
      expect(await screen.findByText(trans("query.confirmationMessageLabel"))).toBeInTheDocument();
      await findCodeEditors(1);
    },
    COLD_RENDER_TIMEOUT_MS
  );
});
