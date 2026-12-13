import { randomBytes } from "node:crypto";
import { applicationHomeRaw, orgCommonSettingsRaw, setNpmRegistry, setOrgCommonSetting } from "../../src/api/client";
import { API_OK, NPM_REGISTRIES_SETTING_KEY, PASSWORD_RESET_EMAIL_TEMPLATE_KEY, PASSWORD_RESET_EMAIL_TEMPLATE_UPDATE_TIME_KEY } from "../../src/constants";
import { expect, test } from "../../src/fixtures";
import { adminOfApiUser, makeAdmin } from "../../src/security/actors";
import { expectAnswer } from "../../src/security/assertions";
import { securityTestDetails } from "../../src/security/quarantine";
import { memberOf } from "../../src/security/scene";

/**
 * The npm registry credentials of a workspace (`OrgApiServiceImpl.getOrgCommonSettings`, `UserHomeApiServiceImpl`): an admin reads
 * them through `GET /api/organizations/{id}/common-settings`; any other member gets `OrganizationCommonSettings.sanitized()`, and
 * the home answer (`GET /api/applications/home`) is sanitized for everyone. A is the `apiUser` (admin of workspace OA), M a plain
 * member. The credential is a random marker in the registry entry's bearer token.
 *
 * Limits: the registry's URL is the test's echo target and nothing is sent to it. The password-reset e-mail template is the
 * other setting `sanitized()` removes; it is stored and looked for as a second marker. The settings of a user who is not a member
 * of the workspace are SEC-C-rows of `cross-org.spec.ts`.
 */

const ALLOWED = { status: 200, code: API_OK } as const;
const MARKER_BYTES = 4;
/** A setting `sanitized()` keeps: the proof that a member's answer is the settings, not an empty or an unrelated one. */
const VISIBLE_SETTING_KEY = "e2e-visible-setting";
const VISIBLE_SETTING_VALUE = "e2e-visible-value";

function marker(kind: string): string {
  return `e2e-secret-${kind}-${randomBytes(MARKER_BYTES).toString("hex")}`;
}

interface HomeView {
  data: { organization: { commonSettings: Record<string, unknown> } };
}

test.describe("security: the npm registry credentials in the workspace settings", () => {
  test("SEC-R22a a plain member's common settings carry no registry credentials and no reset template; an admin's do", securityTestDetails("SEC-R22a"), async ({ page, apiUser, actor, echo }) => {
    const a = await adminOfApiUser(page.request, apiUser);
    const token = marker("registry");
    const template = marker("template");
    await setNpmRegistry(a.request, a.orgId, { url: echo.url, token });
    await setOrgCommonSetting(a.request, a.orgId, PASSWORD_RESET_EMAIL_TEMPLATE_KEY, template);
    await setOrgCommonSetting(a.request, a.orgId, VISIBLE_SETTING_KEY, VISIBLE_SETTING_VALUE);
    const m = await memberOf(a, actor, "member");
    const adminAnswer = await orgCommonSettingsRaw(a.request, a.orgId);
    expectAnswer(adminAnswer, ALLOWED, "before: the admin reads the settings");
    expect(adminAnswer.body.includes(token), "before: they hold the registry credential").toBe(true);
    expect(adminAnswer.body.includes(template), "before: and the reset template").toBe(true);
    expect(adminAnswer.body.includes(PASSWORD_RESET_EMAIL_TEMPLATE_UPDATE_TIME_KEY), "before: and the time the template was written").toBe(true);

    const answer = await orgCommonSettingsRaw(m.request, a.orgId);

    expectAnswer(answer, ALLOWED, "the member's read of the settings");
    expect(answer.body.includes(VISIBLE_SETTING_VALUE), "the member's answer is the workspace's settings: a setting that stays is there").toBe(true);
    expect(answer.body.includes(token), "no registry credential").toBe(false);
    expect(answer.body.includes(NPM_REGISTRIES_SETTING_KEY), "no npm registry entry at all, nor the time it was written").toBe(false);
    expect(answer.body.includes(template), "no reset template").toBe(false);
    expect(answer.body.includes(PASSWORD_RESET_EMAIL_TEMPLATE_KEY), "no reset template key, even with an empty value").toBe(false);
    expect(answer.body.includes(PASSWORD_RESET_EMAIL_TEMPLATE_UPDATE_TIME_KEY), "no reset template update time").toBe(false);

    await makeAdmin(a, m);
    const promoted = await orgCommonSettingsRaw(m.request, a.orgId);

    expectAnswer(promoted, ALLOWED, "after: the promoted member's read");
    expect(promoted.body.includes(token), "an admin keeps the credential: the answer depends on the role").toBe(true);
  });

  test("SEC-R22b the home answer carries no registry credentials for a member or for an admin", securityTestDetails("SEC-R22b"), async ({ page, apiUser, actor, echo }) => {
    const a = await adminOfApiUser(page.request, apiUser);
    const token = marker("registry");
    const template = marker("template");
    await setNpmRegistry(a.request, a.orgId, { url: echo.url, token });
    await setOrgCommonSetting(a.request, a.orgId, PASSWORD_RESET_EMAIL_TEMPLATE_KEY, template);
    await setOrgCommonSetting(a.request, a.orgId, VISIBLE_SETTING_KEY, VISIBLE_SETTING_VALUE);
    const m = await memberOf(a, actor, "member");
    expect((await orgCommonSettingsRaw(a.request, a.orgId)).body.includes(token), "before: the admin's settings route holds the credential, so it is there to leak").toBe(true);

    for (const [who, request] of [["the member", m.request], ["the admin", a.request]] as const) {
      const answer = await applicationHomeRaw(request);

      expectAnswer(answer, ALLOWED, `${who}'s home answer`);
      const settings = (answer.json as HomeView).data.organization.commonSettings;
      expect(settings[VISIBLE_SETTING_KEY], `${who}: the home answer is the workspace's, with its other settings`).toBe(VISIBLE_SETTING_VALUE);
      expect(answer.body.includes(token), `${who}: no registry credential`).toBe(false);
      expect(answer.body.includes(NPM_REGISTRIES_SETTING_KEY), `${who}: no npm registry entry`).toBe(false);
      expect(answer.body.includes(template), `${who}: no reset template`).toBe(false);
      expect(Object.keys(settings).includes(PASSWORD_RESET_EMAIL_TEMPLATE_KEY), `${who}: no reset template key, even with an empty value`).toBe(false);
      expect(Object.keys(settings).includes(PASSWORD_RESET_EMAIL_TEMPLATE_UPDATE_TIME_KEY), `${who}: no reset template update time`).toBe(false);
    }
  });
});
