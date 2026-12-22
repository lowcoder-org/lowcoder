import { act, render, screen } from "@testing-library/react";
import {
  BlurFinishInput,
  FormInput,
  OtpFormInput,
  PasswordInput,
  PhoneNumberInput,
} from "lowcoder-design/src/components/tacoInput";
import { setupUser } from "test/user.test.helpers";

const VALID_PHONE = "13812345678";
const INVALID_PHONE = "12345";
const SEND_CODE = "Send code";
const OTP_PLACEHOLDER = "Please enter 6 digits code";
const OTP_ERROR = "Code should be 6 digits";
const PASSWORD_PLACEHOLDER = "Please enter your password";
const CONFIRM_PLACEHOLDER = "Please enter your password again";
const INCONSISTENT = "Two passwords are inconsistent";
const COUNTDOWN_START = "60s";

describe("[tacoInput] BlurFinishInput", () => {
  const rule = (value: string) => value.length >= 3;
  const valueCheck = { rule, message: "too short" };

  it("reports the typed value on blur when it passes the rule", async () => {
    const user = setupUser();
    const onFinish = jest.fn();
    render(<BlurFinishInput onFinish={onFinish} placeholder="name" valueCheck={valueCheck} />);
    await user.type(screen.getByPlaceholderText("name"), "abcd");
    expect(screen.queryByText("too short")).not.toBeInTheDocument();
    await user.tab();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledWith("abcd");
  });

  it("shows the message and does not finish while the value breaks the rule", async () => {
    const user = setupUser();
    const onFinish = jest.fn();
    render(<BlurFinishInput onFinish={onFinish} placeholder="name" valueCheck={valueCheck} />);
    await user.type(screen.getByPlaceholderText("name"), "ab");
    expect(screen.getByText("too short")).toBeInTheDocument();
    await user.tab();
    expect(onFinish).not.toHaveBeenCalled();
  });

  it("hides the message again once the value is fixed", async () => {
    const user = setupUser();
    render(<BlurFinishInput onFinish={jest.fn()} placeholder="name" valueCheck={valueCheck} />);
    const input = screen.getByPlaceholderText("name");
    await user.type(input, "ab");
    expect(screen.getByText("too short")).toBeInTheDocument();
    await user.type(input, "c");
    expect(screen.queryByText("too short")).not.toBeInTheDocument();
  });

  it("accepts any value when there is no rule, and Enter blurs the input and finishes", async () => {
    const user = setupUser();
    const onFinish = jest.fn();
    render(<BlurFinishInput onFinish={onFinish} placeholder="name" defaultValue="seed" label="Name" mustFill />);
    expect(screen.getByText("Name")).toBeInTheDocument();
    const input = screen.getByPlaceholderText("name");
    expect(input).toHaveValue("seed");
    await user.type(input, "x{Enter}");
    expect(input).not.toHaveFocus();
    expect(onFinish).toHaveBeenCalledWith("seedx");
  });
});

describe("[tacoInput] PhoneNumberInput", () => {
  it("shows the fixed country selector and keeps it disabled", () => {
    render(<PhoneNumberInput />);
    expect(screen.getByText("+86")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeDisabled();
  });

  it("reports the country code with every typed number and declares the 11 character limit", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(<PhoneNumberInput onValueChange={onValueChange} />);
    const input = screen.getByRole("textbox");
    expect(input).toHaveAttribute("type", "tel");
    // user-event does not enforce maxlength for type="tel"; a browser does, so the declared limit is asserted
    expect(input).toHaveAttribute("maxlength", String(VALID_PHONE.length));
    await user.type(input, VALID_PHONE);
    expect(input).toHaveValue(VALID_PHONE);
    expect(onValueChange).toHaveBeenNthCalledWith(1, "+86", "1");
    expect(onValueChange).toHaveBeenLastCalledWith("+86", VALID_PHONE);
    expect(onValueChange).toHaveBeenCalledTimes(VALID_PHONE.length);
  });

  it("starts from the default value", () => {
    render(<PhoneNumberInput defaultValue={VALID_PHONE} />);
    expect(screen.getByRole("textbox")).toHaveValue(VALID_PHONE);
  });

  it("calls onBlur with the latest number when focus leaves the whole control", async () => {
    const user = setupUser();
    const onBlur = jest.fn();
    render(
      <>
        <PhoneNumberInput onBlur={onBlur} />
        <button>outside</button>
      </>
    );
    await user.type(screen.getByRole("textbox"), "138");
    expect(onBlur).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "outside" }));
    expect(onBlur).toHaveBeenCalledTimes(1);
    expect(onBlur).toHaveBeenCalledWith("+86", "138");
  });

  it("does not call onBlur when focus only moves to another element inside the control", async () => {
    const user = setupUser();
    const onBlur = jest.fn();
    render(<PhoneNumberInput onBlur={onBlur} />);
    await user.click(screen.getByRole("textbox"));
    // focus moves from the number input into the (disabled) selector's wrapper: relatedTarget stays inside
    const wrapper = screen.getByRole("textbox").parentElement as HTMLElement;
    const inside = document.createElement("button");
    wrapper.appendChild(inside);
    await user.click(inside);
    expect(onBlur).not.toHaveBeenCalled();
    wrapper.removeChild(inside);
  });
});

