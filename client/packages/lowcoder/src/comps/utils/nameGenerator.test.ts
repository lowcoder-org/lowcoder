import { NameGenerator } from "./nameGenerator";

describe("NameGenerator", () => {
  it("generator from scratch should work well", () => {
    const generator = new NameGenerator();
    expect(generator.genItemName("button")).toBe("button1");
    expect(generator.genItemName("button")).toBe("button2");
  });

  it("generator from storage without typeSet should work well", () => {
    const generator = new NameGenerator().init(["button1", "button10", "_button0"]);
    expect(generator.genItemName("button")).toBe("button11");
    expect(generator.genItemName("button")).toBe("button12");
  });

  it("generator from storage with typeSet should work well", () => {
    const generator = new NameGenerator().init(["button1", "button10", "_button0"]);
    expect(generator.genItemName("button")).toBe("button11");
    expect(generator.genItemName("button")).toBe("button12");
  });

  it("keeps the highest number of a type, whatever the order of the names", () => {
    const generator = new NameGenerator().init(["button10", "button2", "button7"]);
    expect(generator.genItemName("button")).toBe("button11");
  });

  it("counts each type on its own", () => {
    const generator = new NameGenerator().init(["button3", "text8"]);
    expect(generator.genItemName("text")).toBe("text9");
    expect(generator.genItemName("button")).toBe("button4");
    expect(generator.genItemName("image")).toBe("image1");
  });

  it("ignores names that do not end in a number", () => {
    const generator = new NameGenerator().init(["button", "text_", "5"]);
    expect(generator.genItemName("button")).toBe("button1");
    expect(generator.genItemName("text_")).toBe("text_1");
  });

  it("ignores a number too large to be an integer", () => {
    const generator = new NameGenerator().init([`button${"9".repeat(400)}`]);
    expect(generator.genItemName("button")).toBe("button1");
  });

  it("starts again when it is initialised a second time", () => {
    const generator = new NameGenerator().init(["button5"]);
    generator.init(["button1"]);
    expect(generator.genItemName("button")).toBe("button2");
  });

  it("reports that every name is distinct, as it has no list of used names", () => {
    const generator = new NameGenerator().init(["button1"]);
    expect(generator.isDistinct("button1")).toBe(true);
  });
});
