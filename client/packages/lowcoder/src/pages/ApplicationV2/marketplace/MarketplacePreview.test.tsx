import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import { trans } from "i18n";
import { homeTest, stubLocation } from "test/home/home.test.helpers";
import { MarketplacePreview } from "./MarketplacePreview";

const COMMUNITY_API_ORIGIN = "https://api-service.lowcoder.cloud";
const COMMUNITY_HOST_ORIGIN = "https://app.lowcoder.cloud";
const TITLE = "Orders";

const image = () => screen.getByRole("img", { name: trans("marketplace.previewAlt", { title: TITLE }) });

describe("MarketplacePreview", () => {
  homeTest("a community app on another site is read from the community API, with the id encoded", () => {
    render(<MarketplacePreview appId="a b/1" source="community" title={TITLE} />);
    expect(image()).toHaveAttribute("src", `${COMMUNITY_API_ORIGIN}/api/v1/applications/a%20b%2F1/marketplace-preview/image`);
    expect(image()).toHaveAttribute("crossorigin", "anonymous");
    expect(image()).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(image()).toHaveAttribute("loading", "lazy");
  });

  homeTest("a local app and an app shown on the community site itself are read from the own origin", () => {
    const local = render(<MarketplacePreview appId="a1" source="local" title={TITLE} />);
    expect(image()).toHaveAttribute("src", "/api/v1/applications/a1/marketplace-preview/image");
    local.unmount();

    stubLocation({ origin: COMMUNITY_HOST_ORIGIN });
    render(<MarketplacePreview appId="a1" source="community" title={TITLE} />);
    expect(image()).toHaveAttribute("src", "/api/v1/applications/a1/marketplace-preview/image");
  });

  homeTest("shows a loading placeholder until the image has loaded, then only the image", () => {
    render(<MarketplacePreview appId="a1" source="local" title={TITLE} />);
    expect(screen.getByText(trans("marketplace.loadingPreview"))).toBeInTheDocument();
    expect(image()).toHaveStyle({ opacity: "0" });

    fireEvent.load(image());

    expect(screen.queryByText(trans("marketplace.loadingPreview"))).not.toBeInTheDocument();
    expect(image()).toHaveStyle({ opacity: "1" });
  });

  homeTest("an image that fails to load is replaced by the unavailable placeholder", () => {
    render(<MarketplacePreview appId="a1" source="local" title={TITLE} />);
    fireEvent.error(image());

    expect(screen.getByText(trans("marketplace.previewUnavailable"))).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: trans("marketplace.previewAlt", { title: TITLE }) })).not.toBeInTheDocument();
    expect(screen.queryByText(trans("marketplace.loadingPreview"))).not.toBeInTheDocument();
  });

  homeTest("another app starts again from the loading state, even after a failure or a successful load", () => {
    const { rerender } = render(<MarketplacePreview appId="a1" source="local" title={TITLE} />);
    fireEvent.error(image());
    expect(screen.getByText(trans("marketplace.previewUnavailable"))).toBeInTheDocument();

    rerender(<MarketplacePreview appId="a2" source="local" title={TITLE} />);
    expect(screen.getByText(trans("marketplace.loadingPreview"))).toBeInTheDocument();
    expect(image()).toHaveAttribute("src", "/api/v1/applications/a2/marketplace-preview/image");

    fireEvent.load(image());
    expect(screen.queryByText(trans("marketplace.loadingPreview"))).not.toBeInTheDocument();
    rerender(<MarketplacePreview appId="a3" source="local" title={TITLE} />);
    expect(screen.getByText(trans("marketplace.loadingPreview"))).toBeInTheDocument();
  });
});
