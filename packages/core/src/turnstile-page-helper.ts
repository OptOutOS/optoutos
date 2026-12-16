import type { Page } from "playwright";
import { TurnstileSolverClient, TurnstileSolveResult, extractTurnstileSitekey } from "./turnstile-solver.js";

const SAFE_CALLBACK_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Extracts a safe top-level JS callback identifier from a Turnstile widget's
 * `data-callback="..."` attribute, if present. Rejects expressions or
 * non-identifiers so callers never execute arbitrary code.
 */
export function extractTurnstileCallback(html: string): string | undefined {
  const widgetMatch = /<(?:div|span)\b[^>]*\b(?:class\s*=\s*["'][^"']*cf-turnstile[^"']*["']|data-sitekey\s*=\s*["'][^"']+["'])[^>]*>/i.exec(
    html,
  );
  if (!widgetMatch) return undefined;
  const cbMatch = /\bdata-callback\s*=\s*["']([^"']+)["']/i.exec(widgetMatch[0]);
  const candidate = cbMatch?.[1]?.trim();
  if (!candidate || !SAFE_CALLBACK_IDENT.test(candidate)) return undefined;
  return candidate;
}

/**
 * Detects a Cloudflare Turnstile widget on the current page, solves it via
 * the given solver client, injects the resulting token into the page's
 * `cf-turnstile-response` hidden input (scoped to the widget's enclosing
 * `<form>` when present), and invokes any safe `data-callback` function on
 * `window` (for example InfoTracer's `onRmdTurnstileOk`, which re-enables
 * `.form-submit-btn`). Returns undefined (no-op) if no widget is present.
 *
 * Callers are responsible for handling TurnstileSolverError thrown here by
 * failing closed to `requires_manual_verification` — this helper does not
 * swallow errors, per project policy (never guess/fabricate on failure).
 */
export async function solveTurnstileOnPage(
  page: Page,
  client: Pick<TurnstileSolverClient, "solve">,
  timeoutSeconds = 45,
): Promise<TurnstileSolveResult | undefined> {
  const html = await page.content();
  const sitekey = extractTurnstileSitekey(html);
  if (!sitekey) return undefined;

  const siteurl = page.url();
  const result = await client.solve(sitekey, siteurl, timeoutSeconds);

  await page.evaluate((token: string) => {
    const widget = document.querySelector<HTMLElement>(".cf-turnstile, [data-sitekey]");
    const enclosingForm = widget?.closest("form") ?? null;

    const existing = Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input[name="cf-turnstile-response"], textarea[name="cf-turnstile-response"]',
      ),
    );
    const targets = existing.length > 0 ? existing : [];
    if (targets.length === 0) {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "cf-turnstile-response";
      (enclosingForm ?? document.body).appendChild(input);
      targets.push(input);
    }

    for (const field of targets) {
      field.value = token;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.dispatchEvent(new Event("change", { bubbles: true }));
    }

    const cbName = widget?.getAttribute("data-callback")?.trim();
    if (cbName && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(cbName)) {
      const maybeFn = (window as unknown as Record<string, unknown>)[cbName];
      if (typeof maybeFn === "function") {
        (maybeFn as (t: string) => void)(token);
      }
    }
  }, result.token);

  return result;
}
