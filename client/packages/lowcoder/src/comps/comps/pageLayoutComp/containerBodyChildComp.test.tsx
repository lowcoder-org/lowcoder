import { render } from "@testing-library/react";
import { ContainerBodyChildComp } from "./containerBodyChildComp";

const EMPTY_VIEW = { view: { layout: {}, items: {} } };

describe("page layout body child", () => {
  it("holds one simple container under the name view", () => {
    const child = new ContainerBodyChildComp({ dispatch: jest.fn(), value: EMPTY_VIEW } as any);
    expect(Object.keys(child.children)).toEqual(["view"]);
  });

  it("has no property settings of its own", () => {
    const child = new ContainerBodyChildComp({ dispatch: jest.fn(), value: EMPTY_VIEW } as any);
    const { container } = render(<>{child.getPropertyView()}</>);
    expect(container.childNodes).toHaveLength(0);
  });
});
