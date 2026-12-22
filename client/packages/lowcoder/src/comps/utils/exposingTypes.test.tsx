import { fromUnevaledValue } from "lowcoder-core";
import { exposingDataForAutoComplete, exposingInfoToNodes, exposingMethods, NameAndExposingInfo } from "./exposingTypes";

describe("exposingDataForAutoComplete", () => {
  const func = () => {};
  const info: NameAndExposingInfo = {
    input1: {
      property: fromUnevaledValue("1"),
      propertyValue: { value: 3, hidden: false },
      propertyDesc: {},
      methods: {},
    },
    input2: {
      property: fromUnevaledValue("2"),
      propertyValue: { value: 3, hidden: false },
      propertyDesc: {},
      methods: { setValue: { params: [], func: func } },
    },
  };
  it("not function", () => {
    expect(exposingDataForAutoComplete(undefined)).toStrictEqual({});
    expect(exposingDataForAutoComplete(info)).toStrictEqual({
      input1: { value: 3, hidden: false },
      input2: { value: 3, hidden: false },
    });
  });
  it("function", () => {
    expect(exposingDataForAutoComplete(info, true)).toStrictEqual({
      input1: { value: 3, hidden: false },
      input2: { value: 3, hidden: false, setValue: func },
    });
  });
});

describe("exposingDataForAutoComplete: values that are not objects", () => {
  const func = () => {};
  const withMethods = (propertyValue: unknown): NameAndExposingInfo => ({
    state: {
      property: fromUnevaledValue("1"),
      propertyValue,
      propertyDesc: {},
      methods: { setValue: { params: [], func } },
    },
  });

  it("offers the methods alone for a value that is a plain number", () => {
    expect(exposingDataForAutoComplete(withMethods(5), true)).toStrictEqual({ state: { setValue: func } });
  });

  it("offers the value alone when methods are not asked for", () => {
    expect(exposingDataForAutoComplete(withMethods(5))).toStrictEqual({ state: 5 });
  });
});

describe("exposingInfoToNodes and exposingMethods", () => {
  const func = () => {};
  const property = fromUnevaledValue("1");
  const info: NameAndExposingInfo = {
    input1: { property, propertyValue: {}, propertyDesc: {}, methods: { setValue: { params: [], func } } },
    input2: { property, propertyValue: {}, propertyDesc: {}, methods: {} },
  };

  it("takes the node of each name", () => {
    expect(exposingInfoToNodes(info)).toStrictEqual({ input1: property, input2: property });
  });

  it("takes the function of each method of each name", () => {
    expect(exposingMethods(info)).toStrictEqual({ input1: { setValue: func }, input2: {} });
  });
});
