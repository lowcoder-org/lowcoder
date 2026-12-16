import { registerRestorer } from "test/teardown.test.helpers";
import { genQueryId, genRandomKey } from "./idGenerator";

function stubRandom(values: number[]) {
  const spy = jest.spyOn(Math, "random");
  values.forEach((value) => spy.mockReturnValueOnce(value));
  registerRestorer(() => spy.mockRestore());
}

describe("genRandomKey", () => {
  it("is the hexadecimal form of the random number scaled to 32 bits", () => {
    stubRandom([0, 0.5, 0.25]);
    expect(genRandomKey()).toBe("0");
    expect(genRandomKey()).toBe("7fffffff");
    expect(genRandomKey()).toBe("3fffffff");
  });

  it("gives different keys for different random numbers and only hex digits otherwise", () => {
    const keys = new Set(Array.from({ length: 50 }, () => genRandomKey()));
    expect(keys.size).toBeGreaterThan(40);
    keys.forEach((key) => expect(key).toMatch(/^[0-9a-f]{1,8}$/));
  });
});

describe("genQueryId", () => {
  it("is 24 characters of lower case letters and digits by default", () => {
    expect(genQueryId()).toMatch(/^[a-z0-9]{24}$/);
  });

  it("has the requested length, also zero", () => {
    expect(genQueryId(5)).toMatch(/^[a-z0-9]{5}$/);
    expect(genQueryId(0)).toBe("");
  });

  it("picks each character by the random number: the first, the last and a middle one of the alphabet", () => {
    stubRandom([0, 0.9999999, 0.5]);
    expect(genQueryId(3)).toBe("a9s");
  });
});
