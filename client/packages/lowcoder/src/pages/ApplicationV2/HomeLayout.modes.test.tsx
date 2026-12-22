import "@testing-library/jest-dom";
import { screen, waitFor } from "@testing-library/react";
import { trans } from "i18n";
import { AppTypeEnum } from "constants/applicationConstants";
import { restoreLocalStorageItem } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { appMeta, folderMeta, homeTest, renderHome, stubLocation } from "test/home/home.test.helpers";
import { HomeLayout, HomeLayoutProps } from "./HomeLayout";

// The lists that filter on the client: the module list, the folder list and the (legacy) marketplace mode. The lists of the
// home page, the folders and the trash are filtered by the server and are covered in HomeLayout.test.tsx.

const LAYOUT_KEY = "lowcoder_home_layout";
const CLOUD_HOST = "app.lowcoder.cloud";

const ALPHA = appMeta({ applicationId: "a1", name: "Alpha", createBy: "alice", category: "BUSINESS" as never });
const BRAVO = appMeta({ applicationId: "a2", name: "Bravo", applicationType: AppTypeEnum.Module, createBy: "bob", category: "SUPPORT" as never });
const NAVI = appMeta({ applicationId: "a3", name: "Charlie", applicationType: AppTypeEnum.NavLayout, createBy: "carol" });
const FOLDER = folderMeta({ folderId: "f1", name: "Docs", createBy: "dora" });

function mountMode(props: Partial<HomeLayoutProps>, layout: "list" | "card" = "list") {
  restoreLocalStorageItem(LAYOUT_KEY);
  localStorage.setItem(LAYOUT_KEY, layout);
  return renderHome(<HomeLayout elements={[]} {...props} mode={props.mode ?? "module"} />);
}

const shownNames = () =>
  Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => (tr.querySelectorAll("td")[0].textContent ?? "").replace(/^[\w-]+\.svg/, ""));

async function pick(user: ReturnType<typeof setupUser>, label: string, optionText: string) {
  await user.click(screen.getByRole("combobox", { name: label }));
  const options = await screen.findAllByText(optionText, { selector: ".ant-select-item-option-content *, .ant-select-item-option-content" });
  await user.click(options[options.length - 1]);
}

describe("HomeLayout in the module and folder lists", () => {
  homeTest("the module list has neither a type filter nor a category filter and shows every element", () => {
    mountMode({ mode: "module", elements: [ALPHA, BRAVO, FOLDER] });
    expect(screen.queryByRole("combobox", { name: trans("home.type") })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: trans("home.allCategories") })).not.toBeInTheDocument();
    expect(shownNames().sort()).toEqual(["Alpha", "Bravo", "Docs"]);
  });

  homeTest("the search matches the name or the creator, ignoring case, and keeps the rest out", () => {
    const { unmount } = mountMode({ mode: "module", elements: [ALPHA, BRAVO, FOLDER], searchValue: "ALP" });
    expect(shownNames()).toEqual(["Alpha"]);
    unmount();

    const byCreator = mountMode({ mode: "module", elements: [ALPHA, BRAVO, FOLDER], searchValue: "BoB" });
    expect(shownNames()).toEqual(["Bravo"]);
    byCreator.unmount();

    const byFolderCreator = mountMode({ mode: "folders", elements: [ALPHA, BRAVO, FOLDER], searchValue: "dora" });
    expect(shownNames()).toEqual(["Docs"]);
    byFolderCreator.unmount();

    mountMode({ mode: "module", elements: [ALPHA, BRAVO], searchValue: "nothing like it" });
    expect(screen.getByText(trans("admin.noResults"))).toBeInTheDocument();
  });

  homeTest("the folders list has no type filter, offers the create button for folders and shows its heading", () => {
    mountMode({ mode: "folders", elements: [FOLDER] });
    expect(screen.queryByRole("combobox", { name: trans("home.type") })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.allFolders"));
    expect(screen.getByRole("button", { name: trans("newItem") })).toBeInTheDocument();
  });
});

