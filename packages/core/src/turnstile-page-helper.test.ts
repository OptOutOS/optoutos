import { describe, it, expect, vi } from "vitest";
import { extractTurnstileCallback, solveTurnstileOnPage } from "./turnstile-page-helper.js";
import { TurnstileSolverClient } from "./turnstile-solver.js";

function makeMockPage(html: string) {
  const injectedTokens: string[] = [];
  const evaluateFns: Array<(token: string) => void> = [];
  return {
    content: vi.fn(async () => html),
    url: vi.fn(() => "https://example.com/optout"),
    evaluate: vi.fn(async (fn: (token: string) => void, token: string) => {
      evaluateFns.push(fn);
      injectedTokens.push(token);
    }),
    _injectedTokens: injectedTokens,
    _evaluateFns: evaluateFns,
  };
}

describe("extractTurnstileCallback", () => {
  it("extracts a safe identifier from data-callback on .cf-turnstile widgets", () => {
    const html = `<div class="cf-turnstile" data-sitekey="0xABC123" data-callback="onRmdTurnstileOk"></div>`;
    expect(extractTurnstileCallback(html)).toBe("onRmdTurnstileOk");
  });

  it("rejects non-identifier callback expressions", () => {
    const html = `<div class="cf-turnstile" data-sitekey="0xABC123" data-callback="alert(1)"></div>`;
    expect(extractTurnstileCallback(html)).toBeUndefined();
  });

  it("returns undefined when no data-callback is present", () => {
    expect(extractTurnstileCallback(`<div class="cf-turnstile" data-sitekey="0xABC123"></div>`)).toBeUndefined();
  });
});

describe("solveTurnstileOnPage", () => {
  it("returns undefined (no-op) when the page has no cf-turnstile widget", async () => {
    const page = makeMockPage(`<html><body>No challenge</body></html>`);
    const solveSpy = vi.fn();
    const client = { solve: solveSpy } as unknown as TurnstileSolverClient;

    const result = await solveTurnstileOnPage(page as never, client);

    expect(result).toBeUndefined();
    expect(solveSpy).not.toHaveBeenCalled();
  });

  it("solves the widget and injects the token into the page when a sitekey is present", async () => {
    const html = `<div class="cf-turnstile" data-sitekey="0xABC123" data-callback="onRmdTurnstileOk"></div>`;
    const page = makeMockPage(html);
    const solveSpy = vi.fn(async () => ({ token: "0.solvedtoken", elapsedSeconds: 10 }));
    const client = { solve: solveSpy } as unknown as TurnstileSolverClient;

    const result = await solveTurnstileOnPage(page as never, client);

    expect(result).toEqual({ token: "0.solvedtoken", elapsedSeconds: 10 });
    expect(solveSpy).toHaveBeenCalledWith("0xABC123", "https://example.com/optout", 45);
    expect(page._injectedTokens).toEqual(["0.solvedtoken"]);
  });

  it("creates hidden input inside enclosing form and invokes safe window[data-callback]", async () => {
    const html = `<form id="optoutform"><div class="cf-turnstile" data-sitekey="0xABC123" data-callback="onRmdTurnstileOk"></div></form>`;
    const page = makeMockPage(html);
    const solveSpy = vi.fn(async () => ({ token: "0.callbacktoken", elapsedSeconds: 4 }));
    const client = { solve: solveSpy } as unknown as TurnstileSolverClient;

    await solveTurnstileOnPage(page as never, client);

    const injectedFn = page._evaluateFns[0]!;
    const appended: Array<{ type: string; name: string; value: string; events: string[] }> = [];
    const formStub = {
      appendChild: (el: { type: string; name: string; value: string; events: string[] }) => {
        appended.push(el);
      },
    };
    const widgetStub = {
      closest: (sel: string) => (sel === "form" ? formStub : null),
      getAttribute: (name: string) => (name === "data-callback" ? "onRmdTurnstileOk" : null),
    };
    const callbackSpy = vi.fn();

    const origDocument = (globalThis as Record<string, unknown>).document;
    const origWindow = (globalThis as Record<string, unknown>).window;
    const origEvent = (globalThis as Record<string, unknown>).Event;
    try {
      (globalThis as Record<string, unknown>).Event = class FakeEvent {
        constructor(public type: string) {}
      };
      (globalThis as Record<string, unknown>).document = {
        querySelector: () => widgetStub,
        querySelectorAll: () => [],
        createElement: () => {
          const el = {
            type: "",
            name: "",
            value: "",
            events: [] as string[],
            dispatchEvent(ev: { type: string }) {
              el.events.push(ev.type);
            },
          };
          return el;
        },
        body: { appendChild: vi.fn() },
      };
      (globalThis as Record<string, unknown>).window = {
        onRmdTurnstileOk: callbackSpy,
      };

      injectedFn("0.callbacktoken");

      expect(appended).toHaveLength(1);
      expect(appended[0]!.name).toBe("cf-turnstile-response");
      expect(appended[0]!.value).toBe("0.callbacktoken");
      expect(appended[0]!.events).toEqual(["input", "change"]);
      expect(callbackSpy).toHaveBeenCalledWith("0.callbacktoken");
    } finally {
      (globalThis as Record<string, unknown>).document = origDocument;
      (globalThis as Record<string, unknown>).window = origWindow;
      (globalThis as Record<string, unknown>).Event = origEvent;
    }
  });

  it("propagates solver errors rather than swallowing them", async () => {
    const html = `<div class="cf-turnstile" data-sitekey="0xABC123"></div>`;
    const page = makeMockPage(html);
    const solveSpy = vi.fn(async () => {
      throw new Error("solver unreachable");
    });
    const client = { solve: solveSpy } as unknown as TurnstileSolverClient;

    await expect(solveTurnstileOnPage(page as never, client)).rejects.toThrow("solver unreachable");
  });
});
