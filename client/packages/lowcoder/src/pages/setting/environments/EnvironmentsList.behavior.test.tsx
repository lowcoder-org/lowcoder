import { screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { trans } from "i18n";
import { buildEnvironmentId } from "@lowcoder-ee/constants/routesURL";
import { rejection, stubAxios } from "test/httpBoundary.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  componentTest,
  makeEnvironment,
  renderEnvironmentsPage,
  silenceConsole,
} from "test/environments/environments.test.helpers";
import { SECRET_MARKER, timeoutAxiosError } from "api/datasourceFailureFixtures";
import EnvironmentsList from "./EnvironmentsList";

// EnvironmentsList.test.tsx (mocked children) covers the secret-free logging of a failed create; this file renders the page
// with the real table, modal and store.

const ENVIRONMENTS_URL = "/api/plugins/enterprise/environments";
const label = (key: string, params?: Record<string, string | number>) => trans(key, params);

// deliberately not in display order: licensed and unlicensed groups are interleaved and each group is out of name order
const ENVIRONMENTS = [
  makeEnvironment({ environmentId: "e-untyped", environmentName: "Zeta untyped", environmentType: undefined, isLicensed: true }),
  makeEnvironment({ environmentId: "e-locked-b", environmentName: "Beta locked", environmentType: "TEST", isLicensed: false, licenseStatus: "unlicensed" }),
  makeEnvironment({ environmentId: "e-prod", environmentName: "Prod main", environmentType: "PROD", isLicensed: true, environmentFrontendUrl: "https://prod.example.com" }),
  makeEnvironment({ environmentId: "e-sand", environmentName: "Sandbox", environmentType: "sandbox", isLicensed: true }),
  makeEnvironment({ environmentId: "e-locked-a", environmentName: "Aardvark locked", environmentType: "TEST", isLicensed: false, licenseStatus: "unlicensed" }),
  makeEnvironment({ environmentId: "e-pre", environmentName: "Gamma", environmentType: "PREPROD", isLicensed: true }),
  makeEnvironment({ environmentId: "e-dev", environmentName: "Dev one", environmentType: "DEV", isLicensed: true }),
];

/** Shows the router's current path, so that a navigation by `useHistory().push` can be read. */
function LocationProbe() {
  return <span data-testid="location">{useLocation().pathname}</span>;
}

const renderList = (options: Parameters<typeof renderEnvironmentsPage>[1] = { environments: ENVIRONMENTS }) =>
  renderEnvironmentsPage(
    <>
      <EnvironmentsList />
      <LocationProbe />
    </>,
    options
  );

/** Names of the environment cards in the order they are drawn. */
const cardNames = () => Array.from(document.querySelectorAll(".environments-grid .ant-card-body h5")).map((title) => title.textContent);
const statCard = (title: string) => screen.getByText(title, { selector: "div" }).closest(".ant-card") as HTMLElement;

