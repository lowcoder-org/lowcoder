import { HomeResTypeEnum, NavigationTypes } from "types/homeRes";

describe("home resource types", () => {
  test("the type numbers are the ones the server sends", () => {
    expect(HomeResTypeEnum.Application).toBe(1);
    expect(HomeResTypeEnum.Module).toBe(2);
    expect(HomeResTypeEnum.NavLayout).toBe(3);
    expect(HomeResTypeEnum.Folder).toBe(4);
    expect(HomeResTypeEnum.MobileTabLayout).toBe(6);
    expect(HomeResTypeEnum.All).toBe(0);
  });

  test("the navigation types are the two layout kinds", () => {
    expect([...NavigationTypes]).toEqual([HomeResTypeEnum.NavLayout, HomeResTypeEnum.MobileTabLayout]);
  });
});
