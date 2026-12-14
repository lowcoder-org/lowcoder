import Api from "api/api";
import ApplicationApi, { nextEditingDslSaveMarker } from "api/applicationApi";

const APPLICATION_ID = "a1";
const EDITING_DSL = { ui: { n: 1 } };
/** The server accepts a session in this form only: a canonical UUID, in groups of 8-4-4-4-12 hex digits. */
const CANONICAL_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BODY_ARGUMENT = 1;
const QUERY_ARGUMENT = 2;

describe("ApplicationApi.updateApplication", () => {
  let put: jest.SpyInstance;

  beforeEach(() => {
    put = jest.spyOn(Api, "put").mockResolvedValue({ data: { success: true } } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("a save with a marker sends it as query parameters", async () => {
    const marker = nextEditingDslSaveMarker();
    await ApplicationApi.updateApplication({ applicationId: APPLICATION_ID, editingApplicationDSL: EDITING_DSL }, marker);
    console.log("[applicationApi] put arguments", JSON.stringify(put.mock.calls[0]));
    expect(put).toHaveBeenCalledWith(
      `/applications/${APPLICATION_ID}`,
      { editingApplicationDSL: EDITING_DSL },
      { editingDslSession: marker.editingDslSession, editingDslSequence: marker.editingDslSequence }
    );
  });

  test("markers of one page load share the session and count up by one", () => {
    const first = nextEditingDslSaveMarker();
    const second = nextEditingDslSaveMarker();
    console.log("[applicationApi] markers", JSON.stringify([first, second]));
    expect(first.editingDslSession).toMatch(CANONICAL_UUID);
    expect(second.editingDslSession).toBe(first.editingDslSession);
    expect(Number.isInteger(first.editingDslSequence)).toBe(true);
    expect(first.editingDslSequence).toBeGreaterThanOrEqual(1);
    expect(second.editingDslSequence).toBe(first.editingDslSequence + 1);
  });

  test("a call without a marker sends no query parameters", async () => {
    await ApplicationApi.updateApplication({ applicationId: APPLICATION_ID, editingApplicationDSL: EDITING_DSL });
    console.log("[applicationApi] put arguments without a marker", JSON.stringify(put.mock.calls[0]));
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe(`/applications/${APPLICATION_ID}`);
    expect(put.mock.calls[0][BODY_ARGUMENT]).toEqual({ editingApplicationDSL: EDITING_DSL });
    expect(put.mock.calls[0][QUERY_ARGUMENT]).toBeUndefined();
  });
});
