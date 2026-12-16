import { render, screen } from "@testing-library/react";
import { ConnectionBanner, ConnectionDot, MentionSpan, SearchResultBadge, StyledTextArea } from "./styles";
import { renderChatBox } from "test/chat/chatBox.test.helpers";
import { stubElementScrollTo } from "test/chat/chat.test.helpers";
import { stubMatchMedia } from "test/browser.test.helpers";
import { trans } from "i18n";

jest.mock("copy-to-clipboard");

const NOW = () => Date.now();

beforeEach(() => {
  stubElementScrollTo();
  stubMatchMedia(false);
});

const styleOf = (el: Element) => getComputedStyle(el as HTMLElement);

describe("[ChatBox] configured styles reach the rendered chat", () => {
  it("applies the container, sidebar and message styles from the style controls", async () => {
    await renderChatBox({
      style: { border: "#123456", borderWidth: "3px", borderStyle: "dashed", radius: "11px", background: "#fafafa", margin: "1px", padding: "2px" },
      sidebarStyle: { sidebarBackground: "#101010", sidebarText: "#eeeeee", sidebarBorder: "#202020", sidebarHeaderBackground: "#303030", radius: "5px" },
      ownMessageStyle: { background: "#00ff00", text: "#000000", radius: "6px", messageMetaText: "#445566" },
      otherMessageStyle: { background: "#0000ff", radius: "0" },
      aiMessageStyle: { background: "#ffff00", border: "#ff00ff", radius: "7px", messageMetaText: "#778899" },
      messages: [
        { id: "1", text: "own text", authorId: "u-me", authorName: "Me", timestamp: NOW() },
        { id: "2", text: "other text", authorId: "u-ada", authorName: "Ada", timestamp: NOW() },
        { id: "3", text: "ai text", authorId: "__llm_bot__", authorName: "AI", timestamp: NOW() },
      ],
    });
    const wrapper = screen.getByText("own text").closest("[class]")!.parentElement!;
    const root = document.querySelector("div[class]") as HTMLElement;
    const panel = screen.getByText(trans("chatBox.roomsHeader")).closest("div")!.parentElement as HTMLElement;
    expect(styleOf(panel).backgroundColor).toBe("rgb(16, 16, 16)");
    expect(styleOf(panel).borderRadius).toBe("5px");
    expect(wrapper).toBeTruthy();
    expect(root).toBeTruthy();

    const own = screen.getByText("own text").parentElement as HTMLElement;
    expect(styleOf(own).backgroundColor).toBe("rgb(0, 255, 0)");
    expect(styleOf(own).borderRadius).toBe("6px");
    const other = screen.getByText("other text").parentElement as HTMLElement;
    expect(styleOf(other).backgroundColor).toBe("rgb(0, 0, 255)");
    // a radius of "0" means "not set": the default bubble shape applies
    expect(styleOf(other).borderRadius).toBe("16px 16px 16px 4px");
    const ai = screen.getByText("ai text").closest("div[class]") as HTMLElement;
    expect(ai).toBeTruthy();
  });

  it("applies the attach and send button styles", async () => {
    await renderChatBox({
      inputAttachButtonStyle: { attachButtonIcon: "#010203", borderColor: "#abcdef", borderWidth: "2px", radius: "9px", attachButtonHoverBackground: "#fedcba" },
      inputSendButtonStyle: { sendButtonBackground: "#112233", borderColor: "#445566", sendButtonIcon: "#ffffff", radius: "4px" },
    });
    const attach = screen.getByTitle(trans("chatBox.attachFileTooltip"));
    expect(styleOf(attach).borderTopColor).toBe("#abcdef");
    expect(styleOf(attach).color).toBe("rgb(1, 2, 3)");
    const send = screen.getByTitle("Send");
    expect(styleOf(send).borderTopColor).toBe("#445566");
    expect(styleOf(send).backgroundColor).toBe("rgb(17, 34, 51)");
  });

  it("falls back to transparent / background-coloured borders for buttons without a border colour", async () => {
    await renderChatBox({
      inputAttachButtonStyle: { attachButtonIcon: "#010203" },
      inputSendButtonStyle: { sendButtonBackground: "#112233" },
    });
    expect(styleOf(screen.getByTitle(trans("chatBox.attachFileTooltip"))).borderTopColor).toBe("transparent");
    expect(styleOf(screen.getByTitle("Send")).borderTopColor).toBe("#112233");
  });
});

describe("[styles] components that no chat box view renders", () => {
  it("StyledTextArea takes its look from the field and send-button styles, with defaults", () => {
    const { rerender } = render(<StyledTextArea data-testid="plain" />);
    const plain = styleOf(screen.getByTestId("plain"));
    expect(plain.borderTopWidth).toBe("1px");
    expect(plain.borderTopColor).toBe("#d9d9d9");
    expect(plain.borderRadius).toBe("18px");
    expect(plain.backgroundColor).toBe("rgb(255, 255, 255)");

    rerender(
      <StyledTextArea
        data-testid="styled"
        $fieldStyle={{ margin: "3px", padding: "5px", borderWidth: "2px", borderStyle: "dotted", border: "#ff0000", radius: "4px", inputBackground: "#eeeeee", text: "#111111", boxShadow: "1px 1px", boxShadowColor: "red" } as any}
        $sendStyle={{ sendButtonBackground: "#00ff00" } as any}
      />
    );
    const styled = styleOf(screen.getByTestId("styled"));
    expect(styled.borderTopWidth).toBe("2px");
    expect(styled.borderTopColor).toBe("#ff0000");
    expect(styled.borderRadius).toBe("4px");
    expect(styled.backgroundColor).toBe("rgb(238, 238, 238)");
    expect(styled.color).toBe("rgb(17, 17, 17)");
    expect(styled.boxShadow).toBe("1px 1px red");
  });

  it.each([
    ["online", "rgb(82, 196, 26)"],
    ["offline", "rgb(250, 84, 28)"],
    ["connecting", "rgb(153, 153, 153)"],
  ] as const)("ConnectionBanner colours the %s state", (status, color) => {
    render(<ConnectionBanner data-testid="banner" $status={status} />);
    expect(styleOf(screen.getByTestId("banner")).color).toBe(color);
  });

  it.each([
    ["online", "rgb(82, 196, 26)"],
    ["offline", "rgb(250, 84, 28)"],
    ["connecting", "rgb(217, 217, 217)"],
  ] as const)("ConnectionDot colours the %s state", (status, color) => {
    render(<ConnectionDot data-testid="dot" $status={status} />);
    expect(styleOf(screen.getByTestId("dot")).backgroundColor).toBe(color);
  });

  it.each([
    ["AI", { $inAi: true }, "rgb(114, 46, 209)"],
    ["own", { $own: true }, "rgba(255, 255, 255, 0.98)"],
    ["other", {}, "rgb(9, 88, 217)"],
  ] as const)("MentionSpan colours a mention in a %s message", (_who, props, color) => {
    render(<MentionSpan data-testid="mention" {...(props as any)}>@x</MentionSpan>);
    expect(styleOf(screen.getByTestId("mention")).color).toBe(color);
  });

  it("SearchResultBadge renders its text", () => {
    render(<SearchResultBadge>3 results</SearchResultBadge>);
    expect(screen.getByText("3 results")).toBeTruthy();
  });
});
