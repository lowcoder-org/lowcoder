import { act, fireEvent, waitFor } from "@testing-library/react";
import { getIconExtension, iconRegexp, iconWidgetClass } from "./iconExtension";
import { mountView, stubRangeGeometry } from "test/codeEditor/codeEditor.test.helpers";

const ICON = '"/icon:antd/homeoutlined"';

// the widget renders a React root of its own and loads the icon asynchronously: both inside act, as in the app's React tree
async function mount(doc: string) {
  stubRangeGeometry();
  let mounted!: ReturnType<typeof mountView>;
  await act(async () => {
    mounted = mountView(doc, getIconExtension(true));
  });
  return mounted;
}

describe("iconRegexp", () => {
  const matches = (text: string) => text.match(iconRegexp) ?? [];

  it("matches quoted icon references with letters, digits, dash, underscore and slashes", () => {
    expect(matches('{"icon": "/icon:antd/home-outlined_2"}')).toEqual(['"/icon:antd/home-outlined_2"']);
    expect(matches('"/icon:a" "/icon:b/c"')).toEqual(['"/icon:a"', '"/icon:b/c"']);
  });

  it("does not match unquoted, empty or malformed references", () => {
    expect(matches("/icon:antd/home")).toEqual([]);
    expect(matches('"/icon:"')).toEqual([]);
    expect(matches('"/icons:antd/home"')).toEqual([]);
    expect(matches('"/icon:ant d"')).toEqual([]);
  });
});

describe("getIconExtension", () => {
  it("is an empty extension unless icons are enabled", () => {
    expect(getIconExtension(false)).toEqual([]);
    expect(getIconExtension(undefined)).toEqual([]);
  });

  it("is the same plugin on every call when enabled", () => {
    expect(getIconExtension(true)).toBe(getIconExtension(true));
    expect(getIconExtension(true)).not.toEqual([]);
  });

  it("replaces a quoted icon reference by an icon widget and leaves other text", async () => {
    const m = await mount(`a ${ICON} b`);
    try {
      await waitFor(() => expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).not.toBeNull());
      expect(m.view.contentDOM.textContent).not.toContain("/icon:");
      expect(m.view.contentDOM.textContent).toContain("a ");
      expect(m.view.contentDOM.textContent).toContain(" b");
      expect(m.view.state.doc.toString()).toBe(`a ${ICON} b`);
    } finally {
      m.destroy();
    }
  });

  it("shows plain text, without widgets, when icons are not enabled", () => {
    stubRangeGeometry();
    const m = mountView(`a ${ICON}`, getIconExtension(false));
    try {
      expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).toBeNull();
      expect(m.view.contentDOM.textContent).toContain("/icon:antd/homeoutlined");
    } finally {
      m.destroy();
    }
  });

  it("creates widgets for each reference and keeps them as atomic ranges", async () => {
    const m = await mount(`${ICON} ${'"/icon:antd/useroutlined"'}`);
    try {
      await waitFor(() => expect(m.view.dom.querySelectorAll(`.${iconWidgetClass}`)).toHaveLength(2));
      const first = ICON.length;
      // the cursor skips the whole reference as one unit
      m.view.dispatch({ selection: { anchor: 0 } });
      const moved = m.view.moveByChar(m.view.state.selection.main, true);
      expect(moved.head).toBe(first);
    } finally {
      m.destroy();
    }
  });

  it("lets the editor handle a mouse down on the widget (the widget does not ignore the event)", async () => {
    const m = await mount(`a ${ICON} b`);
    try {
      await waitFor(() => expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).not.toBeNull());
      const widget = m.view.dom.querySelector(`.${iconWidgetClass}`) as HTMLElement;
      const notCancelledByEditor = fireEvent.mouseDown(widget);
      expect(notCancelledByEditor).toBe(false); // CodeMirror's own mousedown handler ran and prevented the default
      expect(m.view.state.doc.toString()).toBe(`a ${ICON} b`);
    } finally {
      m.destroy();
    }
  });

  it("follows the document: a typed reference becomes a widget, a deleted one disappears", async () => {
    const m = await mount("x");
    try {
      expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).toBeNull();
      await act(async () => {
        m.view.dispatch({ changes: { from: 1, insert: ` ${ICON}` } });
      });
      await waitFor(() => expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).not.toBeNull());
      await act(async () => {
        m.view.dispatch({ changes: { from: 1, to: m.view.state.doc.length, insert: "" } });
      });
      expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).toBeNull();
      expect(m.view.state.doc.toString()).toBe("x");
    } finally {
      m.destroy();
    }
  });

  it("replaces the widget when the icon reference is replaced by another one", async () => {
    const m = await mount(ICON);
    try {
      await waitFor(() => expect(m.view.dom.querySelector(`.${iconWidgetClass}`)).not.toBeNull());
      const original = m.view.dom.querySelector(`.${iconWidgetClass}`)!;
      await act(async () => {
        m.view.dispatch({ changes: { from: 0, to: ICON.length, insert: '"/icon:antd/useroutlined"' } });
      });
      await waitFor(() => expect(m.view.dom.querySelectorAll(`.${iconWidgetClass}`)).toHaveLength(1));
      const replacement = m.view.dom.querySelector(`.${iconWidgetClass}`)!;
      expect(replacement).not.toBe(original); // a different widget, not the old one reused
      await waitFor(() => expect(replacement.querySelector("svg")).not.toBeNull()); // and it renders the new icon
      expect(original.isConnected).toBe(false);
      expect(m.view.state.doc.toString()).toBe('"/icon:antd/useroutlined"');
    } finally {
      m.destroy();
    }
  });
});
