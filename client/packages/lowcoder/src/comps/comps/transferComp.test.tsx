import "comps";
import { render } from "@testing-library/react";
import React from "react";
import { TransferView } from "./transferComp";

const SOURCE_TITLE = "Available";
const TARGET_TITLE = "Chosen";
const ITEMS = [
  { key: "1", title: "first" },
  { key: "2", title: "second" },
];

it("titles the left list with the source title and the right list with the target title", () => {
  const props = {
    style: undefined,
    sourceTitle: SOURCE_TITLE,
    targetTitle: TARGET_TITLE,
    items: { value: ITEMS },
    targetKeys: { value: ["2"] },
    selectedKeys: { value: [] },
  } as unknown as React.ComponentProps<typeof TransferView>;

  const { container } = render(<TransferView {...props} />);

  const lists = Array.from(container.querySelectorAll(".ant-transfer-list")).map((list) => ({
    title: list.querySelector(".ant-transfer-list-header-title")?.textContent,
    items: Array.from(list.querySelectorAll(".ant-transfer-list-content-item")).map((item) => item.textContent),
  }));
  expect(lists).toEqual([
    { title: SOURCE_TITLE, items: ["first"] },
    { title: TARGET_TITLE, items: ["second"] },
  ]);
});
