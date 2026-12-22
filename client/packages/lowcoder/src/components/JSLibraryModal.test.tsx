import { act, screen, waitFor } from "@testing-library/react";
import { default as App } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { PUBLIC_APP_ID } from "@lowcoder-ee/constants/publicApp";
import { jsLibrarySagas } from "redux/sagas/jsLibrarySagas";
import { stubMatchMedia } from "test/browser.test.helpers";
import { stubApi } from "test/httpBoundary.test.helpers";
import { renderPage } from "test/pageHarness.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { JSLibraryModal } from "./JSLibraryModal";

const RECOMMENDS_URL = "/misc/js-library/recommendations";
const TRIGGER = "open the library dialog";
const VALID_URL = "https://cdn.example.com/lib.min.js";
const URL_PLACEHOLDER = "https://cdn.example.com/example.min.js";
const RECOMMENDED = [
  { name: "lodash", latestVersion: "4.0.0", downloadUrl: "https://cdn.example.com/lodash.js", homepage: "https://lodash.com", description: "Utilities" },
  { name: "dayjs", latestVersion: "1.0.0", downloadUrl: "https://cdn.example.com/dayjs.js", description: "Dates" },
];

type Overrides = Partial<Parameters<typeof JSLibraryModal>[0]>;

function props(overrides: Overrides = {}) {
  return {
    trigger: <span>{TRIGGER}</span>,
    runInHost: true,
    onCheck: jest.fn(() => true),
    onLoad: jest.fn(() => Promise.resolve()),
    onSuccess: jest.fn(),
    ...overrides,
  };
}

function mount(overrides: Overrides = {}, options: { recommends?: unknown; preloadedState?: any } = {}) {
  const http = stubApi(
    options.recommends === undefined ? {} : { get: { [RECOMMENDS_URL]: { success: true, data: options.recommends } } }
  );
  const p = props(overrides);
  const rendered = renderPage(
    <App>
      <GlobalInstances />
      <JSLibraryModal {...p} />
    </App>,
    { sagas: [jsLibrarySagas], preloadedState: options.preloadedState ?? { ui: { application: { currentApplication: { applicationId: "app-1" } } } } }
  );
  return { ...rendered, p, http, user: setupUser() };
}

async function openModal(user: ReturnType<typeof setupUser>) {
  await user.click(screen.getByText(TRIGGER));
  return screen.findByPlaceholderText(URL_PLACEHOLDER);
}

