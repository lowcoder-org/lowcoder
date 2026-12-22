// the helper comes first: it replaces the production store module with the test store before anything else imports it
import { mountAppRoot } from "test/compHarness.test.helpers";
import { act } from "@testing-library/react";
import { registerRestorer } from "test/teardown.test.helpers";
import history from "util/history";
import { DEFAULT_HOOK_NAMES } from "test/hooks/hooks.test.helpers";

/**
 * Sets the page URL the hook reads through the history singleton the hook listens to, and puts the original URL back through
 * it after the test, so the singleton and the browser location stay in step. A `push` made by a test leaves one more entry in
 * the history of this file's jsdom window (the history lives as long as the test file) and nothing else.
 */
function setPageUrl(path: string) {
  const original = window.location.pathname + window.location.search + window.location.hash;
  registerRestorer(() => history.replace(original));
  history.replace(path);
}

async function mountUrlParams() {
  const app = await mountAppRoot({ ui: { items: {}, layout: {} }, hooks: [] } as any);
  const view = app.render({
    views: (root: any) => {
      const hook = Object.values(root.children.hooks.children).find(
        (h: any) => h.children.name.getView() === DEFAULT_HOOK_NAMES.urlParams
      ) as any;
      return <>{hook.getView()}</>;
    },
  });
  await act(async () => {});
  return { app, view, exposed: () => (app.root().children.hooks as any).nameAndExposingInfo().url.propertyValue };
}

describe("url params hook", () => {
  test("exposes the href, the query parameters and the hash parameters of the page", async () => {
    setPageUrl("/apps/orders?status=open&page=2#section=totals&mode=edit");

    const { exposed } = await mountUrlParams();

    expect(exposed()).toEqual({
      href: window.location.href,
      query: { status: "open", page: "2" },
      hash: { section: "totals", mode: "edit" },
    });
    expect(exposed().href).toMatch(/\/apps\/orders\?status=open&page=2#section=totals&mode=edit$/);
  });

  test("exposes empty parameter objects for a URL without query and hash", async () => {
    setPageUrl("/apps/orders");

    const { exposed } = await mountUrlParams();

    expect(exposed()).toEqual({ href: window.location.href, query: {}, hash: {} });
  });

  test("decodes percent-encoded values", async () => {
    setPageUrl("/p?name=J%C3%B6rg%20K&tag=a%26b");

    const { exposed } = await mountUrlParams();

    expect(exposed().query).toEqual({ name: "Jörg K", tag: "a&b" });
  });

  test("keeps the last value of a repeated query parameter", async () => {
    setPageUrl("/p?x=1&x=2");

    const { exposed } = await mountUrlParams();

    expect(exposed().query).toEqual({ x: "2" });
  });

  test("follows a navigation of the application", async () => {
    setPageUrl("/apps/orders?status=open");
    const { exposed } = await mountUrlParams();
    expect(exposed().query).toEqual({ status: "open" });

    act(() => {
      history.push("/apps/orders?status=closed#row=7");
    });

    expect(exposed().query).toEqual({ status: "closed" });
    expect(exposed().hash).toEqual({ row: "7" });
    expect(exposed().href).toMatch(/status=closed#row=7$/);
  });

  test("follows a replacement of the current entry", async () => {
    setPageUrl("/apps/orders?status=open");
    const { exposed } = await mountUrlParams();

    act(() => {
      history.replace("/apps/orders?status=archived");
    });

    expect(exposed().query).toEqual({ status: "archived" });
  });

  test("stops listening to the history when it unmounts", async () => {
    setPageUrl("/apps/orders");
    const unlisten = jest.fn();
    const listen = jest.spyOn(history, "listen").mockImplementation(() => unlisten);
    registerRestorer(() => listen.mockRestore());

    const { view } = await mountUrlParams();
    expect(listen).toHaveBeenCalledTimes(1);
    expect(unlisten).not.toHaveBeenCalled();

    view.unmount();

    expect(unlisten).toHaveBeenCalledTimes(1);
  });
});
