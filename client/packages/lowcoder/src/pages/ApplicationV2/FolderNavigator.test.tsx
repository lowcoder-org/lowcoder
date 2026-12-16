import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { ALL_APPLICATIONS_URL, buildFolderUrl } from "constants/routesURL";
import { setupUser } from "test/user.test.helpers";
import { useLocation } from "react-router-dom";
import { folderMeta, homeTest, renderHome } from "test/home/home.test.helpers";
import { FolderNavigator } from "./FolderNavigator";

const FOLDERS = [
  folderMeta({ folderId: "f-b", name: "Beta" }),
  folderMeta({ folderId: "f-a", name: "Alpha", subFolders: [folderMeta({ folderId: "f-c", name: "Child", parentFolderId: "f-a" })] }),
];
/** The router's own location: the navigator navigates through `useHistory`, not through the shared `util/history`. */
function LocationProbe() {
  const { pathname } = useLocation();
  return <output data-testid="location">{pathname}</output>;
}

const withFolders = (folders: unknown[]) => ({ ui: { folder: { folders } } }) as never;

/** The titles of the open tree, without the icon file name a row prints. */
const titles = () => Array.from(document.querySelectorAll(".ant-select-tree-title")).map((node) => node.textContent ?? "");
const title = (name: string) => Array.from(document.querySelectorAll(".ant-select-tree-title")).find((node) => node.textContent === name) as HTMLElement;

describe("FolderNavigator", () => {
  homeTest("renders nothing while the store has no folders", () => {
    const { container } = renderHome(<FolderNavigator />, { state: withFolders([]) });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-select")).toBeNull();
  });

  homeTest("lists the root folders under the all-apps root, sorted by name, and finds a nested folder by its name", async () => {
    const user = setupUser();
    renderHome(<FolderNavigator />, { state: withFolders(FOLDERS) });

    await user.click(screen.getByRole("combobox", { name: trans("home.yourFolders") }));
    await waitFor(() => expect(titles()).toEqual([trans("home.allApplications"), "Alpha", "Beta"]));

    await user.type(screen.getByRole("combobox", { name: trans("home.yourFolders") }), "chi");
    await waitFor(() => expect(title("Child")).toBeDefined());
    expect(titles()).not.toContain("Beta");
  });

  homeTest("shows the folder of the page as the current value", async () => {
    renderHome(<FolderNavigator />, { state: withFolders(FOLDERS), route: "/folder/f-b", path: "/folder/:folderId" });
    await waitFor(() => expect(document.querySelector(".ant-select-selection-item")).toHaveTextContent("Beta"));
  });

  homeTest("choosing a folder navigates to it", async () => {
    const user = setupUser();
    renderHome(
      <>
        <FolderNavigator />
        <LocationProbe />
      </>,
      { state: withFolders(FOLDERS) }
    );
    await user.click(screen.getByRole("combobox", { name: trans("home.yourFolders") }));
    await user.type(screen.getByRole("combobox", { name: trans("home.yourFolders") }), "chi");
    await waitFor(() => expect(title("Child")).toBeDefined());

    await user.click(title("Child"));

    expect(screen.getByTestId("location").textContent).toBe(buildFolderUrl("f-c"));
  });

  homeTest("choosing the root navigates to the list of all apps", async () => {
    const user = setupUser();
    renderHome(
      <>
        <FolderNavigator />
        <LocationProbe />
      </>,
      { state: withFolders(FOLDERS), route: "/folder/f-b" }
    );
    await user.click(screen.getByRole("combobox", { name: trans("home.yourFolders") }));
    await waitFor(() => expect(title(trans("home.allApplications"))).toBeDefined());

    await user.click(title(trans("home.allApplications")));

    expect(screen.getByTestId("location").textContent).toBe(ALL_APPLICATIONS_URL);
  });
});
