import { render } from "@testing-library/react";
import QueryLibrarySkeletonView from "./QueryLibrarySkeletonView";

describe("QueryLibrarySkeletonView", () => {
  it("shows a spinner while the library loads", () => {
    const { container } = render(<QueryLibrarySkeletonView />);
    expect(container.querySelector(".ant-spin")).not.toBeNull();
    expect(container.textContent).toBe("");
  });
});
