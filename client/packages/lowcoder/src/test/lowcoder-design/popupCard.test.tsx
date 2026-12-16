import { render, screen } from "@testing-library/react";
import { default as App } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { PopupCard } from "lowcoder-design/src/components/popupCard";
import { stubExecCommandCopy, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

const COPY_ICON = "icon-copy.svg";

function mountApp(children: React.ReactNode) {
  return render(
    <App>
      <GlobalInstances />
      {children}
    </App>
  );
}

beforeEach(() => {
  stubMatchMedia(false);
});

describe("[PopupCard]", () => {
  it("renders nothing while the editor is not focused and the card was not hovered", () => {
    const { container } = mountApp(<PopupCard title="Result" content="value" />);
    expect(container.querySelector(".ant-card")).toBeNull();
    expect(screen.queryByText("Result")).not.toBeInTheDocument();
  });

  it("shows title, content and tips while the editor is focused", () => {
    mountApp(<PopupCard editorFocus title="Result" content="the value" tips={<i>a tip</i>} />);
    expect(screen.getByText("Result")).toBeInTheDocument();
    expect(screen.getByText("the value")).toBeInTheDocument();
    expect(screen.getByText("a tip")).toBeInTheDocument();
  });

  it("uses the success look without an error and the error look with one", () => {
    const { rerender } = mountApp(<PopupCard editorFocus title="Result" content="v" />);
    expect(document.querySelector(".ant-alert-success")).not.toBeNull();
    expect(screen.getByText("icon-success.svg")).toBeInTheDocument();
    rerender(
      <App>
        <GlobalInstances />
        <PopupCard editorFocus title="Result" content="v" hasError />
      </App>
    );
    expect(document.querySelector(".ant-alert-error")).not.toBeNull();
    expect(screen.getByText("icon-err-warning.svg")).toBeInTheDocument();
  });

  it("prefers rich content over the text content", () => {
    mountApp(<PopupCard editorFocus content="plain" richContent={<b>rich</b>} />);
    expect(screen.getByText("rich")).toBeInTheDocument();
    expect(screen.queryByText("plain")).not.toBeInTheDocument();
  });

  it("cuts a long content at 3000 characters and marks the cut", () => {
    const content = "x".repeat(3000) + "TAIL";
    mountApp(<PopupCard editorFocus content={content} />);
    const shown = document.querySelector(".ant-card-body > div")!.textContent as string;
    expect(shown).toBe("x".repeat(3000) + "...");
    expect(shown).not.toContain("TAIL");
  });

  it("keeps a content of exactly 3000 characters whole", () => {
    const content = "y".repeat(3000);
    mountApp(<PopupCard editorFocus content={content} />);
    expect(document.querySelector(".ant-card-body > div")!.textContent).toBe(content);
  });

  it("copies its content through the copy icon", async () => {
    const user = setupUser();
    const clipboard = stubExecCommandCopy();
    mountApp(<PopupCard editorFocus content="copy me" />);
    await user.click(screen.getByText(COPY_ICON));
    expect(clipboard.copied()).toEqual(["copy me"]);
  });

  it("stays visible while hovered after the editor loses focus, and closes on click", async () => {
    const user = setupUser();
    const { rerender } = mountApp(<PopupCard editorFocus title="Result" content="v" />);
    const card = document.querySelector(".ant-card") as HTMLElement;
    await user.hover(card);
    rerender(
      <App>
        <GlobalInstances />
        <PopupCard editorFocus={false} title="Result" content="v" />
      </App>
    );
    expect(screen.getByText("Result")).toBeInTheDocument();
    await user.click(card);
    expect(screen.queryByText("Result")).not.toBeInTheDocument();
  });

  it("hides again when the pointer leaves after the focus is gone", async () => {
    const user = setupUser();
    const { rerender } = mountApp(<PopupCard editorFocus title="Result" content="v" />);
    const card = document.querySelector(".ant-card") as HTMLElement;
    await user.hover(card);
    rerender(
      <App>
        <GlobalInstances />
        <PopupCard editorFocus={false} title="Result" content="v" />
      </App>
    );
    await user.unhover(card);
    expect(screen.queryByText("Result")).not.toBeInTheDocument();
  });

  it("applies the card style", () => {
    mountApp(<PopupCard editorFocus content="v" cardStyle={{ width: "123px" }} />);
    expect(document.querySelector(".ant-card")).toHaveStyle({ width: "123px" });
  });
});
