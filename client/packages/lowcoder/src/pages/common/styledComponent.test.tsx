import { act, fireEvent, render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { messageInstance } from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia } from "test/browser.test.helpers";
import { renderAppPage } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import {
  Body,
  EditorContainer,
  EditorContainerWithViewMode,
  EmptyContent,
  Height100Div,
  LeftPanel,
  MiddlePanel,
  ReadOnlyMask,
  RightPanelWrapper,
  StyledLink,
} from "./styledComponent";

const THROTTLE_MS = 3000;
const FAR_FUTURE_MS = new Date("2031-01-01T00:00:00Z").getTime();

beforeEach(() => {
  stubMatchMedia(false);
});

describe("styled containers", () => {
  it("render their children inside the wrapper element", () => {
    render(
      <Body>
        <LeftPanel className="left-x">left</LeftPanel>
        <MiddlePanel>
          <EditorContainer>editor</EditorContainer>
          <EditorContainerWithViewMode>view</EditorContainerWithViewMode>
          <Height100Div>full</Height100Div>
        </MiddlePanel>
        <RightPanelWrapper className="right-x">right</RightPanelWrapper>
        <StyledLink href="https://example.com">link</StyledLink>
      </Body>
    );
    expect(screen.getByText("left")).toHaveClass("left-x");
    expect(screen.getByText("right")).toHaveClass("right-x");
    expect(screen.getByText("editor")).toBeInTheDocument();
    expect(screen.getByText("view")).toBeInTheDocument();
    expect(screen.getByText("full")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "link" })).toHaveAttribute("href", "https://example.com");
  });
});

describe("EmptyContent", () => {
  it("shows the translated default text", () => {
    render(<EmptyContent />);
    expect(screen.getByText(trans("emptyContent"))).toBeInTheDocument();
  });

  it("shows the given text, class and style", () => {
    const { container } = render(<EmptyContent text="Nothing here" className="empty-x" style={{ margin: "7px" }} />);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.queryByText(trans("emptyContent"))).toBeNull();
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toHaveClass("empty-x");
    expect(wrapper).toHaveStyle({ margin: "7px" });
  });
});

describe("ReadOnlyMask", () => {
  it("renders only its children when the content is editable", () => {
    const { container } = render(
      <ReadOnlyMask readOnly={false}>
        <button>edit me</button>
      </ReadOnlyMask>
    );
    expect(container.children).toHaveLength(1);
    expect(container.firstChild).toBe(screen.getByText("edit me"));
  });

  it("covers read only content with a mask that warns once per three seconds", async () => {
    jest.useFakeTimers({ now: FAR_FUTURE_MS });
    registerRestorer(() => jest.useRealTimers());
    renderAppPage(
      <ReadOnlyMask readOnly={true}>
        <button>edit me</button>
      </ReadOnlyMask>
    );
    expect(screen.getByText("edit me")).toBeInTheDocument();
    const mask = screen.getByText("edit me").previousElementSibling as HTMLElement;
    expect(mask).not.toBeNull();

    const warn = jest.spyOn(messageInstance, "warning");
    registerRestorer(() => warn.mockRestore());

    fireEvent.click(mask);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(trans("header.editError"));

    // inside the throttle window a second click adds no warning
    fireEvent.click(mask);
    expect(warn).toHaveBeenCalledTimes(1);

    act(() => {
      jest.advanceTimersByTime(THROTTLE_MS + 1);
    });
    fireEvent.click(mask);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
