import { DndContext } from "@dnd-kit/core";
import { SortableContext } from "@dnd-kit/sortable";
import { render, screen, waitFor, within } from "@testing-library/react";
import { AutoArea, Option, OptionItem } from "lowcoder-design/src/components/option";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";

type Row = { id: string; label: string; value: string };
const ROWS: Row[] = [
  { id: "a", label: "Alpha", value: "1" },
  { id: "b", label: "Bravo", value: "2" },
  { id: "c", label: "Charlie", value: "3" },
];
const ROW_HEIGHT_PX = 32;
const POINT_ICON = "icon-three-point.svg";

/** `Option` only hands its items back to the callbacks, so a plain row object stands in for a comp. */
type OptionProps = Parameters<typeof Option>[0];
const asItems = (rows: Row[]) => rows as unknown as OptionProps["items"];
const row = (item: unknown) => item as Row;

function renderOption(overrides: Partial<OptionProps> = {}, rows: Row[] = ROWS) {
  const props: OptionProps = {
    items: asItems(rows),
    onAdd: jest.fn(),
    onMove: jest.fn(),
    content: (item) => <div>{`editor of ${row(item).label}`}</div>,
    itemTitle: (item) => row(item).label,
    popoverTitle: (item) => `Edit ${row(item).label}`,
    dataIndex: (item) => row(item).id,
    title: "Options",
    ...overrides,
  };
  const view = render(<Option {...props} />);
  return { props, ...view };
}

