/** The authentication types whose stored configuration holds a password (the server keeps it when an update omits it). */
const PASSWORD_AUTH_TYPES: readonly string[] = ["BASIC_AUTH", "DIGEST_AUTH"];

/**
 * Whether the saved data source already holds a basic or digest password, so that the form may leave the password blank
 * on an edit (the server keeps the stored one). A new data source, and an existing one saved with another authentication
 * type (for example NO_AUTH, switched to BASIC_AUTH in this form), has none to keep: the password is required.
 */
export function hasStoredAuthPassword(datasourceConfig?: { authConfig?: { type?: string } } | null): boolean {
  const type = datasourceConfig?.authConfig?.type;
  return !!type && PASSWORD_AUTH_TYPES.includes(type);
}

/**
 * The config without the password entries that are blank strings, for an update. The server keeps the stored password only
 * when the entry is absent or null; a blank string would replace it with an empty password. Covers `password`, any key that
 * ends in `Password`, and the same keys inside `authConfig`. Limit: the blank value cannot be used to clear a password.
 */
export function withoutBlankPasswords<T extends Record<string, any>>(config: T): T {
  const isBlankPasswordKey = (key: string, value: unknown) => value === "" && /^password$|Password$/.test(key);
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(config)) {
    if (isBlankPasswordKey(key, value)) {
      continue;
    }
    result[key] =
      key === "authConfig" && value && typeof value === "object" && !Array.isArray(value)
        ? withoutBlankPasswords(value as Record<string, any>)
        : value;
  }
  return result as T;
}
