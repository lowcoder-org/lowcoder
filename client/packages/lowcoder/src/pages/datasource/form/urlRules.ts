import type { Rule } from "antd/es/form";
import { trans } from "i18n";

/**
 * URL rules of the data source forms. antd's `type: "url"` rule refuses a host without a dot, such as a Docker service name,
 * so it is not used here. The REST form has no such rule and does not use these (it could).
 */
export const HTTP_URL_PROTOCOLS = ["http:", "https:"] as const;

/** Whether the browser reads `value` as an http(s) URL that names a host. The host is not looked up or checked further. */
export function isHttpUrlWithHost(value: string): boolean {
  try {
    const url = new URL(value);
    return (HTTP_URL_PROTOCOLS as readonly string[]).includes(url.protocol) && url.hostname !== "";
  } catch {
    return false;
  }
}

/** Refuses what is no http(s) URL with a host. An empty value passes: the required rule reports that. */
export const httpUrlRule: Rule = {
  validator: (_, value: string) =>
    !value || isHttpUrlWithHost(value) ? Promise.resolve() : Promise.reject(new Error(trans("query.urlErrorMessage"))),
};
