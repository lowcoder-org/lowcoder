import { SERVER_HOST } from "constants/apiConstants";
import { buildMaterialPreviewURL } from "util/materialUtils";

describe("buildMaterialPreviewURL", () => {
  it("points at the preview of the material on the api server", () => {
    expect(buildMaterialPreviewURL("m-1")).toBe(`${SERVER_HOST}/api/materials/m-1?type=preview`);
  });
});
