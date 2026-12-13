import type { Page, Request } from "@playwright/test";

/**
 * Records the requests a page sends, from the moment `watchRequests` is called until `stop`. Used for "this form must send nothing"
 * checks: the listener is attached BEFORE the click and stays attached through the validation result (and a corrected submit), so a
 * late or delayed request is seen where a timeout started before the click could expire first, and a corrected submit that IS
 * recorded proves the predicate recognises the route.
 *
 * Limit: it sees requests the page dispatches, not what the server answered; only the method, the URL's path and the body text are kept.
 */
export interface RequestWatch {
  /** The bodies of the matching requests so far, as text (empty for a request without a body). */
  bodies(): string[];
  /** Detaches the listener. */
  stop(): void;
}

/** The part of a `Page` the watch uses (a structural type, so a unit test needs no browser). */
export interface WatchablePage {
  on(event: "request", handler: (request: Request) => void): unknown;
  off(event: "request", handler: (request: Request) => void): unknown;
}

/** Starts recording the requests of `page` whose `method` and URL path equal the given ones. */
export function watchRequests(page: WatchablePage | Page, method: string, path: string): RequestWatch {
  const bodies: string[] = [];
  const handler = (request: Request): void => {
    if (request.method() === method && new URL(request.url()).pathname === path) {
      bodies.push(request.postData() ?? "");
    }
  };
  (page as WatchablePage).on("request", handler);
  return {
    bodies: () => [...bodies],
    stop: () => {
      (page as WatchablePage).off("request", handler);
    },
  };
}
