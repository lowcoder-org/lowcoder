import { screen, within } from "@testing-library/react";
import { trans } from "i18n";
import { SubscriptionProductsEnum } from "constants/subscriptionConstants";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS, spyHistoryPush, spyWindowOpen } from "test/settingAdmin/settingAdmin.test.helpers";
import { ProductCard } from "./productCard";

const PRICING = "per seat, monthly";
const CHECKOUT_LINK = "https://checkout.stripe.com/pay/cs_1";
const IMAGE = "https://cdn.example.com/robot.png";

function renderCard(overrides: Partial<Parameters<typeof ProductCard>[0]> = {}) {
  return renderSettingPage(
    <ProductCard
      title="Custom product"
      description="Does custom things"
      image={null}
      pricingType={PRICING}
      activeSubscription={false}
      checkoutLink={CHECKOUT_LINK}
      checkoutLinkDataLoaded
      subscriptionId="sub_1"
      productId="custom-product"
      {...overrides}
    />
  );
}

const explore = () => screen.getByRole("button", { name: new RegExp(trans("automator.subscription.explore")) });

describe("ProductCard text", () => {
  it(
    "shows the product's own title, description and pricing",
    () => {
      renderCard();

      expect(screen.getByText("Custom product")).toBeInTheDocument();
      expect(screen.getByText("Does custom things")).toBeInTheDocument();
      expect(screen.getByText(PRICING)).toBeInTheDocument();
      expect(screen.queryByText(trans("automator.subscription.subscribed"))).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["the AI robot", SubscriptionProductsEnum.AIROBOT, "automator.subscription.cardDescription"],
    ["the support product", SubscriptionProductsEnum.SUPPORT, "automator.subscription.supportCardDescription"],
  ])(
    "replaces the description and pricing of %s by the seat-based texts of the story",
    (_name, productId, descriptionKey) => {
      renderCard({ productId });

      expect(screen.getByText(trans(descriptionKey))).toBeInTheDocument();
      expect(screen.queryByText("Does custom things")).toBeNull();
      expect(screen.getByText(trans("automator.subscription.seatPricing"))).toBeInTheDocument();
      expect(screen.queryByText(PRICING)).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "draws the product image when there is one and a placeholder icon otherwise",
    () => {
      const { unmount } = renderCard({ image: IMAGE });
      expect(screen.getByRole("img", { name: "Custom product" })).toHaveAttribute("src", IMAGE);
      unmount();

      const { container } = renderCard();
      expect(screen.queryByRole("img", { name: "Custom product" })).toBeNull();
      expect(container.querySelector(".product-placeholder")).not.toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows a loading skeleton instead of the content while the products load",
    () => {
      const { container } = renderCard({ loading: true });

      expect(container.querySelector(".ant-skeleton")).not.toBeNull();
      expect(screen.queryByText("Custom product")).toBeNull();
    },
    SETTING_TIMEOUT_MS
  );
});

describe("ProductCard actions", () => {
  it(
    "opens the product information page with Explore",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderCard();

      await user.click(explore());

      expect(push).toHaveBeenCalledWith("/setting/subscription/info/custom-product");
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "offers to buy and opens the checkout link in a new tab when it is ready",
    async () => {
      const open = spyWindowOpen();
      const user = setupUser();
      renderCard();

      await user.click(screen.getByRole("button", { name: trans("iconScout.buySubscriptionButton") }));

      expect(open).toHaveBeenCalledWith(CHECKOUT_LINK, "_blank");
    },
    SETTING_TIMEOUT_MS
  );

  it.each([
    ["the checkout data is still loading", { checkoutLinkDataLoaded: false }],
    ["no checkout link was created", { checkoutLink: "" }],
  ])(
    "shows a spinner instead of the buy button while %s",
    (_name, overrides) => {
      renderCard(overrides);

      expect(screen.queryByRole("button", { name: trans("iconScout.buySubscriptionButton") })).toBeNull();
      expect(document.querySelector(".anticon-loading")).not.toBeNull();
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "shows the subscribed mark and manages an active subscription instead of buying",
    async () => {
      const push = spyHistoryPush();
      const open = spyWindowOpen();
      const user = setupUser();
      renderCard({ activeSubscription: true });

      expect(screen.getByText(trans("automator.subscription.subscribed"))).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: trans("iconScout.buySubscriptionButton") })).toBeNull();
      await user.click(within(document.body).getByRole("button", { name: new RegExp(trans("automator.subscription.manage")) }));

      expect(push).toHaveBeenCalledWith("/setting/subscription/details/sub_1/custom-product");
      expect(open).not.toHaveBeenCalled();
    },
    SETTING_TIMEOUT_MS
  );
});
