import { render } from "@testing-library/react";
import { ReactNode } from "react";
import * as localeData from "i18n/locales";
import * as ptObjModule from "i18n/locales/ptObj";
import { enObj } from "i18n/locales/enObj";

const PORTUGUESE_SCHEMA_TITLE = "Informações do Usuário";
const ENGLISH_SCHEMA_TITLE = "User Information";

/** The `code` helper the tutorial texts take: marks its argument so that the test can find it. */
const code = (text: string) => <code data-testid="code">{text}</code>;
const textOf = (node: ReactNode) => render(<div>{node}</div>).container;

describe("English locale objects", () => {
  test("the form schema, table columns and cascader hold English sample data", () => {
    expect((enObj.jsonForm.defaultSchema as { title: string }).title).toBe(ENGLISH_SCHEMA_TITLE);
    expect(enObj.table.columns.length).toBeGreaterThan(0);
    enObj.table.columns.forEach((column) => expect(column.key && column.title).toBeTruthy());
    expect(enObj.cascader.length).toBeGreaterThan(0);
    expect(enObj.cascaderDefult.length).toBeGreaterThan(0);
  });

  test("the data tutorial shows its example expression through the code helper", () => {
    const container = textOf(enObj.editorTutorials.data(code, jest.fn()));

    expect(container.textContent).toContain("The current State of the Component");
    const examples = Array.from(container.querySelectorAll("[data-testid=code]")).map((n) => n.textContent);
    expect(examples).toEqual(["{{table1.selectedRow}}"]);
  });

  test("the properties tutorial names the data binding of the query", () => {
    const container = textOf(enObj.editorTutorials.compProperties(code));

    expect(container.textContent).toContain("Data Binding");
    expect(Array.from(container.querySelectorAll("[data-testid=code]")).map((n) => n.textContent)).toEqual(["{{query1.data}}"]);
  });
});

describe("Portuguese locale objects", () => {
  type LocaleObjects = typeof enObj;
  const hasPortugueseTitle = (value: unknown) =>
    (value as LocaleObjects | undefined)?.jsonForm?.defaultSchema !== undefined &&
    ((value as LocaleObjects).jsonForm.defaultSchema as { title?: string }).title === PORTUGUESE_SCHEMA_TITLE;
  /** The Portuguese data wherever the file exports it. */
  const portugueseData = () => Object.values(ptObjModule).find(hasPortugueseTitle) as LocaleObjects;

  // fix-agnostic: the file holds the Portuguese form schema and tutorials, whatever it is exported as
  test("the file holds the Portuguese form schema and tutorials", () => {
    expect(portugueseData()).toBeDefined();
    expect(textOf(portugueseData().editorTutorials.data(code, jest.fn())).querySelectorAll("[data-testid=code]")).toHaveLength(1);
    expect(textOf(portugueseData().editorTutorials.compProperties(code)).querySelectorAll("[data-testid=code]")).toHaveLength(1);
  });

  // COV-DEF-728: ptObj.tsx exports `enObj` and the locales index does not export it (plans/coverage-defects.md)
  it.failing("COV-DEF-728 the Portuguese objects are exported as ptObj and reach the locale list", () => {
    expect((ptObjModule as Record<string, unknown>).ptObj).toBe(portugueseData());
    expect((localeData as Record<string, unknown>).ptObj).toBe(portugueseData());
  });
});
