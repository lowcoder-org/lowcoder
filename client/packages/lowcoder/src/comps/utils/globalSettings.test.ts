import { clearGlobalSettings, getGlobalSettings, isEditMode, setGlobalSettings } from "./globalSettings";

describe("global settings", () => {
  beforeEach(() => {
    clearGlobalSettings();
  });

  afterAll(() => {
    clearGlobalSettings();
  });

  it("starts empty", () => {
    expect(getGlobalSettings()).toEqual({});
  });

  it("merges each patch into what is stored", () => {
    setGlobalSettings({ applicationId: "app-1" });
    setGlobalSettings({ isViewMode: true });
    expect(getGlobalSettings()).toEqual({ applicationId: "app-1", isViewMode: true });
    setGlobalSettings({ applicationId: "app-2" });
    expect(getGlobalSettings()).toEqual({ applicationId: "app-2", isViewMode: true });
  });

  it("clearing drops everything", () => {
    setGlobalSettings({ applicationId: "app-1", isViewMode: true });
    clearGlobalSettings();
    expect(getGlobalSettings()).toEqual({});
  });

  it("is in edit mode unless the view mode is set to true", () => {
    expect(isEditMode()).toBe(true);
    setGlobalSettings({ isViewMode: false });
    expect(isEditMode()).toBe(true);
    setGlobalSettings({ isViewMode: true });
    expect(isEditMode()).toBe(false);
  });
});