describe("[tacoInput] FormInput", () => {
  const checkRule = { errorMsg: "digits only", check: (value: string) => /^\d*$/.test(value) };

  it("reports each change with its validity and shows the error while invalid", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<FormInput label="Code" placeholder="code" checkRule={checkRule} onChange={onChange} mustFill />);
    const input = screen.getByPlaceholderText("code");
    await user.type(input, "1a");
    expect(onChange).toHaveBeenNthCalledWith(1, "1", true);
    expect(onChange).toHaveBeenNthCalledWith(2, "1a", false);
    expect(screen.getByText("digits only")).toBeInTheDocument();
    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith("", true);
    expect(screen.queryByText("digits only")).not.toBeInTheDocument();
  });

  it("treats every value as valid without a rule and forwards blur", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const onBlur = jest.fn();
    render(<FormInput label="Free" placeholder="free" defaultValue="x" onChange={onChange} onBlur={onBlur} formName="free" />);
    const input = screen.getByPlaceholderText("free");
    expect(input).toHaveValue("x");
    expect(input).toHaveAttribute("name", "free");
    await user.type(input, "@");
    expect(onChange).toHaveBeenCalledWith("x@", true);
    await user.tab();
    expect(onBlur).toHaveBeenCalledTimes(1);
  });
});

describe("[tacoInput] PasswordInput", () => {
  it("renders the default labels and placeholders and reports a valid password without a custom check", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<PasswordInput onChange={onChange} mustFill />);
    expect(screen.getByText("Password:")).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(CONFIRM_PLACEHOLDER)).not.toBeInTheDocument();
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), "ab");
    expect(onChange).toHaveBeenLastCalledWith("ab", true);
  });

  it("uses the custom labels and placeholders", () => {
    render(
      <PasswordInput
        onChange={jest.fn()}
        doubleCheck
        passInputConf={{ label: "Secret", placeholder: "secret here" }}
        confirmPassConf={{ label: "Again", placeholder: "again here" }}
      />
    );
    expect(screen.getByText("Secret")).toBeInTheDocument();
    expect(screen.getByText("Again")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("secret here")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("again here")).toBeInTheDocument();
  });

  it("shows the message of the custom check and reports the password as invalid", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const valueCheck = (value: string) => [value.length >= 4, "min 4 characters"] as const;
    render(<PasswordInput onChange={onChange} valueCheck={valueCheck} />);
    const input = screen.getByPlaceholderText(PASSWORD_PLACEHOLDER);
    await user.type(input, "abc");
    expect(screen.getByText("min 4 characters")).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("abc", false);
    await user.type(input, "d");
    expect(screen.queryByText("min 4 characters")).not.toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("abcd", true);
  });

  it("compares with the confirmation field in both directions when doubleCheck is on", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const valueCheck = (value: string) => [value.length >= 2, "short"] as const;
    render(<PasswordInput onChange={onChange} doubleCheck valueCheck={valueCheck} />);
    const password = screen.getByPlaceholderText(PASSWORD_PLACEHOLDER);
    const confirm = screen.getByPlaceholderText(CONFIRM_PLACEHOLDER);

    // confirmation typed first: it differs from the (empty) password
    await user.type(confirm, "ab");
    expect(screen.getByText(INCONSISTENT)).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("ab", false);

    // password caught up: the confirmation error clears on the next confirmation change
    await user.type(password, "ab");
    // the confirmation field already holds "ab", so the password field now reports a valid pair
    expect(onChange).toHaveBeenLastCalledWith("ab", true);
    expect(screen.queryByText(INCONSISTENT)).not.toBeInTheDocument();
    await user.clear(confirm);
    await user.type(confirm, "ab");
    expect(screen.queryByText(INCONSISTENT)).not.toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("ab", true);

    // changing the password away from the confirmation shows the error again
    await user.type(password, "c");
    expect(screen.getByText(INCONSISTENT)).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("abc", false);
  });

  it("does not flag the confirmation while it is still empty", async () => {
    const user = setupUser();
    render(<PasswordInput onChange={jest.fn()} doubleCheck />);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), "abc");
    expect(screen.queryByText(INCONSISTENT)).not.toBeInTheDocument();
  });

  it("reports an invalid password through the confirmation field even when the two match", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    const valueCheck = (value: string) => [value.length >= 5, "short"] as const;
    render(<PasswordInput onChange={onChange} doubleCheck valueCheck={valueCheck} />);
    await user.type(screen.getByPlaceholderText(PASSWORD_PLACEHOLDER), "abc");
    await user.type(screen.getByPlaceholderText(CONFIRM_PLACEHOLDER), "abc");
    expect(onChange).toHaveBeenLastCalledWith("abc", false);
  });
});

