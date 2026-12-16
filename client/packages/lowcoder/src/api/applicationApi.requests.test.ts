import ApplicationApi from "api/applicationApi";
import { AppTypeEnum } from "constants/applicationConstants";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

// The request each ApplicationApi function sends: verb, URL, body and query parameters (the contract with the server).
// The marker of `updateApplication` is covered by applicationApi.test.ts.

const APP_ID = "app-1";
const PERMISSION_ID = "perm-1";
const ORG_ID = "org-1";
const FOLDER_ID = "folder-1";
const DSL = { ui: { n: 1 } };

const CONTRACTS: ApiContract[] = [
  {
    name: "fetchHomeData sends the request as query",
    call: () => ApplicationApi.fetchHomeData({ applicationType: AppTypeEnum.Module }),
    method: "get",
    url: "/applications/home",
    params: { applicationType: AppTypeEnum.Module },
  },
  {
    name: "fetchAllApplications forces withContainerSize off, even when the request asks for it",
    call: () => ApplicationApi.fetchAllApplications({ applicationType: AppTypeEnum.Application, withContainerSize: true } as any),
    method: "get",
    url: "/applications/list",
    params: { applicationType: AppTypeEnum.Application, withContainerSize: false },
  },
  {
    name: "fetchAllApplicationsPagination lists the RECYCLED applications whatever status the request names",
    call: () =>
      ApplicationApi.fetchAllApplicationsPagination({ pageNum: 2, pageSize: 5, applicationStatus: "NORMAL" } as any),
    method: "get",
    url: "/applications/list",
    params: { pageNum: 2, pageSize: 5, withContainerSize: false, applicationStatus: "RECYCLED" },
  },
  {
    name: "fetchAllModules asks for normal modules with their container size by default",
    call: () => ApplicationApi.fetchAllModules({}),
    method: "get",
    url: "/applications/list",
    params: { applicationType: AppTypeEnum.Module, applicationStatus: "NORMAL", withContainerSize: true },
  },
  {
    name: "fetchAllModules lets the request override the defaults",
    call: () => ApplicationApi.fetchAllModules({ applicationType: AppTypeEnum.Application, withContainerSize: false } as any),
    method: "get",
    url: "/applications/list",
    params: { applicationType: AppTypeEnum.Application, applicationStatus: "NORMAL", withContainerSize: false },
  },
  {
    name: "fetchRecycleList",
    call: () => ApplicationApi.fetchRecycleList(),
    method: "get",
    url: "/applications/recycle/list",
  },
  {
    name: "createApplication maps the payload to the server's field names and drops the callback",
    call: () =>
      ApplicationApi.createApplication({
        orgId: ORG_ID,
        applicationName: "My app",
        applicationType: AppTypeEnum.Application,
        dsl: DSL,
        folderId: FOLDER_ID,
        onSuccess: () => {},
      }),
    method: "post",
    url: "/applications",
    body: {
      orgId: ORG_ID,
      name: "My app",
      applicationType: AppTypeEnum.Application,
      editingApplicationDSL: DSL,
      folderId: FOLDER_ID,
    },
  },
  {
    name: "createApplication without a DSL sends an empty editing DSL",
    call: () =>
      ApplicationApi.createApplication({
        orgId: ORG_ID,
        applicationName: "Empty",
        applicationType: AppTypeEnum.Module,
        onSuccess: () => {},
      }),
    method: "post",
    url: "/applications",
    body: { orgId: ORG_ID, name: "Empty", applicationType: AppTypeEnum.Module, editingApplicationDSL: {}, folderId: undefined },
  },
  {
    name: "createApplicationWithDSL sends the request as it is",
    call: () =>
      ApplicationApi.createApplicationWithDSL({
        orgId: ORG_ID,
        name: "Imported",
        applicationType: AppTypeEnum.Application,
        editingApplicationDSL: { uiData: DSL, queries: [] },
      }),
    method: "post",
    url: "/applications",
    body: {
      orgId: ORG_ID,
      name: "Imported",
      applicationType: AppTypeEnum.Application,
      editingApplicationDSL: { uiData: DSL, queries: [] },
    },
  },
  {
    name: "recycleApplication puts to the recycle URL of the application, without body",
    call: () => ApplicationApi.recycleApplication({ applicationId: APP_ID, folderId: FOLDER_ID }),
    method: "put",
    url: `/applications/recycle/${APP_ID}`,
  },
  {
    name: "restoreApplication puts to the restore URL of the application, without body",
    call: () => ApplicationApi.restoreApplication({ applicationId: APP_ID }),
    method: "put",
    url: `/applications/restore/${APP_ID}`,
  },
  {
    name: "deleteApplication deletes the application",
    call: () => ApplicationApi.deleteApplication({ applicationId: APP_ID }),
    method: "delete",
    url: `/applications/${APP_ID}`,
  },
  {
    name: "updateApplication sends the changes without the id, which is in the URL",
    call: () => ApplicationApi.updateApplication({ applicationId: APP_ID, name: "Renamed", publishedApplicationDSL: DSL }),
    method: "put",
    url: `/applications/${APP_ID}`,
    body: { name: "Renamed", publishedApplicationDSL: DSL },
  },
  {
    name: "publishApplication posts the publish request (commit message and tag) as the body",
    call: () => ApplicationApi.publishApplication({ applicationId: APP_ID, request: { tag: "v2", commitMessage: "msg" } }),
    method: "post",
    url: `/applications/${APP_ID}/publish`,
    body: { tag: "v2", commitMessage: "msg" },
  },
  {
    name: "getApplicationDetail of a published app reads the view URL",
    call: () => ApplicationApi.getApplicationDetail({ applicationId: APP_ID, type: "published" }),
    method: "get",
    url: `/applications/${APP_ID}/view`,
  },
  {
    name: "getApplicationDetail of a marketplace app reads the marketplace view URL",
    call: () => ApplicationApi.getApplicationDetail({ applicationId: APP_ID, type: "view_marketplace" }),
    method: "get",
    url: `/applications/${APP_ID}/view_marketplace`,
  },
  {
    name: "getApplicationDetail of an app in edit reads the application URL",
    call: () => ApplicationApi.getApplicationDetail({ applicationId: APP_ID, type: "editing" } as any),
    method: "get",
    url: `/applications/${APP_ID}`,
  },
  {
    name: "getApplicationPermissions",
    call: () => ApplicationApi.getApplicationPermissions(APP_ID),
    method: "get",
    url: `/applications/${APP_ID}/permissions`,
  },
  {
    name: "grantAppPermission sends role, users and groups without the application id",
    call: () => ApplicationApi.grantAppPermission({ applicationId: APP_ID, role: "editor", userIds: ["u1"], groupIds: ["g1"] }),
    method: "put",
    url: `/applications/${APP_ID}/permissions`,
    body: { role: "editor", userIds: ["u1"], groupIds: ["g1"] },
  },
  {
    name: "updateAppPermission sends the new role to the permission URL, without both ids",
    call: () => ApplicationApi.updateAppPermission({ applicationId: APP_ID, permissionId: PERMISSION_ID, role: "viewer" }),
    method: "put",
    url: `/applications/${APP_ID}/permissions/${PERMISSION_ID}`,
    body: { role: "viewer" },
  },
  {
    name: "deleteAppPermission deletes the permission URL",
    call: () => ApplicationApi.deleteAppPermission({ applicationId: APP_ID, permissionId: PERMISSION_ID }),
    method: "delete",
    url: `/applications/${APP_ID}/permissions/${PERMISSION_ID}`,
  },
  {
    name: "createFromTemplate posts without body and names the template in the query",
    call: () => ApplicationApi.createFromTemplate("tpl-1"),
    method: "post",
    url: "/applications/createFromTemplate",
    body: null,
    params: { templateId: "tpl-1" },
  },
  {
    name: "getAvailableGroupsMembers searches with the text as query",
    call: () => ApplicationApi.getAvailableGroupsMembers(APP_ID, "ann"),
    method: "get",
    url: `/applications/${APP_ID}/groups-members/available`,
    params: { search: "ann" },
  },
  ...[true, false].flatMap((flag): ApiContract[] => [
    {
      name: `publicToAll sends the flag ${flag}`,
      call: () => ApplicationApi.publicToAll(APP_ID, flag),
      method: "put",
      url: `/applications/${APP_ID}/public-to-all`,
      body: { publicToAll: flag },
    },
    {
      name: `publicToMarketplace sends the flag ${flag}`,
      call: () => ApplicationApi.publicToMarketplace(APP_ID, flag),
      method: "put",
      url: `/applications/${APP_ID}/public-to-marketplace`,
      body: { publicToMarketplace: flag },
    },
    {
      name: `setAppEditingState sends only the editingFinished flag ${flag}`,
      call: () => ApplicationApi.setAppEditingState({ applicationId: APP_ID, editingFinished: flag }),
      method: "put",
      url: `/applications/editState/${APP_ID}`,
      body: { editingFinished: flag },
    },
  ]),
  {
    name: "fetchAllMarketplaceApps",
    call: () => ApplicationApi.fetchAllMarketplaceApps(),
    method: "get",
    url: "/applications/marketplace-apps",
  },
  {
    name: "getMarketplaceApp",
    call: () => ApplicationApi.getMarketplaceApp(APP_ID),
    method: "get",
    url: `/applications/${APP_ID}/view_marketplace`,
  },
  {
    name: "fetchServerSettings",
    call: () => ApplicationApi.fetchServerSettings(),
    method: "get",
    url: "/serverSettings",
  },
];

describe("ApplicationApi: the request of each function", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
