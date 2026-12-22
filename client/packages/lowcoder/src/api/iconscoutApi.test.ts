import IconScoutApi from "api/iconscoutApi";
import { stubAxios } from "test/httpBoundary.test.helpers";

const ASSET_URL = "https://cdn.example/icons/star.svg";
const ASSET = "<svg/>";

describe("IconScoutApi.downloadAsset", () => {
  it("fetches the asset URL as a blob and returns the response body", async () => {
    const api = stubAxios({ get: { [ASSET_URL]: ASSET } });
    await expect(IconScoutApi.downloadAsset(ASSET_URL)).resolves.toBe(ASSET);
    const [call] = api.calls();
    expect(api.calls()).toHaveLength(1);
    expect(call.config?.responseType).toBe("blob");
  });

  it("passes a failed download on to the caller", async () => {
    const api = stubAxios({ get: { [ASSET_URL]: () => { throw new Error("offline"); } } });
    await expect(IconScoutApi.downloadAsset(ASSET_URL)).rejects.toThrow("offline");
    expect(api.calls()).toHaveLength(1);
  });
});
