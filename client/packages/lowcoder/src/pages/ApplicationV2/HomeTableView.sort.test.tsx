import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Provider } from "react-redux";
import { MemoryRouter } from "react-router-dom";
import { createStore } from "redux";
import { HomeTableView } from "./HomeTableView";
import { HomeRes } from "./HomeLayout";
import { HomeResTypeEnum } from "../../types/homeRes";

/** The sort of the app list table (#887): the table's own, or one that its owner applies on the server. */

// antd's table asks the window for media queries, which jsdom lacks
beforeAll(() => {
  // plain functions: the jest configuration resets mock implementations before each test
  const nothing = () => undefined;
  window.matchMedia = (() => ({ matches: false, addListener: nothing, removeListener: nothing, addEventListener: nothing, removeEventListener: nothing })) as unknown as typeof window.matchMedia;
});

beforeEach(() => localStorage.clear());

const NAME_HEADER = "Name";

const app = (name: string): HomeRes => ({
  key: name,
  id: name,
  name,
  type: HomeResTypeEnum.Application,
  creator: "c",
  lastModifyTime: 1,
  isManageable: false,
  isDeletable: false,
});

/** In the order the server sent them: code points order them `Data`, `Users`, `mdl`. */
const RESOURCES = [app("mdl"), app("Users"), app("Data")];

const store = createStore(() => ({
  ui: { users: { user: { id: "u1", orgs: [], orgRoleMap: new Map() } }, folder: { folders: [], folderElements: {} } },
}));

function renderTable(props: Partial<React.ComponentProps<typeof HomeTableView>> = {}) {
  return render(
    <Provider store={store}>
      <MemoryRouter>
        <HomeTableView resources={RESOURCES} {...props} />
      </MemoryRouter>
    </Provider>
  );
}

const rowKeys = (container: HTMLElement) =>
  Array.from(container.querySelectorAll("tbody tr[data-row-key]")).map((row) => row.getAttribute("data-row-key"));

const nameHeader = () => screen.getByRole("columnheader", { name: new RegExp(NAME_HEADER) });

const clickNameHeader = () => fireEvent.click(nameHeader());

function logState(step: string, container: HTMLElement) {
  console.log(`[HomeTableView.sort] ${step}: rows`, rowKeys(container), "aria-sort", nameHeader().getAttribute("aria-sort"), "stored keys", Object.keys(localStorage));
}

describe("a table that sorts itself", () => {
  test("orders the rows without regard to case and stores nothing", () => {
    const { container } = renderTable();
    logState("before", container);
    expect(rowKeys(container)).toEqual(["mdl", "Users", "Data"]);

    clickNameHeader();
    logState("after one click", container);

    expect(rowKeys(container)).toEqual(["Data", "mdl", "Users"]);
    expect(nameHeader()).toHaveAttribute("aria-sort", "ascending");
    expect(localStorage.length).toBe(0);
  });
});

describe("a table whose owner sorts", () => {
  test("keeps the given row order and reports a click", () => {
    const onChange = jest.fn();
    const { container } = renderTable({ remoteSort: { sort: null, onChange } });
    expect(nameHeader()).not.toHaveAttribute("aria-sort");

    clickNameHeader();
    logState("after one click", container);
    console.log("[HomeTableView.sort] reported", onChange.mock.calls);

    expect(rowKeys(container)).toEqual(["mdl", "Users", "Data"]);
    expect(onChange.mock.calls).toEqual([[{ column: "name", order: "ascend" }]]);
    expect(localStorage.length).toBe(0);
  });

  test.each([
    ["ascend", { column: "name", order: "descend" }],
    ["descend", null],
  ] as const)("reports the step after a %s sort", (order, next) => {
    const onChange = jest.fn();
    renderTable({ remoteSort: { sort: { column: "name", order }, onChange } });

    clickNameHeader();

    console.log("[HomeTableView.sort] from", order, "reported", onChange.mock.calls);
    expect(onChange.mock.calls).toEqual([[next]]);
  });

  test("shows the given sort on its header", () => {
    const { container } = renderTable({ remoteSort: { sort: { column: "name", order: "descend" }, onChange: jest.fn() } });
    logState("given descending", container);

    expect(nameHeader()).toHaveAttribute("aria-sort", "descending");
    expect(rowKeys(container)).toEqual(["mdl", "Users", "Data"]);
  });

  test("keeps the parent folder row first", () => {
    const { container } = renderTable({ mode: "folder", remoteSort: { sort: { column: "name", order: "descend" }, onChange: jest.fn() } });
    logState("a folder", container);

    expect(rowKeys(container)).toEqual(["__parent_folder__", "mdl", "Users", "Data"]);
  });
});
