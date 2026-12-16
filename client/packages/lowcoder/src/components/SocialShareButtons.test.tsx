import { render, screen } from "@testing-library/react";
import { SocialShareButtons } from "./SocialShareButtons";

const URL_TO_SHARE = "https://example.com/app?id=1&x=y z";
const TEXT_TO_SHARE = "Look at this & that";
const ENCODED_URL = encodeURIComponent(URL_TO_SHARE);
const ENCODED_TEXT = encodeURIComponent(TEXT_TO_SHARE);

const hrefOf = (network: string) => screen.getByTitle(new RegExp(`${network}$`)).getAttribute("href");

describe("[SocialShareButtons]", () => {
  beforeEach(() => {
    render(<SocialShareButtons url={URL_TO_SHARE} text={TEXT_TO_SHARE} />);
  });

  it("links to the share endpoint of each network with the encoded url and text", () => {
    expect(hrefOf("Twitter")).toBe(`https://twitter.com/intent/tweet?text=${ENCODED_TEXT}&url=${ENCODED_URL}`);
    expect(hrefOf("Facebook")).toBe(`https://www.facebook.com/sharer/sharer.php?u=${ENCODED_URL}`);
    expect(hrefOf("LinkedIn")).toBe(`https://www.linkedin.com/sharing/share-offsite/?url=${ENCODED_URL}`);
    expect(hrefOf("Reddit")).toBe(`https://www.reddit.com/submit?url=${ENCODED_URL}&title=${ENCODED_TEXT}`);
    expect(hrefOf("Medium")).toBe("https://medium.com/new-story");
  });

  it("opens every link in a new tab without leaking the opener", () => {
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(5);
    links.forEach((link) => {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.getAttribute("rel")).toContain("noreferrer");
    });
  });
});
