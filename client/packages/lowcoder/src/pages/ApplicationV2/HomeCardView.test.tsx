import "@testing-library/jest-dom";
import { screen, waitFor, within } from "@testing-library/react";
import { trans } from "i18n";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { APPLICATION_MARKETPLACE_VIEW_URL, APPLICATION_VIEW_URL } from "constants/routesURL";
import { HomeResTypeEnum } from "types/homeRes";
import { setupUser } from "test/user.test.helpers";
import { homeTest, renderHome, spyHistory, spyWindowOpen } from "test/home/home.test.helpers";
import { HomeCardView } from "./HomeCardView";
import { MarketplaceResCard } from "./MarketplaceResCard";
import { HomeRes } from "./HomeLayout";

const DESCRIPTION_LIMIT = 150;
const OLD_TIMESTAMP = 1_600_000_000_000;

const res = (id: string, overrides: Partial<HomeRes> = {}): HomeRes => ({
  key: id,
  id,
  name: `name-${id}`,
  type: HomeResTypeEnum.Application,
  creator: `creator-${id}`,
  lastModifyTime: OLD_TIMESTAMP,
  isEditable: false,
  isManageable: false,
  isDeletable: false,
  ...overrides,
});

const cardOf = (text: string) => screen.getByText(text).closest('[role="button"]') as HTMLElement;

describe("HomeCardView", () => {
  homeTest("draws a card per resource, a marketplace resource as a marketplace card with only a view button", () => {
    renderHome(<HomeCardView resources={[res("a", { isEditable: true }), res("m", { isMarketplace: true })]} setModify={jest.fn()} modify={false} />);
    expect(screen.getByText("name-a")).toBeInTheDocument();
    expect(screen.getByText("name-m")).toBeInTheDocument();
    // the app card has the options menu next to the view button, the marketplace card has the view button only
    const appCard = screen.getByText("name-a").closest("div[class]")!.parentElement!.parentElement!;
    expect(within(appCard).getAllByRole("button", { name: trans("view") })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: trans("view") })).toHaveLength(2);
    expect(document.querySelectorAll("svg").length).toBeGreaterThan(2);
  });

  homeTest("inside a folder the first card leads to the parent, outside it there is none", async () => {
    const { push } = spyHistory();
    const user = setupUser();
    const { unmount } = renderHome(
      <HomeCardView resources={[res("a")]} mode="folder" parentPath="/folder/up" parentLabel="Up" setModify={jest.fn()} modify={false} />
    );
    await user.click(screen.getByText("Up"));
    expect(push).toHaveBeenCalledWith("/folder/up");
    unmount();

    renderHome(<HomeCardView resources={[res("a")]} mode="view" parentLabel="Up" setModify={jest.fn()} modify={false} />);
    expect(screen.queryByText("Up")).not.toBeInTheDocument();
  });

  homeTest("choosing Move on a card opens the move dialog for that resource and loads the folder hierarchy", async () => {
    const user = setupUser();
    const { actionsOfType } = renderHome(
      <HomeCardView resources={[res("a", { isManageable: true }), res("b", { isManageable: true })]} setModify={jest.fn()} modify={false} />
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    const second = screen.getByText("name-b").closest('[role="button"]')!.parentElement!;
    await user.click(Array.from(second.querySelectorAll("svg")).pop()!);
    await user.click(await screen.findByText(trans("home.moveToFolder")));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(trans("home.moveToFolderSubTitle", { name: "name-b" }))).toBeInTheDocument();
    expect(actionsOfType(ReduxActionTypes.FETCH_FOLDER_ELEMENTS_INIT)).toHaveLength(1);
  });
});

describe("HomeCardView move dialog", () => {
  homeTest("cancelling the move dialog closes it, and the next move starts from its own card", async () => {
    const user = setupUser();
    renderHome(<HomeCardView resources={[res("a", { isManageable: true }), res("b", { isManageable: true })]} setModify={jest.fn()} modify={false} />);
    const optionsOf = (name: string) => Array.from(screen.getByText(name).closest('[role="button"]')!.parentElement!.querySelectorAll("svg")).pop()!;

    await user.click(optionsOf("name-a"));
    await user.click(await screen.findByText(trans("home.moveToFolder")));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: trans("cancel") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(optionsOf("name-b"));
    // the menu of the first row is still in the page, hidden: the newest one is the open one
    await user.click((await screen.findAllByText(trans("home.moveToFolder"))).pop()!);
    expect(await screen.findByText(trans("home.moveToFolderSubTitle", { name: "name-b" }))).toBeInTheDocument();
  });
});

describe("MarketplaceResCard", () => {
  homeTest("shows the title in preference to the name, the creator and a cut description", () => {
    const long = "x".repeat(DESCRIPTION_LIMIT + 5);
    renderHome(<MarketplaceResCard res={res("m", { title: "Shown title", description: long, isMarketplace: true })} />);
    expect(screen.getByText("Shown title")).toBeInTheDocument();
    expect(screen.queryByText("name-m")).not.toBeInTheDocument();
    expect(screen.getByText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} by creator-m$/)).toBeInTheDocument();
    expect(screen.getByText(`${"x".repeat(DESCRIPTION_LIMIT)}...`)).toHaveAttribute("title", long);
  });

  homeTest("falls back to the name, shows a short description whole and none when it is missing", () => {
    const withDescription = renderHome(<MarketplaceResCard res={res("m", { description: "short", isMarketplace: true })} />);
    expect(screen.getByText("name-m")).toBeInTheDocument();
    expect(screen.getByText("short")).toBeInTheDocument();
    // the creator line and the description are the two titled lines of the card
    expect(withDescription.container.querySelectorAll("div[title]")).toHaveLength(2);
    withDescription.unmount();

    const without = renderHome(<MarketplaceResCard res={res("n", { isMarketplace: true })} />);
    expect(without.container.querySelectorAll("div[title]")).toHaveLength(1);
  });

  homeTest("renders nothing for an unknown resource type", () => {
    renderHome(<MarketplaceResCard res={res("m", { type: 99 as unknown as HomeResTypeEnum })} />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  homeTest("opening a card or its view button goes to the marketplace address, or to the local viewer for a local app", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    const { unmount } = renderHome(<MarketplaceResCard res={res("c", { isMarketplace: true })} />);
    await user.click(cardOf("name-c"));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_MARKETPLACE_VIEW_URL("c", "view_marketplace"), "_blank");
    await user.click(screen.getByRole("button", { name: trans("view") }));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_MARKETPLACE_VIEW_URL("c", "view_marketplace"), "_blank");
    expect(open).toHaveBeenCalledTimes(2);
    unmount();

    renderHome(<MarketplaceResCard res={res("l", { isMarketplace: true, isLocalMarketplace: true })} />);
    await user.click(cardOf("name-l"));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL("l", "view_marketplace"), "_blank");
    await user.click(screen.getByRole("button", { name: trans("view") }));
    expect(open).toHaveBeenLastCalledWith(APPLICATION_VIEW_URL("l", "view_marketplace"), "_blank");
  });

  homeTest("the card body also opens with Enter or Space, and a card that is not a marketplace resource does nothing on click", async () => {
    const open = spyWindowOpen();
    const user = setupUser();
    const { unmount } = renderHome(<MarketplaceResCard res={res("c", { isMarketplace: true })} />);
    cardOf("name-c").focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    await user.keyboard("q");
    expect(open).toHaveBeenCalledTimes(2);
    unmount();

    open.mockClear();
    renderHome(<MarketplaceResCard res={res("p")} />);
    await user.click(cardOf("name-p"));
    expect(open).not.toHaveBeenCalled();
  });
});
