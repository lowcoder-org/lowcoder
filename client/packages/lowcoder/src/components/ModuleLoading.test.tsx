import { render } from "@testing-library/react";
import { ModuleLoading } from "./ModuleLoading";

describe("[ModuleLoading]", () => {
  it("shows a spinning indicator inside the placeholder", () => {
    const { container } = render(<ModuleLoading />);
    expect(container.querySelector(".ant-spin")).toBeInTheDocument();
    expect(container.querySelector(".anticon-loading")).toBeInTheDocument();
  });
});
