import { act, render, screen, waitFor, within } from "@testing-library/react";
import { default as App } from "antd/es/app";
import { CustomModal } from "lowcoder-design/src/components/CustomModal";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { stubMatchMedia } from "test/browser.test.helpers";
import { setupUser } from "test/user.test.helpers";

const TITLE = "Modal title";
const BODY = "modal body";

beforeEach(() => {
  stubMatchMedia(false);
});

describe("[CustomModal] component", () => {
  it("shows title, body and the default footer, and nothing while closed", () => {
    const { rerender } = render(
      <CustomModal open={false} title={TITLE}>
        {BODY}
      </CustomModal>
    );
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    rerender(
      <CustomModal open title={TITLE} showOkButton showCancelButton>
        {BODY}
      </CustomModal>
    );
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText(BODY)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument();
  });

  it("calls onOk and onCancel from the footer buttons and onCancel from the close icon", async () => {
    const user = setupUser();
    const onOk = jest.fn();
    const onCancel = jest.fn();
    render(
      <CustomModal open title={TITLE} onOk={onOk} onCancel={onCancel} showOkButton showCancelButton>
        {BODY}
      </CustomModal>
    );
    await user.click(screen.getByRole("button", { name: "OK" }));
    expect(onOk).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await user.click(screen.getByText("icon-close.svg"));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("uses custom button texts and hides a button when asked", () => {
    const { rerender } = render(
      <CustomModal open title={TITLE} okText="Save" cancelText="Discard" showOkButton showCancelButton>
        {BODY}
      </CustomModal>
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();

    rerender(
      <CustomModal open title={TITLE} showOkButton showCancelButton={false}>
        {BODY}
      </CustomModal>
    );
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument();

    rerender(
      <CustomModal open title={TITLE} showOkButton={false} showCancelButton>
        {BODY}
      </CustomModal>
    );
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("renders a custom footer, or none for null", () => {
    const { rerender } = render(
      <CustomModal open title={TITLE} footer={<span>own footer</span>}>
        {BODY}
      </CustomModal>
    );
    expect(screen.getByText("own footer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
    rerender(
      <CustomModal open title={TITLE} footer={null}>
        {BODY}
      </CustomModal>
    );
    expect(screen.queryByText("own footer")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
  });

  it("shows a back button only when showBackLink is set and reports it through onBack", async () => {
    const user = setupUser();
    const onBack = jest.fn();
    const { rerender } = render(
      <CustomModal open title={TITLE} onBack={onBack}>
        {BODY}
      </CustomModal>
    );
    expect(screen.queryByText("icon-Pack-up.svg")).not.toBeInTheDocument();
    rerender(
      <CustomModal open title={TITLE} onBack={onBack} showBackLink>
        {BODY}
      </CustomModal>
    );
    await user.click(screen.getByText("icon-Pack-up.svg"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("shows a busy button while an async onOk is pending and releases it afterwards", async () => {
    const user = setupUser();
    let finish: () => void = () => {};
    const onOk = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(
      <CustomModal open title={TITLE} onOk={onOk} showOkButton>
        {BODY}
      </CustomModal>
    );
    const ok = screen.getByRole("button", { name: "OK" });
    await user.click(ok);
    expect(onOk).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(ok).toHaveClass("ant-btn-loading"));
    await act(async () => {
      finish();
    });
    await waitFor(() => expect(ok).not.toHaveClass("ant-btn-loading"));
  });

  it("applies a string width, body styles and the background of customStyles", () => {
    render(
      <CustomModal open title={TITLE} width="480px" styles={{ body: { padding: "0 24px" } }} customStyles={{ backgroundColor: "rgb(1, 2, 3)" }}>
        <span>{BODY}</span>
      </CustomModal>
    );
    const body = screen.getByText(BODY).parentElement as HTMLElement;
    expect(body).toHaveStyle({ padding: "0 24px" });
    const wrapper = screen.getByText(TITLE).closest(".handle")!.parentElement as HTMLElement;
    expect(wrapper).toHaveStyle({ width: "480px", background: "rgb(1, 2, 3)" });
  });

  describe("numeric width", () => {
    let wrapper: HTMLElement;
    beforeEach(() => {
      render(
        <CustomModal open title={TITLE} width={480}>
          {BODY}
        </CustomModal>
      );
      wrapper = screen.getByText(TITLE).closest(".handle")!.parentElement as HTMLElement;
    });

    it("renders the dialog (so the width check below is reached)", () => {
      expect(wrapper).toBeInTheDocument();
      expect(screen.getByText(BODY)).toBeInTheDocument();
    });

    // COV-DEF-577: a numeric width (a valid antd modal width, meaning pixels) is written into the stylesheet without a
    // unit, which is not valid CSS, so the modal gets no width (plans/coverage-defects.md)
    it.failing("COV-DEF-577 treats a numeric width as pixels", () => {
      expect(wrapper).toHaveStyle({ width: "480px" });
    });
  });

  it("falls back to the 368px default width and ignores an object width", () => {
    render(
      <CustomModal open title={TITLE} width={{ xs: 100 } as never}>
        {BODY}
      </CustomModal>
    );
    const wrapper = screen.getByText(TITLE).closest(".handle")!.parentElement as HTMLElement;
    expect(wrapper).toHaveStyle({ width: "368px" });
  });

  async function dragTitleBy(user: ReturnType<typeof setupUser>, dx: number, dy: number) {
    const handle = screen.getByText(TITLE).closest(".handle") as HTMLElement;
    await user.pointer([
      { keys: "[MouseLeft>]", target: handle, coords: { clientX: 100, clientY: 100 } },
      { coords: { clientX: 100 + dx, clientY: 100 + dy } },
      { keys: "[/MouseLeft]" },
    ]);
    return handle.parentElement as HTMLElement;
  }

  it("moves the dialog by the drag distance when draggable", async () => {
    const user = setupUser();
    render(
      <CustomModal open title={TITLE} draggable>
        {BODY}
      </CustomModal>
    );
    const wrapper = await dragTitleBy(user, 40, 25);
    expect(wrapper.style.transform).toBe("translate(40px,25px)");
  });

  it("does not move when it is not draggable", async () => {
    const user = setupUser();
    render(
      <CustomModal open title={TITLE}>
        {BODY}
      </CustomModal>
    );
    const wrapper = await dragTitleBy(user, 40, 25);
    expect(wrapper.style.transform).toBe("translate(0px,0px)");
  });
});

describe("[CustomModal] CustomModal.confirm", () => {
  function mountApp() {
    render(
      <App>
        <GlobalInstances />
      </App>
    );
  }

  function openConfirm(config: Parameters<typeof CustomModal.confirm>[0]) {
    let model: ReturnType<typeof CustomModal.confirm>;
    act(() => {
      model = CustomModal.confirm(config);
    });
    return model!;
  }

  it("shows the title, content and default buttons", async () => {
    mountApp();
    openConfirm({ title: "Delete it?", content: "This cannot be undone" });
    expect(await screen.findByText("Delete it?")).toBeInTheDocument();
    expect(screen.getByText("This cannot be undone")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "OK" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });

  it("confirms synchronously: onConfirm runs once and the dialog closes", async () => {
    const user = setupUser();
    mountApp();
    const onConfirm = jest.fn();
    openConfirm({ title: "Sure?", content: "body", onConfirm, okText: "Yes" });
    await user.click(await screen.findByRole("button", { name: "Yes" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("Sure?")).not.toBeInTheDocument());
  });

  it("closes without a confirm handler", async () => {
    const user = setupUser();
    mountApp();
    openConfirm({ title: "Plain", content: "body" });
    await user.click(await screen.findByRole("button", { name: "OK" }));
    await waitFor(() => expect(screen.queryByText("Plain")).not.toBeInTheDocument());
  });

  it("keeps the dialog open while an async onConfirm is pending and closes when it resolves", async () => {
    const user = setupUser();
    mountApp();
    let finish: () => void = () => {};
    const onConfirm = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    openConfirm({ title: "Async", content: "body", onConfirm });
    await user.click(await screen.findByRole("button", { name: "OK" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Async")).toBeInTheDocument();
    await act(async () => {
      finish();
    });
    await waitFor(() => expect(screen.queryByText("Async")).not.toBeInTheDocument());
  });

  it("cancels: onCancel runs and the dialog closes, from the button and from the close icon", async () => {
    const user = setupUser();
    mountApp();
    const onCancel = jest.fn();
    openConfirm({ title: "First", content: "body", onCancel });
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByText("First")).not.toBeInTheDocument());

    openConfirm({ title: "Second", content: "body", onCancel });
    await user.click(await screen.findByText("icon-close.svg"));
    expect(onCancel).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByText("Second")).not.toBeInTheDocument());
  });

  it("prefixes the title with the icon of its type", async () => {
    mountApp();
    openConfirm({ title: "Typed", content: "body", type: "error" });
    const title = await screen.findByText("Typed");
    expect(within(title).getByText("icon-err-warning.svg")).toBeInTheDocument();
  });

  it.each([
    ["warn", "icon-warning.svg"],
    ["info", "icon-warning-white.svg"],
    ["success", "icon-success.svg"],
  ] as const)("uses the %s icon", async (type, icon) => {
    mountApp();
    openConfirm({ title: `Dialog ${type}`, content: "body", type });
    const title = await screen.findByText(`Dialog ${type}`);
    expect(within(title).getByText(icon)).toBeInTheDocument();
  });

  it("shows no icon for an untyped dialog", async () => {
    mountApp();
    openConfirm({ title: "Untyped", content: "body" });
    const title = await screen.findByText("Untyped");
    expect(within(title).queryByText(/\.svg$/)).not.toBeInTheDocument();
  });

  it("can be destroyed through the returned model", async () => {
    mountApp();
    const model = openConfirm({ title: "Temporary", content: "body" });
    expect(await screen.findByText("Temporary")).toBeInTheDocument();
    act(() => model.destroy());
    await waitFor(() => expect(screen.queryByText("Temporary")).not.toBeInTheDocument());
  });

  it("renders a custom footer in place of the buttons", async () => {
    mountApp();
    openConfirm({ title: "Footer", content: "body", footer: <span>custom footer</span> });
    expect(await screen.findByText("custom footer")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "OK" })).not.toBeInTheDocument();
  });

  it("applies the body style over the defaults", async () => {
    mountApp();
    openConfirm({ title: "Styled", content: <span>styled body</span>, bodyStyle: { minHeight: "120px" } });
    const body = (await screen.findByText("styled body")).parentElement as HTMLElement;
    expect(body).toHaveStyle({ minHeight: "120px", lineHeight: "22px" });
  });
});
