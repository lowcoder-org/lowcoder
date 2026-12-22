import { PlatformApi } from "api/platformApi";
import { stubApi } from "test/httpBoundary.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";

const NOW = 1_700_000_000_000;
const VERSION_ANSWER = "2.7.0";

describe("PlatformApi.version", () => {
  it("reads /VERSION from the site root (not under /api/), with a timestamp that defeats the cache", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValue(NOW);
    registerRestorer(() => now.mockRestore());
    const api = stubApi({ get: { "/VERSION": VERSION_ANSWER } });
    const response = await PlatformApi.version();
    const [call] = api.calls();
    console.log("[platformApi] request", JSON.stringify({ url: call.url, params: call.params, baseURL: call.config?.baseURL }));
    expect(response.data).toBe(VERSION_ANSWER);
    expect(api.calls()).toHaveLength(1);
    expect(call.params).toEqual({ _t: NOW });
    expect(call.config?.baseURL).toBe("/");
  });

  it("asks with a new timestamp every time", async () => {
    const now = jest.spyOn(Date, "now").mockReturnValueOnce(NOW).mockReturnValueOnce(NOW + 1);
    registerRestorer(() => now.mockRestore());
    const api = stubApi({ get: { "/VERSION": VERSION_ANSWER } });
    await PlatformApi.version();
    await PlatformApi.version();
    expect(now).toHaveBeenCalledTimes(2);
    expect(api.callsTo("get", "/VERSION").map((call) => call.params)).toEqual([{ _t: NOW }, { _t: NOW + 1 }]);
  });
});
