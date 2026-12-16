import { render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import {
  IconSelect,
  IconSelectBase,
  iconPrefix,
  removeQuote,
  useIcon,
} from "lowcoder-design/src/components/iconSelect";
import userEvent from "@testing-library/user-event";
import { setupUser } from "test/user.test.helpers";

/**
 * `setupUser()` without the pointer-events check and the per-step delay: the check walks the computed style of every
 * ancestor, which is slow next to the thousands of icons this picker lists. `setupUser()` runs first so that its
 * clipboard restoration stays registered.
 */
function setupFastUser() {
  setupUser();
  return userEvent.setup({ pointerEventsCheck: 0, delay: null });
}

// the first call loads and indexes the FontAwesome packs; later calls use the cache of the module
const CATALOG_LOAD_TIMEOUT_MS = 30000;
const TRIGGER_LABEL = "pick an icon";
const SEARCH_PLACEHOLDER = "Search icon";
const TITLE = "Select icon";
const ARROW_RIGHT_KEY = "solid/arrow-right";
const HOUSE_KEY = "solid/house";
const ANTD_KEY_PREFIX = "antd/";

async function openPicker(user: ReturnType<typeof setupFastUser>) {
  await user.click(screen.getByRole("button", { name: TRIGGER_LABEL }));
  return screen.findByPlaceholderText(SEARCH_PLACEHOLDER);
}

/** The icon keys shown in the (virtualized) list right now. */
function visibleKeys() {
  return Array.from(document.querySelectorAll("div"))
    .filter((el) => el.children.length === 0 && /^(solid|regular|antd)\//.test(el.textContent ?? ""))
    .map((el) => el.textContent as string);
}

describe("[iconSelect] removeQuote", () => {
  it.each([
    ["undefined", undefined, ""],
    ["empty", "", ""],
    ["plain", "solid/house", "solid/house"],
    ["double quoted", '"solid/house"', "solid/house"],
    ["only a leading quote", '"solid/house', '"solid/house'],
    ["only a trailing quote", 'solid/house"', 'solid/house"'],
  ])("%s", (_name, input, expected) => {
    expect(removeQuote(input)).toBe(expected);
  });
});

describe("[iconSelect] useIcon", () => {
  function IconProbe({ value }: { value?: string }) {
    const icon = useIcon(value);
    return <div data-testid="probe">{icon ? icon.title : "none"}</div>;
  }

  it(
    "resolves an icon key written with the prefix and with quotes",
    async () => {
      const { rerender } = render(<IconProbe value={`${iconPrefix}${HOUSE_KEY}`} />);
      await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("House"), {
        timeout: CATALOG_LOAD_TIMEOUT_MS,
      });
      rerender(<IconProbe value={`"${iconPrefix}${ARROW_RIGHT_KEY}"`} />);
      await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("Arrow Right"));
    },
    CATALOG_LOAD_TIMEOUT_MS + 5000
  );

  it("resolves nothing for a value without the prefix, an unknown key or no value", async () => {
    const { rerender } = render(<IconProbe value={HOUSE_KEY} />);
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("none"));
    rerender(<IconProbe value={`${iconPrefix}solid/no-such-icon`} />);
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveTextContent("none"));
    rerender(<IconProbe />);
    expect(screen.getByTestId("probe")).toHaveTextContent("none");
  });

  it("gives antd icons a title from their key", async () => {
    render(<IconProbe value={`${iconPrefix}${ANTD_KEY_PREFIX}homeoutlined`} />);
    await waitFor(() => expect(screen.getByTestId("probe")).not.toHaveTextContent("none"));
    expect(screen.getByTestId("probe").textContent).toMatch(/home/i);
  });
});

