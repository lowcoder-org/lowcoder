import { ReservedHeaders, userHeadersFor } from "./outbound";

export const OUTBOUND_HEADERS_MIDDLEWARE = "lowcoderOutboundHeaders";
/** The SDK's signing step, present on every client under this name. */
const SIGNING_MIDDLEWARE = "httpSigningMiddleware";

/**
 * The names the signer generates or reads, which are not on the request yet when the headers are added: `authorization`,
 * `date`, `x-amz-date` and `x-amz-security-token` are written by the signer; `x-amz-content-sha256` would let a user
 * header choose the body hash that is signed. Headers the SDK set before (`x-amz-target`, `content-type`, `amz-sdk-*`,
 * `x-amz-user-agent`) are protected because they are already on the request, not by this list.
 */
export const AWS_SIGNER_HEADERS: ReservedHeaders = {
  names: ["authorization", "date", "x-amz-date", "x-amz-security-token", "x-amz-content-sha256"],
  prefixes: [],
};

interface MiddlewareStackLike {
  addRelativeTo(...args: any[]): void;
}

type NextHandler = (args: any) => Promise<any>;

function requestHeaders(request: unknown): Record<string, string> | undefined {
  const headers = (request as { headers?: unknown } | null | undefined)?.headers;
  return headers !== null && typeof headers === "object" ? (headers as Record<string, string>) : undefined;
}

const addUserHeaders = (next: NextHandler) => async (args: { request?: unknown }) => {
  const headers = requestHeaders(args.request);
  if (headers) {
    // only names the request lacks are returned, so a retry adds nothing twice
    Object.assign(headers, userHeadersFor(Object.keys(headers), AWS_SIGNER_HEADERS));
  }
  return next(args);
};

/**
 * Adds the user's headers of the running plugin call (`common/outbound.ts`) to every request the client sends, right
 * before it is signed, so they are signed and every header the SDK sets keeps its value.
 *
 * Not covered: a presigned URL. It is made from the client's middleware stack but sent by the browser, so it must be made
 * with a client that is not passed through this function.
 */
export function withOutboundHeaders<C extends { middlewareStack: MiddlewareStackLike }>(client: C): C {
  client.middlewareStack.addRelativeTo(addUserHeaders, {
    relation: "before",
    toMiddleware: SIGNING_MIDDLEWARE,
    name: OUTBOUND_HEADERS_MIDDLEWARE,
  });
  return client;
}
