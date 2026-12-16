import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { renderPropertyView } from "test/compHarness.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { DEFAULT_IMG_URL } from "@lowcoder-ee/util/stringUtils";
import { cellParamsOf, displayValueOf, mountColumn, renderCell } from "../../tableLite.test.helpers";
import { ImageComp } from "./columnImgComp";

const PICTURE = "https://example.test/face.png";
const imageColumn = (comp: Record<string, unknown> = {}) => mountColumn({ compType: "image", comp: { src: "{{currentCell}}", ...comp } });
const picture = (container: HTMLElement) => container.querySelector("img") as HTMLImageElement;
const handler = (name: string) => [{ name: "click", handler: { compType: "copyToClipboard", comp: { value: name } } }];

jest.mock("copy-to-clipboard");

describe("image column view", () => {
  it("draws the picture of the cell at the default size of 50", () => {
    const { container } = renderCell(imageColumn(), cellParamsOf(PICTURE));
    expect(picture(container).getAttribute("src")).toBe(PICTURE);
    expect(picture(container).getAttribute("width")).toBe("50");
  });

  it("draws the picture at the configured size", () => {
    expect(picture(renderCell(imageColumn({ size: "80" }), cellParamsOf(PICTURE)).container).getAttribute("width")).toBe("80");
  });

  it("draws the default picture when the cell is empty", () => {
    expect(picture(renderCell(imageColumn(), cellParamsOf("")).container).getAttribute("src")).toBe(DEFAULT_IMG_URL);
  });

  it("exports the source as the display value", () => {
    expect(displayValueOf(imageColumn(), cellParamsOf(PICTURE))).toBe(PICTURE);
  });

  it("a click on the picture runs the click handler and writes a log line", async () => {
    // eslint-disable-next-line no-console
    const log = jest.spyOn(console, "log").mockImplementation(() => {});
    try {
      const user = setupUser();
      const copy = jest.requireMock("copy-to-clipboard") as jest.Mock;
      const { container } = renderCell(imageColumn({ onEvent: handler("clicked") }), cellParamsOf(PICTURE));
      await user.click(picture(container));
      expect(copy.mock.calls.map((args) => args[0])).toEqual(["clicked"]);
      expect(log).toHaveBeenCalledWith("Image clicked!", { src: PICTURE, onEvent: true });
    } finally {
      log.mockRestore();
    }
  });
});

describe("image column property view", () => {
  it("lists the source, the size and the event handlers", async () => {
    await renderPropertyView(ImageComp, {});
    [trans("table.imageSrc"), trans("table.imageSize")].forEach((label) => expect(screen.getAllByText(label).length).toBeGreaterThan(0));
  });
});