describe("[iconSelect] IconSelect", () => {
  it(
    "opens on click, lists the catalog and reports the clicked icon with the prefix",
    async () => {
      const user = setupFastUser();
      const onChange = jest.fn();
      render(
        <IconSelect onChange={onChange}>
          <button>{TRIGGER_LABEL}</button>
        </IconSelect>
      );
      expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
      await openPicker(user);
      expect(screen.getByText(TITLE)).toBeInTheDocument();
      await waitFor(() => expect(visibleKeys().length).toBeGreaterThan(0), { timeout: CATALOG_LOAD_TIMEOUT_MS });

      const search = screen.getByPlaceholderText(SEARCH_PLACEHOLDER);
      await user.type(search, "arrow right");
      const item = await screen.findByText(ARROW_RIGHT_KEY);
      await user.click(item);
      expect(onChange).toHaveBeenCalledTimes(1);
      expect(onChange).toHaveBeenCalledWith(`${iconPrefix}${ARROW_RIGHT_KEY}`);
    },
    CATALOG_LOAD_TIMEOUT_MS + 5000
  );

  it("narrows the list to the entries that contain every search token", async () => {
    const user = setupFastUser();
    render(
      <IconSelect onChange={jest.fn()}>
        <button>{TRIGGER_LABEL}</button>
      </IconSelect>
    );
    const search = await openPicker(user);
    await waitFor(() => expect(visibleKeys().length).toBeGreaterThan(0));
    const unfilteredCount = visibleKeys().length;
    await user.type(search, "arrow right");
    await screen.findByText(ARROW_RIGHT_KEY);
    // matching is on the title and every alias of an icon, so a key need not contain the tokens itself
    expect(visibleKeys()).not.toContain(HOUSE_KEY);
    expect(visibleKeys().length).toBeLessThan(unfilteredCount);
    await user.clear(search);
    await user.type(search, "zzzz-no-such-icon");
    await waitFor(() => expect(visibleKeys()).toEqual([]));
  });

  it("searches by the keywords supplied for an icon name", async () => {
    const user = setupFastUser();
    render(
      <IconSelect onChange={jest.fn()} searchKeywords={{ house: "homestead" }}>
        <button>{TRIGGER_LABEL}</button>
      </IconSelect>
    );
    const search = await openPicker(user);
    await user.type(search, "homestead");
    expect(await screen.findByText(HOUSE_KEY)).toBeInTheDocument();
    expect(visibleKeys()).toEqual(expect.arrayContaining([HOUSE_KEY]));
  });

  it("keeps only the antd icons for IconType OnlyAntd and none of them for default", async () => {
    const user = setupFastUser();
    const { unmount } = render(
      <IconSelect onChange={jest.fn()} IconType="OnlyAntd">
        <button>{TRIGGER_LABEL}</button>
      </IconSelect>
    );
    await openPicker(user);
    await waitFor(() => expect(visibleKeys().length).toBeGreaterThan(0));
    expect(visibleKeys().every((key) => key.startsWith(ANTD_KEY_PREFIX))).toBe(true);
    unmount();

    render(
      <IconSelect onChange={jest.fn()} IconType="default">
        <button>{TRIGGER_LABEL}</button>
      </IconSelect>
    );
    await openPicker(user);
    await waitFor(() => expect(visibleKeys().length).toBeGreaterThan(0));
    expect(visibleKeys().some((key) => key.startsWith(ANTD_KEY_PREFIX))).toBe(false);
  });

  it("includes both families for IconType All", async () => {
    const user = setupFastUser();
    render(
      <IconSelect onChange={jest.fn()} IconType="All">
        <button>{TRIGGER_LABEL}</button>
      </IconSelect>
    );
    const search = await openPicker(user);
    await user.type(search, "house");
    await screen.findByText(HOUSE_KEY);
    await user.clear(search);
    await user.type(search, "home");
    await waitFor(() => expect(visibleKeys().some((key) => key.startsWith(ANTD_KEY_PREFIX))).toBe(true));
  });

  it("closes through the close icon", async () => {
    const user = setupFastUser();
    render(
      <IconSelect onChange={jest.fn()}>
        <button>{TRIGGER_LABEL}</button>
      </IconSelect>
    );
    await openPicker(user);
    const popup = screen.getByText(TITLE).closest(".dragHandle") as HTMLElement;
    await user.click(within(popup).getByText("icon-close.svg"));
    await waitFor(() => expect(screen.queryByText(TITLE)).not.toBeInTheDocument());
  });
});

describe("[iconSelect] IconSelectBase", () => {
  it("is controlled by `visible` and renders into the given parent", async () => {
    const parent = document.createElement("div");
    parent.setAttribute("data-testid", "parent");
    document.body.appendChild(parent);
    const setVisible = jest.fn();
    try {
      const { rerender } = render(
        <IconSelectBase onChange={jest.fn()} visible={false} setVisible={setVisible} parent={parent}>
          <button>{TRIGGER_LABEL}</button>
        </IconSelectBase>
      );
      expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
      rerender(
        <IconSelectBase onChange={jest.fn()} visible setVisible={setVisible} parent={parent}>
          <button>{TRIGGER_LABEL}</button>
        </IconSelectBase>
      );
      expect(await screen.findByText(TITLE)).toBeInTheDocument();
      expect(within(parent).getByText(TITLE)).toBeInTheDocument();
    } finally {
      document.body.removeChild(parent);
    }
  });

  it("asks the owner to hide it from the close icon, and tolerates a missing setVisible", async () => {
    const user = setupFastUser();
    const setVisible = jest.fn();
    const { unmount } = render(
      <IconSelectBase onChange={jest.fn()} visible setVisible={setVisible}>
        <button>{TRIGGER_LABEL}</button>
      </IconSelectBase>
    );
    await user.click(await screen.findByText("icon-close.svg"));
    expect(setVisible).toHaveBeenCalledWith(false);
    unmount();

    render(
      <IconSelectBase onChange={jest.fn()} visible>
        <button>{TRIGGER_LABEL}</button>
      </IconSelectBase>
    );
    await user.click(await screen.findByText("icon-close.svg"));
    expect(screen.getByText(TITLE)).toBeInTheDocument();
  });

  it("uses the latest onChange for a click after the prop changed", async () => {
    const user = setupFastUser();
    const first = jest.fn();
    const second = jest.fn();
    function Host() {
      const [handler, setHandler] = useState(() => first);
      return (
        <>
          <button onClick={() => setHandler(() => second)}>swap</button>
          <IconSelectBase onChange={handler} visible>
            <button>{TRIGGER_LABEL}</button>
          </IconSelectBase>
        </>
      );
    }
    render(<Host />);
    const search = await screen.findByPlaceholderText(SEARCH_PLACEHOLDER);
    await user.type(search, "house");
    await user.click(screen.getByRole("button", { name: "swap" }));
    await user.click(await screen.findByText(HOUSE_KEY));
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith(`${iconPrefix}${HOUSE_KEY}`);
  });
});
