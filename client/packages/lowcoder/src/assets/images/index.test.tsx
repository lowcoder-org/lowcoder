import { render } from "@testing-library/react";
import { favicon, Logo, LogoHome, LogoWithName } from "assets/images";

// In jest an svg import is an svg element whose text is the file name (config/test/transform/fileTransform.js).
describe("image assets", () => {
  test("the favicon is the favicon file", () => {
    expect(favicon).toBe("favicon.ico");
  });

  test("Logo renders the Lowcoder logo", () => {
    const { container } = render(<Logo />);
    expect(container.querySelector("svg")?.textContent).toBe("Lowcoder-Logo.svg");
  });

  test("LogoWithName and LogoHome render the logo with the product name", () => {
    expect(render(<LogoWithName />).container.querySelector("svg")?.textContent).toBe("logo-with-name-home.svg");
    expect(render(<LogoHome branding />).container.querySelector("svg")?.textContent).toBe("logo-with-name-home.svg");
  });
});
