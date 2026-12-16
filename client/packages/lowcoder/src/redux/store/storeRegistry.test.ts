import { createStore } from "redux";
import StoreRegistry from "./storeRegistry";

const reducer = (state: { n: number } = { n: 0 }) => state;

test("hands back the store that was registered last", () => {
  const previous = StoreRegistry.getStore();
  try {
    const first = createStore(reducer);
    const second = createStore(reducer);

    StoreRegistry.registerStore(first);
    expect(StoreRegistry.getStore()).toBe(first);
    StoreRegistry.registerStore(second);
    expect(StoreRegistry.getStore()).toBe(second);
  } finally {
    StoreRegistry.registerStore(previous);
  }
});
