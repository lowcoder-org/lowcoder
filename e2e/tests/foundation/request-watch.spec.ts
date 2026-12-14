import type { Request } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { watchRequests, type WatchablePage } from "../../src/datasource/request-watch";

/** Unit tests of `watchRequests`: no browser, a stub page that hands its listener to the test. */

const PATH = "/api/datasources";

function stubPage(): { page: WatchablePage; emit: (request: Request) => void; listeners: () => number } {
  const handlers = new Set<(request: Request) => void>();
  const page: WatchablePage = {
    on: (_event, handler) => handlers.add(handler),
    off: (_event, handler) => handlers.delete(handler),
  };
  return { page, emit: (request) => handlers.forEach((handler) => handler(request)), listeners: () => handlers.size };
}

const requestOf = (method: string, url: string, body: string | null): Request => ({ method: () => method, url: () => url, postData: () => body }) as unknown as Request;

test.describe("request watch", () => {
  test("watchRequests keeps the bodies of the requests of one method and path only, and stop detaches it", () => {
    const { page, emit, listeners } = stubPage();
    const watch = watchRequests(page, "POST", PATH);
    expect(watch.bodies(), "before: nothing seen").toEqual([]);

    emit(requestOf("POST", `http://host${PATH}`, '{"a":1}'));
    emit(requestOf("POST", `http://host${PATH}`, null));
    emit(requestOf("PUT", `http://host${PATH}`, "put"));
    emit(requestOf("POST", `http://host${PATH}/other`, "other"));

    expect(watch.bodies(), "the two POSTs of the path, a missing body as empty text").toEqual(['{"a":1}', ""]);
    expect(listeners(), "attached while watching").toBe(1);
    watch.stop();
    expect(listeners(), "detached after stop").toBe(0);
    emit(requestOf("POST", `http://host${PATH}`, "late"));
    expect(watch.bodies(), "nothing is recorded after stop (the stub no longer delivers)").toHaveLength(2);
  });
});
