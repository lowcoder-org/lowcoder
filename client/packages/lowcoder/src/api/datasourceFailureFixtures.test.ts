import {
  DATASOURCE_ID,
  DATASOURCE_ORGANIZATION_ID,
  datasourceRequest,
  LITERAL_SERVER_ERROR_STATUS,
  literalServerErrorAxiosError,
  outcomeOfInterceptor,
  SECRET_CONFIG,
  SECRET_MARKER,
} from "api/datasourceFailureFixtures";

// The fixtures are what other suites rely on to show that a failed datasource request never leaks a secret. A fixture that
// silently stops carrying the secret, or stops failing the way it claims, would make those suites pass for the wrong reason.

describe("datasourceRequest", () => {
  it("carries the secret config of the form by default, under the datasource's id and organization", () => {
    const request = datasourceRequest();
    expect(request).toMatchObject({ id: DATASOURCE_ID, organizationId: DATASOURCE_ORGANIZATION_ID, name: "ds", type: "restApi" });
    expect(request.datasourceConfig).toEqual(SECRET_CONFIG);
    expect(JSON.stringify(request)).toContain(SECRET_MARKER);
  });

  it("carries the config it is given instead of the secret one", () => {
    const request = datasourceRequest({ host: "db.example" });
    expect(request.datasourceConfig).toEqual({ host: "db.example" });
    expect(JSON.stringify(request)).not.toContain(SECRET_MARKER);
  });
});

describe("literalServerErrorAxiosError", () => {
  it("is an HTTP 500 that carries the given message, and the secret in its request", () => {
    const error = literalServerErrorAxiosError("db down");
    expect(error.response?.status).toBe(LITERAL_SERVER_ERROR_STATUS);
    expect(error.response?.data).toEqual({ success: false, message: "db down" });
    expect(JSON.stringify(error.config?.data)).toContain(SECRET_MARKER);
  });

  it("is resolved by the failure interceptor with its response, not rejected (only a 502 is)", async () => {
    const error = literalServerErrorAxiosError("db down");
    const outcome = await outcomeOfInterceptor(error);
    expect(outcome.rejected).toBe(false);
    expect(outcome.value).toBe(error.response);
  });
});
