import { act } from "@testing-library/react";
import _ from "lodash";
import { appDsl, gridItem, renderApp } from "comps/comps/containerComp/containerFixtures.test.helpers";

jest.mock("lowcoder-design/src/components/GlobalInstances", () => ({
  messageInstance: { warning: jest.fn(), error: jest.fn(), success: jest.fn(), info: jest.fn(), open: jest.fn(), destroy: jest.fn() },
  notificationInstance: {},
  modalInstance: {},
}));

/**
 * A comp that follows a changed default value (`withLinkedDefaultValue`) replaces its own value state while an
 * evaluation result is applied to the comp tree. The values that the comp stores from that evaluation (`exposingValues`,
 * read by the form validation and shown in the inspector) were read from the old state, and the cached nodes of the comp
 * and of all its ancestors held the old state too. This test changes the default of every such comp through another
 * field and requires that, in every kind of container, what each comp stores equals its state afterwards.
 */

const SELECT_ID = "s0";
const SELECT_NAME = "selDriver";
const DRIVER_VALUE = "Student";
const SETTLE_MS = 300;
const FIELD_ROW = 1;
const OPTION_VALUES = ["A", "B"];
const CHOICE_OPTIONS = { optionType: "manual", manual: { manual: OPTION_VALUES.map((value) => ({ value, label: value })) } };
const WHEN_DRIVEN = (driven: string, otherwise: string) => `{{ ${SELECT_NAME}.value === '${DRIVER_VALUE}' ? ${driven} : ${otherwise} }}`;

type LinkedKey = { defaultKey: string; valueKey: string };
/** `driven`: the state of each linked value key once the driver select has the value `DRIVER_VALUE`. */
type FieldSpec = { compType: string; comp: Record<string, unknown>; linked: LinkedKey[]; driven: Record<string, unknown> };

const VALUE_KEYS: LinkedKey[] = [{ defaultKey: "defaultValue", valueKey: "value" }];
const RANGE_KEYS: LinkedKey[] = [
  { defaultKey: "defaultStart", valueKey: "start" },
  { defaultKey: "defaultEnd", valueKey: "end" },
];

/** Every comp type that links its value to a default value, with a default that depends on the driver select. */
const FIELDS: Record<string, FieldSpec> = {
  input: { compType: "input", comp: { defaultValue: `{{${SELECT_NAME}.value}}` }, linked: VALUE_KEYS, driven: { value: DRIVER_VALUE } },
  textArea: { compType: "textArea", comp: { defaultValue: `{{${SELECT_NAME}.value}}` }, linked: VALUE_KEYS, driven: { value: DRIVER_VALUE } },
  password: { compType: "password", comp: { defaultValue: `{{${SELECT_NAME}.value}}` }, linked: VALUE_KEYS, driven: { value: DRIVER_VALUE } },
  mention: { compType: "mention", comp: { defaultValue: `{{${SELECT_NAME}.value}}` }, linked: VALUE_KEYS, driven: { value: DRIVER_VALUE } },
  numberInput: { compType: "numberInput", comp: { defaultValue: WHEN_DRIVEN("5", "1") }, linked: VALUE_KEYS, driven: { value: 5 } },
  rating: { compType: "rating", comp: { defaultValue: WHEN_DRIVEN("3", "1") }, linked: VALUE_KEYS, driven: { value: 3 } },
  switch: { compType: "switch", comp: { defaultValue: `{{${SELECT_NAME}.value === '${DRIVER_VALUE}'}}` }, linked: VALUE_KEYS, driven: { value: true } },
  radio: { compType: "radio", comp: { options: CHOICE_OPTIONS, defaultValue: WHEN_DRIVEN("'B'", "'A'") }, linked: VALUE_KEYS, driven: { value: "B" } },
  segmentedControl: { compType: "segmentedControl", comp: { options: CHOICE_OPTIONS, defaultValue: WHEN_DRIVEN("'B'", "'A'") }, linked: VALUE_KEYS, driven: { value: "B" } },
  checkbox: { compType: "checkbox", comp: { options: CHOICE_OPTIONS, defaultValue: WHEN_DRIVEN("['A', 'B']", "[]") }, linked: VALUE_KEYS, driven: { value: ["A", "B"] } },
  multiSelect: { compType: "multiSelect", comp: { options: CHOICE_OPTIONS, defaultValue: WHEN_DRIVEN("['A', 'B']", "[]") }, linked: VALUE_KEYS, driven: { value: ["A", "B"] } },
  select: { compType: "select", comp: { options: CHOICE_OPTIONS, defaultValue: WHEN_DRIVEN("'B'", "'A'") }, linked: VALUE_KEYS, driven: { value: "B" } },
  date: { compType: "date", comp: { defaultValue: WHEN_DRIVEN("'2024-03-05'", "''") }, linked: VALUE_KEYS, driven: { value: "2024-03-05" } },
  time: { compType: "time", comp: { defaultValue: WHEN_DRIVEN("'10:30:00'", "''") }, linked: VALUE_KEYS, driven: { value: "10:30:00" } },
  dateRange: {
    compType: "dateRange",
    comp: { defaultStart: WHEN_DRIVEN("'2024-03-05'", "''"), defaultEnd: WHEN_DRIVEN("'2024-03-09'", "''") },
    linked: RANGE_KEYS,
    driven: { start: "2024-03-05", end: "2024-03-09" },
  },
  timeRange: {
    compType: "timeRange",
    comp: { defaultStart: WHEN_DRIVEN("'10:30:00'", "''"), defaultEnd: WHEN_DRIVEN("'11:30:00'", "''") },
    linked: RANGE_KEYS,
    driven: { start: "10:30:00", end: "11:30:00" },
  },
};

