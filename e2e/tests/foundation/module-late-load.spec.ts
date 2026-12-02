import { moduleApp } from "../../src/dsl/builders";
import { expect, test } from "../../src/fixtures";
import {
  holdBackLibrary,
  moduleWithPreloadLibrary,
  scenarioModuleDsl,
  SLOW_LIBRARY_BODY,
  SLOW_LIBRARY_DELAY_MS,
  SLOW_LIBRARY_PATH,
} from "../../src/modules/moduleScenario";

const SAME_ORIGIN_PAGE = "/user/auth/login";
const SHORT_DELAY_MS = 700;
/** Timer and scheduling slack when a measured delay is compared with the delay that was asked for. */
const DELAY_TOLERANCE_MS = 50;

/** Unit tests of the helpers that make a module load late. */
test.describe("module that loads late", () => {
  test("moduleWithPreloadLibrary adds the library to a copy and keeps the module's own parts", () => {
    const original = scenarioModuleDsl();
    const before = JSON.stringify(original);

    const withLibrary = moduleWithPreloadLibrary(original) as { ui: unknown; preload: { libs: string[] } };

    expect(withLibrary.preload, "the library is the module's one preload library").toEqual({ libs: [SLOW_LIBRARY_PATH] });
    expect(withLibrary.ui, "the module's page is the same").toEqual((original as { ui: unknown }).ui);
    expect(JSON.stringify(original), "the module it was given is not changed").toBe(before);
    expect((moduleWithPreloadLibrary(moduleApp({}), "/other.js") as { preload: unknown }).preload, "another path").toEqual({ libs: ["/other.js"] });
  });

  test("holdBackLibrary answers the path after the delay with the body, and leaves other paths alone", async ({ page }) => {
    await page.goto(SAME_ORIGIN_PAGE);
    await holdBackLibrary(page, SLOW_LIBRARY_PATH, SHORT_DELAY_MS);

    const held = await page.evaluate(async (path) => {
      const started = performance.now();
      const response = await fetch(path);
      const body = await response.text();
      return { status: response.status, body, elapsed: performance.now() - started };
    }, SLOW_LIBRARY_PATH);

    expect(held.status, "status").toBe(200);
    expect(held.body, "body").toBe(SLOW_LIBRARY_BODY);
    expect(held.elapsed, "the answer waited for the delay").toBeGreaterThanOrEqual(SHORT_DELAY_MS - DELAY_TOLERANCE_MS);
    const other = await page.evaluate(async () => {
      const started = performance.now();
      await fetch("/api/serverSettings");
      return performance.now() - started;
    });
    expect(other, "another path is not held back").toBeLessThan(SHORT_DELAY_MS);
  });

  test("the default delay is longer than the 600 ms a page-load query waits", () => {
    expect(SLOW_LIBRARY_DELAY_MS).toBeGreaterThan(600 * 3);
  });
});