describe("[option] Option rendering", () => {
  it("shows the add line with its title and an item row per entry, in order", async () => {
    const user = setupUser();
    const { props } = renderOption();
    expect(screen.getByText("Options")).toBeInTheDocument();
    const titles = ROWS.map((r) => screen.getByText(r.label));
    for (let i = 1; i < titles.length; i++) {
      expect(titles[i - 1].compareDocumentPosition(titles[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.queryByText("No options")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Add/ }));
    expect(props.onAdd).toHaveBeenCalledTimes(1);
  });

  it("shows the empty placeholder that adds an item when clicked", async () => {
    const user = setupUser();
    const { props } = renderOption({}, []);
    await user.click(screen.getByText("No options"));
    expect(props.onAdd).toHaveBeenCalledTimes(1);
  });

  it("keeps the table with only the header row when the list is empty but a header item exists", () => {
    renderOption({ headerItem: <span>column names</span> }, []);
    expect(screen.getByText("column names")).toBeInTheDocument();
    expect(screen.queryByText("No options")).not.toBeInTheDocument();
  });

  it("replaces the add line with the given toolbar", () => {
    renderOption({ optionToolbar: <span>custom toolbar</span> });
    expect(screen.getByText("custom toolbar")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add/ })).not.toBeInTheDocument();
  });

  it("renders the header item above the rows", () => {
    renderOption({ headerItem: <span>column names</span> });
    const header = screen.getByText("column names");
    expect(header.compareDocumentPosition(screen.getByText("Alpha")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("uses itemExtra in place of the edit menu", () => {
    renderOption({ itemExtra: (item) => <span>{`extra ${row(item).id}`}</span> });
    expect(screen.getByText("extra a")).toBeInTheDocument();
    expect(screen.queryByText(POINT_ICON)).not.toBeInTheDocument();
  });

  it("renders a row without a popover when the content is empty", async () => {
    const user = setupUser();
    renderOption({ content: () => null });
    await user.click(screen.getByText("Alpha"));
    expect(screen.queryByText("Edit Alpha")).not.toBeInTheDocument();
  });
});

describe("[option] Option item menu", () => {
  it("duplicates with the item of the row whose menu was opened", async () => {
    const user = setupUser();
    const onCopy = jest.fn();
    renderOption({ onCopy });
    await user.click(screen.getAllByText(POINT_ICON)[1]);
    await user.click(await screen.findByText("Duplicate"));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(onCopy.mock.calls[0][0]).toBe(ROWS[1]);
  });

  it("deletes with the index of the row whose menu was opened", async () => {
    const user = setupUser();
    const onDel = jest.fn();
    renderOption({ onDel });
    await user.click(screen.getAllByText(POINT_ICON)[2]);
    await user.click(await screen.findByText("Delete"));
    expect(onDel).toHaveBeenCalledTimes(1);
    expect(onDel).toHaveBeenCalledWith(2);
  });

  it("offers only the actions the owner supplied handlers for", async () => {
    const user = setupUser();
    renderOption({ onDel: jest.fn() });
    await user.click(screen.getAllByText(POINT_ICON)[0]);
    expect(await screen.findByText("Delete")).toBeInTheDocument();
    expect(screen.queryByText("Duplicate")).not.toBeInTheDocument();
  });

  it("does not open the row popover from a click on the menu trigger", async () => {
    const user = setupUser();
    renderOption({ onDel: jest.fn() });
    await user.click(screen.getAllByText(POINT_ICON)[0]);
    await screen.findByText("Delete");
    expect(screen.queryByText("Edit Alpha")).not.toBeInTheDocument();
  });
});

describe("[option] Option row popover", () => {
  it("opens the editor of a row on click with its popover title, and closes it", async () => {
    const user = setupUser();
    renderOption();
    await user.click(screen.getByText("Bravo"));
    expect(await screen.findByText("Edit Bravo")).toBeInTheDocument();
    expect(screen.getByText("editor of Bravo")).toBeInTheDocument();
    expect(screen.queryByText("editor of Alpha")).not.toBeInTheDocument();
    await user.click(screen.getByText("icon-flokclose.svg"));
    await waitFor(() => expect(screen.queryByText("editor of Bravo")).not.toBeVisible());
  });

  it("passes the item index to the content callback", async () => {
    const user = setupUser();
    const content = jest.fn((item: unknown, index: number) => <div>{`row ${index}: ${row(item).label}`}</div>);
    renderOption({ content });
    await user.click(screen.getByText("Charlie"));
    expect(await screen.findByText("row 2: Charlie")).toBeInTheDocument();
  });
});

describe("[option] duplicate values", () => {
  it("shows a warning with the duplicated value on every row that shares it", async () => {
    const user = setupUser();
    const rows = [
      { id: "a", label: "Alpha", value: "same" },
      { id: "b", label: "Bravo", value: "same" },
      { id: "c", label: "Charlie", value: "unique" },
    ];
    renderOption({ uniqVal: (item) => row(item).value }, rows);
    const warnings = screen.getAllByText("icon-warning-white.svg");
    expect(warnings).toHaveLength(2);
    await user.hover(warnings[0]);
    expect(await screen.findByText(/Found duplicate option value "same"/)).toBeInTheDocument();
  });

  it("shows no warning when every value is distinct", () => {
    renderOption({ uniqVal: (item) => row(item).value });
    expect(screen.queryByText("icon-warning-white.svg")).not.toBeInTheDocument();
  });

  it("treats a list without uniqVal as having no duplicates", () => {
    renderOption({}, [ROWS[0], { ...ROWS[0], id: "z" }]);
    expect(screen.queryByText("icon-warning-white.svg")).not.toBeInTheDocument();
  });
});

describe("[option] reordering", () => {
  /**
   * jsdom lays nothing out: every rect is empty, so dnd-kit finds no row under the dragged one. The rows get stacked
   * rects (32px each, in DOM order) here; only the geometry is stubbed, the drag itself runs through dnd-kit's keyboard sensor.
   */
  function stackRowRects() {
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "getBoundingClientRect");
    restoreProperty(Element.prototype, "getBoundingClientRect", original);
    Object.defineProperty(Element.prototype, "getBoundingClientRect", {
      configurable: true,
      writable: true,
      value(this: Element) {
        const handle = this.querySelector(":scope > [role='button']");
        const parent = this.parentElement;
        if (handle && parent) {
          const index = Array.from(parent.children).filter((c) => c.querySelector(":scope > [role='button']")).indexOf(this);
          const top = index * ROW_HEIGHT_PX;
          return { x: 0, y: top, top, bottom: top + ROW_HEIGHT_PX, left: 0, right: 200, width: 200, height: ROW_HEIGHT_PX, toJSON: () => ({}) };
        }
        return { x: 0, y: 0, top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) };
      },
    });
  }

  it("reports onMove(from, to) when a row is dragged onto another row with the keyboard", async () => {
    stackRowRects();
    const user = setupUser();
    const { props } = renderOption();
    const handles = screen.getAllByText("icon-drag.svg");
    handles[0].focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    await waitFor(() => expect(props.onMove).toHaveBeenCalledTimes(1));
    expect(props.onMove).toHaveBeenCalledWith(0, 1);
  });

  it("does not report a move when the drag is cancelled", async () => {
    stackRowRects();
    const user = setupUser();
    const { props } = renderOption();
    screen.getAllByText("icon-drag.svg")[0].focus();
    await user.keyboard(" ");
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{Escape}");
    expect(props.onMove).not.toHaveBeenCalled();
  });

  it("does not report a move when a row is dropped where it started", async () => {
    stackRowRects();
    const user = setupUser();
    const { props } = renderOption();
    screen.getAllByText("icon-drag.svg")[0].focus();
    await user.keyboard(" ");
    await user.keyboard(" ");
    expect(props.onMove).not.toHaveBeenCalled();
  });
});

describe("[option] OptionItem and AutoArea", () => {
  it("shows a drag handle on every row", () => {
    renderOption();
    expect(screen.getAllByText("icon-drag.svg")).toHaveLength(ROWS.length);
  });

  function renderItem(props: Partial<Parameters<typeof OptionItem>[0]>) {
    return render(
      <DndContext>
        <SortableContext items={["a"]}>
          <OptionItem title="Solo" config={{ dataIndex: "a" }} {...props} />
        </SortableContext>
      </DndContext>
    );
  }

  it("OptionItem omits the drag handle when it is not draggable", () => {
    const { rerender } = renderItem({ draggable: false });
    expect(screen.queryByText("icon-drag.svg")).not.toBeInTheDocument();
    rerender(
      <DndContext>
        <SortableContext items={["a"]}>
          <OptionItem title="Solo" config={{ dataIndex: "a" }} />
        </SortableContext>
      </DndContext>
    );
    expect(screen.getByText("icon-drag.svg")).toBeInTheDocument();
  });

  it("OptionItem renders its extra node and, with content, a popover opened by clicking the row", async () => {
    const user = setupUser();
    renderItem({ optionExtra: <span>extra</span>, content: <p>item content</p>, popoverTitle: "Item popover", scrollable: true });
    expect(screen.getByText("extra")).toBeInTheDocument();
    await user.click(screen.getByText("Solo"));
    expect(await screen.findByText("Item popover")).toBeInTheDocument();
    expect(screen.getByText("item content")).toBeInTheDocument();
  });

  it("OptionItem falls back to an empty popover title", async () => {
    const user = setupUser();
    renderItem({ content: <p>item content</p> });
    await user.click(screen.getByText("Solo"));
    expect(await screen.findByText("item content")).toBeInTheDocument();
  });

  it("AutoArea renders its children", () => {
    render(
      <AutoArea>
        <span>auto content</span>
      </AutoArea>
    );
    expect(screen.getByText("auto content")).toBeInTheDocument();
  });
});
