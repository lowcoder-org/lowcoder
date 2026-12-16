import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { authTest, renderAuth, silenceConsole } from "test/authDatasource/authDatasource.test.helpers";
import {
  AuthBottomView,
  AuthContainer,
  AuthNavBack,
  BrandingTextRenderer,
  ConfirmButton,
  StyledRouteLink,
  TermsAndPrivacyInfo,
} from "./authComponents";

const HEADING = "Sign in to Acme";
const SUB_HEADING = "Powered by Acme";
const PRODUCT_URL = "https://lowcoder.cloud";

/** The branding the enterprise edition shows next to the sign-in forms. */
const brandedState = (text: string | undefined, image: string = "") =>
  ({ ui: { enterprise: { globalBranding: { orgId: "", config_set: { signUpPageText: text, signUpPageImage: image } } } } }) as any;

describe("BrandingTextRenderer", () => {
  test.each([
    ["an empty text", ""],
    ["a text of blanks", "   \n "],
  ])("%s draws nothing", (_name, value) => {
    const { container } = render(<BrandingTextRenderer value={value} />);
    expect(container).toBeEmptyDOMElement();
  });

  test("a plain sentence is drawn as the large centered title", () => {
    render(<BrandingTextRenderer value="Welcome back to Acme" />);
    expect(screen.getByRole("heading", { level: 1, name: "Welcome back to Acme" })).toBeInTheDocument();
  });

  test("a sentence that only contains angle brackets is plain text, not HTML", () => {
    const { container } = render(<BrandingTextRenderer value="1 < 2 and 3 > 2" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("1 < 2 and 3 > 2");
    expect(container.querySelector("p")).toBeNull();
  });

  // react-markdown is replaced by a plain-text renderer in the shared jest configuration (config/test/mocks/react-markdown.js), so
  // these cases show which branch the heuristic picks (the rich-text container instead of the title), not the markup it produces
  test.each([
    ["a heading", "# Welcome\n\nSome text"],
    ["a list", "- first\n- second"],
    ["an ordered list", "1. first\n2. second"],
    ["emphasis", "this is **bold** text"],
    ["a link", "see [the docs](https://docs.example/start)"],
    ["inline code", "run `npm start` now"],
  ])("text with %s is handed to the markdown renderer and not drawn as the title", (_name, value) => {
    const { container } = render(<BrandingTextRenderer value={value} />);
    console.log("[authComponents] markdown", JSON.stringify(value), "->", container.innerHTML.slice(0, 120));
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(container.firstElementChild?.textContent).toBe(value);
  });

  describe("branding HTML", () => {
    const HTML =
      '<p class="accent" style="color:red" onclick="steal()">Hello <a href="https://x.example" target="_blank" rel="noreferrer">link</a></p>' +
      '<script>steal()</script><img src="x" onerror="steal()"><iframe src="https://evil.example"></iframe>';
    let container: HTMLElement;
    let link: HTMLAnchorElement;

    beforeEach(() => {
      // DOMPurify warns that USE_PROFILES overrides the allowed lists
      silenceConsole("warn");
      container = render(<BrandingTextRenderer value={HTML} />).container;
      console.log("[authComponents] sanitized html", container.innerHTML.slice(0, 300));
      link = container.querySelector("a") as HTMLAnchorElement;
    });

    test("is drawn with scripts, frames, event handlers and inline styles removed and the link address and the class kept", () => {
      expect(container.querySelector("script")).toBeNull();
      expect(container.querySelector("iframe")).toBeNull();
      const paragraph = container.querySelector("p")!;
      expect(paragraph.textContent).toBe("Hello link");
      expect(paragraph.getAttribute("class")).toBe("accent");
      expect(paragraph.getAttribute("style")).toBeNull();
      expect(paragraph.getAttribute("onclick")).toBeNull();
      expect(container.querySelector("img")?.getAttribute("onerror")).toBeNull();
      const link = container.querySelector("a")!;
      expect(link).not.toBeNull();
      expect(link.getAttribute("href")).toBe("https://x.example");
      expect(link.getAttribute("rel")).toBe("noreferrer");
    });

    // COV-DEF-551: branding HTML links lose target (plans/coverage-defects.md)
    it.failing("COV-DEF-551 keeps the target of a link, as the sanitizer's own comment says it allows", () => {
      expect(link.getAttribute("target")).toBe("_blank");
    });
  });
});

describe("AuthContainer", () => {
  authTest("a plain container shows the heading, the children and the link to the product with its icon", () => {
    renderAuth(
      <AuthContainer heading={HEADING} subHeading={SUB_HEADING}>
        <span>form here</span>
      </AuthContainer>,
      { withoutContext: true }
    );
    expect(screen.getByText(HEADING)).toBeInTheDocument();
    expect(screen.getByText("form here")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: SUB_HEADING });
    expect(link.getAttribute("href")).toBe(PRODUCT_URL);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.getByAltText(`Lowcoder | ${trans("productDesc")}`)).toBeInTheDocument();
  });

  authTest("without a heading the title is empty and without a sub heading there is no link", () => {
    renderAuth(
      <AuthContainer>
        <span>form here</span>
      </AuthContainer>,
      { withoutContext: true }
    );
    expect(screen.getByText("form here")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  authTest("an enterprise container with branding moves the heading beside the branding text and drops the product link", () => {
    renderAuth(
      <AuthContainer heading={HEADING} subHeading={SUB_HEADING} isEE>
        <span>form here</span>
      </AuthContainer>,
      { withoutContext: true, state: brandedState("Welcome to Acme", "https://cdn.example/bg.png") }
    );
    expect(screen.getByText("Welcome to Acme")).toBeInTheDocument();
    expect(screen.getByText(HEADING)).toBeInTheDocument();
    expect(screen.getByText("form here")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: SUB_HEADING })).not.toBeInTheDocument();
  });

  authTest("an enterprise container without a branding text still draws its heading and children", () => {
    renderAuth(
      <AuthContainer heading={HEADING} isEE>
        <span>form here</span>
      </AuthContainer>,
      { withoutContext: true, state: brandedState(undefined) }
    );
    expect(screen.getByText(HEADING)).toBeInTheDocument();
    expect(screen.getByText("form here")).toBeInTheDocument();
  });

  authTest("an enterprise container without any branding looks like a plain one", () => {
    renderAuth(
      <AuthContainer heading={HEADING} subHeading={SUB_HEADING} isEE>
        <span>form here</span>
      </AuthContainer>,
      { withoutContext: true }
    );
    expect(screen.getByRole("link", { name: SUB_HEADING })).toBeInTheDocument();
  });
});

