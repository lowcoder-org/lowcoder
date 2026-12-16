import { render, screen, waitFor, within } from "@testing-library/react";
import { CompIDE } from "ide/CompIde";
import { CanvasContainerID } from "constants/domLocators";
import { EMPTY_APP_DSL, mountAppRoot } from "test/compHarness.test.helpers";
import { stubElementSizes, stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { PROBE_SECOND_VIEW_TEST_ID, PROBE_SECOND_VIEW_TEXT, PROBE_VIEW_TEST_ID, ProbeWithMethods, ProbeWithoutMethods } from "test/appShell/probeComp.test.helpers";
import { appShellTest } from "test/appShell/appShell.test.helpers";

const PACKAGE_NAME = "my-comps";
const PACKAGE_VERSION = "1.2.3";
const FIRST = "probeOne";
const SECOND = "probeTwo";
const COMP_MAP = { [FIRST]: ProbeWithMethods, [SECOND]: ProbeWithoutMethods };
const COMP_META = { [FIRST]: { name: FIRST, layoutInfo: { w: 3, h: 4 } }, [SECOND]: { name: SECOND } };

beforeEach(() => {
  stubMatchMedia(false);
  stubElementSizes();
});

async function renderIde() {
  const app = await mountAppRoot(EMPTY_APP_DSL);
  return render(
    app.wrap(<CompIDE compMap={COMP_MAP} compMeta={COMP_META} packageName={PACKAGE_NAME} packageVersion={PACKAGE_VERSION} />)
  );
}

const previewSize = () => {
  const sized = document.querySelector(`#${CanvasContainerID} > div`) as HTMLElement;
  return { width: sized.style.width, height: sized.style.height };
};

describe("CompIDE", () => {
  appShellTest("shows the package name and version, and one menu entry per comp", async () => {
    await renderIde();

    expect(screen.getByText(PACKAGE_NAME)).toBeInTheDocument();
    expect(screen.getByText(/Version: 1\.2\.3/)).toBeInTheDocument();
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual([FIRST, SECOND]);
  });

  appShellTest("opens the first comp, sized from its layout info", async () => {
    await renderIde();

    await waitFor(() => expect(document.querySelector(`[data-testid="${PROBE_VIEW_TEST_ID}"]`)).not.toBeNull());
    expect(previewSize()).toEqual({ width: `${3 * 48}px`, height: `${4 * 7}px` });
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: FIRST })).toHaveClass("ant-menu-item-selected");
  });

  appShellTest("switches to the comp that is selected, using the default size when it has no layout info", async () => {
    const user = setupUser();
    await renderIde();
    await waitFor(() => expect(previewSize().width).toBe(`${3 * 48}px`));

    await user.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: SECOND }));

    await waitFor(() => expect(previewSize()).toEqual({ width: `${5 * 48}px`, height: `${5 * 7}px` }));
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: SECOND })).toHaveClass("ant-menu-item-selected");
    expect(document.querySelector(`[data-testid="${PROBE_VIEW_TEST_ID}"]`)).toBeNull();
    expect(screen.getByTestId(PROBE_SECOND_VIEW_TEST_ID)).toHaveTextContent(PROBE_SECOND_VIEW_TEXT);
  });
});
