import ConfigApi from "api/configApi";
import { expectContract } from "api/apiContract.test.helpers";

describe("ConfigApi", () => {
  it("fetchConfig without an organization reads the plain config URL", async () => {
    await expectContract({ name: "fetchConfig()", call: () => ConfigApi.fetchConfig(), method: "get", url: "/configs" });
  });

  it("fetchConfig with an organization puts the organization into the URL", async () => {
    await expectContract({ name: "fetchConfig(org)", call: () => ConfigApi.fetchConfig("org-1"), method: "get", url: "/configs?orgId=org-1" });
  });

  it("fetchConfig with an empty organization id reads the plain config URL", async () => {
    await expectContract({ name: "fetchConfig('')", call: () => ConfigApi.fetchConfig(""), method: "get", url: "/configs" });
  });

  it("fetchDeploymentId reads the deployment id URL", async () => {
    await expectContract({ name: "fetchDeploymentId", call: () => ConfigApi.fetchDeploymentId(), method: "get", url: "/configs/deploymentId" });
  });
});
