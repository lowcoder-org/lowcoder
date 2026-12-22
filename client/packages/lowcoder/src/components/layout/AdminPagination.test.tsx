import { render, screen } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { AdminPagination } from "./AdminPagination";

function mount(overrides: Partial<Parameters<typeof AdminPagination>[0]> = {}) {
  stubMatchMedia(false);
  const setCurrentPage = jest.fn();
  const setPageSize = jest.fn();
  const view = render(
    <AdminPagination currentPage={2} pageSize={10} total={95} setCurrentPage={setCurrentPage} setPageSize={setPageSize} {...overrides} />
  );
  return { ...view, setCurrentPage, setPageSize };
}

describe("[AdminPagination]", () => {
  it("renders nothing for an empty list", () => {
    const { container } = mount({ total: 0 });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the range of results and the current page", () => {
    mount();
    expect(screen.getByText("11–20 of 95")).toBeInTheDocument();
    expect(screen.getByTitle("2")).toHaveClass("ant-pagination-item-active");
  });

  it("goes to the page that was clicked", async () => {
    const { setCurrentPage, setPageSize } = mount();
    await setupUser().click(screen.getByTitle("4"));
    expect(setCurrentPage).toHaveBeenCalledWith(4);
    expect(setPageSize).not.toHaveBeenCalled();
  });

  it("offers the page size selector and sets the page size when another one is chosen", async () => {
    const { setCurrentPage, setPageSize } = mount();
    const user = setupUser();
    await user.click(screen.getByRole("combobox"));
    const option = Array.from(document.querySelectorAll(".ant-select-item-option")).find((o) => o.textContent === "20 / page");
    await user.click(option as Element);
    expect(setPageSize).toHaveBeenCalledWith(20);
    expect(setCurrentPage).not.toHaveBeenCalled();
  });

  it("is a simple pager without count and page size selector when simple", () => {
    const { container } = mount({ simple: true });
    expect(screen.queryByText("11–20 of 95")).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-pagination-simple")).toBeInTheDocument();
  });
});