const FIELD_NAME = "field";

function fieldItem(spec: FieldSpec) {
  return { compType: spec.compType, name: FIELD_NAME, comp: spec.comp };
}

/** `{ layout, items }` of one container that holds the field. */
function containerData(id: string, spec: FieldSpec) {
  return { layout: { [id]: { i: id, x: 0, y: 0, w: 12, h: 5 } }, items: { [id]: fieldItem(spec) } };
}

type Placement = (spec: FieldSpec) => ReturnType<typeof gridItem>;

const PLACEMENTS: Record<string, Placement> = {
  container: (spec) => gridItem("c1", "container", "cont1", { container: { body: { 0: { view: containerData("f1", spec) } } } }, FIELD_ROW),
  form: (spec) =>
    gridItem("c1", "form", "form1", { container: { showHeader: false, showFooter: false, body: { 0: { view: containerData("f1", spec) } } } }, FIELD_ROW),
  tabs: (spec) =>
    gridItem("c1", "tabbedContainer", "tabs1", { tabs: { manual: [{ id: 0, key: "one", label: "First tab" }] }, containers: { 0: containerData("f1", spec) } }, FIELD_ROW),
  listView: (spec) => gridItem("c1", "listView", "list1", { noOfRows: "2", container: containerData("f1", spec) }, FIELD_ROW),
  nestedContainer: (spec) =>
    gridItem(
      "c1",
      "container",
      "outer",
      {
        container: {
          body: {
            0: {
              view: {
                layout: { n: { i: "n", x: 0, y: 0, w: 12, h: 10 } },
                items: { n: { compType: "container", name: "inner", comp: { container: { body: { 0: { view: containerData("f1", spec) } } } } } },
              },
            },
          },
        },
      },
      FIELD_ROW
    ),
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type FoundComp = { state: Record<string, unknown>; exposed: Record<string, unknown> };

/** The comps named `field` in the tree, with the state and the stored value of every linked key. */
function collectField(node: any, linked: LinkedKey[], found: FoundComp[] = [], seen = new Set<unknown>()): FoundComp[] {
  if (!node || typeof node !== "object" || seen.has(node)) {
    return found;
  }
  seen.add(node);
  const children = node.children;
  if (children?.name?.getView?.() === FIELD_NAME && children.comp) {
    const field = children.comp;
    found.push({
      state: Object.fromEntries(linked.map(({ valueKey }) => [valueKey, field.children[valueKey].getView().value])),
      exposed: Object.fromEntries(linked.map(({ valueKey }) => [valueKey, field.exposingValues[valueKey]])),
    });
  }
  if (children) {
    Object.values(children).forEach((child) => collectField(child, linked, found, seen));
  }
  return found;
}

async function driveField(placement: Placement, spec: FieldSpec) {
  const driver = {
    layout: { i: SELECT_ID, x: 0, y: 0, w: 12, h: 5 },
    item: { compType: "select", name: SELECT_NAME, comp: { options: { optionType: "manual", manual: { manual: [{ value: DRIVER_VALUE, label: DRIVER_VALUE }] } } } },
  };
  const rendered = await renderApp(appDsl([driver, placement(spec)]));
  await wait(SETTLE_MS / 3);
  const root = () => rendered.app.root() as any;
  const beforeChange = collectField(root(), spec.linked).map((entry) => entry.state);
  const select = root().children.ui.getAllCompItems()[SELECT_ID].children.comp;
  await act(async () => {
    select.children.value.getView().onChange(DRIVER_VALUE);
    await wait(SETTLE_MS);
  });
  const afterChange = collectField(root(), spec.linked);
  return { beforeChange, afterChange };
}

function expectExposedToFollowState(
  { beforeChange, afterChange }: Awaited<ReturnType<typeof driveField>>,
  spec: FieldSpec,
  label: string
) {
  expect(afterChange.length).toBeGreaterThan(0);
  expect(afterChange).toHaveLength(beforeChange.length);
  afterChange.forEach((entry, index) => {
    spec.linked.forEach(({ valueKey }) => {
      // the scenario must have replaced this value, otherwise the comparison below proves nothing
      expect({ label, key: valueKey, changed: !_.isEqual(entry.state[valueKey], beforeChange[index][valueKey]) }).toEqual({
        label,
        key: valueKey,
        changed: true,
      });
      expect({ label, key: valueKey, state: entry.state[valueKey] }).toEqual({ label, key: valueKey, state: spec.driven[valueKey] });
      expect({ label, key: valueKey, exposed: entry.exposed[valueKey] }).toEqual({ label, key: valueKey, exposed: entry.state[valueKey] });
    });
  });
}

describe("the values a comp stores follow a default value that changed", () => {
  describe.each(["container", "form"])("every linked comp type in a %s", (placementName) => {
    it.each(Object.keys(FIELDS))("%s", async (fieldName) => {
      const result = await driveField(PLACEMENTS[placementName], FIELDS[fieldName]);
      expectExposedToFollowState(result, FIELDS[fieldName], fieldName);
    });
  });

  describe.each(["tabs", "listView", "nestedContainer"])("an input in %s", (placementName) => {
    it("stores the value its default replaced", async () => {
      const result = await driveField(PLACEMENTS[placementName], FIELDS.input);
      expectExposedToFollowState(result, FIELDS.input, placementName);
    });
  });
});
