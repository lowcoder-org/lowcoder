import { render, screen, within } from "@testing-library/react";
import PaginationComp from "util/pagination/Pagination";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

const TOTAL = 95;
const PAGE_SIZE = 10;

function renderPagination(props: Partial<React.ComponentProps<typeof PaginationComp>> = {}) {
  const setCurrentPage = jest.fn();
  const setPageSize = jest.fn();
  const view = render(
    <PaginationComp
      setCurrentPage={setCurrentPage}
      setPageSize={setPageSize}
      currentPage={1}
      pageSize={PAGE_SIZE}
      total={TOTAL}
      {...props}
    />
  );
  return { ...view, setCurrentPage, setPageSize };
}

describe("PaginationComp", () => {
  beforeEach(() => stubMatchMedia(false)); // antd reads the viewport; jsdom has no matchMedia

  it("shows one item per page and highlights the current one", () => {
    const { container } = renderPagination({ currentPage: 3 });
    const items = container.querySelectorAll("li.ant-pagination-item");
    expect(items.length).toBeGreaterThan(0);
    expect(container.querySelector("li.ant-pagination-item-active")).toHaveTextContent("3");
    expect(screen.getByTitle("10")).toBeInTheDocument(); // 95 items / 10 per page: the last page is 10
  });

  it("reports the page the user picks, and nothing else", async () => {
    const user = setupUser();
    const { setCurrentPage, setPageSize } = renderPagination();
    await user.click(screen.getByTitle("2"));
    expect(setCurrentPage).toHaveBeenCalledTimes(1);
    expect(setCurrentPage).toHaveBeenCalledWith(2);
    expect(setPageSize).not.toHaveBeenCalled();
  });

  it("goes to the next page through the arrow", async () => {
    const user = setupUser();
    const { setCurrentPage } = renderPagination({ currentPage: 4 });
    await user.click(screen.getByTitle("Next Page"));
    expect(setCurrentPage).toHaveBeenCalledWith(5);
  });

  it("offers a page size selector and reports the chosen size", async () => {
    const user = setupUser();
    const { container, setPageSize, setCurrentPage } = renderPagination();
    const selector = container.querySelector(".ant-pagination-options .ant-select") as HTMLElement;
    expect(selector).toBeInTheDocument();
    await user.click(within(selector).getByRole("combobox"));
    await user.click(await screen.findByTitle("50 / page"));
    expect(setPageSize).toHaveBeenCalledWith(50);
    expect(setPageSize).toHaveBeenCalledTimes(1);
    expect(setCurrentPage.mock.calls.every(([page]) => page >= 1)).toBe(true);
  });

  it("in simple mode shows a page input instead of numbered items", async () => {
    const user = setupUser();
    const { container, setCurrentPage } = renderPagination({ simple: true, currentPage: 2, total: 30 });
    expect(container.querySelector(".ant-pagination-simple")).toBeInTheDocument();
    expect(container.querySelector("li.ant-pagination-item")).not.toBeInTheDocument();
    expect(container.querySelector(".ant-pagination-simple-pager input")).toHaveValue("2");
    await user.click(screen.getByTitle("Next Page"));
    expect(setCurrentPage).toHaveBeenCalledWith(3);
  });

  it("tolerates missing setters (JS callers): picking a page or a size does not throw", async () => {
    const user = setupUser();
    const { container } = renderPagination({ setCurrentPage: undefined as any, setPageSize: undefined as any });
    await user.click(screen.getByTitle("2"));
    await user.click(within(container.querySelector(".ant-pagination-options .ant-select") as HTMLElement).getByRole("combobox"));
    await user.click(await screen.findByTitle("20 / page"));
    expect(container.querySelector("li.ant-pagination-item")).toBeInTheDocument();
  });

  it("simple mode has no page size selector for a short list", () => {
    const { container } = renderPagination({ simple: true, total: 30 });
    expect(container.querySelector(".ant-select")).not.toBeInTheDocument();
  });

  // jsdom's cascade ignores `!important`, so the computed style is not reliable: the rule the styled component generated is read
  const generatedRule = (list: HTMLElement) => {
    const css = Array.from(document.querySelectorAll("style"))
      .map((style) => style.textContent)
      .join("\n");
    return list.className
      .split(" ")
      .map((name) => css.match(new RegExp(`\\.${name}\\{([^}]*)\\}`))?.[1])
      .filter(Boolean)
      .join(";");
  };

  it("applies the default margins of 40px above and 20px below", () => {
    const { container } = renderPagination();
    const rule = generatedRule(container.querySelector("ul.ant-pagination") as HTMLElement);
    expect(rule).toContain("margin-top:40px!important");
    expect(rule).toContain("margin-bottom:20px!important");
  });

  it("applies the given margins and height, including zero margins", () => {
    const { container } = renderPagination({ marginTop: 0, marginBottom: 5, height: 32 });
    const rule = generatedRule(container.querySelector("ul.ant-pagination") as HTMLElement);
    expect(rule).toContain("margin-top:0px!important");
    expect(rule).toContain("margin-bottom:5px!important");
    expect(rule).toContain("height:32px");
  });

  it("applies margins in simple mode too", () => {
    const { container } = renderPagination({ simple: true, marginTop: 7, total: 30 });
    const rule = generatedRule(container.querySelector("ul.ant-pagination") as HTMLElement);
    expect(rule).toContain("margin-top:7px!important");
    expect(rule).toContain("margin-bottom:20px!important");
  });
});
