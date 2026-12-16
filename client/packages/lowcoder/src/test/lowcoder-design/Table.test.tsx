import { render, screen } from "@testing-library/react";
import { TableShow } from "lowcoder-design/src/components/Table";
import { stubMatchMedia } from "test/browser.test.helpers";

beforeEach(() => {
  stubMatchMedia(false);
});

describe("[TableShow]", () => {
  it("takes the columns from the keys of the first row and shows every row", () => {
    render(
      <TableShow
        data={[
          { id: 1, name: "Ada" },
          { id: 2, name: "Grace" },
        ]}
      />
    );
    expect(screen.getByRole("columnheader", { name: "id" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "name" })).toBeInTheDocument();
    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("Grace")).toBeInTheDocument();
  });
});
