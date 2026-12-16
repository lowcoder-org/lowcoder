import { act } from "@testing-library/react";
import { CallBackProps, STATUS } from "react-joyride";
import { ReduxActionTypes } from "constants/reduxActionConstants";
import { trans } from "i18n";
import { renderAppPageWithActions } from "test/pagesMisc/pagesMisc.test.helpers";
import { registerRestorer } from "test/teardown.test.helpers";
import { createAppItemClass, HomepageTourV2 } from "./HomeTutorialsV2";
import { defaultJoyrideFloaterProps, defaultJoyrideStyles } from "./tutorialsConstant";

// The tour library measures the page and positions floaters, which jsdom cannot do: it is replaced by a component that
// records its props, so the test sees what the page asks the library to do and can play the library's callback.
const mockJoyride: { props?: any } = {};
jest.mock("react-joyride", () => {
  const actual = jest.requireActual("react-joyride");
  return {
    __esModule: true,
    ...actual,
    default: (props: any) => {
      mockJoyride.props = props;
      return <div data-testid="joyride" />;
    },
  };
});

const START_DELAY_MS = 400;

describe("HomepageTourV2", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    registerRestorer(() => jest.useRealTimers());
  });

  it("does not run at first and starts the tour after 400 ms", () => {
    renderAppPageWithActions(<HomepageTourV2 />);
    expect(mockJoyride.props.run).toBe(false);

    act(() => {
      jest.advanceTimersByTime(START_DELAY_MS - 1);
    });
    expect(mockJoyride.props.run).toBe(false);

    act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(mockJoyride.props.run).toBe(true);
  });

  it("has one fixed step that points at the create app item", () => {
    renderAppPageWithActions(<HomepageTourV2 />);
    const { steps } = mockJoyride.props;

    expect(steps).toHaveLength(1);
    expect(steps[0]).toMatchObject({
      target: `.${createAppItemClass}`,
      title: trans("homeTutorials.createAppTitle"),
      content: trans("homeTutorials.createAppContent", { productName: trans("productName") }),
      placement: "left",
      isFixed: true,
      hideFooter: true,
    });
    expect(mockJoyride.props.styles).toBe(defaultJoyrideStyles);
    expect(mockJoyride.props.floaterProps).toBe(defaultJoyrideFloaterProps);
    expect(mockJoyride.props.disableOverlayClose).toBe(true);
    expect(mockJoyride.props.disableCloseOnEsc).toBe(true);
  });

  it.each([[STATUS.FINISHED], [STATUS.SKIPPED]])("marks the new user guidance as seen when the tour is %s", (status) => {
    const { actionsOfType } = renderAppPageWithActions(<HomepageTourV2 />);

    mockJoyride.props.callback({ status } as CallBackProps);

    expect(actionsOfType(ReduxActionTypes.MARK_USER_STATUS)).toEqual([
      { type: ReduxActionTypes.MARK_USER_STATUS, payload: { type: "newUserGuidance", value: true } },
    ]);
  });

  it.each([[STATUS.RUNNING], [STATUS.IDLE], [STATUS.PAUSED], [STATUS.ERROR]])("does not mark anything while the tour is %s", (status) => {
    const { actionsOfType } = renderAppPageWithActions(<HomepageTourV2 />);

    mockJoyride.props.callback({ status } as CallBackProps);

    expect(actionsOfType(ReduxActionTypes.MARK_USER_STATUS)).toEqual([]);
  });
});
