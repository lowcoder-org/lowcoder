import { screen, within } from "@testing-library/react";
import { PUBLIC_APP_ID } from "constants/publicApp";
import { QUERY_LIBRARY_URL, DATASOURCE_URL } from "constants/routesURL";
import { trans } from "i18n";
import { setupUser } from "test/user.test.helpers";
import { authTest, DATASOURCE_TYPES, renderDatasourcePage } from "test/authDatasource/authDatasource.test.helpers";
import { localeContains, PluginPanel } from "./pluginPanel";

/** The button of one type (its text holds the icon's file name before the type's name). */
const typeButton = (name: string) => screen.getByText(name).closest("button") as HTMLButtonElement;

/** The names of the buttons drawn under the heading of one category. */
function buttonsOf(category: string): string[] {
  const label = screen.getByText(category);
  const section = label.parentElement as HTMLElement;
  return within(section)
    .queryAllByRole("button")
    .map((button) => button.lastChild?.textContent ?? "");
}

describe("localeContains", () => {
  test.each([
    ["an empty search matches everything", "MySQL", "", true],
    ["an empty name never matches a search", "", "my", false],
    ["a search longer than the name cannot match", "SQL", "MySQL", false],
    ["case is ignored", "MySQL", "mysql", true],
    ["accents are ignored in the name", "Café Data", "cafe", true],
    ["accents are ignored in the search", "Cafe Data", "café", true],
    ["a part inside the name matches", "PostgreSQL", "gres", true],
    ["something that is not in the name does not match", "PostgreSQL", "oracle", false],
  ])("%s", (_name, text, search, expected) => {
    expect(localeContains(text, search)).toBe(expected);
  });

  test("an undefined search matches nothing", () => {
    expect(localeContains("MySQL", undefined as unknown as string)).toBe(false);
  });
});

describe("PluginPanel", () => {
  authTest("every type is drawn under the category it belongs to", () => {
    renderDatasourcePage(<PluginPanel onSelect={jest.fn()} />, { route: DATASOURCE_URL });
    expect(buttonsOf(trans("query.database"))).toEqual(["MySQL", "PostgreSQL", "MongoDB", "Google Sheets"]);
    expect(buttonsOf(trans("query.categoryBigdata"))).toEqual(["Snowflake"]);
    expect(buttonsOf(trans("query.categoryAppdevelopment"))).toEqual(["REST API"]);
    expect(buttonsOf(trans("query.categoryMessaging"))).toEqual(["SMTP"]);
    expect(buttonsOf(trans("query.categoryAi"))).toEqual(["OpenAI"]);
    expect(buttonsOf(trans("query.categoryDevops"))).toEqual([]);
  });

  authTest("choosing a type reports that type", async () => {
    const user = setupUser();
    const onSelect = jest.fn();
    renderDatasourcePage(<PluginPanel onSelect={onSelect} />, { route: DATASOURCE_URL });
    await user.click(typeButton("PostgreSQL"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(DATASOURCE_TYPES.find((type) => type.id === "postgres"));
  });

  authTest("the search narrows every category to the names that contain it, ignoring case", async () => {
    const user = setupUser();
    renderDatasourcePage(<PluginPanel onSelect={jest.fn()} />, { route: DATASOURCE_URL });
    await user.type(screen.getByPlaceholderText(trans("search")), "sql");
    expect(buttonsOf(trans("query.database"))).toEqual(["MySQL", "PostgreSQL"]);
    expect(buttonsOf(trans("query.categoryBigdata"))).toEqual([]);
    expect(buttonsOf(trans("query.categoryMessaging"))).toEqual([]);
    expect(screen.queryByText("OpenAI")).not.toBeInTheDocument();
  });

  authTest("the query library page draws the same categories", () => {
    renderDatasourcePage(<PluginPanel onSelect={jest.fn()} />, { route: QUERY_LIBRARY_URL });
    expect(buttonsOf(trans("query.database"))).toContain("MySQL");
  });

  authTest("without any type only the category headings are drawn", () => {
    renderDatasourcePage(<PluginPanel onSelect={jest.fn()} />, { route: DATASOURCE_URL, types: [] });
    expect(screen.getByText(trans("query.database"))).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  authTest("in the public preview the types are disabled and a notice offers the sign-up", async () => {
    const user = setupUser();
    const onSelect = jest.fn();
    renderDatasourcePage(<PluginPanel onSelect={onSelect} />, {
      route: DATASOURCE_URL,
      state: { ui: { application: { currentApplication: { applicationId: PUBLIC_APP_ID } } } } as any,
    });
    expect(screen.getByText(/You're currently in preview mode/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign up" }).getAttribute("href")).toBe("/user/auth/login");
    const mysql = typeButton("MySQL");
    expect(mysql).toBeDisabled();
    await user.click(mysql);
    expect(onSelect).not.toHaveBeenCalled();
  });

  authTest("outside the preview there is no notice", () => {
    renderDatasourcePage(<PluginPanel onSelect={jest.fn()} />, { route: DATASOURCE_URL });
    expect(screen.queryByText(/preview mode/)).not.toBeInTheDocument();
    expect(typeButton("MySQL")).toBeEnabled();
  });
});
