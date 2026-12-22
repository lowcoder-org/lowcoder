import { act, render, screen, within } from "@testing-library/react";
import { ReactNode } from "react";
import { BoolControl } from "comps/controls/boolControl";
import { StringControl } from "comps/controls/codeControl";
import { EditorContext, EditorState } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { registerComp, uiCompRegistry } from "comps/uiCompRegistry";
import { compPluginsList } from "constants/compPluginConstants";
import { trans } from "i18n";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { mountComp, renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { registerRestorer, restoreProperty } from "test/teardown.test.helpers";
import { MultiCompBuilder } from "./multi";
import { DisabledContext, ExtendedPropertyView, HidableView, UICompBuilder, uiChildren } from "./uiCompBuilder";

// cold antd and editor rendering run slower under the full suite's load: each test that renders has its own timeout
const TEST_TIMEOUT_MS = 20000;
const slowIt = (name: string, body: (() => Promise<unknown>) | (() => void)) =>
  it(name, body as jest.ProvidesCallback, TEST_TIMEOUT_MS);

const mockNpmPackageMeta = jest.fn();
jest.mock("comps/utils/remote", () => ({
  ...jest.requireActual("comps/utils/remote"),
  getNpmPackageMeta: (...args: unknown[]) => mockNpmPackageMeta(...args),
}));

const WRAPPER_TEST_ID = "wrapper";
const VIEW_TEST_ID = "view";

const StyleComp = new MultiCompBuilder(
  { rotation: StringControl, boxShadow: StringControl },
  (props) => props
)
  .setPropertyViewFn(() => <></>)
  .build();

/** A plain ui comp: a label, a disabled flag and the style/restrict children that the padding logic reads. */
const LabelComp = new UICompBuilder(
  { label: StringControl, disabled: BoolControl },
  (props) => (
    <span data-testid={VIEW_TEST_ID} data-disabled={String(props.disabled)}>
      {props.label}
    </span>
  )
)
  .setPropertyViewFn((children) => <div data-testid="own-property">{children.label.getView()}</div>)
  .build();

/** A comp with a style child: its padding follows the rotation and the shadow. */
const RotatableComp = new UICompBuilder(
  { label: StringControl, style: StyleComp },
  (props) => <span data-testid={VIEW_TEST_ID}>{props.label}</span>
)
  .setPropertyViewFn(() => <></>)
  .build();

/** The same with a `restrictPaddingOnRotation` child: the presence of the child is the flag, its value says which kind of comp. */
const RestrictedComp = new UICompBuilder(
  { label: StringControl, style: StyleComp, restrictPaddingOnRotation: StringControl },
  (props) => <span data-testid={VIEW_TEST_ID}>{props.label}</span>
)
  .setPropertyViewFn(() => <></>)
  .build();

/** A comp that looks like a modal or a drawer to the builder: it has `showMask` and `maskClosable`. */
const OverlayComp = new UICompBuilder(
  { label: StringControl, showMask: BoolControl, maskClosable: BoolControl },
  (props) => <span data-testid={VIEW_TEST_ID}>{props.label}</span>
)
  .setPropertyViewFn(() => <></>)
  .build();

/**
 * jsdom's style parser drops values it cannot parse (the `calc(min(...))` paddings), so the style the browser would get is
 * observed where React writes it: this records every assignment to the property, then calls through.
 */
function recordStyleWrites(property: "padding" | "opacity") {
  const proto = window.CSSStyleDeclaration.prototype;
  const original = Object.getOwnPropertyDescriptor(proto, property)!;
  const writes: string[] = [];
  restoreProperty(proto, property, original);
  Object.defineProperty(proto, property, {
    ...original,
    set(this: CSSStyleDeclaration, value: string) {
      writes.push(value);
      original.set!.call(this, value);
    },
  });
  return () => {
    console.log(`[uiCompBuilder] ${property} writes: ${JSON.stringify(writes)}`);
    return writes[writes.length - 1];
  };
}

const wrapperValue = (extra: Record<string, unknown> = {}) => ({ label: "hello", dataTestId: WRAPPER_TEST_ID, ...extra });
const wrapper = () => screen.getByTestId(WRAPPER_TEST_ID);

describe("UICompBuilder: construction", () => {
  it.each(["hidden", "className", "dataTestId", "preventStyleOverwriting", "appliedThemeId"])(
    "refuses a comp that defines the reserved property %s",
    (reserved) => {
      const builder = new UICompBuilder({ [reserved]: StringControl } as any, () => null);
      expect(() => builder.build()).toThrow(`Property »${reserved}« is reserved and must not be implemented in components!`);
    }
  );

  it("adds the common children to the children of the comp", () => {
    const children = uiChildren({ label: StringControl }) as Record<string, unknown>;
    expect(Object.keys(children).sort()).toEqual(
      ["appliedThemeId", "className", "dataTestId", "hidden", "label", "preventStyleOverwriting", "showDataLoadingIndicators", "version"].sort()
    );
  });

  slowIt("the common children have their defaults", async () => {
    const mounted = await mountComp(LabelComp, { label: "x" });
    const children: any = mounted.comp().children;
    expect(children.hidden.getView()).toBe(false);
    expect(children.showDataLoadingIndicators.getView()).toBe(false);
    expect(children.preventStyleOverwriting.getView()).toBe(false);
    expect(children.version.getView()).toBe("latest");
    expect(children.className.getView()).toBe("");
  });

  slowIt("the comp exposes a ref that the view's wrapper receives", async () => {
    const rendered = await renderCompView(LabelComp, wrapperValue());
    expect((rendered.comp() as any).getRef().current).toBe(wrapper());
  });
});

describe("UICompBuilder: the rendered view", () => {
  slowIt("renders the view function with the props of the children and the class name and test id on the wrapper", async () => {
    await renderCompView(LabelComp, wrapperValue({ className: "custom-class" }));
    expect(screen.getByTestId(VIEW_TEST_ID)).toHaveTextContent("hello");
    expect(wrapper()).toHaveClass("custom-class");
    expect(wrapper().style.width).toBe("100%");
    expect(wrapper().style.height).toBe("100%");
  });

  slowIt("updates the view when a child changes", async () => {
    const rendered = await renderCompView(LabelComp, wrapperValue());
    await act(async () => {
      (rendered.comp() as any).children.label.dispatchChangeValueAction("changed");
    });
    await rendered.settle();
    expect(screen.getByTestId(VIEW_TEST_ID)).toHaveTextContent("changed");
  });

  slowIt("renders a hidden comp dimmed in the editor", async () => {
    const lastOpacity = recordStyleWrites("opacity");
    await renderCompView(LabelComp, wrapperValue({ hidden: "{{true}}" }));
    expect(lastOpacity()).toBe("50%");
    expect(screen.getByTestId(VIEW_TEST_ID).parentElement).not.toBe(wrapper());
  });

  slowIt("renders a hidden comp as it is when the app only runs (read only)", async () => {
    await renderCompView(LabelComp, wrapperValue({ hidden: "{{true}}" }), { readOnly: true });
    expect(screen.getByTestId(VIEW_TEST_ID).parentElement).toBe(wrapper());
  });

  slowIt("a visible comp has no dimming wrapper", async () => {
    await renderCompView(LabelComp, wrapperValue());
    expect(screen.getByTestId(VIEW_TEST_ID).parentElement).toBe(wrapper());
  });

  slowIt("a comp with the children of an overlay renders without the sizing wrapper", async () => {
    await renderCompView(OverlayComp, wrapperValue());
    expect(screen.getByTestId(VIEW_TEST_ID)).toHaveTextContent("hello");
    expect(screen.queryByTestId(WRAPPER_TEST_ID)).not.toBeInTheDocument();
  });
});

describe("UICompBuilder: disabled state of a parent", () => {
  const DISABLED_VALUE = { label: "x", disabled: false };

  async function viewDisabledAttribute(parentDisabled: boolean, value: Record<string, unknown>) {
    const mounted = await mountComp(LabelComp, value as any);
    const view = render(<DisabledContext.Provider value={parentDisabled}>{(mounted.comp() as any).getView()}</DisabledContext.Provider>);
    const attribute = screen.getByTestId(VIEW_TEST_ID).getAttribute("data-disabled");
    view.unmount();
    return attribute;
  }

  slowIt("a comp under a disabled parent is disabled", async () => {
    expect(await viewDisabledAttribute(true, DISABLED_VALUE)).toBe("true");
  });

  slowIt("a comp under an enabled parent keeps its own state", async () => {
    expect(await viewDisabledAttribute(false, DISABLED_VALUE)).toBe("false");
    expect(await viewDisabledAttribute(false, { label: "x", disabled: true })).toBe("true");
  });
});

describe("UICompBuilder: padding of the wrapper", () => {
  const NO_BOX_SHADOW = "0px";

  // [rotation, box shadow, restrict marker], the padding of the wrapper, the reason
  type Case = { rotation: string; boxShadow: string; restrict?: string; padding: string; reason: string };
  const cases: Case[] = [
    { rotation: "", boxShadow: "", padding: "0px", reason: "no rotation and no shadow" },
    { rotation: "0px", boxShadow: "", padding: "0px", reason: "a zero rotation" },
    { rotation: "0deg", boxShadow: "", padding: "0px", reason: "a rotation of 0deg without a shadow" },
    { rotation: "45deg", boxShadow: NO_BOX_SHADOW, padding: "calc(min(50%, 0.5 * 100%)) 0px", reason: "a rotation and a zero shadow" },
    { rotation: "45deg", boxShadow: "", padding: "calc(min(50%, 0.5 * 100%)) 0px", reason: "a rotation only" },
    { rotation: "", boxShadow: "9px", padding: "calc(min(50%, 0.1 * 100%)) 0px", reason: "a shadow only" },
    { rotation: "0deg", boxShadow: "9px", padding: "calc(min(50%, 0.1 * 100%)) 0px", reason: "a shadow and a 0deg rotation" },
    { rotation: "0px", boxShadow: "9px", padding: "0px", reason: "a zero rotation with a shadow" },
    { rotation: "", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "an empty rotation and a zero shadow" },
    { rotation: "0deg", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "0deg and a zero shadow" },
  ];

  it.each(cases)("is $padding for $reason", async ({ rotation, boxShadow, padding }) => {
    const lastPadding = recordStyleWrites("padding");
    await renderCompView(RotatableComp, wrapperValue({ style: { rotation, boxShadow } }));
    expect(lastPadding()).toBe(padding);
  }, TEST_TIMEOUT_MS);

  slowIt("is 0px for a comp without a style child", async () => {
    const lastPadding = recordStyleWrites("padding");
    await renderCompView(LabelComp, wrapperValue());
    expect(lastPadding()).toBe("0px");
  });

  describe("for a comp that restricts the padding on rotation", () => {
    const restrictCases: Case[] = [
      { restrict: "qrCode", rotation: "45deg", boxShadow: NO_BOX_SHADOW, padding: "35% 0px", reason: "a rotated qr code" },
      { restrict: "qrCode", rotation: "0deg", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "an unrotated qr code" },
      { restrict: "qrCode", rotation: "", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "a qr code with an empty rotation" },
      { restrict: "image", rotation: "45deg", boxShadow: NO_BOX_SHADOW, padding: "10% 0px", reason: "a rotated image" },
      { restrict: "image", rotation: "0deg", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "an unrotated image" },
      { restrict: "controlButton", rotation: "45deg", boxShadow: NO_BOX_SHADOW, padding: "10% 0px", reason: "a rotated control button" },
      { restrict: "controlButton", rotation: "0deg", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "an unrotated control button" },
      { restrict: "other", rotation: "45deg", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "another marker" },
      { restrict: "qrCode", rotation: "", boxShadow: "9px", padding: "calc(min(50%, 0.1 * 100%)) 0px", reason: "a qr code with a shadow (the rule for shadows applies)" },
      { restrict: "", rotation: "45deg", boxShadow: NO_BOX_SHADOW, padding: "0px", reason: "a restricted comp without a marker" },
    ];

    it.each(restrictCases)("is $padding for $reason", async ({ rotation, boxShadow, restrict, padding }) => {
      const lastPadding = recordStyleWrites("padding");
      await renderCompView(RestrictedComp, wrapperValue({ style: { rotation, boxShadow }, restrictPaddingOnRotation: restrict }));
      expect(lastPadding()).toBe(padding);
    }, TEST_TIMEOUT_MS);
  });

  describe("for a rotation together with a shadow", () => {
    // COV-DEF-506: the padding adds the rotation (a string such as "45") and the shadow (a number) with `+`, which
    // concatenates them ("45" + 9 = "459") (plans/coverage-defects.md)
    let padding: string;
    let rotationOnlyPadding: string;
    let shadowOnlyPadding: string;

    const paddingFor = async (style: Record<string, string>) => {
      const lastPadding = recordStyleWrites("padding");
      await renderCompView(RotatableComp, wrapperValue({ style }));
      return lastPadding();
    };

    beforeEach(async () => {
      padding = await paddingFor({ rotation: "9deg", boxShadow: "9px" });
      rotationOnlyPadding = await paddingFor({ rotation: "9deg" });
      shadowOnlyPadding = await paddingFor({ boxShadow: "9px" });
    }, TEST_TIMEOUT_MS);

    it("pads by a percentage that is capped at 50% and differs from either input alone (precondition)", () => {
      console.log(`[uiCompBuilder] padding for 9deg + 9px: ${padding}; 9deg: ${rotationOnlyPadding}; 9px: ${shadowOnlyPadding}`);
      const CAPPED_PADDING = /^calc\(min\(50%, [\d.]+ \* 100%\)\) 0px$/;
      expect(padding).toMatch(CAPPED_PADDING);
      expect(rotationOnlyPadding).toMatch(CAPPED_PADDING);
      expect(shadowOnlyPadding).toMatch(CAPPED_PADDING);
      expect(padding).not.toBe(rotationOnlyPadding);
      expect(padding).not.toBe(shadowOnlyPadding);
    });

    it.failing("COV-DEF-506 adds the rotation and the shadow as numbers", () => {
      // (9 + 9) / 90 = 0.2
      expect(padding).toBe("calc(min(50%, 0.2 * 100%)) 0px");
    });
  });
});

describe("HidableView", () => {
  const renderIn = (readOnly: boolean, hidden: boolean): HTMLElement => {
    const { container } = render(
      <ExternalEditorContext.Provider value={{ readOnly } as any}>
        <HidableView hidden={hidden}>
          <span>content</span>
        </HidableView>
      </ExternalEditorContext.Provider>
    );
    return container;
  };

  it("dims hidden content in the editor", () => {
    const lastOpacity = recordStyleWrites("opacity");
    const container = renderIn(false, true);
    expect(lastOpacity()).toBe("50%");
    expect(within(container).getByText("content").parentElement).not.toBe(container);
  });

  it("shows visible content as it is in the editor", () => {
    const container = renderIn(false, false);
    expect(within(container).getByText("content").parentElement).toBe(container);
  });

  it("shows hidden content as it is when read only", () => {
    const container = renderIn(true, true);
    expect(within(container).getByText("content").parentElement).toBe(container);
  });
});

describe("ExtendedPropertyView", () => {
  const PLUGIN = compPluginsList[0];
  const PLUGIN_TYPE = "pluginComp";
  const PLUGIN_ITEM = "p1";
  const VERSIONS = { "1.0.0": {}, "1.1.0": {}, "2.0.0": {} };

  /** The clickable entry of the dropdown (the listbox of the accessibility tree has an `option` role but does not take clicks). */
  async function dropdownOption(version: string) {
    const entries = await screen.findAllByText(version);
    const entry = entries.find((element) => element.classList.contains("ant-select-item-option-content"));
    if (!entry) {
      throw new Error(`precondition: the dropdown has no entry for ${version}`);
    }
    return entry;
  }

  function stubLocationReload() {
    const reload = jest.fn();
    restoreProperty(window, "location", Object.getOwnPropertyDescriptor(window, "location"));
    delete (window as any).location;
    (window as any).location = { reload };
    return reload;
  }

  /** The panel of a comp as the editor shows it, with the selected comp being of the given registered type. */
  async function renderPanel(selectedType: string | undefined, fakeTimers = false, children: ReactNode = <div>own section</div>) {
    const mounted = await mountComp(LabelComp, { label: "x" });
    const store = createEditorStore();
    const selectedComp = selectedType ? { children: { compType: { getView: () => selectedType } } } : undefined;
    const editorState = {
      selectedComps: () => (selectedComp ? { [PLUGIN_ITEM]: selectedComp } : {}),
      nameAndExposingInfo: () => ({}),
    } as unknown as EditorState;
    const user = setupUser({ fakeTimers });
    const view = render(
      <EditorStoreProvider store={store}>
        <EditorContext.Provider value={editorState}>
          <ExtendedPropertyView childrenMap={mounted.comp().children as any}>{children}</ExtendedPropertyView>
        </EditorContext.Provider>
      </EditorStoreProvider>
    );
    return { user, view, mounted };
  }

  beforeEach(() => {
    const before = { ...uiCompRegistry };
    registerRestorer(() => {
      Object.keys(uiCompRegistry).forEach((key) => delete uiCompRegistry[key]);
      Object.assign(uiCompRegistry, before);
    });
    registerComp(PLUGIN_TYPE, { name: "Plugin", enName: "Plugin", compName: PLUGIN, keywords: "", comp: LabelComp, layoutInfo: { w: 1, h: 1 } } as any);
    registerComp("plainComp", { name: "Plain", enName: "Plain", compName: "plain-comp", keywords: "", comp: LabelComp, layoutInfo: { w: 1, h: 1 } } as any);
  });

  slowIt("shows the children and the section with the common properties", async () => {
    await renderPanel(undefined);
    expect(screen.getByText("own section")).toBeInTheDocument();
    expect(screen.getByText(trans("prop.component"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.className"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.dataTestId"))).toBeInTheDocument();
    expect(screen.getByText(trans("prop.preventOverwriting"))).toBeInTheDocument();
    expect(screen.queryByText("Component Version")).not.toBeInTheDocument();
    expect(mockNpmPackageMeta).not.toHaveBeenCalled();
  });

  slowIt("shows no version section and asks no registry for a comp that is not a plugin", async () => {
    await renderPanel("plainComp");
    expect(screen.queryByText("Component Version")).not.toBeInTheDocument();
    expect(mockNpmPackageMeta).not.toHaveBeenCalled();
  });

  slowIt("a plugin comp gets the version section, filled with the versions of its package, newest first", async () => {
    mockNpmPackageMeta.mockResolvedValue({ versions: VERSIONS });
    const { user } = await renderPanel(PLUGIN_TYPE);

    expect(await screen.findByText("Component Version")).toBeInTheDocument();
    expect(mockNpmPackageMeta).toHaveBeenCalledWith(PLUGIN);
    await user.click(screen.getByRole("combobox"));
    // the list is virtual: jsdom has no height, so only the first entries are rendered; the order is what matters here
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-label")).slice(0, 2)).toEqual(["2.0.0", "1.1.0"]);
  });

  slowIt("a plugin comp keeps the latest version as the only choice when the registry has no versions", async () => {
    mockNpmPackageMeta.mockResolvedValue({});
    const { user } = await renderPanel(PLUGIN_TYPE);

    expect(await screen.findByText("Component Version")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.getAttribute("aria-label"))).toEqual(["latest"]);
  });

  slowIt("choosing a version stores it in the comp and reloads the page a second later", async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    mockNpmPackageMeta.mockResolvedValue({ versions: VERSIONS });
    const reload = stubLocationReload();
    const { user, mounted } = await renderPanel(PLUGIN_TYPE, true);
    expect(await screen.findByText("Component Version")).toBeInTheDocument();

    await user.click(screen.getByRole("combobox"));
    await user.click(await dropdownOption("1.1.0"));

    await act(async () => {
      jest.advanceTimersByTime(999);
    });
    expect((mounted.comp() as any).children.version.getView()).toBe("1.1.0");
    expect(reload).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  slowIt("does not reload after the panel went away", async () => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
    mockNpmPackageMeta.mockResolvedValue({ versions: VERSIONS });
    const reload = stubLocationReload();
    const { user, view } = await renderPanel(PLUGIN_TYPE, true);
    expect(await screen.findByText("Component Version")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox"));
    await user.click(await dropdownOption("1.1.0"));

    view.unmount();
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(reload).not.toHaveBeenCalled();
  });
});

describe("UICompBuilder: property view", () => {
  slowIt("shows the property view of the comp inside the shared section", async () => {
    const { view } = await renderPropertyView(LabelComp, { label: "panel text" });
    expect(await within(view.container).findByTestId("own-property")).toHaveTextContent("panel text");
    expect(within(view.container).getByText(trans("prop.component"))).toBeInTheDocument();
  });
});
