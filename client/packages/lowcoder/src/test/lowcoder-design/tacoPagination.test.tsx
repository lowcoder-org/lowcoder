import { render, screen } from "@testing-library/react";
import { TacoPagination, pageItemRender } from "lowcoder-design/src/components/tacoPagination";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

beforeEach(() => {
  stubMatchMedia(false);
});

describe("[TacoPagination]", () => {
  it("shows the page numbers and replaces the previous and next arrows with the pack-up icon", () => {
    render(<TacoPagination total={50} pageSize={10} defaultCurrent={2} />);
    for (const page of ["1", "2", "3", "4", "5"]) {
      expect(screen.getByTitle(page)).toBeInTheDocument();
    }
    expect(screen.getAllByText("icon-Pack-up.svg")).toHaveLength(2);
  });

  it("reports the page that was clicked", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<TacoPagination total={50} pageSize={10} onChange={onChange} />);
    await user.click(screen.getByTitle("3"));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe(3);
  });

  it("moves to the next page through the custom next icon", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<TacoPagination total={50} pageSize={10} defaultCurrent={2} onChange={onChange} />);
    await user.click(screen.getAllByText("icon-Pack-up.svg")[1]);
    expect(onChange.mock.calls[0][0]).toBe(3);
  });

  it("lets the owner replace the item renderer", () => {
    render(<TacoPagination total={20} pageSize={10} itemRender={(page, type) => (type === "page" ? <span>{`p${page}`}</span> : null)} />);
    expect(screen.getByText("p1")).toBeInTheDocument();
  });
});

describe("[pageItemRender]", () => {
  const original = <a>orig</a>;

  it("returns the original element for page and jump items", () => {
    for (const type of ["page", "jump-prev", "jump-next"] as const) {
      expect(pageItemRender!(1, type, original)).toBe(original);
    }
  });

  it("returns an icon instead of the original element for prev and next", () => {
    expect(pageItemRender!(1, "prev", original)).not.toBe(original);
    expect(pageItemRender!(1, "next", original)).not.toBe(original);
  });
});