describe("ConfirmButton", () => {
  test("a click runs the handler, and a disabled button does not", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    const { rerender } = render(
      <ConfirmButton onClick={onClick} disabled={false}>
        Go
      </ConfirmButton>
    );
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmButton onClick={onClick} disabled>
        Go
      </ConfirmButton>
    );
    await user.click(screen.getByRole("button", { name: "Go" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  // hotkeys-js reads the legacy keyCode, which user-event does not set, so the key is sent with fireEvent
  const pressEnter = () => {
    const key = { key: "Enter", code: "Enter", keyCode: 13, which: 13 };
    fireEvent.keyDown(document.body, key);
    fireEvent.keyUp(document.body, key);
  };

  test("the Enter key presses the button anywhere on the page, unless the button is disabled", () => {
    const onClick = jest.fn();
    const { rerender } = render(
      <ConfirmButton onClick={onClick} disabled={false}>
        Go
      </ConfirmButton>
    );
    pressEnter();
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmButton onClick={onClick} disabled>
        Go
      </ConfirmButton>
    );
    pressEnter();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("TermsAndPrivacyInfo", () => {
  test("the box is checked at the start, reports every change, and the two documents are linked", () => {
    const onCheckChange = jest.fn();
    render(<TermsAndPrivacyInfo onCheckChange={onCheckChange} />);
    const box = screen.getByTestId("agree-terms-checkbox") as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(onCheckChange).toHaveBeenCalledTimes(1);
    expect(onCheckChange.mock.calls[0][0].target.checked).toBe(false);
    fireEvent.click(box);
    expect(onCheckChange.mock.calls[1][0].target.checked).toBe(true);
    expect(screen.getByRole("link", { name: trans("userAuth.terms") }).getAttribute("href")).toBe(trans("docUrls.terms"));
    expect(screen.getByRole("link", { name: trans("userAuth.privacy") }).getAttribute("href")).toBe(trans("docUrls.privacy"));
  });
});

describe("AuthNavBack, AuthBottomView and StyledRouteLink", () => {
  test("the back link calls its handler", () => {
    const onBack = jest.fn();
    render(<AuthNavBack onBack={onBack} />);
    fireEvent.click(screen.getByText(trans("back")));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  test("the bottom view holds its children and the route link points at its target", () => {
    render(
      <MemoryRouter>
        <AuthBottomView>
          <StyledRouteLink to="/user/auth/register">register</StyledRouteLink>
        </AuthBottomView>
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: "register" }).getAttribute("href")).toBe("/user/auth/register");
  });
});
