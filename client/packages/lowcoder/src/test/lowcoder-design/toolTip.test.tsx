import { render, screen } from "@testing-library/react";
import type { TooltipRenderProps } from "react-joyride";
import {
  CommonTipsOverlay,
  ToolTipLabel,
  Tooltip,
  TooltipCodeBlock,
  TutorialsTooltip,
  TooltipLink,
} from "lowcoder-design/src/components/toolTip";
import { setupUser } from "test/user.test.helpers";

function renderStep(overrides: Partial<TooltipRenderProps> = {}, stepOverrides: Record<string, unknown> = {}) {
  const props = {
    continuous: true,
    index: 0,
    step: { title: "Step title", content: "Step content", ...stepOverrides },
    backProps: { onClick: jest.fn(), "data-action": "prev", role: "button" },
    skipProps: { onClick: jest.fn(), "data-action": "skip", role: "button" },
    closeProps: { onClick: jest.fn(), "data-action": "close", role: "button" },
    primaryProps: { onClick: jest.fn(), "data-action": "primary", role: "button" },
    tooltipProps: { "aria-modal": true, ref: jest.fn(), role: "alertdialog" },
    isLastStep: false,
    size: 3,
    ...overrides,
  } as unknown as TooltipRenderProps;
  render(<TutorialsTooltip {...props} />);
  return props;
}

describe("[toolTip] TutorialsTooltip", () => {
  it("shows title, content, the position and only a next button on the first step", () => {
    renderStep();
    expect(screen.getByText("Step title")).toBeInTheDocument();
    expect(screen.getByText("Step content")).toBeInTheDocument();
    expect(screen.getByText("1/3")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previous" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
  });

  it("offers Previous after the first step and Finish on the last", () => {
    renderStep({ index: 2, isLastStep: true });
    expect(screen.getByText("3/3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("has no next button when the tour is not continuous", () => {
    renderStep({ continuous: false });
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("omits the title and the footer when the step asks for it", () => {
    renderStep({}, { title: undefined, hideFooter: true });
    expect(screen.queryByText("Step title")).not.toBeInTheDocument();
    expect(screen.queryByText("1/3")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("wires the buttons to the tour's props and applies the step width", async () => {
    const user = setupUser();
    const props = renderStep({ index: 1 }, { styles: { options: { width: 321 } } });
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(props.backProps.onClick).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(props.primaryProps.onClick).toHaveBeenCalledTimes(1);
    await user.click(screen.getByText("icon-close.svg"));
    expect(props.closeProps.onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alertdialog")).toHaveStyle({ width: "321px" });
  });
});

describe("[toolTip] CommonTipsOverlay", () => {
  it("shows title and content with OK as the default button and reports ok and close", async () => {
    const user = setupUser();
    const onOk = jest.fn();
    const onClose = jest.fn();
    render(<CommonTipsOverlay title="Heads up" content="Read this" onOk={onOk} onClose={onClose} />);
    expect(screen.getByText("Heads up")).toBeInTheDocument();
    expect(screen.getByText("Read this")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "OK" }));
    expect(onOk).toHaveBeenCalledTimes(1);
    await user.click(screen.getByText("icon-close.svg"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("uses the given button text", () => {
    render(<CommonTipsOverlay title="t" content="c" onOk={jest.fn()} onClose={jest.fn()} okBtnText="Got it" />);
    expect(screen.getByRole("button", { name: "Got it" })).toBeInTheDocument();
  });
});

describe("[toolTip] Tooltip and ToolTipLabel", () => {
  it("Tooltip shows its title on hover", async () => {
    const user = setupUser();
    render(
      <Tooltip title="plain tip">
        <button>target</button>
      </Tooltip>
    );
    expect(screen.queryByText("plain tip")).not.toBeInTheDocument();
    await user.hover(screen.getByRole("button", { name: "target" }));
    expect(await screen.findByText("plain tip")).toBeInTheDocument();
  });

  it("ToolTipLabel shows the label, and the title on hover", async () => {
    const user = setupUser();
    render(<ToolTipLabel title="label tip" label="Label" />);
    await user.hover(screen.getByText("Label"));
    expect(await screen.findByText("label tip")).toBeInTheDocument();
  });

  it("ToolTipLabel underlines a label that has a tooltip and not one that has none", () => {
    const { rerender } = render(<ToolTipLabel title="tip" label="Label" />);
    const withTitle = getComputedStyle(screen.getByText("Label")).lineHeight;
    rerender(<ToolTipLabel label="Label" />);
    const withoutTitle = getComputedStyle(screen.getByText("Label")).lineHeight;
    expect(withTitle).toBe("18px");
    expect(withoutTitle).not.toBe("18px");
  });

  it("ToolTipLabel wraps its children when it has no label, and applies label style", async () => {
    const user = setupUser();
    render(
      <>
        <ToolTipLabel title="child tip">
          <button>child target</button>
        </ToolTipLabel>
        <ToolTipLabel label="Styled" labelStyle={{ fontSize: "20px" }} />
      </>
    );
    await user.hover(screen.getByRole("button", { name: "child target" }));
    expect(await screen.findByText("child tip")).toBeInTheDocument();
    expect(screen.getByText("Styled").parentElement).toHaveStyle({ fontSize: "20px" });
  });

  it("renders the code block and link helpers", () => {
    render(
      <>
        <TooltipCodeBlock text="bounce" />
        <TooltipLink href="https://example.test">docs</TooltipLink>
      </>
    );
    expect(screen.getByText("bounce")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "docs" })).toHaveAttribute("href", "https://example.test");
  });
});
