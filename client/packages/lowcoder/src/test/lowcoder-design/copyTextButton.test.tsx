import { render, screen } from "@testing-library/react";
import { default as App } from "antd/es/app";
import { CopyTextButton } from "lowcoder-design/src/components/copyTextButton";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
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

describe("[CopyTextButton]", () => {
  it("copies the text and confirms with a success message", async () => {
    const user = setupUser();
    const clipboard = stubExecCommandCopy();
    mountApp(<CopyTextButton text="text to copy" />);
    await user.click(await screen.findByText(COPY_ICON));
    expect(clipboard.copied()).toEqual(["text to copy"]);
    expect(await screen.findByText("Copy success")).toBeInTheDocument();
  });

  it("copies nothing and reports a failure for an empty text", async () => {
    const user = setupUser();
    const clipboard = stubExecCommandCopy();
    mountApp(<CopyTextButton text="" />);
    await user.click(await screen.findByText(COPY_ICON));
    expect(clipboard.copied()).toEqual([]);
    expect(await screen.findByText("Copy failed")).toBeInTheDocument();
    expect(screen.queryByText("Copy success")).not.toBeInTheDocument();
  });

  it("does not let the click reach the surrounding element, and applies the style", async () => {
    const user = setupUser();
    stubExecCommandCopy();
    const outer = jest.fn();
    mountApp(
      <div onClick={outer}>
        <CopyTextButton text="x" style={{ marginLeft: "9px" }} />
      </div>
    );
    const icon = await screen.findByText(COPY_ICON);
    expect(icon).toHaveStyle({ marginLeft: "9px" });
    await user.click(icon);
    expect(outer).not.toHaveBeenCalled();
  });
});
