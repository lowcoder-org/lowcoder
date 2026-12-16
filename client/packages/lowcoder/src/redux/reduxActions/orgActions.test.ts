import { NEW_ORG_PREFIX, Org } from "constants/orgConstants";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { createOrgAction } from "./orgActions";

const org = (name: string): Org => ({ id: name, name, createdBy: "me", commonSettings: {} });

describe("createOrgAction", () => {
  test("names the first new organization with the prefix and the index 1", () => {
    const action = createOrgAction([org("Acme")]);

    expect(action).toEqual({ type: ReduxActionTypes.CREATE_ORG, payload: { orgName: `${NEW_ORG_PREFIX}1` } });
  });

  // COV-DEF-135: the prefix of the name is put into a regular expression unescaped, so a name made from it is never found again
  // (util/stringUtils.ts:100, reached through orgActions.ts:127; plans/coverage-defects.md)
  describe("COV-DEF-135 the index after an existing new organization", () => {
    const action = createOrgAction([org(`${NEW_ORG_PREFIX}1`)]);

    test("the action is a create action whose name carries the prefix", () => {
      expect(action.type).toBe(ReduxActionTypes.CREATE_ORG);
      expect(action.payload.orgName.startsWith(NEW_ORG_PREFIX)).toBe(true);
    });

    it.failing("is the next one", () => {
      expect(action.payload.orgName).toBe(`${NEW_ORG_PREFIX}2`);
    });
  });
});
