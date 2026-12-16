import { fireEvent, screen, waitFor } from "@testing-library/react";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { appDsl, gridItem, presentTexts, renderApp, simpleContainerData, installFakeClock } from "./containerFixtures.test.helpers";
import { CardComp } from "./cardComp";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { warning: jest.fn(), error: jest.fn(), success: jest.fn(), info: jest.fn(), open: jest.fn(), destroy: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

const CARD_ID = "card1";
const COVER_SRC = "https://example.test/cover.png";

const message = (text: string) => ({ compType: "message", comp: { text, level: "info" } });
const onEvent = (name: string, text: string) => ({ name, handler: message(text) });

function cardValue(overrides: Record<string, unknown> = {}) {
  return {
    title: "Card title",
    extraTitle: "Extra link",
    imgSrc: COVER_SRC,
    metaTitle: "Meta title",
    metaDesc: "Meta description",
    onEvent: [
      onEvent("click", "card clicked"),
      onEvent("doubleClick", "card double clicked"),
      onEvent("clickExtra", "extra clicked"),
      onEvent("focus", "card focused"),
      onEvent("blur", "card blurred"),
    ],
    actionOptions: {
      optionType: "manual",
      manual: {
        manual: [
          { label: "One", icon: "/icon:antd/homeoutlined", onEvent: [onEvent("click", "action one")] },
          { label: "Two", icon: "/icon:antd/editoutlined", disabled: "true", onEvent: [onEvent("click", "action two")] },
          { label: "Three", icon: "/icon:antd/ellipsisoutlined", hidden: "true" },
        ],
      },
    },
    ...overrides,
  };
}

async function renderCard(overrides: Record<string, unknown> = {}, readyText = "Card title") {
  const rendered = await renderApp(appDsl([gridItem(CARD_ID, "card", "card1", cardValue(overrides))]));
  await screen.findByText(readyText);
  return rendered;
}

const infoMessages = () => (messageInstance.info as jest.Mock).mock.calls.map((call) => call[0]);

describe("card view: common card", () => {
  it("shows the title, the extra link, the cover image and the meta text", async () => {
    await renderCard();
    expect(screen.getByText("Extra link")).toBeTruthy();
    expect(document.querySelector<HTMLImageElement>(".ant-card-cover img")!.getAttribute("src")).toBe(COVER_SRC);
    expect(screen.getByText("Meta title")).toBeTruthy();
    expect(screen.getByText("Meta description")).toBeTruthy();
  });

  it("hides title and extra link when the title is off", async () => {
    await renderCard({ showTitle: false }, "Meta title");
    expect(screen.queryByText("Card title")).toBeNull();
    expect(screen.queryByText("Extra link")).toBeNull();
  });

  it("hides the cover image when it is off", async () => {
    await renderCard({ CoverImg: false });
    expect(document.querySelector(".ant-card-cover")).toBeNull();
  });

  it("hides the meta text when it is off", async () => {
    await renderCard({ showMeta: false });
    expect(screen.queryByText("Meta title")).toBeNull();
  });

  it("shows an action for each visible option and none for the hidden one", async () => {
    await renderCard();
    expect(document.querySelectorAll(".ant-card-actions > li")).toHaveLength(2);
  });

  it("shows no actions when they are off", async () => {
    await renderCard({ showActionIcon: false });
    expect(document.querySelector(".ant-card-actions")).toBeNull();
  });

  it("uses the small size by default and the default size on request", async () => {
    await renderCard();
    expect(document.querySelector(".ant-card-small")).toBeTruthy();
  });

  it("uses the default size on request", async () => {
    await renderCard({ size: "default" });
    expect(document.querySelector(".ant-card-small")).toBeNull();
  });
});

/** The double click threshold of `comps/utils/useCompClickEventHandler.tsx`, which a single click waits for. */
const CLICK_WINDOW_MS = 300;

describe("card events", () => {
  it("a click fires the click event after the double click delay", async () => {
    await renderCard();
    const advance = installFakeClock();
    fireEvent.click(document.querySelector(".ant-card")!);
    await advance(CLICK_WINDOW_MS - 1);
    expect(infoMessages()).toEqual([]);
    await advance(1);
    expect(infoMessages()).toEqual(["card clicked"]);
  });

  it("two quick clicks fire the double click event instead of the click", async () => {
    await renderCard();
    const advance = installFakeClock();
    const card = document.querySelector(".ant-card")!;
    fireEvent.click(card);
    fireEvent.click(card);
    await advance(CLICK_WINDOW_MS * 2);
    expect(infoMessages()).toEqual(["card double clicked"]);
  });

  it("the extra link fires its event", async () => {
    await renderCard();
    fireEvent.click(screen.getByText("Extra link"));
    await waitFor(() => expect(infoMessages()).toContain("extra clicked"));
  });

  it("the pointer entering and leaving fires focus and blur", async () => {
    await renderCard();
    const wrapper = document.querySelector(".ant-card")!.parentElement!;
    fireEvent.mouseEnter(wrapper);
    await waitFor(() => expect(infoMessages()).toEqual(["card focused"]));
    fireEvent.mouseLeave(wrapper);
    await waitFor(() => expect(infoMessages()).toEqual(["card focused", "card blurred"]));
  });

  it("an action fires its own event, and does not click the card", async () => {
    await renderCard();
    const firstAction = document.querySelectorAll(".ant-card-actions > li")[0].firstElementChild!.firstElementChild!;
    const advance = installFakeClock();
    fireEvent.click(firstAction);
    await advance(CLICK_WINDOW_MS * 2);
    expect(infoMessages()).toEqual(["action one"]);
  });
});

describe("card view: custom card", () => {
  const CUSTOM = {
    cardType: "custom",
    container: { showHeader: true, showFooter: false, body: { 0: { view: simpleContainerData([{ id: "b", name: "bodyText", text: "CARD-BODY" }]) } }, header: simpleContainerData([{ id: "h", name: "headText", text: "CARD-HEAD" }]) },
  };

  it("shows the body of the container instead of the cover and meta text; the card's own title replaces the header", async () => {
    await renderCard(CUSTOM);
    expect(await screen.findByText("CARD-BODY")).toBeTruthy();
    expect(screen.queryByText("CARD-HEAD")).toBeNull();
    expect(document.querySelector(".ant-card-cover")).toBeNull();
    expect(document.querySelector(".ant-card-actions")).toBeNull();
    expect(screen.queryByText("Meta title")).toBeNull();
  });
});

describe("card property view", () => {
  const probe = () =>
    presentTexts({
      cardType: trans("card.cardType"),
      showTitle: trans("card.showTitle"),
      coverImg: trans("card.CoverImg"),
      imgSrc: trans("card.imgSrc"),
      showMeta: trans("card.showMeta"),
      metaTitle: trans("card.metaTitle"),
      showActionIcon: trans("card.showActionIcon"),
    });

  it("in logic mode shows the content settings and not the card type", async () => {
    await renderPropertyView(CardComp, cardValue() as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ cardType: false, showTitle: true, coverImg: true, imgSrc: true, showMeta: true, showActionIcon: true });
  });

  it("in layout mode shows the card type only", async () => {
    await renderPropertyView(CardComp, cardValue() as any, { editorModeStatus: "layout" });
    expect(probe()).toMatchObject({ cardType: true, showTitle: false });
  });

  it("hides the image source when the cover is off and the meta title when the meta is off", async () => {
    await renderPropertyView(CardComp, cardValue({ CoverImg: false, showMeta: false }) as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ coverImg: true, imgSrc: false, showMeta: true, metaTitle: false });
  });

  it("shows no common-card settings for a custom card", async () => {
    await renderPropertyView(CardComp, cardValue({ cardType: "custom" }) as any, { editorModeStatus: "logic" });
    expect(probe()).toMatchObject({ coverImg: false, showMeta: false, showActionIcon: false, showTitle: true });
  });
});
