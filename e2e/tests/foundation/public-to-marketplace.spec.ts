import { expect, test, type APIRequestContext } from "@playwright/test";
import { LowcoderApiError, setPublicToMarketplace } from "../../src/api/client";
import { API_OK, publicToMarketplacePath } from "../../src/constants";

function fakeRequest(code: number): { request: APIRequestContext; calls: { url: string; options: unknown }[] } {
  const calls: { url: string; options: unknown }[] = [];
  const request = {
    put: async (url: string, options: unknown) => {
      calls.push({ url, options });
      return { ok: () => true, status: () => 200, text: async () => JSON.stringify({ code, success: code === API_OK, data: true }) };
    },
  } as unknown as APIRequestContext;
  return { request, calls };
}

test.describe("setPublicToMarketplace", () => {
  test("puts the flag to the app's public-to-marketplace path", async () => {
    const { request, calls } = fakeRequest(API_OK);

    await setPublicToMarketplace(request, "app1", true);
    await setPublicToMarketplace(request, "app1", false);

    expect(calls).toEqual([
      { url: publicToMarketplacePath("app1"), options: { data: { publicToMarketplace: true } } },
      { url: publicToMarketplacePath("app1"), options: { data: { publicToMarketplace: false } } },
    ]);
  });

  test("an error code is thrown as LowcoderApiError", async () => {
    await expect(setPublicToMarketplace(fakeRequest(5000).request, "app1", true)).rejects.toThrow(LowcoderApiError);
  });
});
