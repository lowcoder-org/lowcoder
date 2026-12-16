import { ValueAndMsg } from "./valueAndMsg";

describe("ValueAndMsg", () => {
  it("stores value, message, extra and midValue as given", () => {
    const extra = { segments: [{ value: "{{a}}", success: false }] };
    const vm = new ValueAndMsg(1, "msg", extra, "mid");
    expect(vm.value).toBe(1);
    expect(vm.msg).toBe("msg");
    expect(vm.extra).toBe(extra);
    expect(vm.midValue).toBe("mid");
  });

  describe("hasError", () => {
    it("is true as soon as a message exists, even an empty one", () => {
      expect(new ValueAndMsg(1, "bad").hasError()).toBe(true);
      expect(new ValueAndMsg(1, "").hasError()).toBe(true);
    });

    it("is false without a message", () => {
      expect(new ValueAndMsg(1).hasError()).toBe(false);
      expect(new ValueAndMsg(1, undefined, { segments: [] }).hasError()).toBe(false);
    });
  });

  describe("getMsg", () => {
    it("returns the error message when there is one, ignoring the value", () => {
      expect(new ValueAndMsg("value", "bad").getMsg()).toBe("bad");
      expect(new ValueAndMsg("value", "").getMsg()).toBe("");
    });

    it("does not call the display function when there is an error", () => {
      const display = jest.fn(() => "shown");
      expect(new ValueAndMsg("value", "bad").getMsg(display)).toBe("bad");
      expect(display).not.toHaveBeenCalled();
    });

    it("shows the value as readable text by default", () => {
      expect(new ValueAndMsg("abc").getMsg()).toBe('"abc"');
      expect(new ValueAndMsg(12).getMsg()).toBe("12");
      expect(new ValueAndMsg<unknown>(undefined).getMsg()).toBe("undefined");
      expect(new ValueAndMsg({ a: [1, null] }).getMsg()).toBe('{"a":[1,null]}');
    });

    it("uses the given display function for the value", () => {
      const display = jest.fn((v: number) => `#${v}`);
      expect(new ValueAndMsg(5).getMsg(display)).toBe("#5");
      expect(display).toHaveBeenCalledWith(5);
    });

    it("falls back to an empty string when the display function yields nothing", () => {
      expect(new ValueAndMsg(5).getMsg((() => undefined) as unknown as (v: number) => string)).toBe("");
    });
  });
});
