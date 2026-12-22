import { act, waitFor } from "@testing-library/react";
import { getIconExtension, iconWidgetClass } from "./iconExtension";
import { mountView, stubRangeGeometry } from "test/codeEditor/codeEditor.test.helpers";

// The widget renders `useIcon(value)` in a React root of its own. The icon loader is replaced by a hook that records
// when the component that uses it mounts and unmounts: this is the only way to see React's cleanup of the widget root.
const mockLifecycle = { mounted: 0, unmounted: 0 };
jest.mock("lowcoder-design/src/components/iconSelect", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    useIcon: () => {
      useEffect(() => {
        mockLifecycle.mounted++;
        return () => {
          mockLifecycle.unmounted++;
        };
      }, []);
      return undefined;
    },
  };
});

const ICON = '"/icon:antd/homeoutlined"';

beforeEach(() => {
  mockLifecycle.mounted = 0;
  mockLifecycle.unmounted = 0;
});

describe("icon widget lifecycle", () => {
  let view: ReturnType<typeof mountView>["view"];
  beforeEach(async () => {
    stubRangeGeometry();
    await act(async () => {
      view = mountView(`a ${ICON}`, getIconExtension(true)).view;
    });
    await waitFor(() => expect(mockLifecycle.mounted).toBe(1));
    await act(async () => {
      view.dispatch({ changes: { from: 1, to: view.state.doc.length, insert: "" } }); // the user deletes the icon
    });
  });

  it("COV-DEF-755 precondition: the widget's element leaves the editor when its reference is deleted", () => {
    expect(view.dom.querySelector(`.${iconWidgetClass}`)).toBeNull();
    expect(view.state.doc.toString()).toBe("a");
  });

  // COV-DEF-755: IconWidget.toDOM creates a React root and drops the handle, there is no `destroy()` on the widget,
  // so the root and the component inside stay mounted after CodeMirror removes the element (plans/coverage-defects.md)
  it.failing("COV-DEF-755 unmounts the React tree of a widget that CodeMirror removed", () => {
    expect(mockLifecycle.unmounted).toBe(1);
  });
});
