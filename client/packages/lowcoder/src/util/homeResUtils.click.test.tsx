import { restoreProperty } from "test/teardown.test.helpers";
import { backFolderViewClick, handleAppEditClick, handleAppViewClick, handleFolderViewClick, handleMarketplaceAppViewClick } from "util/homeResUtils";
import history from "util/history";

const APP_ID = "app-9";


describe("home resource click handlers", () => {
  let open: jest.Mock;
  beforeEach(() => {
    restoreProperty(window, "open", Object.getOwnPropertyDescriptor(window, "open"));
    open = jest.fn();
    Object.defineProperty(window, "open", { configurable: true, writable: true, value: open });
  });

  it("opens the editor of an application in a new tab", () => {
    handleAppEditClick({ metaKey: true }, APP_ID);
    expect(open).toHaveBeenCalledWith(`/apps/${APP_ID}/edit`, "_blank");
  });

  it("opens the view of an application in a new tab", () => {
    handleAppViewClick(APP_ID);
    expect(open).toHaveBeenCalledWith(`/apps/${APP_ID}/view`, "_blank");
  });

  it("opens a marketplace app under the local apps for a local marketplace, under the marketplace route otherwise", () => {
    handleMarketplaceAppViewClick(APP_ID, true);
    handleMarketplaceAppViewClick(APP_ID, false);
    handleMarketplaceAppViewClick(APP_ID);
    expect(open.mock.calls).toEqual([
      [`/apps/${APP_ID}/view_marketplace`, "_blank"],
      [`https://app.lowcoder.cloud/apps/${APP_ID}/view_marketplace`, "_blank"],
      [`https://app.lowcoder.cloud/apps/${APP_ID}/view_marketplace`, "_blank"],
    ]);
  });

  it("goes to a folder, and back to a parent path or to all applications", () => {
    const push = jest.spyOn(history, "push").mockImplementation(() => undefined);
    handleFolderViewClick("folder-1");
    expect(push).toHaveBeenLastCalledWith("/folder/folder-1");
    backFolderViewClick("/folder/parent");
    expect(push).toHaveBeenLastCalledWith("/folder/parent");
    backFolderViewClick();
    expect(push).toHaveBeenLastCalledWith("/apps");
  });
});
