import { screen } from "@testing-library/react";
import { trans } from "i18n";
import { SUBSCRIPTION_SETTING } from "constants/routesURL";
import { restoreProperty } from "test/teardown.test.helpers";
import { setupUser } from "test/user.test.helpers";
import { renderSettingPage, SETTING_TIMEOUT_MS, spyHistoryPush } from "test/settingAdmin/settingAdmin.test.helpers";
import SubscriptionCancel from "./subscriptionCancel";
import SubscriptionError from "./subscriptionError";
import SubscriptionSuccess from "./subscriptionSuccess";

const LOCATION_DESCRIPTOR = Object.getOwnPropertyDescriptor(window, "location");

describe("subscription status pages", () => {
  it(
    "thanks the user after a successful checkout and links back to the subscriptions",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      renderSettingPage(<SubscriptionSuccess />, { route: "/setting/subscription/success?session_id=cs_1" });

      expect(screen.getByText(trans("subscription.successTitle"))).toBeInTheDocument();
      expect(screen.getByText(trans("subscription.successLowcoderTeam"))).toBeInTheDocument();
      expect(screen.getByRole("img", { name: trans("automator.subscription.teamImage") })).toBeInTheDocument();
      await user.click(screen.getByText(trans("settings.subscription")));

      expect(push).toHaveBeenCalledWith(SUBSCRIPTION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "tells the user the checkout was cancelled and replaces the location with the subscriptions page",
    () => {
      const replace = jest.fn();
      restoreProperty(window, "location", LOCATION_DESCRIPTOR);
      Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, replace } });

      renderSettingPage(<SubscriptionCancel />, { route: "/setting/subscription/cancel?session_id=cs_2" });

      expect(screen.getByText(trans("automator.subscription.canceled"))).toBeInTheDocument();
      expect(replace).toHaveBeenCalledTimes(1);
      expect(replace).toHaveBeenCalledWith(SUBSCRIPTION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "goes back to the subscriptions from the cancelled page",
    async () => {
      const push = spyHistoryPush();
      const user = setupUser();
      restoreProperty(window, "location", LOCATION_DESCRIPTOR);
      Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, replace: jest.fn() } });
      renderSettingPage(<SubscriptionCancel />);

      await user.click(screen.getByText(trans("settings.subscription")));

      expect(push).toHaveBeenCalledWith(SUBSCRIPTION_SETTING);
    },
    SETTING_TIMEOUT_MS
  );

  it(
    "titles the error page with the subscription and the word error",
    () => {
      renderSettingPage(<SubscriptionError />);

      expect(screen.getByText(`${trans("settings.subscription")} | ${trans("error")}`)).toBeInTheDocument();
    },
    SETTING_TIMEOUT_MS
  );
});
