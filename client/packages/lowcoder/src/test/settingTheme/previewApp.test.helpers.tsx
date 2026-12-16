import { CSSProperties } from "react";
import { ThemeDetail } from "api/commonSettingApi";

// Stand-in for `components/PreviewApp` (P0c §3.3: heavy collaborators are replaced where a test only needs them loaded). The
// real one builds a whole app (`RootComp`) from the dsl; the theme pages only hand it a theme and a dsl, so this records them
// and renders the theme as text. A suite uses it with
//   jest.mock("components/PreviewApp", () => require("test/settingTheme/previewApp.test.helpers"));

export const PREVIEW_TEST_ID = "preview-app";

export type PreviewCall = { theme: ThemeDetail; dsl: Record<string, any>; style?: CSSProperties };
export const previewCalls: PreviewCall[] = [];

export default function PreviewAppStub(props: PreviewCall) {
  previewCalls.push({ theme: props.theme, dsl: props.dsl, style: props.style });
  return (
    <div data-testid={PREVIEW_TEST_ID} data-theme={JSON.stringify(props.theme ?? null)}>
      {Object.values<any>(props.dsl?.ui?.items ?? {})
        .map((item) => item.compType)
        .join(",")}
    </div>
  );
}
