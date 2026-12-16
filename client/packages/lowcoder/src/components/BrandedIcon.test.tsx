import { screen } from "@testing-library/react";
import { renderPage } from "test/pageHarness.test.helpers";
import { BrandedIcon } from "./BrandedIcon";

const ORG_ID = "org-1";
const GLOBAL_COLOR = "#111111";
const WORKSPACE_COLOR = "#ff0000";
const ICON_TEST_ID = "icon-child";

/** The css the styled wrapper (the first element of the render) generated for itself: its class names select the rules. */
function wrapperRules(container: HTMLElement) {
  const classes = (container.firstElementChild as HTMLElement).className.split(" ").filter(Boolean);
  const css = Array.from(document.querySelectorAll("style"))
    .map((tag) => tag.textContent ?? "")
    .join("\n");
  return classes.flatMap((name) => css.match(new RegExp(`\\.${name}[^{]*\\{[^}]*\\}`, "g")) ?? []).join("");
}

function renderIcon(ui: any) {
  return renderPage(
    <BrandedIcon>
      <svg data-testid={ICON_TEST_ID}>
        <path fillRule="evenodd" />
      </svg>
    </BrandedIcon>,
    { preloadedState: { ui } as any }
  );
}

describe("[BrandedIcon]", () => {
  it("renders its children", () => {
    renderIcon({});
    expect(screen.getByTestId(ICON_TEST_ID)).toBeInTheDocument();
  });

  it("paints the evenodd paths with the workspace branding colour of the current org", () => {
    const { container } = renderIcon({
      users: { user: { currentOrgId: ORG_ID } },
      enterprise: {
        globalBranding: { config_set: { mainBrandingColor: GLOBAL_COLOR } },
        workspaceBranding: { orgId: ORG_ID, config_set: { mainBrandingColor: WORKSPACE_COLOR } },
      },
    });
    expect(wrapperRules(container)).toContain(`fill:${WORKSPACE_COLOR}`);
    expect(wrapperRules(container)).not.toContain(GLOBAL_COLOR);
  });

  it("falls back to the global branding when the workspace branding belongs to another org", () => {
    const { container } = renderIcon({
      users: { user: { currentOrgId: ORG_ID } },
      enterprise: {
        globalBranding: { config_set: { mainBrandingColor: GLOBAL_COLOR } },
        workspaceBranding: { orgId: "other-org", config_set: { mainBrandingColor: WORKSPACE_COLOR } },
      },
    });
    expect(wrapperRules(container)).toContain(`fill:${GLOBAL_COLOR}`);
    expect(wrapperRules(container)).not.toContain(WORKSPACE_COLOR);
  });

  it("declares no fill when there is no branding colour", () => {
    const { container } = renderIcon({});
    expect(wrapperRules(container)).not.toContain("fill:");
  });
});
