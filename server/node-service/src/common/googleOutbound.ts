import { BODY_RESERVED_HEADERS, ReservedHeaders, userHeadersFor } from "./outbound";

/** What the Google stack writes after the request interceptors ran: the auth library and `request_`. */
const GOOGLE_SDK_HEADERS = ["authorization", "user-agent", "x-goog-api-client"];
/** Added by the auth library only for a key that names a quota project. */
const QUOTA_PROJECT_HEADER = "x-goog-user-project";
/** What the subrequests of a resumable upload set; their interceptor result is shared, see `reservedFor`. */
const RESUMABLE_UPLOAD_HEADERS = ["content-range", "x-upload-content-type", ...BODY_RESERVED_HEADERS.names];
/** teeny-request writes the content type of a multipart body only when it has two parts. */
const MULTIPART_PARTS = 2;

interface RequestOptionsLike {
  uri?: unknown;
  url?: unknown;
  json?: unknown;
  multipart?: unknown;
  headers?: Record<string, unknown>;
}

function reservedFor(reqOpts: RequestOptionsLike, quotaProject: boolean): ReservedHeaders {
  const names = quotaProject ? [...GOOGLE_SDK_HEADERS, QUOTA_PROJECT_HEADER] : [...GOOGLE_SDK_HEADERS];
  if (reqOpts.uri === undefined && reqOpts.url === undefined) {
    // the resumable upload asks once, with `{}`, and merges the answer under every one of its requests
    names.push(...RESUMABLE_UPLOAD_HEADERS);
  } else if (typeof reqOpts.json === "object" || (Array.isArray(reqOpts.multipart) && reqOpts.multipart.length === MULTIPART_PARTS)) {
    names.push(...BODY_RESERVED_HEADERS.names);
  }
  return { names, prefixes: [] };
}

/**
 * A request interceptor of the Google SDKs that adds the user's headers of the running plugin call
 * (`common/outbound.ts`) below the request's own. `quotaProject`: the service-account key names a quota project.
 *
 * Reserved: `authorization`, `user-agent`, `x-goog-api-client` (and `x-goog-user-project` with a quota project) are the
 * SDK's; `content-type` is reserved while the body gives one. A resumable upload cannot tell its requests apart, so a
 * user `Content-Type` reaches none of them, the data upload included.
 *
 * Not covered: the OAuth token request (the auth library's own transport) and signed URLs, which the browser fetches.
 */
export function googleOutboundInterceptor({ quotaProject }: { quotaProject: boolean }) {
  return {
    request: (reqOpts: any): any => {
      const added = userHeadersFor(Object.keys(reqOpts.headers ?? {}), reservedFor(reqOpts, quotaProject));
      return Object.keys(added).length === 0 ? reqOpts : { ...reqOpts, headers: { ...added, ...reqOpts.headers } };
    },
  };
}
