import { registerRestorer } from "test/teardown.test.helpers";

// `wdyr.ts` runs when it is imported: it installs why-did-you-render only for NODE_ENV "development".
const WDYR_MODULE = "@welldone-software/why-did-you-render";

function loadWith(nodeEnv: string) {
  const previous = process.env.NODE_ENV;
  registerRestorer(() => {
    process.env.NODE_ENV = previous;
  });
  process.env.NODE_ENV = nodeEnv;
  const whyDidYouRender = jest.fn();
  let reactOfEntry: unknown;
  jest.isolateModules(() => {
    jest.doMock(WDYR_MODULE, () => whyDidYouRender, { virtual: true });
    jest.doMock("react-redux/lib", () => ({ useSelector: "useSelector-of-react-redux" }), { virtual: true });
    require("wdyr");
    reactOfEntry = require("react");
  });
  registerRestorer(() => {
    jest.dontMock(WDYR_MODULE);
    jest.dontMock("react-redux/lib");
  });
  return { whyDidYouRender, reactOfEntry };
}

describe("wdyr", () => {
  test("does not install why-did-you-render outside development", () => {
    expect(loadWith("production").whyDidYouRender).not.toHaveBeenCalled();
    expect(loadWith("test").whyDidYouRender).not.toHaveBeenCalled();
  });

  test("installs it into React in development, tracking useSelector and not every pure component", () => {
    const { whyDidYouRender, reactOfEntry } = loadWith("development");

    expect(whyDidYouRender).toHaveBeenCalledTimes(1);
    const [react, options] = whyDidYouRender.mock.calls[0];
    expect(react).toBe(reactOfEntry);
    expect(options).toEqual({
      trackAllPureComponents: false,
      trackExtraHooks: [[{ useSelector: "useSelector-of-react-redux" }, "useSelector"]],
      logOnDifferentValues: false,
    });
  });
});
