import { DatasourcePermissionApi, DatasourceRole } from "api/datasourcePermissionApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

const CONTRACTS: ApiContract[] = [
  {
    name: "fetchPermissions reads the permissions of the datasource",
    call: () => DatasourcePermissionApi.fetchPermissions("ds-1"),
    method: "get",
    url: "datasources/ds-1/permissions",
  },
  {
    name: "grantPermission puts users, groups and role, without the datasource id that is in the URL",
    call: () =>
      DatasourcePermissionApi.grantPermission({ datasourceId: "ds-1", userIds: ["u1"], groupIds: ["g1"], role: DatasourceRole.Viewer }),
    method: "put",
    url: "datasources/ds-1/permissions",
    body: { userIds: ["u1"], groupIds: ["g1"], role: "viewer" },
  },
  {
    name: "updatePermission puts the new role to the permission URL, without the permission id",
    call: () =>
      DatasourcePermissionApi.updatePermission({ datasourceId: "ds-1", permissionId: "p-1", role: DatasourceRole.Owner }),
    method: "put",
    url: "datasources/permissions/p-1",
    body: { datasourceId: "ds-1", role: "owner" },
  },
  {
    name: "deletePermission deletes the permission",
    call: () => DatasourcePermissionApi.deletePermission("p-1"),
    method: "delete",
    url: "datasources/permissions/p-1",
  },
];

describe("DatasourcePermissionApi", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });

  it("names the roles as the server expects them", () => {
    expect(DatasourceRole).toEqual({ Viewer: "viewer", Owner: "owner" });
  });
});