describe("EnvironmentsList", () => {
  componentTest("shows the title and one count card per environment type, the known stages first in their fixed order", () => {
    renderList();

    expect(screen.getByText(label("environments.title"))).toBeInTheDocument();
    const titles = screen.getAllByText(/ Environments$/, { selector: "div" }).map((title) => title.textContent);
    // PROD, PREPROD, then TEST (three: two TEST environments and the untyped one), DEV, then the unknown type
    expect(titles).toEqual(["PROD", "PREPROD", "TEST", "DEV", "SANDBOX"].map((type) => label("environments.environmentsTypeLabel", { type })));
  });

  componentTest("unknown environment types are listed after the known ones, alphabetically", () => {
    renderList({
      environments: [
        makeEnvironment({ environmentId: "1", environmentType: "zeta" }),
        makeEnvironment({ environmentId: "2", environmentType: "alpha" }),
        makeEnvironment({ environmentId: "3", environmentType: "DEV" }),
        makeEnvironment({ environmentId: "4", environmentType: "mid" }),
        makeEnvironment({ environmentId: "5", environmentType: "PREPROD" }),
      ],
    });

    const titles = screen.getAllByText(/ Environments$/, { selector: "div" }).map((title) => title.textContent);
    expect(titles).toEqual(["PREPROD", "DEV", "ALPHA", "MID", "ZETA"].map((type) => label("environments.environmentsTypeLabel", { type })));
  });

  componentTest("environments without name or URL are still searchable by id and sorted without error", async () => {
    const user = setupUser();
    renderList({
      environments: [
        makeEnvironment({ environmentId: "nameless-1", environmentName: undefined, environmentFrontendUrl: undefined }),
        makeEnvironment({ environmentId: "nameless-2", environmentName: undefined, environmentFrontendUrl: undefined }),
        makeEnvironment({ environmentId: "named", environmentName: "Named" }),
      ],
    });
    expect(screen.getAllByText(label("environments.unnamedEnvironment"))).toHaveLength(2);

    await user.type(screen.getByPlaceholderText(label("environments.search")), "nameless-2");

    expect(screen.getAllByText(label("environments.unnamedEnvironment"))).toHaveLength(1);
    expect(screen.queryByText("Named")).not.toBeInTheDocument();
  });

  componentTest("an environment without a type is counted as TEST", () => {
    renderList();

    const testCard = statCard(label("environments.environmentsTypeLabel", { type: "TEST" }));
    expect(within(testCard).getByText("3")).toBeInTheDocument();
  });

  componentTest("lists licensed environments first, each group by name", () => {
    renderList();

    expect(cardNames()).toEqual(["Dev one", "Gamma", "Prod main", "Sandbox", "Zeta untyped", "Aardvark locked", "Beta locked"]);
  });

  componentTest("a card click opens the environment page", async () => {
    const user = setupUser();
    renderList();
    expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/);

    await user.click(screen.getByText("Prod main"));

    expect(screen.getByTestId("location")).toHaveTextContent(buildEnvironmentId("e-prod"));
  });

  describe("search", () => {
    componentTest("filters by name, case-insensitively", async () => {
      const user = setupUser();
      renderList();

      await user.type(screen.getByPlaceholderText(label("environments.search")), "SAND");

      expect(cardNames()).toEqual(["Sandbox"]);
    });

    componentTest("filters by frontend URL, by id and by type", async () => {
      const user = setupUser();
      renderList();
      const search = screen.getByPlaceholderText(label("environments.search"));

      await user.type(search, "prod.example");
      expect(cardNames()).toEqual(["Prod main"]);
      await user.clear(search);
      await user.type(search, "e-locked-a");
      expect(cardNames()).toEqual(["Aardvark locked"]);
      await user.clear(search);
      // "preprod" is the type of "Gamma" and appears in no name, id or URL
      await user.type(search, "preprod");
      expect(cardNames()).toEqual(["Gamma"]);
    });

    componentTest("a search without a match shows the no-match message with the text", async () => {
      const user = setupUser();
      renderList();

      await user.type(screen.getByPlaceholderText(label("environments.search")), "zzz");

      expect(await screen.findByText(label("environments.noEnvironmentsFoundMatching", { searchText: "zzz" }))).toBeInTheDocument();
      expect(screen.queryByText(label("environments.noEnvironmentsFound"))).not.toBeInTheDocument();
    });
  });

  describe("empty and failing states", () => {
    componentTest("no environments shows the empty message and no table", () => {
      renderList({ environments: [] });

      expect(screen.getByText(label("environments.noEnvironmentsFound"))).toBeInTheDocument();
      expect(document.querySelector(".environments-grid")).not.toBeInTheDocument();
    });

    componentTest("an error shows the alert with its text and no empty message", () => {
      renderList({ environments: [], environmentsError: "backend unreachable" });

      expect(screen.getByText(label("environments.errorLoadingEnvironments"))).toBeInTheDocument();
      expect(screen.getByText("backend unreachable")).toBeInTheDocument();
      expect(screen.queryByText(label("environments.noEnvironmentsFound"))).not.toBeInTheDocument();
    });

    componentTest("while loading no empty message is shown", () => {
      renderList({ environments: [], environmentsLoading: true });

      expect(screen.queryByText(label("environments.noEnvironmentsFound"))).not.toBeInTheDocument();
    });
  });

  componentTest("the refresh button asks the store to load the environments again", async () => {
    const user = setupUser();
    const view = renderList();
    expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(false);

    await user.click(screen.getByRole("button", { name: new RegExp(label("environments.refresh")) }));

    // the FETCH_ENVIRONMENTS action is what the saga listens for; no saga runs in this render
    expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(true);
  });

  describe("adding an environment", () => {
    const openModal = async (user: ReturnType<typeof setupUser>) => {
      await user.click(screen.getByRole("button", { name: new RegExp(label("environments.addEnvironment")) }));
      return screen.findByRole("dialog");
    };

    componentTest("saving posts the new environment, announces it, refreshes the list and closes the dialog", async () => {
      const user = setupUser();
      const http = stubAxios({ post: { [ENVIRONMENTS_URL]: makeEnvironment({ environmentId: "new" }) } });
      const view = renderList();
      const dialog = await openModal(user);

      await user.type(within(dialog).getByLabelText(label("environments.modal_environmentName")), "Brand new");
      await user.click(within(dialog).getByRole("button", { name: label("environments.modal_createEnvironment") }));

      await waitFor(() => expect(http.callsTo("post", ENVIRONMENTS_URL)).toHaveLength(1));
      expect(JSON.parse(String(http.callsTo("post", ENVIRONMENTS_URL)[0].body)).environment_name).toBe("Brand new");
      await waitFor(() => expect(view.messages.success).toHaveBeenCalledWith(label("environments.services_environments_environmentCreatedSuccessfully")));
      await waitFor(() => expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(true));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    componentTest("a failing create keeps the dialog open and logs only the loggable parts of the error", async () => {
      const user = setupUser();
      stubAxios({ post: { [ENVIRONMENTS_URL]: rejection(timeoutAxiosError()) } });
      const log = silenceConsole("error");
      const view = renderList();
      const dialog = await openModal(user);

      await user.type(within(dialog).getByLabelText(label("environments.modal_environmentName")), "Brand new");
      await user.click(within(dialog).getByRole("button", { name: label("environments.modal_createEnvironment") }));

      await waitFor(() => expect(log).toHaveBeenCalledWith("Failed to create environment:", expect.anything()));
      expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET_MARKER);
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(view.store.getState().ui.enterprise.environmentsLoading).toBe(false);
    });

    componentTest("cancel closes the dialog without a request", async () => {
      const user = setupUser();
      const http = stubAxios({});
      renderList();
      const dialog = await openModal(user);

      await user.click(within(dialog).getByRole("button", { name: label("environments.modal_cancel") }));

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(http.calls()).toEqual([]);
    });
  });
});
