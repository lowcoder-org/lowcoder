import { mountComp } from "test/compHarness.test.helpers";
import { render, screen } from "@testing-library/react";
import { LayoutActionComp } from "comps/comps/layout/layoutActionComp";
import { setupUser } from "test/user.test.helpers";
import { renderEditorPanel, spyHistoryPush, spyWindowOpen } from "test/modulesNav/modulesNav.test.helpers";
import { trans } from "i18n";

const TARGET_URL = "/apps/app2/view/0";
const EXTERNAL_URL = "https://example.test/page";

const openApp = (value: object = {}) => ({ compType: "openApp", comp: { app: { appId: "app2" }, ...value } });
const openUrl = (value: object = {}) => ({ compType: "openURL", comp: { url: EXTERNAL_URL, newTab: false, ...value } });

describe("LayoutActionComp.act", () => {
  it("pushes the url of the page with the query and the hash parameters of an app action", async () => {
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    const { comp } = await mountComp(
      LayoutActionComp,
      openApp({
        queryParam: [{ key: "tab", value: "2" }, { key: "", value: "dropped" }, { key: "q", value: "a b" }],
        hashParam: [{ key: "section", value: "top" }],
      })
    );

    comp().act(TARGET_URL);

    console.log("[layoutActionComp] pushed", push.mock.calls);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(`${TARGET_URL}?tab=2&q=a+b#section=top`);
    expect(open).not.toHaveBeenCalled();
  });

  it("adds the query only, or the hash only, when the other list is empty", async () => {
    const push = spyHistoryPush();
    const queryOnly = await mountComp(LayoutActionComp, openApp({ queryParam: [{ key: "a", value: "1" }], hashParam: [] }));
    const hashOnly = await mountComp(LayoutActionComp, openApp({ queryParam: [], hashParam: [{ key: "h", value: "2" }] }));

    queryOnly.comp().act(TARGET_URL);
    hashOnly.comp().act(TARGET_URL);

    expect(push.mock.calls).toEqual([[`${TARGET_URL}?a=1`], [`${TARGET_URL}#h=2`]]);
  });

  it("pushes the bare url when an app action has no parameters", async () => {
    const push = spyHistoryPush();
    const { comp } = await mountComp(LayoutActionComp, openApp({ queryParam: [], hashParam: [] }));

    comp().act(TARGET_URL);

    expect(push).toHaveBeenCalledWith(TARGET_URL);
  });

  it("opens an external url action in a new tab and does not navigate", async () => {
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    const { comp } = await mountComp(LayoutActionComp, openUrl({ newTab: true }));

    comp().act(TARGET_URL);

    expect(open).toHaveBeenCalledWith(EXTERNAL_URL, "_blank");
    expect(push).not.toHaveBeenCalled();
  });

  it("navigates to the given url, without parameters, when an external url action is not set to open a new tab", async () => {
    const push = spyHistoryPush();
    const open = spyWindowOpen();
    const { comp } = await mountComp(LayoutActionComp, openUrl({ newTab: false }));

    comp().act(TARGET_URL);

    expect(push).toHaveBeenCalledWith(TARGET_URL);
    expect(open).not.toHaveBeenCalled();
  });
});

describe("LayoutActionComp view", () => {
  it("renders nothing for an app action without a selected app", async () => {
    const { comp } = await mountComp(LayoutActionComp, { compType: "openApp", comp: { app: { appId: "" } } });

    expect(comp().getView()).toBeNull();
  });

  it("renders the app view when an app is selected", async () => {
    const { comp } = await mountComp(LayoutActionComp, openApp());

    expect(comp().getView()).not.toBeNull();
  });

  it("renders the url of a url action in a frame titled with it, and nothing for an empty url", async () => {
    const withUrl = await mountComp(LayoutActionComp, openUrl());
    const withoutUrl = await mountComp(LayoutActionComp, openUrl({ url: "" }));

    render(<>{withUrl.comp().getView()}</>);

    const frame = screen.getByTitle(EXTERNAL_URL);
    expect(frame).toHaveAttribute("src", EXTERNAL_URL);
    expect(withoutUrl.comp().getView()).toBeNull();
  });
});

describe("LayoutActionComp property view", () => {
  it("switches between the app action and the url action with the dropdown, showing the matching editor", async () => {
    const user = setupUser();
    const { mounted } = await renderEditorPanel(LayoutActionComp, openUrl(), (comp) => comp.propertyView({}));
    expect(screen.getByText("URL")).toBeInTheDocument();
    expect(screen.getByText(trans("eventHandler.openInNewTab"))).toBeInTheDocument();

    await user.click(screen.getByRole("combobox"));
    await user.click(await screen.findByText(trans("eventHandler.goToApp")));

    expect(mounted.comp().children.compType.getView()).toBe("openApp");
    expect(await screen.findByText(trans("aggregation.hideWhenNoPermission"))).toBeInTheDocument();
    expect(screen.getByText(trans("aggregation.queryParam"))).toBeInTheDocument();
    expect(screen.getByText(trans("aggregation.hashParam"))).toBeInTheDocument();
  });
});
