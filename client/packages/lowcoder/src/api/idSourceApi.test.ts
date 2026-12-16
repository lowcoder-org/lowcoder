import IdSourceApi from "api/idSourceApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const CONFIG = { id: "c-1", authType: "FORM", enableRegister: true } as any;

const CONTRACTS: ApiContract[] = [
  { name: "getConfigs", call: () => IdSourceApi.getConfigs(), method: "get", url: "/auth/configs" },
  {
    name: "saveConfig posts the config",
    call: () => IdSourceApi.saveConfig(CONFIG),
    method: "post",
    url: "/auth/config",
    body: CONFIG,
  },
  {
    name: "deleteConfig names the config in the URL and passes the delete flag as query",
    call: () => IdSourceApi.deleteConfig("c-1", true),
    method: "delete",
    url: "/auth/config/c-1",
    params: { delete: true },
  },
  {
    name: "deleteConfig keeps an explicit false in the query",
    call: () => IdSourceApi.deleteConfig("c-1", false),
    method: "delete",
    url: "/auth/config/c-1",
    params: { delete: false },
  },
  {
    name: "deleteConfig without the flag leaves the flag undefined",
    call: () => IdSourceApi.deleteConfig("c-1"),
    method: "delete",
    url: "/auth/config/c-1",
    params: { delete: undefined },
  },
  {
    name: "syncManual posts without body and names the auth source in the query",
    call: () => IdSourceApi.syncManual("LDAP"),
    method: "post",
    url: "/sync/manual",
    params: { authSource: "LDAP" },
  },
];

describe("IdSourceApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
