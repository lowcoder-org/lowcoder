import MaterialApi, { MaterialUploadTypeEnum } from "api/materialApi";
import { expectContract } from "api/apiContract.test.helpers";

describe("MaterialApi.upload", () => {
  it.each([MaterialUploadTypeEnum.LOGO, MaterialUploadTypeEnum.FAVICON, MaterialUploadTypeEnum.COMMON])(
    "posts the file name, the content and the %s type as the body",
    async (type) => {
      await expectContract({
        name: `upload ${type}`,
        call: () => MaterialApi.upload("logo.png", type, "data:image/png;base64,AAAA"),
        method: "post",
        url: "/materials",
        body: { content: "data:image/png;base64,AAAA", filename: "logo.png", type },
      });
    }
  );

  it("names the upload types as the server expects them", () => {
    expect(MaterialUploadTypeEnum).toEqual({ LOGO: "LOGO", FAVICON: "FAVICON", COMMON: "COMMON" });
  });
});
