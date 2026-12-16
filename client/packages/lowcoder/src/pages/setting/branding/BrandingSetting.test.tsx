import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { message } from "antd";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { failure, stubApi, stubAxios } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import {
  destroyStaticModalsAfterTest,
  makeUser,
  ORG_ID,
  renderThemePage,
  SETTING_FLOW_TIMEOUT_MS,
  SETTING_TIMEOUT_MS,
  silenceConsole,
  userSlice,
} from "test/settingTheme/settingTheme.test.helpers";
import { BrandingSetting } from "./BrandingSetting";

const GLOBAL_URL = "/api/plugins/enterprise/branding?orgId=";
const ORG_URL = `/api/plugins/enterprise/branding?orgId=${ORG_ID}`;
const POST_URL = "/api/plugins/enterprise/branding";
const PUT_URL = (id: string) => `/api/plugins/enterprise/branding?brandId=${id}`;
const MATERIALS_URL = "/materials";

const SAVED = {
  id: "brand-1",
  config_name: "Acme",
  config_description: "Acme workspace",
  config_icon: "icon.png",
  // the server keeps the settings as a JSON string
  config_set: JSON.stringify({ logo: "https://cdn.example/logo.svg", mainBrandingColor: "#112233", font: "Inter", showDocumentation: true, documentationLink: "https://docs.example" }),
};

function renderBranding(routes: Parameters<typeof stubAxios>[0] = { get: { [GLOBAL_URL]: SAVED } }) {
  const http = stubAxios(routes);
  const view = renderThemePage(<BrandingSetting />, { preloadedState: userSlice(makeUser("admin")) });
  return { http, ...view };
}

