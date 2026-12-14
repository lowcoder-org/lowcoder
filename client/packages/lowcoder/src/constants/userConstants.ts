import { Org, RoleIdType } from "./orgConstants";
import { JSONObject } from "util/jsonTypes";

export const ANONYMOUS_USERNAME = "anonymous";

// official support auth source, user custom auth source is dynamic string
export const UserConnectionSource = {
  email: "EMAIL",
  google: "GOOGLE",
  github: "GITHUB",
};

export type UserConnection = {
  authId: any;
  source: string;
  name: string;
  rawUserInfo?: JSONObject;
};

export type BaseUserInfo = {
  id: string;
  username: string;
  uiLanguage: string;
  currentOrgId: string;
  connections?: UserConnection[];
  isAnonymous: boolean;
  avatarUrl?: string;
  hasPassword: boolean;
  hasSetNickname?: boolean;
  orgDev: boolean; // is the org's developer?
  createdTimeMs: number;
  ip?: string;
  userStatus: {
    newUserGuidance: boolean;
    olderUserNonDevPopup: boolean;
  };
};

export type User = {
  orgs: Org[];
  orgRoleMap: Map<string, RoleIdType>; // key: orgId, value: roleId
} & BaseUserInfo;

export const defaultUser: User = {
  orgs: [],
  orgRoleMap: new Map(),
  username: ANONYMOUS_USERNAME,
  uiLanguage: "en",
  currentOrgId: "",
  id: "",
  hasPassword: false,
  isAnonymous: true,
  orgDev: false,
  createdTimeMs: 0,
  userStatus: {
    newUserGuidance: true,
    olderUserNonDevPopup: true,
  },
};

export type CurrentUser = {
  id: string;
  name: string;
  uiLanguage: string;
  avatarUrl: string;
  email: string;
  ip: string;
  groups: {
    groupId: string;
    groupName: string;
  }[];
  extra: JSONObject;
};

export const defaultCurrentUser: CurrentUser = {
  id: "",
  name: ANONYMOUS_USERNAME,
  uiLanguage: "en",
  avatarUrl: "",
  email: "",
  ip: "",
  groups: [],
  extra: {},
};

/** `/users/currentUser` answers an anonymous visitor with an empty id; its answer has no `isAnonymous`. */
export function isAnonymousCurrentUser(user: CurrentUser): boolean {
  return user.id === defaultCurrentUser.id;
}

export type ApiKey = {
  id: string;
  name: string;
  description: string;
  token: string;
}

export type UserStatusType = keyof BaseUserInfo["userStatus"];
