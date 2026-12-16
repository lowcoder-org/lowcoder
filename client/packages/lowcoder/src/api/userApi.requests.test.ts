import UserApi from "api/userApi";
import { ApiContract, expectContract } from "api/apiContract.test.helpers";

// The request each UserApi function sends. `setPassword` is covered by userApi.test.ts.

const SECRET = "P-MARK-9876";
const THIRD_PARTY = { code: "c", redirectUrl: "https://app/cb", state: "s", authId: "a1", source: "GITHUB", orgId: "o1" };

const CONTRACTS: ApiContract[] = [
  {
    name: "thirdPartyLogin sends everything as query, no body",
    call: () => UserApi.thirdPartyLogin(THIRD_PARTY),
    method: "post",
    url: "/auth/tp/login",
    params: THIRD_PARTY,
  },
  {
    name: "bindThirdParty sends everything as query, no body",
    call: () => UserApi.bindThirdParty({ code: "c", redirectUrl: "https://app/cb", reLoginOnBindFail: true }),
    method: "post",
    url: "/auth/tp/bind",
    params: { code: "c", redirectUrl: "https://app/cb", reLoginOnBindFail: true },
  },
  {
    name: "formLogin keeps the credentials in the body and moves invitation and organization to the query",
    call: () =>
      UserApi.formLogin({ loginId: "ann", password: SECRET, register: false, invitationId: "inv-1", orgId: "org-1", authId: "auth-1" }),
    method: "post",
    url: "/auth/form/login",
    body: { loginId: "ann", password: SECRET, register: false, authId: "auth-1" },
    params: { invitationId: "inv-1", orgId: "org-1" },
  },
  {
    name: "formLogin without invitation and organization sends an empty query",
    call: () => UserApi.formLogin({ loginId: "ann", password: SECRET, register: true }),
    method: "post",
    url: "/auth/form/login",
    body: { loginId: "ann", password: SECRET, register: true },
    params: {},
  },
  {
    name: "formLogin with only an invitation puts only the invitation into the query",
    call: () => UserApi.formLogin({ loginId: "ann", password: SECRET, register: false, invitationId: "inv-2" }),
    method: "post",
    url: "/auth/form/login",
    body: { loginId: "ann", password: SECRET, register: false },
    params: { invitationId: "inv-2" },
  },
  {
    name: "formLogin with only an organization puts only the organization into the query",
    call: () => UserApi.formLogin({ loginId: "ann", password: SECRET, register: false, orgId: "org-2" }),
    method: "post",
    url: "/auth/form/login",
    body: { loginId: "ann", password: SECRET, register: false },
    params: { orgId: "org-2" },
  },
  {
    name: "bindEmail sends email and auth id as query, no body",
    call: () => UserApi.bindEmail({ email: "a@b.c", authId: "x" }),
    method: "post",
    url: "/auth/email/bind",
    params: { email: "a@b.c", authId: "x" },
  },
  {
    name: "updatePassword puts old and new password in the body",
    call: () => UserApi.updatePassword({ oldPassword: "old-secret", newPassword: SECRET }),
    method: "put",
    url: "/users/password",
    body: { oldPassword: "old-secret", newPassword: SECRET },
  },
  { name: "getUser", call: () => UserApi.getUser(), method: "get", url: "/users/me" },
  { name: "getCurrentUser", call: () => UserApi.getCurrentUser(), method: "get", url: "/users/currentUser" },
  { name: "getRawCurrentUser", call: () => UserApi.getRawCurrentUser(), method: "get", url: "/users/rawCurrentUser" },
  {
    name: "getMyOrgs defaults to the first page of 20 and puts the paging into the URL",
    call: () => UserApi.getMyOrgs(),
    method: "get",
    url: "/users/myorg?pageNum=1&pageSize=20",
  },
  {
    name: "getMyOrgs adds a search by organization name, encoded",
    call: () => UserApi.getMyOrgs(3, 50, "R&D team"),
    method: "get",
    url: "/users/myorg?pageNum=3&pageSize=50&orgName=R%26D+team",
  },
  {
    name: "getMyOrgs leaves an empty name out of the URL",
    call: () => UserApi.getMyOrgs(2, 10, ""),
    method: "get",
    url: "/users/myorg?pageNum=2&pageSize=10",
  },
  { name: "userLogout", call: () => UserApi.userLogout(), method: "post", url: "/auth/logout" },
  {
    name: "updateUser puts the profile changes in the body",
    call: () => UserApi.updateUser({ name: "Ann", uiLanguage: "de" }),
    method: "put",
    url: "/users",
    body: { name: "Ann", uiLanguage: "de" },
  },
  {
    name: "markUserStatus puts the status in the body",
    call: () => UserApi.markUserStatus({ type: "newUserGuidance", value: true } as any),
    method: "put",
    url: "/users/mark-status",
    body: { type: "newUserGuidance", value: true },
  },
  {
    name: "getUserDetail names the user in the URL",
    call: () => UserApi.getUserDetail("u-7"),
    method: "get",
    url: "/users/userDetail/u-7",
  },
  {
    name: "resetPassword posts the user id",
    call: () => UserApi.resetPassword("u-7"),
    method: "post",
    url: "/users/reset-password",
    body: { userId: "u-7" },
  },
  {
    name: "forgotPassword posts the e-mail",
    call: () => UserApi.forgotPassword("a@b.c"),
    method: "post",
    url: "/users/lost-password",
    body: { userEmail: "a@b.c" },
  },
  {
    name: "resetLostPassword posts token, e-mail and new password in the body",
    call: () => UserApi.resetLostPassword({ token: "t", userEmail: "a@b.c", newPassword: SECRET }),
    method: "post",
    url: "/users/reset-lost-password",
    body: { token: "t", userEmail: "a@b.c", newPassword: SECRET },
  },
  {
    name: "createApiKey posts name and description",
    call: () => UserApi.createApiKey({ name: "ci", description: "for CI" }),
    method: "post",
    url: "/auth/api-key",
    body: { name: "ci", description: "for CI" },
  },
  {
    name: "createApiKey defaults the description to an empty string",
    call: () => UserApi.createApiKey({ name: "ci" }),
    method: "post",
    url: "/auth/api-key",
    body: { name: "ci", description: "" },
  },
  { name: "fetchApiKeys", call: () => UserApi.fetchApiKeys(), method: "get", url: "/auth/api-keys" },
  {
    name: "deleteApiKey names the key in the URL",
    call: () => UserApi.deleteApiKey("k-1"),
    method: "delete",
    url: "/auth/api-key/k-1",
  },
];

describe("UserApi: the request of each function", () => {
  it.each(CONTRACTS)("$name", async (contract) => {
    await expectContract(contract);
  });
});