/** The red, green and blue of a CSS colour written as "#rrggbb" or "rgb(r,g,b)". */
function toRgb(css: string): number[] {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(css);
  if (hex) {
    return hex.slice(1).map((part) => parseInt(part, 16));
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(css);
  if (rgb) {
    return rgb.slice(1).map(Number);
  }
  throw new Error(`not a colour: ${css}`);
}

const saveButton = () => screen.getByRole("button", { name: trans("branding.saveButton") });
const resetButton = () => screen.getByRole("button", { name: new RegExp(trans("reset")) });
const deleteButton = () => screen.getByRole("button", { name: trans("delete") });
const nameInput = () => screen.getByPlaceholderText(trans("branding.brandingNamePlaceholder")) as HTMLInputElement;

beforeEach(() => {
  destroyStaticModalsAfterTest();
});

async function chooseWorkspace(user: ReturnType<typeof setupUser>, label: string) {
  const select = screen.getAllByRole("combobox")[0].closest(".ant-select") as HTMLElement;
  await user.click(select.querySelector(".ant-select-selector") as HTMLElement);
  const option = await waitFor(() => {
    const found = Array.from(document.querySelectorAll<HTMLElement>(".ant-select-item-option")).find((item) => item.textContent === label);
    expect(found).toBeDefined();
    return found!;
  });
  await user.click(option);
}


describe("BrandingSetting", () => {
  it("loads the global branding on mount and fills the form from it", async () => {
    const { http } = renderBranding();
    await waitFor(() => expect(nameInput().value).toBe("Acme"));
    expect(http.callsTo("get", GLOBAL_URL)).toHaveLength(1);
    expect((screen.getByPlaceholderText(trans("branding.brandingDescriptionPlaceholder")) as HTMLInputElement).value).toBe("Acme workspace");
    expect((screen.getByPlaceholderText(trans("branding.logoUrlPlaceholder")) as HTMLInputElement).value).toBe("https://cdn.example/logo.svg");
    expect(saveButton()).toBeDisabled();
    expect(resetButton()).toBeDisabled();
    expect(deleteButton()).toBeEnabled();
  }, SETTING_TIMEOUT_MS);

  describe("loading", () => {
    it("starts empty when the request fails", async () => {
      silenceConsole("error");
      const { http } = renderBranding({ get: { [GLOBAL_URL]: failure(new Error("network down")) } });
      await waitFor(() => expect(http.callsTo("get", GLOBAL_URL)).toHaveLength(1));
      expect(nameInput().value).toBe("");
      expect(deleteButton()).toBeDisabled();
      expect(saveButton()).toBeDisabled();
    }, SETTING_TIMEOUT_MS);

    describe("when the branding cannot be loaded", () => {
      let view: ReturnType<typeof renderBranding>;
      let staticError: jest.SpyInstance;
      beforeEach(async () => {
        silenceConsole("error");
        // the page may report through the global message API or antd's static one: both are watched
        staticError = jest.spyOn(message, "error").mockImplementation((() => undefined) as any);
        registerRestorer(() => staticError.mockRestore());
        view = renderBranding({ get: { [GLOBAL_URL]: failure(new Error("network down")) } });
        await waitFor(() => expect(view.http.callsTo("get", GLOBAL_URL)).toHaveLength(1));
        // the rejection has been handled once the request has settled and its handler's state updates have run
        await waitFor(() => expect(view.http.unexpected()).toHaveLength(0));
        await Promise.resolve();
      }, SETTING_TIMEOUT_MS);

      it("leaves the form empty (precondition)", () => {
        expect(deleteButton()).toBeDisabled();
      });

      // COV-DEF-652 (second symptom): the load failure is not reported either; the message call is commented out in the source
      it.failing("COV-DEF-652 tells the user that the branding could not be loaded", () => {
        expect(view.messages.error.mock.calls.length + staticError.mock.calls.length).toBeGreaterThan(0);
      });
    });

    it("clears the form when the chosen workspace's answer carries an error", async () => {
      const user = setupUser();
      const { http } = renderBranding({ get: { [GLOBAL_URL]: SAVED, [ORG_URL]: { error: "no branding" } } });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await chooseWorkspace(user, "Org One");
      await waitFor(() => expect(nameInput().value).toBe(""));
      expect(http.callsTo("get", ORG_URL)).toHaveLength(1);
      expect(deleteButton()).toBeDisabled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("clears the form when the request for the chosen workspace fails", async () => {
      const user = setupUser();
      silenceConsole("error");
      const { http } = renderBranding({ get: { [GLOBAL_URL]: SAVED, [ORG_URL]: failure(new Error("network down")) } });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await chooseWorkspace(user, "Org One");
      await waitFor(() => expect(nameInput().value).toBe(""));
      expect(http.callsTo("get", ORG_URL)).toHaveLength(1);
      expect(deleteButton()).toBeDisabled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("treats a record without settings as one with empty settings", async () => {
      renderBranding({ get: { [GLOBAL_URL]: { id: "brand-2", config_name: "Plain" } } });
      await waitFor(() => expect(nameInput().value).toBe("Plain"));
      expect((screen.getByPlaceholderText(trans("branding.logoUrlPlaceholder")) as HTMLInputElement).value).toBe("");
      expect(deleteButton()).toBeEnabled();
    }, SETTING_TIMEOUT_MS);
  });

  describe("editing, reset and save", () => {
    it("enables Save and Reset after an edit and puts the loaded values back on Reset", async () => {
      const user = setupUser();
      renderBranding();
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await user.type(nameInput(), " Corp");
      expect(nameInput().value).toBe("Acme Corp");
      expect(saveButton()).toBeEnabled();
      expect(resetButton()).toBeEnabled();
      await user.click(resetButton());
      expect(nameInput().value).toBe("Acme");
      expect(saveButton()).toBeDisabled();
    }, SETTING_TIMEOUT_MS);

    it("updates an existing record with PUT, carrying the whole configuration and the organization", async () => {
      const user = setupUser();
      const { http, messages, actionsOfType } = renderBranding({
        get: { [GLOBAL_URL]: SAVED },
        put: { [PUT_URL(SAVED.id)]: { success: true } },
      });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await user.type(nameInput(), " Corp");
      await user.click(saveButton());
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.saveSuccessMsg")));
      const [put] = http.callsTo("put", PUT_URL(SAVED.id));
      const body = JSON.parse(put.body as string);
      expect(body).toMatchObject({
        id: SAVED.id,
        config_name: "Acme Corp",
        config_description: "Acme workspace",
        org_id: "",
        config_set: JSON.parse(SAVED.config_set),
      });
      // the application is told to reload its branding for that organization
      expect(actionsOfType(ReduxActionTypes.FETCH_BRANDING_SETTING).map((action) => action.payload)).toEqual([{ orgId: "" }]);
      // what was saved is the new baseline
      await waitFor(() => expect(saveButton()).toBeDisabled());
    }, SETTING_FLOW_TIMEOUT_MS);

    it("creates a record with POST when there is none yet", async () => {
      const user = setupUser();
      const { http, messages } = renderBranding({
        get: { [GLOBAL_URL]: { error: "none" } },
        post: { [POST_URL]: { success: true } },
      });
      await waitFor(() => expect(http.callsTo("get", GLOBAL_URL)).toHaveLength(1));
      await user.type(nameInput(), "First brand");
      await user.click(saveButton());
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.saveSuccessMsg")));
      const [post] = http.callsTo("post", POST_URL);
      expect(JSON.parse(post.body as string)).toEqual({ config_name: "First brand", org_id: "" });
    }, SETTING_FLOW_TIMEOUT_MS);

    describe("when the server refuses the save", () => {
      let view: ReturnType<typeof renderBranding>;
      let logged: jest.SpyInstance;
      let staticError: jest.SpyInstance;

      beforeEach(async () => {
        const user = setupUser();
        logged = silenceConsole("error");
        // the page may report through the global message API or antd's static one: both are watched
        staticError = jest.spyOn(message, "error").mockImplementation((() => undefined) as any);
        registerRestorer(() => staticError.mockRestore());
        view = renderBranding({
          get: { [GLOBAL_URL]: SAVED },
          put: { [PUT_URL(SAVED.id)]: failure(new Error("server down")) },
        });
        await waitFor(() => expect(nameInput().value).toBe("Acme"));
        await user.type(nameInput(), "!");
        await user.click(saveButton());
        // the failed PUT reached the handler, which logs it
        await waitFor(() => expect(view.http.callsTo("put", PUT_URL(SAVED.id))).toHaveLength(1));
        await waitFor(() => expect(logged).toHaveBeenCalled());
      }, SETTING_FLOW_TIMEOUT_MS);

      it("keeps the edit, does not confirm and does not reload the application's branding (precondition)", () => {
        expect(view.messages.success).not.toHaveBeenCalled();
        expect(view.actionsOfType(ReduxActionTypes.FETCH_BRANDING_SETTING)).toHaveLength(0);
        expect(saveButton()).toBeEnabled();
        expect(nameInput().value).toBe("Acme!");
      });

      // COV-DEF-652: a failed branding request is only logged to the console, the user is told nothing (plans/coverage-defects.md)
      it.failing("COV-DEF-652 tells the user that saving failed", () => {
        expect(view.messages.error.mock.calls.length + staticError.mock.calls.length).toBeGreaterThan(0);
      });
    });
  });

  describe("deleting", () => {
    async function confirmDialog() {
      const title = await screen.findByText(trans("branding.deleteBranding"));
      return title.closest(".ant-modal-confirm") as HTMLElement;
    }

    it("is not offered while there is no saved record", async () => {
      renderBranding({ get: { [GLOBAL_URL]: { error: "none" } } });
      await waitFor(() => expect(deleteButton()).toBeDisabled());
    }, SETTING_TIMEOUT_MS);

    it("asks first, names the workspace, and changes nothing when the user cancels", async () => {
      const user = setupUser();
      const { http } = renderBranding();
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await user.click(deleteButton());
      const dialog = await confirmDialog();
      expect(within(dialog).getByText(trans("branding.deleteBrandingContent", { orgName: "Global" }))).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: /cancel/i }));
      expect(http.callsTo("put", PUT_URL(SAVED.id))).toHaveLength(0);
      expect(nameInput().value).toBe("Acme");
      expect((screen.getByPlaceholderText(trans("branding.brandingDescriptionPlaceholder")) as HTMLInputElement).value).toBe("Acme workspace");
      expect((screen.getByPlaceholderText(trans("branding.logoUrlPlaceholder")) as HTMLInputElement).value).toBe("https://cdn.example/logo.svg");
      expect(saveButton()).toBeDisabled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("on confirmation saves the record emptied (name, description, icon and settings) and empties the form", async () => {
      const user = setupUser();
      const { http, messages } = renderBranding({
        get: { [GLOBAL_URL]: SAVED },
        put: { [PUT_URL(SAVED.id)]: { success: true } },
      });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await user.click(deleteButton());
      const dialog = await confirmDialog();
      await user.click(within(dialog).getByRole("button", { name: trans("delete") }));
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.saveSuccessMsg")));
      const [put] = http.callsTo("put", PUT_URL(SAVED.id));
      expect(JSON.parse(put.body as string)).toEqual({
        id: SAVED.id,
        config_name: "",
        config_description: "",
        config_icon: "",
        config_set: {},
        org_id: "",
      });
      expect(nameInput().value).toBe("");
      expect((screen.getByPlaceholderText(trans("branding.logoUrlPlaceholder")) as HTMLInputElement).value).toBe("");
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("workspace selection", () => {
    it("lists Global and the user's organizations, Global first and selected", async () => {
      const user = setupUser();
      renderBranding();
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      const select = screen.getAllByRole("combobox")[0].closest(".ant-select") as HTMLElement;
      expect(within(select).getByText("Global")).toBeInTheDocument();
      await user.click(select.querySelector(".ant-select-selector") as HTMLElement);
      const options = Array.from(document.querySelectorAll(".ant-select-item-option")).map((option) => option.textContent);
      expect(options).toEqual(["Global", "Org One"]);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("loads the branding of the chosen organization and replaces the form with it", async () => {
      const user = setupUser();
      const orgBrand = { id: "brand-org", config_name: "Org brand", config_set: JSON.stringify({ mainBrandingColor: "#445566" }) };
      const { http } = renderBranding({ get: { [GLOBAL_URL]: SAVED, [ORG_URL]: orgBrand } });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await chooseWorkspace(user, "Org One");
      await waitFor(() => expect(nameInput().value).toBe("Org brand"));
      expect(http.callsTo("get", ORG_URL)).toHaveLength(1);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("names the chosen workspace in the delete confirmation and saves under its id", async () => {
      const user = setupUser();
      const orgBrand = { id: "brand-org", config_name: "Org brand", config_set: "{}" };
      const { http, messages } = renderBranding({
        get: { [GLOBAL_URL]: SAVED, [ORG_URL]: orgBrand },
        put: { [PUT_URL("brand-org")]: { success: true } },
      });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await chooseWorkspace(user, "Org One");
      await waitFor(() => expect(nameInput().value).toBe("Org brand"));
      await user.click(deleteButton());
      const title = await screen.findByText(trans("branding.deleteBranding"));
      const dialog = title.closest(".ant-modal-confirm") as HTMLElement;
      expect(within(dialog).getByText(trans("branding.deleteBrandingContent", { orgName: "Org One" }))).toBeInTheDocument();
      await user.click(within(dialog).getByRole("button", { name: trans("delete") }));
      await waitFor(() => expect(messages.success).toHaveBeenCalled());
      expect(JSON.parse(http.callsTo("put", PUT_URL("brand-org"))[0].body as string).org_id).toBe(ORG_ID);
    }, SETTING_FLOW_TIMEOUT_MS);

    it("offers the logo as a URL for Global and as an upload for an organization", async () => {
      const user = setupUser();
      renderBranding({ get: { [GLOBAL_URL]: SAVED, [ORG_URL]: { id: "o", config_set: "{}" } } });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      expect(screen.getByPlaceholderText(trans("branding.logoUrlPlaceholder"))).toBeInTheDocument();
      expect(document.querySelector('input[type="file"]')).toBeNull();
      await chooseWorkspace(user, "Org One");
      await waitFor(() => expect(document.querySelector('input[type="file"]')).not.toBeNull());
      expect(screen.queryByPlaceholderText(trans("branding.logoUrlPlaceholder"))).not.toBeInTheDocument();
      expect(screen.getByText(trans("branding.upload"))).toBeInTheDocument();
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("uploading the logo of an organization", () => {
    const MATERIAL_ID = "material-77";
    const PNG = () => new File(["x"], "logo.png", { type: "image/png" });
    const BASE64_OF_X = "eA==";
    const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

    async function renderOrgBranding(materialsAnswer: unknown) {
      const api = stubApi({ post: { [MATERIALS_URL]: materialsAnswer as any } });
      const view = renderBranding({
        get: { [GLOBAL_URL]: SAVED, [ORG_URL]: { id: "brand-org", config_name: "Org brand", config_set: "{}" } },
        put: { [PUT_URL("brand-org")]: { success: true } },
      });
      const user = setupUser();
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      await chooseWorkspace(user, "Org One");
      await waitFor(() => expect(fileInput()).not.toBeNull());
      return { ...view, api, user };
    }

    let errorSpy: jest.SpyInstance;
    beforeEach(() => {
      errorSpy = jest.spyOn(message, "error").mockImplementation((() => undefined) as any);
    });
    afterEach(() => {
      errorSpy.mockRestore();
    });

    it("sends the file as a base64 material of type COMMON and previews the returned material in place of the button", async () => {
      const { api, user } = await renderOrgBranding({ success: true, code: 1, message: "", data: { id: MATERIAL_ID, filename: "logo.png" } });
      await user.upload(fileInput(), PNG());
      await waitFor(() => expect(screen.getByAltText("logo")).toBeInTheDocument());
      const [post] = api.callsTo("post", MATERIALS_URL);
      expect(post.body).toEqual({ content: BASE64_OF_X, filename: "logo.png", type: "COMMON" });
      expect(screen.getByAltText("logo").getAttribute("src")).toContain(`/api/materials/${MATERIAL_ID}?type=preview`);
      expect(screen.queryByText(trans("branding.upload"))).not.toBeInTheDocument();
      expect(saveButton()).toBeEnabled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("saves the material id as the logo of the organization", async () => {
      const { http, messages, user } = await renderOrgBranding({ success: true, code: 1, message: "", data: { id: MATERIAL_ID, filename: "logo.png" } });
      await user.upload(fileInput(), PNG());
      await waitFor(() => expect(screen.getByAltText("logo")).toBeInTheDocument());
      await user.click(saveButton());
      await waitFor(() => expect(messages.success).toHaveBeenCalledWith(trans("theme.saveSuccessMsg")));
      const body = JSON.parse(http.callsTo("put", PUT_URL("brand-org"))[0].body as string);
      expect(body).toMatchObject({ org_id: ORG_ID, config_set: { logo: MATERIAL_ID } });
    }, SETTING_FLOW_TIMEOUT_MS);

    it.each([
      ["a type other than JPG, PNG or SVG", () => new File(["x"], "doc.pdf", { type: "application/pdf" }), "You can only upload JPG/PNG/SVG files!"],
      ["a file of 2 MB or more", () => new File([new ArrayBuffer(2 * 1024 * 1024)], "big.png", { type: "image/png" }), "Image must be smaller than 2MB!"],
    ])("refuses %s before anything is sent", async (_label, makeFile, expectedMessage) => {
      const { api, user } = await renderOrgBranding({ success: true, code: 1, message: "", data: { id: MATERIAL_ID } });
      await user.upload(fileInput(), makeFile());
      await waitFor(() => expect(errorSpy).toHaveBeenCalledWith(expectedMessage));
      expect(api.callsTo("post", MATERIALS_URL)).toHaveLength(0);
      expect(screen.getByText(trans("branding.upload"))).toBeInTheDocument();
    }, SETTING_FLOW_TIMEOUT_MS);

    it.each([
      ["an SVG", "logo.svg", "image/svg+xml", 1],
      ["a JPEG", "logo.jpg", "image/jpeg", 1],
      ["a PNG one byte under 2 MB", "edge.png", "image/png", 2 * 1024 * 1024 - 1],
    ])("accepts %s", async (_label, name, type, size) => {
      const { api, user } = await renderOrgBranding({ success: true, code: 1, message: "", data: { id: MATERIAL_ID } });
      await user.upload(fileInput(), new File([new ArrayBuffer(size)], name, { type }));
      await waitFor(() => expect(api.callsTo("post", MATERIALS_URL)).toHaveLength(1));
      expect(errorSpy).not.toHaveBeenCalled();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("tells the user when the server refuses the material, and leaves the button", async () => {
      const { messages, user } = await renderOrgBranding({ success: false, code: 5, message: "no space", data: null });
      await user.upload(fileInput(), PNG());
      await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.fileUploadError")));
      expect(screen.getByText(trans("branding.upload"))).toBeInTheDocument();
      expect(screen.queryByAltText("logo")).not.toBeInTheDocument();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("tells the user when the upload request itself fails", async () => {
      const { messages, user } = await renderOrgBranding(failure(new Error("network down")));
      await user.upload(fileInput(), PNG());
      await waitFor(() => expect(messages.error).toHaveBeenCalledWith(trans("home.fileUploadError")));
      expect(screen.queryByAltText("logo")).not.toBeInTheDocument();
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("colours, font and texts", () => {
    const COLOR_KEYS = [
      "mainBrandingColor",
      "appHeaderColor",
      "adminSidebarColor",
      "adminSidebarFontColor",
      "adminSidebarActiveBgColor",
      "adminSidebarActiveFontColor",
      "editorSidebarColor",
      "editorSidebarFontColor",
      "editorSidebarActiveBgColor",
      "editorSidebarActiveFontColor",
    ];
    const triggers = () => Array.from(document.querySelectorAll<HTMLElement>(".ant-color-picker-trigger"));
    // closed popups stay in the document, hidden: the open one is the one that is not
    const hexInput = () => document.querySelector<HTMLInputElement>(".ant-popover:not(.ant-popover-hidden) .ant-color-picker-hex-input input")!;

    async function loaded(config: Record<string, unknown> = {}) {
      const user = setupUser();
      const view = renderBranding({
        get: { [GLOBAL_URL]: { id: "brand-1", config_name: "Acme", config_set: JSON.stringify(config) } },
        put: { [PUT_URL("brand-1")]: { success: true } },
      });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      return { ...view, user };
    }
    async function savedConfigSet(view: Awaited<ReturnType<typeof loaded>>) {
      await view.user.click(saveButton());
      await waitFor(() => expect(view.messages.success).toHaveBeenCalled());
      return JSON.parse(view.http.callsTo("put", PUT_URL("brand-1"))[0].body as string).config_set;
    }
    const sectionOf = (title: string) => screen.getByText(title).parentElement as HTMLElement;

    it("has a colour picker for each of the ten colour settings, showing the loaded colour", async () => {
      await loaded({ mainBrandingColor: "#112233", editorSidebarActiveFontColor: "#aabbcc" });
      expect(triggers()).toHaveLength(COLOR_KEYS.length);
      expect(triggers()[0]).toHaveTextContent("#112233");
      expect(triggers()[9]).toHaveTextContent("#AABBCC");
    }, SETTING_TIMEOUT_MS);

    it("saves a colour typed into each picker under its own setting", async () => {
      const view = await loaded();
      const picked: Record<string, string> = {};
      for (let index = 0; index < COLOR_KEYS.length; index += 1) {
        const hex = `${(index + 1).toString(16).repeat(6)}`.slice(0, 6);
        await view.user.click(triggers()[index]);
        fireEvent.change(hexInput(), { target: { value: hex } });
        fireEvent.blur(hexInput());
        picked[COLOR_KEYS[index]] = `#${hex}`;
        // close the popup so the next picker is the only one open
        await view.user.keyboard("{Escape}");
      }
      const saved = await savedConfigSet(view);
      // the picker reports the colour as CSS in either notation ("#555555" or "rgb(85,85,85)"): what counts is the colour
      expect(Object.keys(saved).sort()).toEqual([...COLOR_KEYS].sort());
      COLOR_KEYS.forEach((key) => expect({ key, rgb: toRgb(saved[key]) }).toEqual({ key, rgb: toRgb(picked[key]) }));
    }, SETTING_FLOW_TIMEOUT_MS);

    it("clears a colour with the picker's clear button", async () => {
      const view = await loaded({ mainBrandingColor: "#112233" });
      await view.user.click(triggers()[0]);
      fireEvent.click(document.querySelector(".ant-color-picker-clear") as HTMLElement);
      expect(saveButton()).toBeEnabled();
      expect(triggers()[0]).not.toHaveTextContent("#112233");
    }, SETTING_FLOW_TIMEOUT_MS);

    it("saves the font chosen from the list", async () => {
      const view = await loaded({ font: "Roboto" });
      const select = within(sectionOf(trans("branding.font"))).getByRole("combobox").closest(".ant-select") as HTMLElement;
      await view.user.click(select.querySelector(".ant-select-selector") as HTMLElement);
      await view.user.click(await screen.findByText("Open Sans", { selector: ".ant-select-item-option-content" }));
      expect((await savedConfigSet(view)).font).toBe("Open+Sans");
    }, SETTING_FLOW_TIMEOUT_MS);

    it("saves the texts and image URLs of the standard pages", async () => {
      const view = await loaded();
      const type = async (element: HTMLElement, text: string) => {
        await view.user.clear(element);
        await view.user.type(element, text);
      };
      const textAreaOf = (title: string) => within(sectionOf(title)).getByRole("textbox");
      const errorSection = screen.getByText(trans("branding.errorPage")).parentElement as HTMLElement;
      await type(within(errorSection).getAllByRole("textbox")[0], "Broken");
      await type(screen.getByPlaceholderText(trans("branding.errorPageImageUrlPlaceholder")), "https://img.example/error.png");
      const signUpSection = screen.getByText(trans("branding.signUpPage")).parentElement as HTMLElement;
      await type(within(signUpSection).getAllByRole("textbox")[0], "Welcome");
      await type(screen.getByPlaceholderText(trans("branding.signUpPageImageUrlPlaceholder")), "https://img.example/signup.png");
      await type(textAreaOf(trans("branding.standardTitle")), "My title");
      await type(textAreaOf(trans("branding.standardDescription")), "My description");
      expect(await savedConfigSet(view)).toEqual({
        errorPageText: "Broken",
        errorPageImage: "https://img.example/error.png",
        signUpPageText: "Welcome",
        signUpPageImage: "https://img.example/signup.png",
        standardTitle: "My title",
        standardDescription: "My description",
      });
    }, SETTING_FLOW_TIMEOUT_MS);

    it("saves the global logo typed as a URL", async () => {
      const view = await loaded();
      await view.user.type(screen.getByPlaceholderText(trans("branding.logoUrlPlaceholder")), "https://cdn.example/new.svg");
      expect((await savedConfigSet(view)).logo).toBe("https://cdn.example/new.svg");
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("help links", () => {
    const toggleOf = (title: string) => within(screen.getByText(title).parentElement as HTMLElement).getByRole("switch");
    // both link inputs carry the same placeholder text, so they are found by the title above them
    const inputUnder = (title: string) => screen.queryByText(title)?.parentElement?.querySelector("input") ?? null;
    const docLink = () => inputUnder(trans("branding.documentationLink"));
    const newsLink = () => inputUnder(trans("branding.whatsNewLink"));

    async function loaded(config: Record<string, unknown>) {
      const user = setupUser();
      const view = renderBranding({
        get: { [GLOBAL_URL]: { id: "brand-1", config_name: "Acme", config_set: JSON.stringify(config) } },
        put: { [PUT_URL("brand-1")]: { success: true } },
      });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      return { ...view, user };
    }

    it("shows the link inputs only while their switch is on", async () => {
      const { user } = await loaded({});
      expect(toggleOf(trans("branding.showDocumentation"))).not.toBeChecked();
      expect(docLink()).toBeNull();
      expect(newsLink()).toBeNull();
      await user.click(toggleOf(trans("branding.showDocumentation")));
      expect(docLink()).toBeInTheDocument();
      expect(newsLink()).toBeNull();
      await user.click(toggleOf(trans("branding.whatsNew")));
      expect(newsLink()).toBeInTheDocument();
      await user.click(toggleOf(trans("branding.showDocumentation")));
      expect(docLink()).toBeNull();
    }, SETTING_FLOW_TIMEOUT_MS);

    it("reflects the loaded switches and links", async () => {
      await loaded({ showDocumentation: true, documentationLink: "https://docs.example", whatsNew: true, whatsNewLink: "https://news.example", submitIssue: true });
      expect(toggleOf(trans("branding.showDocumentation"))).toBeChecked();
      expect(toggleOf(trans("branding.whatsNew"))).toBeChecked();
      expect(toggleOf(trans("branding.submitIssue"))).toBeChecked();
      expect((docLink() as HTMLInputElement).value).toBe("https://docs.example");
      expect((newsLink() as HTMLInputElement).value).toBe("https://news.example");
    }, SETTING_TIMEOUT_MS);

    it("saves the switches and the links", async () => {
      const { user, http, messages } = await loaded({});
      await user.click(toggleOf(trans("branding.showDocumentation")));
      await user.type(docLink() as HTMLElement, "https://docs.example");
      await user.click(toggleOf(trans("branding.whatsNew")));
      await user.type(newsLink() as HTMLElement, "https://news.example");
      await user.click(toggleOf(trans("branding.submitIssue")));
      await user.click(saveButton());
      await waitFor(() => expect(messages.success).toHaveBeenCalled());
      const body = JSON.parse(http.callsTo("put", PUT_URL("brand-1"))[0].body as string);
      expect(body.config_set).toEqual({
        showDocumentation: true,
        documentationLink: "https://docs.example",
        whatsNew: true,
        whatsNewLink: "https://news.example",
        submitIssue: true,
      });
    }, SETTING_FLOW_TIMEOUT_MS);
  });

  describe("the What's new link input", () => {
    let placeholder: string | null;
    beforeEach(async () => {
      renderBranding({ get: { [GLOBAL_URL]: { id: "brand-1", config_name: "Acme", config_set: JSON.stringify({ whatsNew: true, whatsNewLink: "https://news.example" }) } } });
      await waitFor(() => expect(nameInput().value).toBe("Acme"));
      const input = screen.getByText(trans("branding.whatsNewLink")).parentElement!.querySelector("input")!;
      placeholder = input.getAttribute("placeholder");
    }, SETTING_TIMEOUT_MS);

    it("is shown with the loaded link and some placeholder (precondition)", () => {
      expect(placeholder).toEqual(expect.any(String));
      expect(placeholder).not.toBe("");
    });

    // COV-DEF-653: the What's new link placeholder reads "Enter the URL for your documentation..." (plans/coverage-defects.md)
    it.failing("COV-DEF-653 does not ask for the documentation URL", () => {
      expect(placeholder).not.toMatch(/documentation/i);
    });
  });
});
