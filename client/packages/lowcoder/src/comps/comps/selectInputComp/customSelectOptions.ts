/** An option a single select adds to its own list so that a custom value can be picked and shown. */
export interface CustomSelectOption {
  value: string;
  label: string;
}

interface CustomSelectOptionsInput {
  options: ReadonlyArray<{ value?: string; label?: string }>;
  /** The select's current value. */
  value: string;
  /** What the user has typed into the search box. */
  inputValue: string;
  allowCustomTags: boolean;
}

/**
 * The extra options of a single select with "Allow Custom Tags": the typed text first, so that Enter picks it, unless it is
 * blank or already an option's value or label; then the current value when it is not an option, so that it is shown.
 * None without the switch.
 */
export function customSelectOptions({ options, value, inputValue, allowCustomTags }: CustomSelectOptionsInput): CustomSelectOption[] {
  if (!allowCustomTags) {
    return [];
  }
  const listed = new Set(options.map((option) => option.value));
  const extra: string[] = [];
  if (inputValue.trim() !== "" && !listed.has(inputValue) && !options.some((option) => option.label === inputValue)) {
    extra.push(inputValue);
  }
  if (value !== "" && !listed.has(value) && value !== inputValue) {
    extra.push(value);
  }
  return extra.map((text) => ({ value: text, label: text }));
}
