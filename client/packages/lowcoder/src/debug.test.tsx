import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, useLocation } from "react-router-dom";
import Main from "./debug";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { appShellTest } from "test/appShell/appShell.test.helpers";
import { trans } from "i18n";

const MENU_KEYS = [
  "input",
  "table",
  "button",
  "nav",
  "view",
  "query",
  "time",
  "timeRange",
  "date",
  "dateRange",
  "windowSizeHook",
  "titleHook",
  "currentTime",
];
const CANVAS_LABEL = "CANVAS:";
const PROPERTY_LABEL = "PROPERTY PANE:";
const TITLE_HOOK_DEFAULT = "Title Test";

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes();
  const title = document.title;
  registerRestorer(() => {
    document.title = title;
  });
});

function LocationProbe() {
  return <span data-testid="location">{useLocation().pathname}</span>;
}

async function renderDebug(path: string) {
  const app = await mountAppRoot(EMPTY_APP_DSL);
  return render(
    app.wrap(
      <MemoryRouter initialEntries={[path]}>
        <Route path="/debug_comp/:name?">
          <Main />
        </Route>
        <LocationProbe />
      </MemoryRouter>
    )
  );
}

const menu = () => screen.findByRole("menu");

describe("debug page", () => {
  appShellTest("shows the loading text, then the switcher with one entry per debuggable comp", async () => {
    await renderDebug("/debug_comp");
    // the comp container is created asynchronously: the first frame has only the loading text
    expect(screen.getByText("loading")).toBeInTheDocument();

    const items = within(await menu()).getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("title"))).toEqual(MENU_KEYS);
    expect(screen.queryByText("loading")).toBeNull();
    expect(document.body.textContent).toContain(trans("debug.switch"));
    expect(screen.getByText(CANVAS_LABEL)).toBeInTheDocument();
    expect(screen.getByText(PROPERTY_LABEL)).toBeInTheDocument();
  });

  appShellTest("shows no comp when the address names none, and no selected entry", async () => {
    await renderDebug("/debug_comp");

    await menu();
    expect(document.querySelector(".ant-menu-item-selected")).toBeNull();
    expect(document.title).not.toBe(TITLE_HOOK_DEFAULT);
  });

  appShellTest("shows the comp the address names, selected in the switcher", async () => {
    await renderDebug("/debug_comp/titleHook");

    // the comp's view runs the title hook with the default title of the comp
    await waitFor(() => expect(document.title).toBe(TITLE_HOOK_DEFAULT));
    expect(within(await menu()).getByRole("menuitem", { name: "titleHook" })).toHaveClass("ant-menu-item-selected");
  });

  appShellTest("lists the data of a hook comp under the canvas", async () => {
    await renderDebug("/debug_comp/windowSizeHook");

    await waitFor(() => expect(screen.getByText(CANVAS_LABEL).parentElement!.textContent).toContain("width"));
  });

  appShellTest("ticks the clock of the time hook comp every second", async () => {
    await renderDebug("/debug_comp/currentTime");

    const timeShown = () => /"time":(\d+)/.exec(screen.getByText(CANVAS_LABEL).parentElement!.textContent ?? "")?.[1];
    // the hook starts at 0 and takes the time of day with its first tick, then ticks again
    await waitFor(() => expect(timeShown()).toBe("0"));
    const first = await waitFor(() => {
      expect(timeShown()).toMatch(/^\d{13}$/);
      return timeShown()!;
    }, { timeout: 4000 });
    await waitFor(() => expect(Number(timeShown())).toBeGreaterThan(Number(first)), { timeout: 4000 });
  });

  appShellTest("goes to the address of the comp that is clicked in the switcher", async () => {
    const user = setupUser();
    await renderDebug("/debug_comp");

    await user.click(within(await menu()).getByRole("menuitem", { name: "windowSizeHook" }));

    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("/debug_comp/windowSizeHook"));
    await waitFor(() => expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: "windowSizeHook" })).toHaveClass("ant-menu-item-selected"));
  });
});
