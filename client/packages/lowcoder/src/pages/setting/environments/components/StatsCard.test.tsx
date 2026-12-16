import { render, screen } from "@testing-library/react";
import { componentTest } from "test/environments/environments.test.helpers";
import StatsCard from "./StatsCard";

const ICON_ID = "stats-icon";
const CUSTOM_COLOR = "#722ed1";
const DEFAULT_COLOR = "#1890ff";

describe("StatsCard", () => {
  componentTest("shows the title and a text value", () => {
    render(<StatsCard title="Type" value="PROD" />);

    expect(screen.getByText("Type")).toBeInTheDocument();
    expect(screen.getByText("PROD")).toBeInTheDocument();
  });

  componentTest("shows a numeric zero value (it is not treated as missing)", () => {
    render(<StatsCard title="Count" value={0} />);

    expect(screen.getByText("0")).toBeInTheDocument();
  });

  componentTest("without an icon no icon box is drawn", () => {
    const { container } = render(<StatsCard title="Type" value="PROD" />);

    // title box and value box are the only children of the text column; the row has just that one child
    expect(container.querySelector(".ant-card-body > div")?.children).toHaveLength(1);
  });

  componentTest("the icon box uses the given colour", () => {
    render(<StatsCard title="Type" value="PROD" icon={<i data-testid={ICON_ID} />} color={CUSTOM_COLOR} />);

    expect(screen.getByTestId(ICON_ID).parentElement).toHaveStyle({ color: CUSTOM_COLOR });
  });

  componentTest("the icon box defaults to the blue accent", () => {
    render(<StatsCard title="Type" value="PROD" icon={<i data-testid={ICON_ID} />} />);

    expect(screen.getByTestId(ICON_ID).parentElement).toHaveStyle({ color: DEFAULT_COLOR });
  });

  componentTest("className and style are applied to the card, the style on top of the defaults", () => {
    const { container } = render(<StatsCard title="Type" value="PROD" className="custom-card" style={{ borderRadius: "10px", margin: "3px" }} />);

    const card = container.querySelector(".ant-card");
    expect(card).toHaveClass("custom-card");
    expect(card).toHaveStyle({ borderRadius: "10px", margin: "3px", height: "100%" });
  });
});
