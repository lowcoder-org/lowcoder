import { render } from "@testing-library/react";
import { renderPage } from "test/pageHarness.test.helpers";
import DataSourceIcon from "./DataSourceIcon";

const PLUGIN_ICON = "https://cdn.example.com/plugin-icon.png";
const PLUGIN_TYPE = "customPlugin";

function datasourceState(type: string, icon?: string) {
  return {
    entities: { datasource: { data: [{ datasource: { type, pluginDefinition: icon ? { icon } : undefined } }] } },
  } as any;
}

describe("[DataSourceIcon]", () => {
  it("uses the icon of the plugin definition of a registered datasource of an unknown type", () => {
    const { container } = renderPage(<DataSourceIcon dataSourceType={PLUGIN_TYPE as any} />, {
      preloadedState: datasourceState(PLUGIN_TYPE, PLUGIN_ICON),
    });
    expect(container.querySelector("img")).toHaveAttribute("src", PLUGIN_ICON);
  });

  it("builds a node-service url for a relative plugin icon", () => {
    const { container } = renderPage(<DataSourceIcon dataSourceType={PLUGIN_TYPE as any} />, {
      preloadedState: datasourceState(PLUGIN_TYPE, "icon.png"),
    });
    expect(container.querySelector("img")?.getAttribute("src")).toMatch(/\/node-service\/plugin-icons\/icon\.png$/);
  });

  it("renders the built-in svg of a known type and no image", () => {
    const { container } = renderPage(<DataSourceIcon dataSourceType="mysql" />);
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.querySelector("img")).not.toBeInTheDocument();
  });

  it("renders a fallback icon when an unknown type has no registered datasource", () => {
    const { container } = renderPage(<DataSourceIcon dataSourceType={PLUGIN_TYPE as any} />);
    expect(container.querySelector("img")).not.toBeInTheDocument();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("renders the generic rest api icon without an http method", () => {
    const { container } = renderPage(<DataSourceIcon dataSourceType="restApi" />);
    expect(container.querySelector("svg")).toHaveTextContent("icon-query-API.svg");
  });

  it.each([
    ["GET", "icon-query-get.svg"],
    ["POST", "icon-query-post.svg"],
  ] as const)("renders the icon of the %s method for a rest api", (httpMethod, file) => {
    const { container } = renderPage(<DataSourceIcon dataSourceType="restApi" httpMethod={httpMethod} />);
    expect(container.querySelector("svg")).toHaveTextContent(file);
  });

  it("renders the large wrapper for size large", () => {
    const middle = renderPage(<DataSourceIcon dataSourceType="mysql" />);
    const middleClass = (middle.container.firstElementChild as HTMLElement).className;
    middle.unmount();
    const large = renderPage(<DataSourceIcon dataSourceType="mysql" size="large" />);
    expect((large.container.firstElementChild as HTMLElement).className).not.toEqual(middleClass);
  });
});
