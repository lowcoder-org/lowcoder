import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import React from "react";
// loaded first, as the application does: the comp modules import each other in a cycle
import "comps/queries/queryComp";
import { SelectInputValidationSection } from "./selectInputConstants";

/** The validation section offers "Allow Custom Tags" only to the components that ask for it. */
jest.mock("lowcoder-design", () => ({
  ...jest.requireActual("lowcoder-design"),
  Section: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const child = (testId: string) => ({ propertyView: () => <div data-testid={testId} /> });

function section(showCustomTags?: boolean) {
  const children: any = {
    required: { ...child("required"), getView: () => false },
    showValidationWhenEmpty: child("empty"),
    allowCustomTags: child("customTags"),
    customRule: child("rule"),
  };
  return render(<SelectInputValidationSection {...children} showCustomTags={showCustomTags} />);
}

describe("SelectInputValidationSection", () => {
  test("renders the switch when asked to", () => {
    section(true);
    expect(screen.getByTestId("customTags")).toBeInTheDocument();
    expect(screen.getByTestId("rule")).toBeInTheDocument();
  });

  test.each([false, undefined])("renders no switch with showCustomTags %s", (showCustomTags) => {
    section(showCustomTags);
    expect(screen.queryByTestId("customTags")).toBeNull();
    expect(screen.getByTestId("empty")).toBeInTheDocument();
  });
});
