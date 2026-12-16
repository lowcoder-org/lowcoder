import { renderPage } from "test/pageHarness.test.helpers";
import { ProductLoading } from "./ProductLoading";

// The route and the user only choose a header style that PageSkeleton does not render (its header block is commented
// out), so there is no observable difference to test per route: see the COV-DEAD note in the phase report.
describe("[ProductLoading]", () => {
  it("renders the page skeleton without sidebar and content", () => {
    const { container } = renderPage(<ProductLoading />);
    expect(container.querySelector(".ant-layout")).toBeInTheDocument();
    expect(container.querySelector(".ant-layout-sider")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-skeleton")).not.toBeInTheDocument();
  });
});