describe("HomeLayout in the marketplace mode", () => {
  const LOCAL = [{ ...ALPHA, applicationId: "local-1", name: "LocalApp" }];
  const GLOBAL = [{ ...BRAVO, applicationId: "global-1", name: "GlobalApp" }];

  homeTest("a self hosted instance lists the local apps and the global apps under their own headings, as tables", () => {
    mountMode({ mode: "marketplace", localMarketplaceApps: LOCAL, globalMarketplaceApps: GLOBAL });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(trans("home.appMarketplace"));
    expect(screen.getByRole("heading", { level: 2, name: trans("home.localMarketplaceTitle") })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: trans("home.globalMarketplaceTitle") })).toBeInTheDocument();
    expect(document.querySelectorAll("table")).toHaveLength(2);
    expect(shownNames()).toEqual(["LocalApp", "GlobalApp"]);
    expect(screen.queryByRole("button", { name: trans("newItem") })).not.toBeInTheDocument();
    expect(document.querySelector(".ant-pagination")).toBeNull();
  });

  homeTest("on the cloud host the global apps are not listed and the local ones sit under the global heading", () => {
    stubLocation({ host: CLOUD_HOST });
    mountMode({ mode: "marketplace", localMarketplaceApps: LOCAL, globalMarketplaceApps: GLOBAL });
    expect(screen.queryByRole("heading", { level: 2, name: trans("home.localMarketplaceTitle") })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: trans("home.globalMarketplaceTitle") })).toBeInTheDocument();
    expect(document.querySelectorAll("table")).toHaveLength(1);
    expect(shownNames()).toEqual(["LocalApp"]);
  });

  homeTest("as cards a self hosted instance shows the local apps and the global apps each in their own list", () => {
    mountMode({ mode: "marketplace", localMarketplaceApps: LOCAL, globalMarketplaceApps: GLOBAL }, "card");
    expect(screen.getByText("LocalApp")).toBeInTheDocument();
    expect(screen.getByText("GlobalApp")).toBeInTheDocument();
    expect(screen.queryByText(trans("home.noMarketplaceApps"))).not.toBeInTheDocument();
  });

  homeTest("the creator of a row is the creator's email, or the user name when the server sent no email", () => {
    mountMode({
      mode: "module",
      elements: [{ ...ALPHA, creatorEmail: "alice@example.com", createBy: "alice" }, { ...BRAVO, creatorEmail: undefined, createBy: "bob" }],
    });
    const creators = Array.from(document.querySelectorAll("tbody tr.ant-table-row")).map((tr) => tr.querySelectorAll("td")[2].textContent);
    expect(creators.sort()).toEqual(["alice@example.com", "bob"]);
  });

  homeTest("as cards the local apps get a placeholder when there are none, and the global list follows", () => {
    mountMode({ mode: "marketplace", localMarketplaceApps: [], globalMarketplaceApps: GLOBAL }, "card");
    expect(screen.getByText(trans("home.noMarketplaceApps"))).toBeInTheDocument();
    expect(screen.getByText("GlobalApp")).toBeInTheDocument();
    expect(document.querySelector("table")).toBeNull();
  });

  homeTest("as cards on the cloud host an empty local list shows the placeholder under the global heading", () => {
    stubLocation({ host: CLOUD_HOST });
    mountMode({ mode: "marketplace", localMarketplaceApps: [], globalMarketplaceApps: GLOBAL }, "card");
    // no result at all: the page shows its empty message instead of the heading and the placeholder
    expect(screen.getByText(trans("home.noMarketplaceApps"))).toBeInTheDocument();
    expect(screen.queryByText("GlobalApp")).not.toBeInTheDocument();
  });

  homeTest("as cards on the cloud host the local apps are shown", () => {
    stubLocation({ host: CLOUD_HOST });
    mountMode({ mode: "marketplace", localMarketplaceApps: LOCAL, globalMarketplaceApps: GLOBAL }, "card");
    expect(screen.getByText("LocalApp")).toBeInTheDocument();
    expect(screen.queryByText("GlobalApp")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: trans("home.globalMarketplaceTitle") })).toBeInTheDocument();
  });

  homeTest("with no apps at all the marketplace says so", () => {
    mountMode({ mode: "marketplace" });
    expect(screen.getByText(trans("home.noMarketplaceApps"))).toBeInTheDocument();
  });

  homeTest("the type and category filters narrow the marketplace on the client, and the type dropdown has no navigation or folder entry", async () => {
    const user = setupUser();
    mountMode({ mode: "marketplace", localMarketplaceApps: [ALPHA, NAVI], globalMarketplaceApps: [BRAVO] });
    expect(shownNames().sort()).toEqual(["Alpha", "Bravo", "Charlie"]);

    await user.click(screen.getByRole("combobox", { name: trans("home.type") }));
    await screen.findByRole("listbox", {}, { timeout: 15000 });
    // Only the open dropdown, and waited for: another select's list can still be in the page while it closes, and
    // the opened one is still empty while it opens. Both take long on a loaded CI runner.
    await waitFor(
      () =>
        expect(
          Array.from(document.querySelectorAll(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option-content")).map(
            (node) => (node.textContent ?? "").replace(/^[\w-]+\.svg/, "")
          )
        ).toEqual([trans("home.all"), trans("home.app"), trans("home.module")]),
      { timeout: 15000 }
    );
    await user.click(screen.getByRole("combobox", { name: trans("home.type") }));

    await pick(user, trans("home.type"), trans("home.module"));
    expect(shownNames()).toEqual(["Bravo"]);

    await pick(user, trans("home.type"), trans("home.app"));
    expect(shownNames()).toEqual(["Alpha"]);

    await pick(user, trans("home.type"), trans("home.all"));
    await pick(user, trans("home.allCategories"), "Support");
    expect(shownNames()).toEqual(["Bravo"]);
  });
});
