import { ProxyAgent } from "proxy-agent";
import nodeFetch, { Headers, Request, RequestInit } from "node-fetch";
import { BODY_RESERVED_HEADERS, currentOutbound, NO_RESERVED_HEADERS, userHeadersFor } from "./outbound";

const proxyAgent = new ProxyAgent();
/** Only to construct a request object; nothing is sent to it. */
const CONTENT_TYPE_PROBE_URL = "http://content-type.invalid";

/** Whether node-fetch gives a request with this body a content type of its own. Asked of node-fetch itself. */
export function derivesContentType(body: RequestInit["body"]): boolean {
  if (body === undefined || body === null) {
    return false;
  }
  return new Request(CONTENT_TYPE_PROBE_URL, { method: "POST", body }).headers.has("content-type");
}

/** `init` with the user's headers of the running plugin call added; `init` itself when there is nothing to add. */
function withUserHeaders(init: RequestInit): RequestInit {
  if (!currentOutbound()) {
    return init;
  }
  const headers = new Headers(init.headers);
  const added = userHeadersFor(headers.keys(), derivesContentType(init.body) ? BODY_RESERVED_HEADERS : NO_RESERVED_HEADERS);
  if (Object.keys(added).length === 0) {
    return init;
  }
  Object.entries(added).forEach(([name, value]) => headers.set(name, value));
  return { ...init, headers };
}

/**
 * node-fetch through the proxy settings of the environment, with the headers of the data source and the query
 * (`common/outbound.ts`).
 *
 * Not covered: requests made outside `runWithOutbound`, plugins that send their requests another way, and the download of
 * an OpenAPI document.
 */
export function fetch(url: string, init: RequestInit = {}) {
  return nodeFetch(url, {
    ...withUserHeaders(init),
    agent: proxyAgent,
  });
}
