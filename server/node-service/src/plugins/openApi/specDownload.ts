import http from "http";
import https from "https";

/** The timeout of one request of the resolver below; the library's own download uses the same. */
export const SPEC_DOWNLOAD_TIMEOUT_MS = 5000;
/** Redirects the resolver follows; the library's own download follows as many. */
export const SPEC_MAX_REDIRECTS = 5;
/** json-schema-ref-parser tries resolvers by ascending order; its HTTP resolver has 200. */
const RESOLVER_ORDER = 1;
const DEFAULT_PORTS: Record<string, string> = { "http:": "80", "https:": "443" };
const AUTHORIZATION = "authorization";

export interface SpecDownloadOutbound {
  /** The data source's server URL: the API's address. */
  apiUrl: string;
  headers: Record<string, string>;
}

function webUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    return url.protocol in DEFAULT_PORTS ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a file is on the API's host, which is the only place the data source's headers may go with a spec download:
 * both are http or https URLs with the same scheme, the same host name (as the URL parser normalizes it, one trailing dot
 * ignored) and the same effective port. No name is resolved: a name and its address are different hosts, as are a domain
 * and its subdomain. An http file of an https API is another host, because the headers would travel in clear text.
 */
export function isSameApiHost(fileUrl: string, apiUrl: string): boolean {
  const file = webUrl(fileUrl);
  const api = webUrl(apiUrl);
  if (!file || !api) {
    return false;
  }
  const host = (url: URL) => url.hostname.replace(/\.$/, "");
  const port = (url: URL) => url.port || DEFAULT_PORTS[url.protocol];
  return file.protocol === api.protocol && host(file) === host(api) && port(file) === port(api);
}

interface Answer {
  status: number;
  location?: string;
  body: Buffer;
}

function get(url: URL, headers: Record<string, string>): Promise<Answer> {
  const auth = url.username || url.password ? `${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}` : undefined;
  // the credentials of the URL win over an Authorization header of the data source
  const sent = auth ? Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== AUTHORIZATION)) : headers;
  const transport = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.get(
      { protocol: url.protocol, hostname: url.hostname, port: url.port, path: `${url.pathname}${url.search}`, auth, headers: sent },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
        response.on("error", reject);
        response.on("end", () => resolve({ status: response.statusCode ?? 0, location: response.headers.location, body: Buffer.concat(chunks) }));
      }
    );
    request.setTimeout(SPEC_DOWNLOAD_TIMEOUT_MS, () => request.destroy(new Error("the spec download timed out")));
    request.on("error", reject);
  });
}

async function download(fileUrl: string, outbound: SpecDownloadOutbound): Promise<Buffer> {
  let current = new URL(fileUrl);
  for (let redirects = 0; redirects <= SPEC_MAX_REDIRECTS; redirects += 1) {
    const answer = await get(current, outbound.headers);
    if (answer.status < 300) {
      return answer.body;
    }
    if (answer.status >= 400 || !answer.location) {
      throw new Error(`spec download answered ${answer.status}`);
    }
    const next = new URL(answer.location, current);
    if (!isSameApiHost(next.href, outbound.apiUrl)) {
      throw new Error("the spec download is redirected away from the API's host");
    }
    current = next;
  }
  throw new Error("too many redirects of the spec download");
}

/**
 * A json-schema-ref-parser resolver that downloads the files on the API's host (the spec or a `$ref`) with the data
 * source's headers. Every other file, and every failure of this resolver, is left to the library's own resolver, which
 * downloads without headers and reports its own errors. So the headers reach only URLs on the API's host, and a redirect
 * never takes them elsewhere.
 *
 * Limits: no proxy agent, as the library's download has none; a redirect chain that leaves the API's host and comes back
 * gets no headers on its way back; a failed download with headers costs one more request without them, so a timeout can
 * take twice `SPEC_DOWNLOAD_TIMEOUT_MS`.
 */
export function specHttpResolver(outbound: SpecDownloadOutbound) {
  return {
    order: RESOLVER_ORDER,
    canRead: (file: { url: string }) => isSameApiHost(file.url, outbound.apiUrl),
    read: (file: { url: string }) => download(file.url, outbound),
  };
}
