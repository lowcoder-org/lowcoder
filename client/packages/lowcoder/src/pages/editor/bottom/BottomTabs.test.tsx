import "@testing-library/jest-dom";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { mountAppRoot, EMPTY_APP_DSL, MountedAppRoot } from "test/compHarness.test.helpers";
import { createTestStore } from "test/pageHarness.test.helpers";
import { mountGlobalInstances } from "test/editorShell/editorShell.test.helpers";
import { BottomResTypeEnum } from "types/bottomRes";
import { trans } from "i18n";
import { BottomTabs } from "pages/editor/bottom/BottomTabs";

const COLD_TEST_TIMEOUT_MS = 20000;
const TABS = [
  { key: "general", title: "General", children: <div>general body</div> },
  { key: "advanced", title: "Advanced", children: <div>advanced body</div> },
];
const DSL = { ...(EMPTY_APP_DSL as object), tempStates: [{ name: "state1", value: "" }, { name: "state2", value: "" }] };

type Props = Partial<Parameters<typeof BottomTabs>[0]>;

async function mountTabs(props: Props = {}, options: { snapshot?: boolean } = {}) {
  mountGlobalInstances();
  const app = await mountAppRoot(DSL as any);
  act(() => app.editorState().setSelectedBottomRes("state1", BottomResTypeEnum.TempState));
  const { store } = createTestStore({
    preloadedState: options.snapshot ? ({ ui: { appSnapshot: { showAppSnapshot: true } } } as any) : {},
  });
  const view = app.render({
    reduxStore: store,
    views: () => <BottomTabs tabTitle="state1" tabsConfig={TABS} type={BottomResTypeEnum.TempState} {...props} />,
  });
  return { app, view };
}
const names = (app: MountedAppRoot) => app.editorState().getTempStatesComp().items().map((item) => item.name());
const runButton = () => screen.getByText(trans("bottomPanel.run")).closest("button") as HTMLButtonElement;

describe("BottomTabs tabs", () => {
  it("opens on the general tab and switches to another one on a click", async () => {
    await mountTabs();
    expect(screen.getByText("general body")).toBeInTheDocument();
    expect(screen.queryByText("advanced body")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Advanced"));
    expect(screen.getByText("advanced body")).toBeInTheDocument();
    expect(screen.queryByText("general body")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("goes back to the general tab when another resource is selected", async () => {
    const { app } = await mountTabs();
    fireEvent.click(screen.getByText("Advanced"));
    act(() => app.editorState().setSelectedBottomRes("state2", BottomResTypeEnum.TempState));
    await waitFor(() => expect(screen.getByText("general body")).toBeInTheDocument());
  }, COLD_TEST_TIMEOUT_MS);

  it("a snapshot shows the body behind a read-only mask that warns on a click", async () => {
    await mountTabs({}, { snapshot: true });
    const body = screen.getByText("general body");
    const mask = body.parentElement?.firstElementChild as HTMLElement;
    expect(mask).not.toBe(body);
    fireEvent.click(mask);
    expect(await screen.findByText(trans("header.editError"))).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("without a snapshot the body has no mask in front of it", async () => {
    await mountTabs();
    const body = screen.getByText("general body");
    expect(body.parentElement?.firstElementChild).toBe(body);
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomTabs buttons", () => {
  it("shows a Run button only when the owner gives a run handler, and clicking it runs", async () => {
    const onRun = jest.fn();
    await mountTabs({ onRunBtnClick: onRun });
    fireEvent.click(runButton());
    expect(onRun).toHaveBeenCalledTimes(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("has no Run button without a handler", async () => {
    await mountTabs();
    expect(screen.queryByText(trans("bottomPanel.run"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("uses the label the owner gives the Run button", async () => {
    await mountTabs({ onRunBtnClick: jest.fn(), runButtonText: "Execute" });
    expect(screen.getByText("Execute")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("a snapshot cannot be run", async () => {
    await mountTabs({ onRunBtnClick: jest.fn() }, { snapshot: true });
    expect(runButton()).toBeDisabled();
  }, COLD_TEST_TIMEOUT_MS);

  it("a connected socket shows Disconnect instead of Run, and it disconnects", async () => {
    const disconnect = jest.fn();
    await mountTabs({ onRunBtnClick: jest.fn(), isSocketConnected: true, disconnectSocket: disconnect, isStreamQuery: true });
    expect(screen.queryByText(trans("bottomPanel.run"))).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Disconnect"));
    expect(disconnect).toHaveBeenCalledTimes(1);
  }, COLD_TEST_TIMEOUT_MS);

  it("a connected socket without a disconnect handler shows no button at all", async () => {
    await mountTabs({ onRunBtnClick: jest.fn(), isSocketConnected: true });
    expect(screen.queryByText("Disconnect")).not.toBeInTheDocument();
    expect(screen.queryByText(trans("bottomPanel.run"))).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows the error of the last run, and only for an error status with a message", async () => {
    await mountTabs({ status: "error", message: "boom: syntax" });
    expect(screen.getByText("boom: syntax")).toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("shows no error alert for an ok status or without a message", async () => {
    await mountTabs({ status: "", message: "left over" });
    expect(screen.queryByText("left over")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);

  it("an error status without a message shows no alert", async () => {
    await mountTabs({ status: "error" });
    expect(document.querySelector(".ant-alert")).toBeNull();
  }, COLD_TEST_TIMEOUT_MS);

  it("a loading run shows the busy state of the Run button", async () => {
    await mountTabs({ onRunBtnClick: jest.fn(), btnLoading: true });
    expect(runButton().className).toContain("ant-btn-loading");
  }, COLD_TEST_TIMEOUT_MS);
});

describe("BottomTabs title", () => {
  async function startRename() {
    fireEvent.click(screen.getByText("state1", { selector: ".taco-edit-text-body" }));
    return (await screen.findByDisplayValue("state1")) as HTMLInputElement;
  }

  it("renaming the resource renames it in the app and keeps it selected under the new name", async () => {
    const { app } = await mountTabs();
    const input = await startRename();
    fireEvent.change(input, { target: { value: "counter" } });
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    await waitFor(() => expect(names(app)).toContain("counter"));
    expect(names(app)).not.toContain("state1");
    expect(app.editorState().selectedBottomResName).toBe("counter");
  }, COLD_TEST_TIMEOUT_MS);

  it("a name that is used by another resource is refused with a message, and nothing is renamed", async () => {
    const { app } = await mountTabs();
    const input = await startRename();
    fireEvent.change(input, { target: { value: "state2" } });
    expect(await screen.findByText(trans("comp.nameExists", { name: "state2" }))).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter", code: "Enter", keyCode: 13 });
    expect(names(app).sort()).toEqual(["state1", "state2"]);
    expect(app.editorState().selectedBottomResName).toBe("state1");
  }, COLD_TEST_TIMEOUT_MS);

  it("a snapshot cannot rename", async () => {
    await mountTabs({}, { snapshot: true });
    fireEvent.click(screen.getByText("state1", { selector: ".taco-edit-text-body" }));
    expect(screen.queryByDisplayValue("state1")).not.toBeInTheDocument();
  }, COLD_TEST_TIMEOUT_MS);
});
