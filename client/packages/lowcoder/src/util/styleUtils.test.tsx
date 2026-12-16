import { render } from "@testing-library/react";
import styled from "styled-components";
import { getBackgroundStyle, getTextStyle } from "util/styleUtils";

const GRADIENT = "linear-gradient(90deg, #ff0000 0%, #0000ff 100%)";
const RADIAL = "radial-gradient(circle, #ff0000 0%, #0000ff 100%)";
const IMAGE = "https://img.example/bg.png";

// the generated rule of a styled component, without whitespace
function generatedRule(cssFn: () => any) {
  const Box = styled.div`
    ${cssFn}
  `;
  const { container } = render(<Box />);
  const classes = (container.firstElementChild as HTMLElement).className.split(" ");
  const sheet = Array.from(document.querySelectorAll("style"))
    .map((style) => style.textContent)
    .join("\n");
  return classes
    .map((name) => sheet.match(new RegExp(`\\.${name}\\{([^}]*)\\}`))?.[1])
    .filter(Boolean)
    .join(";")
    .replace(/\s+/g, "");
}

describe("getBackgroundStyle", () => {
  it("sets the background colour for a plain colour", () => {
    expect(generatedRule(() => getBackgroundStyle({ background: "#ff0000" }))).toContain("background-color:#ff0000");
  });

  it("uses a gradient as the background image when there is no image", () => {
    const rule = generatedRule(() => getBackgroundStyle({ background: GRADIENT }));
    expect(rule).toContain(`background-image:${GRADIENT.replace(/\s+/g, "")}`);
    expect(rule).not.toContain("background-color");
    expect(rule).not.toContain("url(");
  });

  it("accepts radial gradients too", () => {
    expect(generatedRule(() => getBackgroundStyle({ background: RADIAL }))).toContain(`background-image:${RADIAL.replace(/\s+/g, "")}`);
  });

  it("uses the image alone when the background is no gradient", () => {
    const rule = generatedRule(() => getBackgroundStyle({ background: "#00ff00", backgroundImage: IMAGE }));
    expect(rule).toContain("background-color:#00ff00");
    expect(rule).toContain(`background-image:url(${IMAGE})`);
  });

  it("layers the image over the gradient when both are given", () => {
    const rule = generatedRule(() => getBackgroundStyle({ background: GRADIENT, backgroundImage: IMAGE }));
    expect(rule).toContain(`background-image:url(${IMAGE}),${GRADIENT.replace(/\s+/g, "")}`);
  });

  it("emits repeat, size, origin and position only when they are set", () => {
    const empty = generatedRule(() => getBackgroundStyle({}));
    expect(empty).not.toContain("background-repeat");
    expect(empty).not.toContain("background-size");
    expect(empty).not.toContain("background-origin");
    expect(empty).not.toContain("background-position");
    const full = generatedRule(() =>
      getBackgroundStyle({
        backgroundImageRepeat: "no-repeat",
        backgroundImageSize: "cover",
        backgroundImageOrigin: "padding-box",
        backgroundImagePosition: "center",
      })
    );
    expect(full).toContain("background-repeat:no-repeat");
    expect(full).toContain("background-size:cover");
    expect(full).toContain("background-origin:padding-box");
    expect(full).toContain("background-position:center");
  });

  it("emits nothing for an invalid colour", () => {
    expect(generatedRule(() => getBackgroundStyle({ background: "not-a-colour" }))).not.toContain("background-color");
  });
});

describe("getTextStyle", () => {
  it("sets the text colour for a colour", () => {
    const rule = generatedRule(() => getTextStyle("#123456"));
    expect(rule).toContain("color:#123456");
    expect(rule).not.toContain("background-clip");
  });

  it("clips a gradient to the text for a gradient", () => {
    const rule = generatedRule(() => getTextStyle(GRADIENT));
    expect(rule).toContain(`background-image:-webkit-${GRADIENT.replace(/\s+/g, "")}`);
    expect(rule).toContain("-webkit-background-clip:text");
    expect(rule).toContain("-webkit-text-fill-color:transparent");
  });

  it("emits nothing without a colour or with an invalid one", () => {
    expect(generatedRule(() => getTextStyle(undefined))).toBe("");
    expect(generatedRule(() => getTextStyle("nope"))).toBe("");
  });
});
