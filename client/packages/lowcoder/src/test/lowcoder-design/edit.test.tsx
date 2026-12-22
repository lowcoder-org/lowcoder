import { render, screen, waitFor } from "@testing-library/react";
import { EditText } from "lowcoder-design/src/components/edit";
import { setupUser } from "test/user.test.helpers";

const EDIT_ICON = "icon-text-edit.svg";

function textBox() {
  return screen.getByRole("textbox") as HTMLInputElement;
}

describe("[EditText] display mode", () => {
  it("shows the text with a title for the full value and no input", () => {
    render(<EditText text="Page title" onFinish={jest.fn()} />);
    expect(screen.getByText("Page title")).toHaveAttribute("title", "Page title");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("starts editing when clicked, with the text in the input and focused", async () => {
    const user = setupUser();
    render(<EditText text="Page title" onFinish={jest.fn()} />);
    await user.click(screen.getByText("Page title"));
    expect(textBox()).toHaveValue("Page title");
    expect(textBox()).toHaveFocus();
  });

  it("does not start editing when disabled", async () => {
    const user = setupUser();
    render(<EditText text="Locked" onFinish={jest.fn()} disabled />);
    await user.click(screen.getByText("Locked"));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("renders the prefix icon", () => {
    render(<EditText text="With icon" onFinish={jest.fn()} prefixIcon={<i>prefix</i>} />);
    expect(screen.getByText("prefix")).toBeInTheDocument();
  });

  it("starts in edit mode when `editing` is set", () => {
    render(<EditText text="Already editing" onFinish={jest.fn()} editing />);
    expect(textBox()).toHaveValue("Already editing");
  });
});

describe("[EditText] edit icon mode (forceClickIcon)", () => {
  it("edits only through the icon, not through the text", async () => {
    const user = setupUser();
    render(<EditText text="Icon mode" onFinish={jest.fn()} forceClickIcon />);
    await user.click(screen.getByText("Icon mode"));
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(screen.getByText(EDIT_ICON));
    expect(textBox()).toHaveValue("Icon mode");
  });

  it("does not let an icon click reach the surrounding element", async () => {
    const user = setupUser();
    const outer = jest.fn();
    render(
      <div onClick={outer}>
        <EditText text="Icon mode" onFinish={jest.fn()} forceClickIcon />
      </div>
    );
    await user.click(screen.getByText(EDIT_ICON));
    expect(outer).not.toHaveBeenCalled();
  });

  it("shows no icon when disabled", () => {
    render(<EditText text="Icon mode" onFinish={jest.fn()} forceClickIcon disabled />);
    expect(screen.queryByText(EDIT_ICON)).not.toBeInTheDocument();
  });

  it("shows no icon without forceClickIcon", () => {
    render(<EditText text="Plain" onFinish={jest.fn()} />);
    expect(screen.queryByText(EDIT_ICON)).not.toBeInTheDocument();
  });
});

describe("[EditText] finishing", () => {
  it("finishes with the edited value on Enter and returns to display mode", async () => {
    const user = setupUser();
    const onFinish = jest.fn();
    render(<EditText text="Old" onFinish={onFinish} />);
    await user.click(screen.getByText("Old"));
    await user.clear(textBox());
    await user.type(textBox(), "New{Enter}");
    expect(onFinish).toHaveBeenCalledWith("New");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("finishes with the edited value when the input loses focus", async () => {
    const user = setupUser();
    const onFinish = jest.fn();
    render(
      <>
        <EditText text="Old" onFinish={onFinish} />
        <button>elsewhere</button>
      </>
    );
    await user.click(screen.getByText("Old"));
    await user.type(textBox(), " more");
    await user.click(screen.getByRole("button", { name: "elsewhere" }));
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith("Old more");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("reports every change while typing and keeps clicks inside the input from bubbling", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const outer = jest.fn();
    render(
      <div onClick={outer}>
        <EditText text="" onFinish={jest.fn()} onChange={onChange} editing />
      </div>
    );
    await user.click(textBox());
    expect(outer).not.toHaveBeenCalled();
    await user.type(textBox(), "ab");
    // the input debounces its change event
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith("ab"));
  });

  it("tells the owner when editing starts and stops", async () => {
    const user = setupUser();
    const onEditStateChange = jest.fn();
    render(<EditText text="Old" onFinish={jest.fn()} onEditStateChange={onEditStateChange} />);
    expect(onEditStateChange).toHaveBeenLastCalledWith(false);
    await user.click(screen.getByText("Old"));
    expect(onEditStateChange).toHaveBeenLastCalledWith(true);
    await user.type(textBox(), "{Enter}");
    expect(onEditStateChange).toHaveBeenLastCalledWith(false);
  });
});
