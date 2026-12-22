import { render } from "@testing-library/react";
import { AllTypesIcon, ApplicationDocIcon, FolderIcon, ModuleDocIcon, NavDocIcon } from "lowcoder-design";
import { HomeResTypeEnum } from "types/homeRes";
import { HomeResInfo } from "util/homeResUtils";

const markup = (element: JSX.Element) => render(element).container.innerHTML;


describe("HomeResInfo", () => {
  it.each([
    [HomeResTypeEnum.All, "All", AllTypesIcon, undefined],
    [HomeResTypeEnum.Application, "App", ApplicationDocIcon, undefined],
    [HomeResTypeEnum.Module, "Module", ModuleDocIcon, undefined],
    [HomeResTypeEnum.Navigation, "Navigation", NavDocIcon, undefined],
    [HomeResTypeEnum.NavLayout, "PC Navigation", NavDocIcon, "Left-side menu for easy desktop navigation."],
    [HomeResTypeEnum.Folder, "Folder", FolderIcon, undefined],
    [HomeResTypeEnum.MobileTabLayout, "Mobile Navigation", NavDocIcon, "Bottom navigation bar for smooth mobile browsing."],
  ])("type %s is named %p, with the matching icon and description", (type, name, Icon, desc) => {
    const info = HomeResInfo[type];
    expect(info.name).toBe(name);
    expect(info.desc).toBe(desc);
    expect(markup(<info.icon />)).toBe(markup(<Icon />));
  });

  it("has an entry for every resource type", () => {
    const types = Object.values(HomeResTypeEnum).filter((value): value is number => typeof value === "number");
    expect(Object.keys(HomeResInfo).map(Number).sort()).toEqual([...types].sort());
  });
});
