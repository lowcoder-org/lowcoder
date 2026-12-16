import { render, screen } from "@testing-library/react";
import { formatPropertyView } from "./propertyUtils";

// The reference link follows the language of the app, which is fixed when the i18n module is loaded: this suite loads it in Chinese.
jest.mock("i18n", () => ({ ...jest.requireActual("i18n"), language: "zh" }));

describe("formatPropertyView in Chinese", () => {
  it("links the Chinese day.js reference", () => {
    const tooltips: unknown[] = [];
    const control = { propertyView: (params: { tooltip: unknown }) => tooltips.push(params.tooltip) };

    formatPropertyView({ children: { format: control, inputFormat: control } as any });

    expect(tooltips).toHaveLength(2);
    tooltips.forEach((tooltip) => {
      const { unmount } = render(<>{tooltip as any}</>);
      expect(screen.getByRole("link", { name: "dayjs format" })).toHaveAttribute("href", "https://day.js.org/docs/zh-CN/display/format");
      unmount();
    });
  });
});