describe("[JSLibraryModal]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("renders only the trigger until it is clicked", async () => {
    const { user } = mount({}, { recommends: [] });
    expect(screen.queryByPlaceholderText(URL_PLACEHOLDER)).not.toBeInTheDocument();
    expect(await openModal(user)).toBeInTheDocument();
    expect(screen.getByText("JavaScript Library")).toBeInTheDocument();
  });

  it("does not pass clicks on the trigger or the dialog on to a parent", async () => {
    const parentClick = jest.fn();
    stubApi({ get: { [RECOMMENDS_URL]: { success: true, data: [] } } });
    const p = props();
    renderPage(
      <App>
        <GlobalInstances />
        <div onClick={parentClick}>
          <button>sibling</button>
          <JSLibraryModal {...p} />
        </div>
      </App>,
      { sagas: [jsLibrarySagas] }
    );
    const user = setupUser();
    await user.click(screen.getByText("sibling"));
    expect(parentClick).toHaveBeenCalledTimes(1);
    parentClick.mockClear();

    const input = await openModal(user);
    await user.click(input);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("requests the recommended libraries once and shows them with their documentation link", async () => {
    const { user, http } = mount({}, { recommends: RECOMMENDED });
    await openModal(user);
    expect(await screen.findByText("Recommended")).toBeInTheDocument();
    expect(http.callsTo("get", RECOMMENDS_URL)).toHaveLength(1);
    expect(screen.getByText("lodash")).toBeInTheDocument();
    expect(screen.getByText("Dates")).toBeInTheDocument();
    // only the library with a homepage has a documentation icon
    expect(screen.getAllByText("icon-tutorial-bold.svg")).toHaveLength(1);
  });

  it("opens the documentation of a recommended library in a new tab", async () => {
    const open = jest.spyOn(window, "open").mockImplementation(() => null);
    registerRestorer(() => open.mockRestore());
    const { user } = mount({}, { recommends: RECOMMENDED });
    await openModal(user);
    await user.click(await screen.findByText("icon-tutorial-bold.svg"));
    expect(open).toHaveBeenCalledWith("https://lodash.com", "_blank");
  });

  it("requests no recommendations in the public application", () => {
    const { http } = mount(
      {},
      { preloadedState: { ui: { application: { currentApplication: { applicationId: PUBLIC_APP_ID } } } } }
    );
    expect(http.calls()).toEqual([]);
  });

  it("shows no recommended section when there are none", async () => {
    const { user } = mount({}, { recommends: [] });
    await openModal(user);
    expect(screen.queryByText("Recommended")).not.toBeInTheDocument();
  });

  it("flags an address that is not a url and disables adding", async () => {
    const { user, p } = mount({}, { recommends: [] });
    await user.type(await openModal(user), "not a url");
    // the input reports its text after a debounce
    expect(await screen.findByText("Invalid URL")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add New" })).toBeDisabled();
    expect(p.onCheck).not.toHaveBeenCalled();
  });

  it("flags a library that is already there", async () => {
    const { user, p } = mount({ onCheck: jest.fn(() => false) }, { recommends: [] });
    await user.type(await openModal(user), VALID_URL);
    expect(await screen.findByText("JavaScript Library Already Exists")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add New" })).toBeDisabled();
    expect(p.onCheck).toHaveBeenLastCalledWith(VALID_URL);
  });

  it("clears the error once the address is valid or empty", async () => {
    const { user } = mount({}, { recommends: [] });
    const input = await openModal(user);
    await user.type(input, "nope");
    expect(await screen.findByText("Invalid URL")).toBeInTheDocument();
    await user.clear(input);
    await waitFor(() => expect(screen.queryByText("Invalid URL")).not.toBeInTheDocument());
    await user.type(input, VALID_URL);
    await waitFor(() => expect(input).toHaveValue(VALID_URL));
    expect(screen.queryByText("Invalid URL")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add New" })).toBeEnabled();
  });

  it("installs the trimmed url, reports the success and closes the dialog", async () => {
    const { user, p } = mount({}, { recommends: [] });
    await user.type(await openModal(user), `  ${VALID_URL}  `);
    // the input reports its text after a debounce: the modal has the address once it asked whether the library is there
    await waitFor(() => expect(p.onCheck).toHaveBeenLastCalledWith(VALID_URL));
    await user.click(screen.getByRole("button", { name: "Add New" }));
    await waitFor(() => expect(p.onSuccess).toHaveBeenCalledWith(VALID_URL));
    expect(p.onLoad).toHaveBeenCalledWith(VALID_URL);
    expect(await screen.findByText("JavaScript Library Installed Successfully")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByPlaceholderText(URL_PLACEHOLDER)).not.toBeInTheDocument());
  });

  it("shows a loading button while the library is installed", async () => {
    let finish!: () => void;
    const onLoad = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { user, p } = mount({ onLoad }, { recommends: [] });
    await user.type(await openModal(user), VALID_URL);
    // the input reports its text after a debounce: the modal has the address once it asked whether the library is there
    await waitFor(() => expect(p.onCheck).toHaveBeenLastCalledWith(VALID_URL));
    await user.click(screen.getByRole("button", { name: "Add New" }));
    // a loading button hides its text visually, so it is found through the text
    expect(onLoad).toHaveBeenCalledWith(VALID_URL);
    expect(screen.getByText("Add New").closest("button")).toHaveClass("ant-btn-loading");
    expect(p.onSuccess).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(p.onSuccess).toHaveBeenCalledTimes(1));
  });

  it("shows the message of a failed installation of a self hosted instance and can dismiss it", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    registerRestorer(() => warn.mockRestore());
    const onLoad = jest.fn(() => Promise.reject(new Error("script crashed")));
    const { user, p } = mount({ onLoad, runInHost: true }, { recommends: [] });
    await user.type(await openModal(user), VALID_URL);
    // the input reports its text after a debounce: the modal has the address once it asked whether the library is there
    await waitFor(() => expect(p.onCheck).toHaveBeenLastCalledWith(VALID_URL));
    await user.click(screen.getByRole("button", { name: "Add New" }));
    expect(await screen.findByText("JavaScript Library Installation Failed")).toBeInTheDocument();
    expect(onLoad).toHaveBeenCalledWith(VALID_URL);
    expect(screen.getByText("script crashed")).toBeInTheDocument();
    expect(p.onSuccess).not.toHaveBeenCalled();

    await user.click(screen.getByText("icon-calendar-delete.svg"));
    expect(screen.queryByText("JavaScript Library Installation Failed")).not.toBeInTheDocument();
  });

  it("explains a failed installation in the cloud with the sandbox hint", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    registerRestorer(() => warn.mockRestore());
    const onLoad = jest.fn(() => Promise.reject(new Error("blocked")));
    const { user, p } = mount({ onLoad, runInHost: false }, { recommends: [] });
    await user.type(await openModal(user), VALID_URL);
    // the input reports its text after a debounce: the modal has the address once it asked whether the library is there
    await waitFor(() => expect(p.onCheck).toHaveBeenLastCalledWith(VALID_URL));
    await user.click(screen.getByRole("button", { name: "Add New" }));
    expect(await screen.findByText("JavaScript Library Installation Failed")).toBeInTheDocument();
    expect(onLoad).toHaveBeenCalledWith(VALID_URL);
    expect(screen.getByText(/Perhaps the Library is Not Available in the Sandbox/)).toHaveTextContent("blocked");
  });

  it("removes an earlier installation error when the next installation starts", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    registerRestorer(() => warn.mockRestore());
    const onLoad = jest
      .fn<Promise<void>, [string]>()
      .mockRejectedValueOnce(new Error("first failure"))
      .mockResolvedValueOnce(undefined);
    const { user, p } = mount({ onLoad }, { recommends: [] });
    await user.type(await openModal(user), VALID_URL);
    // the input reports its text after a debounce: the modal has the address once it asked whether the library is there
    await waitFor(() => expect(p.onCheck).toHaveBeenLastCalledWith(VALID_URL));
    await user.click(screen.getByRole("button", { name: "Add New" }));
    expect(await screen.findByText("first failure")).toBeInTheDocument();
    expect(onLoad).toHaveBeenNthCalledWith(1, VALID_URL);
    await user.click(screen.getByRole("button", { name: "Add New" }));
    await waitFor(() => expect(p.onSuccess).toHaveBeenCalledWith(VALID_URL));
    expect(screen.queryByText("first failure")).not.toBeInTheDocument();
  });

  it("starts from an empty form after the dialog was closed and opened again", async () => {
    const { user } = mount({}, { recommends: [] });
    const input = await openModal(user);
    await user.type(input, "nope");
    await user.click(screen.getByText("icon-close.svg"));
    await waitFor(() => expect(screen.queryByPlaceholderText(URL_PLACEHOLDER)).not.toBeInTheDocument());
    expect(await openModal(user)).toHaveValue("");
    expect(screen.queryByText("Invalid URL")).not.toBeInTheDocument();
  });
});