describe("[tacoInput] OtpFormInput", () => {
  it("validates the six digit code and reports it", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(<OtpFormInput phoneNumber={VALID_PHONE} onOtpSend={jest.fn()} onChange={onChange} formName="otp" mustFill />);
    const input = screen.getByPlaceholderText(OTP_PLACEHOLDER);
    expect(input).toHaveAttribute("name", "otp");
    await user.type(input, "12345");
    expect(screen.getByText(OTP_ERROR)).toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("12345", false);
    await user.type(input, "6");
    expect(screen.queryByText(OTP_ERROR)).not.toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith("123456", true);
  });

  it("does not send a code for an invalid phone number", async () => {
    const user = setupUser();
    const onOtpSend = jest.fn();
    render(<OtpFormInput phoneNumber={INVALID_PHONE} onOtpSend={onOtpSend} />);
    await user.click(screen.getByRole("button", { name: SEND_CODE }));
    expect(onOtpSend).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: SEND_CODE })).toBeInTheDocument();
  });

  describe("countdown", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it("sends once, counts down every second, ignores clicks meanwhile and offers resend after 60 seconds", async () => {
      const user = setupUser({ fakeTimers: true });
      const onOtpSend = jest.fn();
      render(<OtpFormInput phoneNumber={VALID_PHONE} onOtpSend={onOtpSend} />);

      await user.click(screen.getByRole("button", { name: SEND_CODE }));
      expect(onOtpSend).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: COUNTDOWN_START })).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByRole("button", { name: "59s" })).toBeInTheDocument();

      // a click while counting does not send again
      await user.click(screen.getByRole("button", { name: "59s" }));
      expect(onOtpSend).toHaveBeenCalledTimes(1);

      act(() => {
        jest.advanceTimersByTime(58 * 1000);
      });
      expect(screen.getByRole("button", { name: "1s" })).toBeInTheDocument();

      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.getByRole("button", { name: SEND_CODE })).toBeInTheDocument();

      // resend is possible again and restarts from 60 seconds
      await user.click(screen.getByRole("button", { name: SEND_CODE }));
      expect(onOtpSend).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("button", { name: COUNTDOWN_START })).toBeInTheDocument();
    });

    it("stops the timer when it is unmounted during the countdown", async () => {
      const user = setupUser({ fakeTimers: true });
      const { unmount } = render(<OtpFormInput phoneNumber={VALID_PHONE} onOtpSend={jest.fn()} />);
      await user.click(screen.getByRole("button", { name: SEND_CODE }));
      expect(jest.getTimerCount()).toBeGreaterThan(0);
      unmount();
      expect(jest.getTimerCount()).toBe(0);
    });
  });
});
