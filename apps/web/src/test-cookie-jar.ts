import type { Hono } from "hono";

/**
 * Wraps a Hono test app's `request()` method with a minimal browser-equivalent
 * session cookie jar so route tests exercise real HttpOnly session-cookie
 * authentication end-to-end without repeating manual header plumbing.
 */
export function withCookieJar(app: Hono): Hono {
  let sessionCookie: string | null = null;
  const origRequest = app.request.bind(app);

  (app as { request: typeof app.request }).request = (async (
    input: Parameters<typeof app.request>[0],
    requestInit?: Parameters<typeof app.request>[1],
    env?: Parameters<typeof app.request>[2],
    executionCtx?: Parameters<typeof app.request>[3],
  ) => {
    const init: RequestInit = { ...(requestInit ?? {}) };
    const headers = new Headers(init.headers);
    if (sessionCookie && !headers.has("cookie")) {
      headers.set("cookie", sessionCookie);
    }
    init.headers = headers;

    const res = await origRequest(input, init, env, executionCtx);
    const setCookie = res.headers.get("set-cookie");
    if (setCookie) {
      if (setCookie.includes("Max-Age=0")) {
        sessionCookie = null;
      } else {
        const match = setCookie.match(/(abrogare_session=[^;]+)/);
        if (match) sessionCookie = match[1];
      }
    }
    return res;
  }) as typeof app.request;

  return app;
}
