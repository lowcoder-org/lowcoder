import { render, screen } from "@testing-library/react";
import { BranchDiv, CustomTree, Treediv } from "lowcoder-design/src/components/Trees";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes(300);
});

const TREE = [
  {
    key: "root",
    title: "Root",
    children: [
      { key: "leaf-a", title: "Leaf A", isLeaf: true },
      { key: "leaf-b", title: "Leaf B", isLeaf: true },
    ],
  },
];

describe("[CustomTree]", () => {
  it("expands the parents of an expanded node automatically", () => {
    render(<CustomTree treeData={TREE} expandedKeys={["leaf-a"]} />);
    expect(screen.getByText("Leaf A")).toBeInTheDocument();
    expect(screen.getByText("Leaf B")).toBeInTheDocument();
  });

  it("shows the folded icon as the switcher and toggles children on click", async () => {
    const user = setupUser();
    render(<CustomTree treeData={TREE} />);
    expect(screen.queryByText("Leaf A")).not.toBeInTheDocument();
    await user.click(screen.getByText("icon-folded.svg"));
    expect(await screen.findByText("Leaf A")).toBeInTheDocument();
  });

  it("allows selecting several nodes with the keyboard modifier and reports them", async () => {
    const user = setupUser();
    const onSelect = jest.fn();
    render(<CustomTree treeData={TREE} defaultExpandAll onSelect={onSelect} />);
    await user.click(screen.getByText("Leaf A"));
    await user.keyboard("{Control>}");
    await user.click(screen.getByText("Leaf B"));
    await user.keyboard("{/Control}");
    expect(onSelect).toHaveBeenCalledTimes(2);
    expect(onSelect.mock.calls[1][0]).toEqual(["leaf-a", "leaf-b"]);
  });
});

describe("[Trees] branch styling helpers", () => {
  it.each([undefined, "inline", "switch", "center"] as const)("BranchDiv renders its content for type %s", (type) => {
    render(<BranchDiv $type={type}>branch child</BranchDiv>);
    expect(screen.getByText("branch child")).toBeInTheDocument();
  });

  it("Treediv renders its content with an optional height", () => {
    render(<Treediv $height={90}>tree content</Treediv>);
    expect(screen.getByText("tree content")).toBeInTheDocument();
  });
});
