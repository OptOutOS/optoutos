import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

export const DEFAULT_BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface StealthBrowserSession {
  browser: Browser;
  context: BrowserContext;
  page: Page;
  close(): Promise<void>;
}

/**
 * Shared Playwright launcher used by both `apps/web` and `apps/cli` so CLI runs
 * and scheduled cron checks get identical anti-automation hygiene (realistic UA,
 * viewport, locale, `--disable-blink-features=AutomationControlled`, and
 * `navigator.webdriver = undefined`).
 */
export async function launchStealthBrowserPage(): Promise<StealthBrowserSession> {
  const browser = await chromium.launch({
    headless: true,
    args: ["--disable-blink-features=AutomationControlled"],
  });
  const context = await browser.newContext({
    userAgent: DEFAULT_BROWSER_USER_AGENT,
    viewport: { width: 1366, height: 900 },
    locale: "en-US",
  });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  });
  const page = await context.newPage();

  return {
    browser,
    context,
    page,
    close: async () => {
      await browser.close();
    },
  };
}