describe("[JSLibraryModal recommended library card]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("installs a recommended library from its download icon and reports the url", async () => {
    const { user, p } = mount({}, { recommends: RECOMMENDED });
    await openModal(user);
    await user.click((await screen.findAllByText("icon-download-bold.svg"))[1]);
    await waitFor(() => expect(p.onSuccess).toHaveBeenCalledWith(RECOMMENDED[1].downloadUrl));
    expect(p.onLoad).toHaveBeenCalledWith(RECOMMENDED[1].downloadUrl);
  });

  it("shows the installed mark instead of the download icon for a library that is already there", async () => {
    const onCheck = jest.fn((url: string) => url !== RECOMMENDED[0].downloadUrl);
    const { user } = mount({ onCheck }, { recommends: RECOMMENDED });
    await openModal(user);
    expect(await screen.findAllByText("icon-downloaded.svg")).toHaveLength(1);
    expect(screen.getAllByText("icon-download-bold.svg")).toHaveLength(1);
  });

  it("shows a spinner while a recommended library installs and the download icon again after an error", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    registerRestorer(() => warn.mockRestore());
    let fail!: (e: Error) => void;
    const onLoad = jest.fn(() => new Promise<void>((_, reject) => (fail = reject)));
    const { user } = mount({ onLoad, runInHost: true }, { recommends: RECOMMENDED });
    await openModal(user);
    await user.click((await screen.findAllByText("icon-download-bold.svg"))[0]);
    expect(document.querySelector(".ant-spin")).toBeInTheDocument();
    expect(screen.getAllByText("icon-download-bold.svg")).toHaveLength(1);
    await act(async () => fail(new Error("no network")));
    expect(await screen.findByText("no network")).toBeInTheDocument();
    expect(document.querySelector(".ant-spin")).not.toBeInTheDocument();
    expect(screen.getAllByText("icon-download-bold.svg")).toHaveLength(2);
  });

  it("marks a recommended library as installed and drops its spinner once the check reports it", async () => {
    let installed = false;
    const onCheck = jest.fn(() => !installed);
    const onLoad = jest.fn(() => {
      installed = true;
      return Promise.resolve();
    });
    const { user, p } = mount({ onCheck, onLoad }, { recommends: [RECOMMENDED[1]] });
    await openModal(user);
    await user.click(await screen.findByText("icon-download-bold.svg"));
    await waitFor(() => expect(p.onSuccess).toHaveBeenCalled());
    expect(await screen.findByText("icon-downloaded.svg")).toBeInTheDocument();
    expect(screen.queryByText("icon-download-bold.svg")).not.toBeInTheDocument();
    await waitFor(() => expect(document.querySelector(".ant-spin")).not.toBeInTheDocument());
  });
});
