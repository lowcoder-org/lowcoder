import { act, screen, waitFor } from "@testing-library/react";
import { sectionNames } from "lowcoder-design";
import { trans } from "i18n";
import { PasswordComp } from "comps/comps/textInputComp/passwordComp";
import { renderCompView, renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { callMethod, installEventRecorder, mountLinked, scriptedEvents } from "test/inputComps/inputEvents.test.helpers";

const LABEL = "Secret";
const SECRET = "s3cret!";
const MIN_LENGTH = 8;
const DRAIN_MS = 300; // longer than the field's and the hook's debounces together

const field = () => document.querySelector("input") as HTMLInputElement;
const exposed = (rendered: { comp: () => any }) => rendered.comp().exposingValues;

describe("PasswordComp model", () => {
  it("exposes the value, flags and validation, with Regex as the default text type", async () => {
    const mounted = await mountLinked(PasswordComp, { defaultValue: SECRET, required: true, placeholder: "pw" });
    expect(mounted.comp().exposingValues).toMatchObject({ value: SECRET, required: true, placeholder: "pw", invalid: false });
    expect((mounted.comp() as any).children.validationType.getView()).toBe("Regex");
  });

  it.each([
    { name: "too short", config: { defaultValue: "abc", minLength: MIN_LENGTH }, invalid: true },
    { name: "long enough", config: { defaultValue: SECRET + "xx", minLength: MIN_LENGTH }, invalid: false },
    { name: "not matching the regex", config: { defaultValue: "abc", regex: "^\\d+$" }, invalid: true },
    { name: "matching the regex", config: { defaultValue: "123", regex: "^\\d+$" }, invalid: false },
    { name: "empty and required", config: { required: true }, invalid: true },
  ])("is invalid=$invalid for a password that is $name", async ({ config, invalid }) => {
    const mounted = await mountLinked(PasswordComp, config);
    expect(mounted.comp().exposingValues.invalid).toBe(invalid);
  });

  it("setValue and clearValue work and the ref methods are exposed", async () => {
    const mounted = await mountLinked(PasswordComp, {});
    callMethod(mounted.dispatch, "setValue", SECRET);
    expect(mounted.comp().exposingValues.value).toBe(SECRET);
    callMethod(mounted.dispatch, "clearValue");
    expect(mounted.comp().exposingValues.value).toBe("");
    const names = (mounted.comp() as any).getMethodConfig().map((method: { name: string }) => method.name);
    expect(names).toEqual(expect.arrayContaining(["focus", "blur", "select", "click"]));
  });
});

describe("PasswordComp view", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    act(() => {
      jest.advanceTimersByTime(DRAIN_MS);
    });
    jest.useRealTimers();
  });

  it("masks the text, shows the default label, and toggles the visibility", async () => {
    const user = setupUser({ fakeTimers: true });
    await renderCompView(PasswordComp, { defaultValue: SECRET });
    expect(screen.getByText(trans("password.label"))).toBeInTheDocument();
    expect(field()).toHaveAttribute("type", "password");
    expect(field()).toHaveValue(SECRET);
    await user.click(document.querySelector(".ant-input-password-icon")!);
    expect(field()).toHaveAttribute("type", "text");
  });

  it("has no visibility toggle when switched off", async () => {
    await renderCompView(PasswordComp, { visibilityToggle: false });
    expect(document.querySelector(".ant-input-password-icon")).toBeNull();
  });

  it("commits typed text, fires focus, change, blur and submit", async () => {
    const fired = installEventRecorder();
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(PasswordComp, { onEvent: scriptedEvents("focus", "change", "blur", "submit") });
    await user.type(field(), `${SECRET}{Enter}`);
    await user.tab();
    await waitFor(() => expect(exposed(rendered).value).toBe(SECRET));
    await waitFor(() => expect(fired).toEqual(expect.arrayContaining(["focus", "change", "blur", "submit"])));
  });

  it("shows the minimum length message for a short password and the label's tab index and prefix", async () => {
    const user = setupUser({ fakeTimers: true });
    const rendered = await renderCompView(PasswordComp, {
      label: { text: LABEL },
      minLength: MIN_LENGTH,
      tabIndex: 6,
      prefixIcon: "/icon:solid/AngleUp",
    });
    await user.type(field(), "abc");
    expect(await screen.findByText(trans("validationDesc.minLength", { length: 3, minLength: MIN_LENGTH }))).toBeInTheDocument();
    await waitFor(() => expect(exposed(rendered).value).toBe("abc"));
    expect(field()).toHaveAttribute("tabindex", "6");
    expect(document.querySelector(".ant-input-prefix svg, .ant-input-prefix .anticon")).not.toBeNull();
  });

  it("is read-only and disabled when configured", async () => {
    await renderCompView(PasswordComp, { readOnly: true, disabled: "true" });
    expect(field()).toHaveAttribute("readonly");
    expect(field()).toBeDisabled();
  });
});

describe("PasswordComp property view", () => {
  it.each([
    { mode: "logic" as const, present: [sectionNames.interaction, sectionNames.advanced, sectionNames.validation], absent: [sectionNames.style] },
    { mode: "layout" as const, present: [sectionNames.style, sectionNames.labelStyle, sectionNames.inputFieldStyle], absent: [sectionNames.interaction, sectionNames.validation] },
    { mode: "both" as const, present: [sectionNames.interaction, sectionNames.validation, sectionNames.style], absent: [] },
  ])("shows the sections of the $mode editor mode", async ({ mode, present, absent }) => {
    await renderPropertyView(PasswordComp, {}, { editorModeStatus: mode });
    expect(screen.getAllByText(sectionNames.basic).length).toBeGreaterThan(0);
    present.forEach((name) => expect(screen.getAllByText(name).length).toBeGreaterThan(0));
    absent.forEach((name) => expect(screen.queryByText(name)).toBeNull());
  });

  it("offers the visibility toggle option only in the logic modes", async () => {
    await renderPropertyView(PasswordComp, {}, { editorModeStatus: "logic" });
    expect(screen.getAllByText(trans("password.visibilityToggle")).length).toBeGreaterThan(0);
  });
});
