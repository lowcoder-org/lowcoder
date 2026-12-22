import { render, screen } from "@testing-library/react";
import { setupUser } from "test/user.test.helpers";
import StepModal, { StepItem } from "./StepModal";

function makeSteps(extra: Partial<StepItem> = {}): StepItem[] {
  return [
    {
      key: "a",
      titleRender: () => "Title A",
      bodyRender: ({ next, go }) => (
        <div>
          body A
          <button onClick={next}>to-next</button>
          <button onClick={() => go("c")}>jump-c</button>
        </div>
      ),
      footerRender: () => <span>footer A</span>,
    },
    {
      key: "b",
      titleRender: () => "Title B",
      bodyRender: ({ back, next }) => (
        <div>
          body B
          <button onClick={back}>to-back</button>
          <button onClick={next}>to-next-b</button>
        </div>
      ),
      footerRender: () => <span>footer B</span>,
      ...extra,
    },
    {
      key: "c",
      canBack: false,
      titleRender: () => "Title C",
      bodyRender: ({ next, back }) => (
        <div>
          body C
          <button onClick={next}>next-at-end</button>
          <button onClick={back}>back-from-c</button>
        </div>
      ),
      footerRender: () => <span>footer C</span>,
    },
  ];
}

const backLink = () => document.querySelector(".handle")!.firstElementChild!;

describe("[StepModal]", () => {
  it("renders the title, body and footer of the first step", () => {
    render(<StepModal open steps={makeSteps()} />);
    expect(screen.getByText("Title A")).toBeInTheDocument();
    expect(screen.getByText(/body A/)).toBeInTheDocument();
    expect(screen.getByText("footer A")).toBeInTheDocument();
    expect(screen.queryByText("Title B")).not.toBeInTheDocument();
  });

  it("moves forward and back, reporting each step change, and hides the back link on the first step", async () => {
    const onStepChange = jest.fn();
    const user = setupUser();
    render(<StepModal open steps={makeSteps()} onStepChange={onStepChange} />);
    expect(backLink().tagName).not.toBe("BUTTON");
    expect(document.querySelectorAll(".handle > *")).toHaveLength(2);

    await user.click(screen.getByText("to-next"));
    expect(onStepChange).toHaveBeenLastCalledWith("b");
    expect(screen.getByText("Title B")).toBeInTheDocument();
    expect(screen.getByText("footer B")).toBeInTheDocument();
    expect(document.querySelectorAll(".handle > *")).toHaveLength(3);

    await user.click(screen.getByText("to-back"));
    expect(onStepChange).toHaveBeenLastCalledWith("a");
    expect(screen.getByText("Title A")).toBeInTheDocument();
  });

  it("goes back through the back link of the modal header", async () => {
    const user = setupUser();
    render(<StepModal open steps={makeSteps()} />);
    await user.click(screen.getByText("to-next"));
    await user.click(backLink());
    expect(screen.getByText("Title A")).toBeInTheDocument();
  });

  it("jumps to a step by key", async () => {
    const onStepChange = jest.fn();
    render(<StepModal open steps={makeSteps()} onStepChange={onStepChange} />);
    await setupUser().click(screen.getByText("jump-c"));
    expect(onStepChange).toHaveBeenCalledWith("c");
    expect(screen.getByText("Title C")).toBeInTheDocument();
  });

  it("does not move past the last step or before the first one", async () => {
    const onStepChange = jest.fn();
    const user = setupUser();
    render(<StepModal open steps={makeSteps()} onStepChange={onStepChange} />);
    await user.click(screen.getByText("jump-c"));
    onStepChange.mockClear();
    await user.click(screen.getByText("next-at-end"));
    expect(onStepChange).not.toHaveBeenCalled();
    expect(screen.getByText("Title C")).toBeInTheDocument();
  });

  it("does not move back from the first step", async () => {
    const onStepChange = jest.fn();
    const steps = makeSteps();
    steps[0].bodyRender = ({ back }) => <button onClick={back}>back-at-start</button>;
    render(<StepModal open steps={steps} onStepChange={onStepChange} />);
    await setupUser().click(screen.getByText("back-at-start"));
    expect(onStepChange).not.toHaveBeenCalled();
    expect(screen.getByText("Title A")).toBeInTheDocument();
  });

  it("hides the back link of a step that cannot go back", async () => {
    const user = setupUser();
    render(<StepModal open steps={makeSteps()} />);
    await user.click(screen.getByText("jump-c"));
    expect(document.querySelectorAll(".handle > *")).toHaveLength(2);
  });

  it("follows activeStepKey over its own state", () => {
    render(<StepModal open steps={makeSteps()} activeStepKey="b" />);
    expect(screen.getByText("Title B")).toBeInTheDocument();
  });

  it("renders an empty modal for an unknown active step", () => {
    render(<StepModal open steps={makeSteps()} activeStepKey="missing" />);
    expect(screen.queryByText(/Title/)).not.toBeInTheDocument();
    expect(document.querySelectorAll(".handle > *")).toHaveLength(2);
  });

  it("renders an empty modal without steps", () => {
    render(<StepModal open steps={[]} />);
    expect(screen.queryByText(/Title/)).not.toBeInTheDocument();
  });
});
