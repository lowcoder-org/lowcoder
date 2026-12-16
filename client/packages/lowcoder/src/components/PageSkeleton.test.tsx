import { renderPage } from "test/pageHarness.test.helpers";
import PageSkeleton from "./PageSkeleton";

const SKELETON_BLOCKS_PER_PANEL = 2;

describe("[PageSkeleton]", () => {
  it("shows the sidebar and the content with a skeleton in each by default", () => {
    const { container } = renderPage(<PageSkeleton />);
    expect(container.querySelector(".ant-layout-sider")).toBeInTheDocument();
    expect(container.querySelector(".ant-layout-content")).toBeInTheDocument();
    expect(container.querySelectorAll(".ant-skeleton")).toHaveLength(2 * SKELETON_BLOCKS_PER_PANEL);
  });

  it("omits the sidebar when hideSideBar is set", () => {
    const { container } = renderPage(<PageSkeleton hideSideBar />);
    expect(container.querySelector(".ant-layout-sider")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".ant-skeleton")).toHaveLength(SKELETON_BLOCKS_PER_PANEL);
  });

  it("keeps the content area empty when hideContent is set", () => {
    const { container } = renderPage(<PageSkeleton hideContent />);
    expect(container.querySelector(".ant-layout-content")).toBeInTheDocument();
    expect(container.querySelector(".ant-layout-content")).toBeEmptyDOMElement();
    expect(container.querySelectorAll(".ant-skeleton")).toHaveLength(SKELETON_BLOCKS_PER_PANEL);
  });

  it("renders only the empty frame when both the sidebar and the content are hidden", () => {
    const { container } = renderPage(<PageSkeleton hideSideBar hideContent />);
    expect(container.querySelector(".ant-skeleton")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-layout-content")).toBeEmptyDOMElement();
  });
});
