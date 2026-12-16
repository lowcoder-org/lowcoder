import {
  checkMentionListData,
  checkUserInfoData,
  convertCommentData,
} from "comps/comps/commentComp/commentConstants";

describe("convertCommentData", () => {
  it("turns an empty string into an empty list", () => {
    expect(convertCommentData("")).toEqual([]);
  });

  it("turns undefined into an empty list", () => {
    expect(convertCommentData(undefined)).toEqual([]);
  });

  it("returns a valid list unchanged", () => {
    const list = [{ user: { name: "A" }, value: "v", createdAt: "2024-01-01T00:00:00Z" }, { user: { name: "B" } }];
    expect(convertCommentData(list)).toEqual(list);
  });

  it.each([
    { name: "a non-array", data: { user: { name: "A" } } },
    { name: "an item that is not an object", data: ["x"] },
    { name: "an item without a user object", data: [{ value: "v" }] },
    { name: "a value that is not a string", data: [{ user: { name: "A" }, value: 3 }] },
    { name: "a createdAt that is not a string", data: [{ user: { name: "A" }, createdAt: 3 }] },
  ])("rejects $name", ({ data }) => {
    expect(() => convertCommentData(data)).toThrow();
  });
});

describe("checkUserInfoData", () => {
  it("accepts a name with and without an avatar and returns it as given", () => {
    const withAvatar = { name: "Ann", avatar: "https://x/y.png" };
    expect(checkUserInfoData(withAvatar)).toBe(withAvatar);
    expect(checkUserInfoData({ name: "Ann" })).toEqual({ name: "Ann" });
  });

  it.each([
    { name: "a missing name", data: { avatar: "a" } },
    { name: "a numeric name", data: { name: 4 } },
    { name: "a numeric avatar", data: { name: "Ann", avatar: 4 } },
    { name: "undefined", data: undefined },
  ])("rejects $name", ({ data }) => {
    expect(() => checkUserInfoData(data)).toThrow();
  });
});

describe("checkMentionListData", () => {
  it("accepts an empty string as an empty mention list", () => {
    expect(checkMentionListData("")).toEqual({});
  });

  it("accepts lists of strings per prefix and returns them as given", () => {
    const mentions = { "@": ["a", "b"], "#": [] };
    expect(checkMentionListData(mentions)).toBe(mentions);
  });

  it.each([
    { name: "a prefix whose value is not an array", data: { "@": "a" } },
    { name: "an entry that is not a string", data: { "@": ["a", 2] } },
  ])("rejects $name", ({ data }) => {
    expect(() => checkMentionListData(data)).toThrow();
  });
});
