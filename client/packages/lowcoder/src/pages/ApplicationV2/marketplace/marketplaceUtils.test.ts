import { AppTypeEnum } from "constants/applicationConstants";
import {
  appCategory,
  appTitle,
  filterMarketplaceApps,
  MarketplaceApp,
  marketplaceAppUrl,
  marketplaceCategories,
} from "./marketplaceUtils";
const apps: MarketplaceApp[] = [
  {
    applicationId: "1",
    applicationType: AppTypeEnum.Application,
    name: "Internal name",
    title: "Room Planner",
    description: "Plan meeting capacity",
    category: "BUSINESS",
    creatorEmail: "Jane Smith",
    createBy: "jane",
    createAt: 1,
  },
  {
    applicationId: "2",
    applicationType: AppTypeEnum.Module,
    name: "Order module",
    category: "Business",
    creatorEmail: "Alex",
    createBy: "alex",
    createAt: 3,
  },
  {
    applicationId: "3",
    applicationType: AppTypeEnum.Application,
    name: "Weather",
    createBy: "jane",
    createAt: 2,
  },
];
const filters = {
  query: "",
  category: "",
  type: "",
  creator: "",
  sort: "name",
};
test("searches published title, description and displayed creator together", () => {
  expect(
    filterMarketplaceApps(apps, { ...filters, query: "meeting Jane" }).map(
      (a) => a.applicationId,
    ),
  ).toEqual(["1"]);
  expect(
    filterMarketplaceApps(apps, { ...filters, query: "room" }),
  ).toHaveLength(1);
  expect(
    filterMarketplaceApps(apps, { ...filters, query: "   " }),
  ).toHaveLength(3);
});
test("normalizes legacy category codes without splitting category counts", () => {
  expect(appCategory(apps[0])).toBe("Business");
  expect(marketplaceCategories(apps)).toEqual([
    { value: "Business", count: 2 },
  ]);
  expect(
    filterMarketplaceApps(apps, {
      ...filters,
      category: "Business",
      type: "2",
    }).map((a) => a.applicationId),
  ).toEqual(["2"]);
});
test("creator filter and sorting preserve all entries and do not mutate the feed", () => {
  expect(
    filterMarketplaceApps(apps, {
      ...filters,
      creator: "jane",
      sort: "newest",
    }).map((a) => a.applicationId),
  ).toEqual(["3", "1"]);
  expect(apps.map((a) => a.applicationId)).toEqual(["1", "2", "3"]);
});
test("local apps keep their local viewer and community apps use the frontend origin", () => {
  expect(marketplaceAppUrl("1", "local", "https://app.lowcoder.cloud")).toBe(
    "/apps/1/view_marketplace",
  );
  expect(
    marketplaceAppUrl("1", "community", "https://app.lowcoder.cloud"),
  ).toBe("https://app.lowcoder.cloud/apps/1/view_marketplace");
});

/** The title rule of the app lists applies to the marketplace's display, sort and search. */
describe("marketplace titles", () => {
  const base = { applicationType: 1, createBy: "u", createAt: 1 } as unknown as MarketplaceApp;
  const app = (applicationId: string, name: string, title?: string, extra: Partial<MarketplaceApp> = {}): MarketplaceApp => ({
    ...base,
    applicationId,
    name,
    title,
    ...extra,
  });
  const found = (apps: MarketplaceApp[], query: string, sort = "name") =>
    filterMarketplaceApps(apps, { query, category: "", type: "", creator: "", sort }).map((a) => a.applicationId);

  test("shows the name for an expression or a blank title, and a plain title without surrounding spaces", () => {
    expect(appTitle(app("a", "Gamma", '{{"Runtime"}}'))).toBe("Gamma");
    expect(appTitle(app("a", "Gamma", "   "))).toBe("Gamma");
    expect(appTitle(app("a", "Gamma", " Sales "))).toBe("Sales");
  });

  test("never searches the text of an expression title", () => {
    expect(found([app("a", "Delta", '{{"hidden"}}')], "hidden")).toEqual([]);
  });

  test("searches the plain title, the name and the other fields", () => {
    const apps = [app("a", "Alpha", "Orchid", { description: "ledger", orgName: "Acme", creatorEmail: "Dana", category: "billing" })];

    for (const query of ["orchid", "alpha", "ledger", "acme", "dana", "billing"]) {
      expect([query, found(apps, query)]).toEqual([query, ["a"]]);
    }
  });

  test("places an app with an expression title by its name", () => {
    const apps = [app("a", "A", "Z title"), app("b", "Z", "B title"), app("c", "M", '0 {{"x"}}')];

    expect(found(apps, "")).toEqual(["b", "c", "a"]);
  });
});
