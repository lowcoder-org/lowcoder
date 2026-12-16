import { render, screen } from "@testing-library/react";
import { stubMatchMedia } from "test/browser.test.helpers";
import { Table } from "./Table";

const COLUMNS = [
  { title: "Name", dataIndex: "name", key: "name" },
  { title: "Role", dataIndex: "role", key: "role" },
];
const ROWS = [
  { key: "1", name: "alice", role: "admin" },
  { key: "2", name: "bob", role: "viewer" },
];

describe("[Table]", () => {
  beforeEach(() => stubMatchMedia(false));

  it("renders the header and the rows of the antd table", () => {
    render(<Table columns={COLUMNS} dataSource={ROWS} pagination={false} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Name", "Role"]);
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("viewer")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(ROWS.length + 1);
  });

  it("renders the empty state without rows", () => {
    const { container } = render(<Table columns={COLUMNS} dataSource={[]} pagination={false} />);
    expect(container.querySelector(".ant-empty")).toBeInTheDocument();
  });
});
