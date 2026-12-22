import { isPublicLowcoderCloud } from "util/enterpriseHosting";

describe("isPublicLowcoderCloud", () => {
  it("is true for the public cloud host, ignoring case and a trailing dot", () => {
    expect(isPublicLowcoderCloud("app.lowcoder.cloud")).toBe(true);
    expect(isPublicLowcoderCloud("APP.Lowcoder.Cloud")).toBe(true);
    expect(isPublicLowcoderCloud("app.lowcoder.cloud.")).toBe(true);
  });

  it("is false for other hosts, including look-alikes", () => {
    expect(isPublicLowcoderCloud("lowcoder.cloud")).toBe(false);
    expect(isPublicLowcoderCloud("evil-app.lowcoder.cloud")).toBe(false);
    expect(isPublicLowcoderCloud("app.lowcoder.cloud.evil.example")).toBe(false);
    expect(isPublicLowcoderCloud("localhost")).toBe(false);
    expect(isPublicLowcoderCloud("")).toBe(false);
  });

  it("reads the current host by default", () => {
    expect(isPublicLowcoderCloud()).toBe(false); // jsdom runs on localhost
  });
});
