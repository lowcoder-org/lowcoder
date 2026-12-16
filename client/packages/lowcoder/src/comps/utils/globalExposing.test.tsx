import { render, screen } from "@testing-library/react";
import { Provider } from "react-redux";
import _ from "lodash";
import dayjs from "dayjs";
import { createTestStore } from "test/pageHarness.test.helpers";
import { GlobalExposingWithName, withGlobalExposingData } from "./globalExposing";

const USER_NAME = "Ada";

function Probe(props: GlobalExposingWithName & { extra: string }) {
  const { data, nodes } = props.globalExposing;
  return (
    <div>
      <span>extra:{props.extra}</span>
      <span>names:{data.map((item) => item.name).join(",")}</span>
      <span>hidden:{data.filter((item) => item.hideInLeftPanel).map((item) => item.name).join(",")}</span>
      <span>nodes:{Object.keys(nodes).join(",")}</span>
      <span>user:{(data[0].value as { name?: string }).name}</span>
      <span>hasPassword:{String((data[0].value as { hasPassword?: boolean }).hasPassword)}</span>
      <span>lodash:{String(data[1].value === _)}</span>
      <span>dayjs:{String(data[2].value === dayjs)}</span>
      <span>nodeUser:{String((nodes.currentUser as any).value?.name)}</span>
    </div>
  );
}

describe("withGlobalExposingData", () => {
  function renderWrapped() {
    const { store } = createTestStore({
      preloadedState: { ui: { users: { currentUser: { name: USER_NAME }, user: { hasPassword: true } } } } as any,
    });
    const Wrapped = withGlobalExposingData(Probe);
    return render(
      <Provider store={store}>
        <Wrapped extra="passed through" />
      </Provider>
    );
  }

  it("passes its own props on to the wrapped component", () => {
    renderWrapped();
    expect(screen.getByText("extra:passed through")).toBeInTheDocument();
  });

  it("exposes the current user, lodash and dayjs, the libraries hidden from the left panel", () => {
    renderWrapped();
    expect(screen.getByText("names:currentUser,_,dayjs")).toBeInTheDocument();
    expect(screen.getByText("hidden:_,dayjs")).toBeInTheDocument();
    expect(screen.getByText("lodash:true")).toBeInTheDocument();
    expect(screen.getByText("dayjs:true")).toBeInTheDocument();
  });

  it("holds the user of the store together with whether the user has a password", () => {
    renderWrapped();
    expect(screen.getByText(`user:${USER_NAME}`)).toBeInTheDocument();
    expect(screen.getByText("hasPassword:true")).toBeInTheDocument();
  });

  it("offers the same three values as nodes for the evaluation", () => {
    renderWrapped();
    expect(screen.getByText("nodes:currentUser,_,dayjs")).toBeInTheDocument();
  });
});
