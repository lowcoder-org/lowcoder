import { render } from "@testing-library/react";
import { AppUsageDetail } from "./detail";

// The detail route of the app usage report is a placeholder: it renders nothing (the report has no per-event page yet).

describe("[AppUsageDetail]", () => {
  it("renders no content", () => {
    const { container } = render(<AppUsageDetail />);

    expect(container).toBeEmptyDOMElement();
  });
});
