import type { Frame, Page } from "playwright";
import {
  DEFAULT_RECAPTCHA_MODEL_IMG_SIZE,
  loadRecaptchaOnnxSession,
  resolveRecaptchaTargetClasses,
  selectMatchingTileIndices,
  type RecaptchaModelEnsureOptions,
  type RecaptchaOnnxSession,
} from "./recaptcha-onnx.js";
import type { RecaptchaSolver } from "./recaptcha-solver.js";

/**
 * Unified in-page Google reCAPTCHA v2 detection, local ONNX solving, and
 * token injection usable by both `search()` (`builtin-solver.ts`) and `optOut()`
 * broker adapters.
 */

const SITEKEY_PATTERN = /^[A-Za-z0-9_-]{10,128}$/;

export interface RecaptchaDetectionResult {
  present: boolean;
  sitekey: string | null;
  hasCheckboxFrame: boolean;
  hasChallengeFrame: boolean;
  unsupportedCaptcha: "hcaptcha" | "recaptcha-enterprise" | null;
}

export interface ExtractedChallengeTile {
  idx: number;
  src: string;
  selected: boolean;
  rgb: number[];
}

export interface ExtractedChallengeBoard {
  rows: number;
  cols: number;
  tiles: (ExtractedChallengeTile | null)[];
}

export interface InPageRecaptchaSolveOptions {
  /** Total wall-clock budget in ms (default 90_000). */
  timeoutMs?: number;
  /** Maximum distinct challenge boards attempted (default 6). */
  maxChallenges?: number;
  /** Maximum fade-in replacement sub-passes per dynamic 3×3 board (default 10). */
  maxDynamicPasses?: number;
  /** Maximum 4×4 grid reloads before giving up (default 5). */
  max4x4Reloads?: number;
  /** Model lookup/download options forwarded to `loadRecaptchaOnnxSession`. */
  modelOptions?: RecaptchaModelEnsureOptions;
  /** Optional injected ONNX session (for deterministic unit tests). */
  sessionOverride?: RecaptchaOnnxSession;
}

export interface InPageRecaptchaSolveResult {
  solved: boolean;
  token?: string;
  reason?: string;
  rateLimited?: boolean;
  elapsedSeconds: number;
  challengesAttempted: number;
}

export interface ResolveRecaptchaOnPageOptions extends InPageRecaptchaSolveOptions {
  /** Optional pre-resolved solver (e.g., from `resolveRecaptchaSolver()`). */
  solver?: RecaptchaSolver;
  /** Whether local in-page ONNX solving is allowed when no sidecar solved it. */
  allowLocalInPage?: boolean;
}

export interface ResolveRecaptchaOnPageResult {
  attempted: boolean;
  solved: boolean;
  transport?: "builtin" | "recaptcha-sidecar";
  token?: string;
  reason?: string;
  rateLimited?: boolean;
}

/**
 * Inspects a live Playwright/Patchright page for Google reCAPTCHA v2 widgets
 * and extracts the sitekey when visible in the DOM or anchor iframe URL.
 * Also reports unsupported `hCaptcha` widgets so callers fail closed cleanly.
 */
export async function detectRecaptchaV2OnPage(page: Page): Promise<RecaptchaDetectionResult> {
  const frames = page.frames();
  const hasEnterpriseFrame = frames.some((f) => /\/recaptcha\/enterprise\/(?:anchor|bframe)/i.test(f.url()));
  const hasCheckboxFrame = frames.some((f) => /\/recaptcha\/api2\/anchor/i.test(f.url()));
  const hasChallengeFrame = frames.some((f) => /\/recaptcha\/api2\/bframe/i.test(f.url()));

  let frameSitekey: string | null = null;
  for (const f of frames) {
    if (/\/recaptcha\/api2\/anchor/i.test(f.url())) {
      try {
        const k = new URL(f.url()).searchParams.get("k")?.trim();
        if (k && SITEKEY_PATTERN.test(k)) {
          frameSitekey = k;
          break;
        }
      } catch {
        // ignore malformed frame URL
      }
    }
  }

  const domInfo = await page
    .evaluate(() => {
      const hasHcaptcha = Boolean(
        document.querySelector(
          'iframe[src*="hcaptcha.com"], .h-captcha, [data-hcaptcha-widget-id]',
        ),
      );
      const hasEnterpriseDom = Boolean(
        document.querySelector(
          'script[src*="recaptcha/enterprise.js"], iframe[src*="recaptcha/enterprise/"]',
        ),
      );
      const widget = document.querySelector<HTMLElement>(
        '.g-recaptcha[data-sitekey], [data-sitekey][class*="recaptcha"]',
      );
      const rawKey = widget?.getAttribute("data-sitekey")?.trim() ?? null;
      const hasAnchorIframe = Boolean(
        document.querySelector(
          'iframe[src*="google.com/recaptcha/api2"], iframe[src*="recaptcha.net/recaptcha/api2"]',
        ),
      );
      const hasTextarea = Boolean(
        document.querySelector('textarea[name="g-recaptcha-response"], #g-recaptcha-response'),
      );
      return {
        hasHcaptcha,
        hasEnterpriseDom,
        rawKey,
        hasRecaptchaDom: Boolean(widget || hasAnchorIframe || hasTextarea),
      };
    })
    .catch(() => ({ hasHcaptcha: false, hasEnterpriseDom: false, rawKey: null, hasRecaptchaDom: false }));

  if ((hasEnterpriseFrame || domInfo.hasEnterpriseDom) && !hasCheckboxFrame && !hasChallengeFrame) {
    return {
      present: false,
      sitekey: null,
      hasCheckboxFrame: false,
      hasChallengeFrame: false,
      unsupportedCaptcha: "recaptcha-enterprise",
    };
  }

  const domSitekey =
    domInfo.rawKey && SITEKEY_PATTERN.test(domInfo.rawKey) ? domInfo.rawKey : null;
  const sitekey = frameSitekey ?? domSitekey;
  const present = hasCheckboxFrame || hasChallengeFrame || domInfo.hasRecaptchaDom;

  return {
    present,
    sitekey,
    hasCheckboxFrame,
    hasChallengeFrame,
    unsupportedCaptcha: !present && domInfo.hasHcaptcha ? "hcaptcha" : null,
  };
}

async function readRecaptchaResponseToken(page: Page): Promise<string> {
  return page
    .evaluate(() => {
      const els = Array.from(
        document.querySelectorAll<HTMLTextAreaElement>(
          'textarea[name="g-recaptcha-response"], #g-recaptcha-response',
        ),
      );
      for (const el of els) {
        if (el.value && el.value.trim().length > 20) {
          return el.value.trim();
        }
      }
      return "";
    })
    .catch(() => "");
}

/**
 * Injects an externally solved reCAPTCHA v2 token into `g-recaptcha-response`
 * textareas and triggers any registered `___grecaptcha_cfg` client callbacks.
 */
export async function injectRecaptchaTokenOnPage(page: Page, token: string): Promise<boolean> {
  const cleanToken = token.trim();
  if (cleanToken.length < 20) return false;

  return page
    .evaluate((tok) => {
      const textareas = Array.from(
        document.querySelectorAll<HTMLTextAreaElement>(
          'textarea[name="g-recaptcha-response"], #g-recaptcha-response',
        ),
      );
      for (const ta of textareas) {
        ta.value = tok;
        ta.textContent = tok;
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        ta.dispatchEvent(new Event("change", { bubbles: true }));
      }

      // Trigger data-callback on .g-recaptcha if present
      const widget = document.querySelector<HTMLElement>(".g-recaptcha[data-callback]");
      const cbName = widget?.getAttribute("data-callback");
      if (cbName && typeof (window as unknown as Record<string, unknown>)[cbName] === "function") {
        try {
          ((window as unknown as Record<string, (t: string) => void>)[cbName])!(tok);
        } catch {
          // ignore callback errors
        }
      }

      // Walk ___grecaptcha_cfg.clients shallowly to invoke registered JS callbacks
      const cfg = (window as unknown as { ___grecaptcha_cfg?: { clients?: Record<string, unknown> } })
        .___grecaptcha_cfg;
      if (cfg?.clients && typeof cfg.clients === "object") {
        const visited = new Set<unknown>();
        const stack: Array<{ node: unknown; depth: number }> = Object.values(cfg.clients).map(
          (node) => ({ node, depth: 0 }),
        );
        while (stack.length > 0) {
          const item = stack.pop()!;
          if (!item.node || typeof item.node !== "object" || item.depth > 4 || visited.has(item.node)) {
            continue;
          }
          visited.add(item.node);
          for (const [k, v] of Object.entries(item.node as Record<string, unknown>)) {
            if (k === "callback" && typeof v === "function") {
              try {
                (v as (t: string) => void)(tok);
              } catch {
                // ignore site callback throw
              }
            } else if (v && typeof v === "object") {
              stack.push({ node: v, depth: item.depth + 1 });
            }
          }
        }
      }

      return textareas.length > 0;
    }, cleanToken)
    .catch(() => false);
}

/**
 * Crops every challenge tile directly inside the reCAPTCHA `bframe` using an
 * in-page `<canvas>`, avoiding any native image-decoding dependencies (`sharp` /
 * `canvas`). Handles both composite static grids (`rc-image-tile-33` / `44`)
 * and replaced single dynamic tiles (`rc-image-tile-11`).
 */
export async function extractRecaptchaChallengeTiles(
  bframe: Frame,
  imgSize: number = DEFAULT_RECAPTCHA_MODEL_IMG_SIZE,
): Promise<ExtractedChallengeBoard> {
  return bframe.evaluate(async (size: number) => {
    const table = document.querySelector("table");
    const tds = Array.from(
      document.querySelectorAll("table td.rc-imageselect-tile, table td[role='button']"),
    );
    if (!table || tds.length === 0) {
      return { rows: 0, cols: 0, tiles: [] };
    }
    const rows = table.rows.length;
    const cols = table.rows[0]?.cells.length ?? 0;

    async function waitLoaded(imgEl: HTMLImageElement): Promise<void> {
      if (imgEl.complete && imgEl.naturalWidth > 0) return;
      await new Promise<void>((res) => {
        const done = () => res();
        imgEl.addEventListener("load", done, { once: true });
        imgEl.addEventListener("error", done, { once: true });
        setTimeout(done, 3000);
      });
    }

    const tiles: (ExtractedChallengeTile | null)[] = [];
    for (let idx = 0; idx < tds.length; idx++) {
      const td = tds[idx]!;
      const img = td.querySelector("img");
      if (!img) {
        tiles.push(null);
        continue;
      }
      await waitLoaded(img);
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      if (nw === 0 || nh === 0) {
        tiles.push(null);
        continue;
      }

      const cls = img.className || "";
      let sx = 0;
      let sy = 0;
      let sw = nw;
      let sh = nh;
      if (cls.includes("rc-image-tile-33")) {
        sw = nw / 3;
        sh = nh / 3;
        sx = (idx % 3) * sw;
        sy = Math.floor(idx / 3) * sh;
      } else if (cls.includes("rc-image-tile-44")) {
        sw = nw / 4;
        sh = nh / 4;
        sx = (idx % 4) * sw;
        sy = Math.floor(idx / 4) * sh;
      }

      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        tiles.push(null);
        continue;
      }
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
      const rgba = ctx.getImageData(0, 0, size, size).data;
      const rgb = new Array<number>(size * size * 3);
      for (let i = 0, j = 0; i < rgba.length; i += 4) {
        rgb[j++] = rgba[i]!;
        rgb[j++] = rgba[i + 1]!;
        rgb[j++] = rgba[i + 2]!;
      }
      tiles.push({
        idx,
        src: img.src,
        selected: td.classList.contains("rc-imageselect-tileselected"),
        rgb,
      });
    }
    return { rows, cols, tiles };
  }, imgSize);
}

interface ChallengeBoardMeta {
  strong: string;
  fullText: string;
  visibleError: string;
  dynamic: boolean;
}

async function readChallengeBoardMeta(bframe: Frame): Promise<ChallengeBoardMeta> {
  return bframe
    .evaluate(() => {
      const desc = document.querySelector(".rc-imageselect-desc-no-canonical, .rc-imageselect-desc");
      const strong = desc?.querySelector("strong")?.textContent?.trim() ?? "";
      const fullText = (desc as HTMLElement | null)?.innerText?.trim() ?? desc?.textContent?.trim() ?? "";
      const visibleError = Array.from(
        document.querySelectorAll<HTMLElement>(
          ".rc-imageselect-error-select-more, .rc-imageselect-error-dynamic-more, .rc-imageselect-incorrect-response, .rc-doscaptcha-body-text",
        ),
      )
        .filter((el) => {
          const st = getComputedStyle(el);
          return st.display !== "none" && st.visibility !== "hidden" && (el.innerText || el.textContent || "").trim().length > 0;
        })
        .map((el) => (el.innerText || el.textContent || "").trim())
        .join(" | ");
      const dynamic = /click verify once there are none/i.test(fullText);
      return { strong, fullText, visibleError, dynamic };
    })
    .catch(() => ({ strong: "", fullText: "", visibleError: "", dynamic: false }));
}

function isAutomatedQueryLockout(errorText: string): boolean {
  return /automated queries|try again later|sending automated/i.test(errorText);
}

function computeBoardSignature(
  prompt: string,
  board: ExtractedChallengeBoard,
  extraSelected: ReadonlySet<number> = new Set(),
): string {
  const parts = board.tiles.map((t) =>
    t ? `${t.src}:${t.selected || extraSelected.has(t.idx) ? 1 : 0}` : "x",
  );
  return `${prompt}|${board.rows}x${board.cols}|${parts.join(",")}`;
}

/**
 * Solves a live Google reCAPTCHA v2 widget directly inside `page` using local
 * CPU ONNX inference (`onnxruntime-node`, zero external APIs).
 */
export async function solveRecaptchaV2InPage(
  page: Page,
  options: InPageRecaptchaSolveOptions = {},
): Promise<InPageRecaptchaSolveResult> {
  const startMs = Date.now();
  const timeoutMs = Math.max(15_000, options.timeoutMs ?? 90_000);
  const maxChallenges = Math.max(1, options.maxChallenges ?? 6);
  const maxDynamicPasses = Math.max(1, options.maxDynamicPasses ?? 10);
  const max4x4Reloads = Math.max(0, options.max4x4Reloads ?? 5);
  const deadline = startMs + timeoutMs;
  const elapsed = () => Number(((Date.now() - startMs) / 1000).toFixed(2));

  // Already solved before we started?
  const existingToken = await readRecaptchaResponseToken(page);
  if (existingToken) {
    return { solved: true, token: existingToken, elapsedSeconds: elapsed(), challengesAttempted: 0 };
  }

  // Locate and click the checkbox anchor iframe if present and not yet checked.
  // Strictly scope to standard reCAPTCHA v2 (`api2`) per Spec 012 Non-Goals.
  // If bframe is already open (e.g., invisible reCAPTCHA v2), skip waiting for anchor.
  const findAnchor = () =>
    page.frames().find((f) => /\/recaptcha\/api2\/anchor/i.test(f.url()));
  const findBframe = () =>
    page.frames().find((f) => /\/recaptcha\/api2\/bframe/i.test(f.url()));

  let anchorFrame = findAnchor();
  if (!anchorFrame && !findBframe()) {
    const anchorWaitUntil = Math.min(deadline, Date.now() + 8_000);
    while (Date.now() < anchorWaitUntil && !anchorFrame && !findBframe()) {
      await page.waitForTimeout(250);
      anchorFrame = findAnchor();
    }
  }

  if (anchorFrame) {
    const checkbox = anchorFrame.locator("#recaptcha-anchor");
    const isVisible = await checkbox.isVisible().catch(() => false);
    if (isVisible) {
      const checked = await checkbox.getAttribute("aria-checked").catch(() => null);
      if (checked !== "true") {
        await checkbox.click({ timeout: 5_000 }).catch(() => {});
        await page.waitForTimeout(1_400);
      }
    }
  }

  const instantToken = await readRecaptchaResponseToken(page);
  if (instantToken) {
    return { solved: true, token: instantToken, elapsedSeconds: elapsed(), challengesAttempted: 0 };
  }

  // Load local ONNX session only when an interactive image challenge actually opens,
  // strictly bounded by the remaining solve wall-clock budget.
  const remainingLoadMs = deadline - Date.now();
  if (remainingLoadMs <= 0) {
    return {
      solved: false,
      reason: "reCAPTCHA v2 solver wall-clock timeout reached before model initialization.",
      elapsedSeconds: elapsed(),
      challengesAttempted: 0,
    };
  }
  let session: RecaptchaOnnxSession;
  try {
    if (options.sessionOverride) {
      session = options.sessionOverride;
    } else {
      const boundedDownloadTimeoutMs = Math.min(
        options.modelOptions?.downloadTimeoutMs ?? 90_000,
        Math.max(1_000, remainingLoadMs),
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        session = await Promise.race([
          loadRecaptchaOnnxSession({
            ...options.modelOptions,
            downloadTimeoutMs: boundedDownloadTimeoutMs,
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("Timed out waiting for local reCAPTCHA ONNX model.")),
              remainingLoadMs,
            );
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  } catch (err) {
    return {
      solved: false,
      reason: `Local reCAPTCHA ONNX model unavailable: ${err instanceof Error ? err.message : String(err)}`,
      elapsedSeconds: elapsed(),
      challengesAttempted: 0,
    };
  }

  let challengesAttempted = 0;
  let dynamicPassesOnCurrentBoard = 0;
  let reloads4x4 = 0;
  let lastStaticSignature = "";

  while (Date.now() < deadline && challengesAttempted < maxChallenges) {
    const tok = await readRecaptchaResponseToken(page);
    if (tok) {
      return { solved: true, token: tok, elapsedSeconds: elapsed(), challengesAttempted };
    }

    const bframe = findBframe();
    if (!bframe) {
      await page.waitForTimeout(400);
      continue;
    }

    const meta = await readChallengeBoardMeta(bframe);
    if (isAutomatedQueryLockout(meta.visibleError)) {
      return {
        solved: false,
        rateLimited: true,
        reason: "Google reCAPTCHA temporarily rate-limited automated queries on this IP; failing closed.",
        elapsedSeconds: elapsed(),
        challengesAttempted,
      };
    }

    const board = await extractRecaptchaChallengeTiles(bframe, session.imgSize);
    if (board.tiles.length === 0) {
      await page.waitForTimeout(400);
      continue;
    }

    // 4×4 grids slice one single photograph across 16 tiny squares (low tile-classifier precision).
    // Reloading cleanly swaps to a 3×3 grid in ~1s within a bounded reload cap.
    if (board.rows === 4 && board.cols === 4) {
      if (reloads4x4 < max4x4Reloads) {
        reloads4x4++;
        await bframe.locator("#recaptcha-reload-button").click({ timeout: 3_000 }).catch(() => {});
        lastStaticSignature = "";
        dynamicPassesOnCurrentBoard = 0;
        await page.waitForTimeout(1_200);
        continue;
      }
      return {
        solved: false,
        reason: "reCAPTCHA repeatedly served 4×4 single-photo grids exceeding reload cap.",
        elapsedSeconds: elapsed(),
        challengesAttempted,
      };
    }

    const targetIds = resolveRecaptchaTargetClasses(meta.strong || meta.fullText);
    if (targetIds.length === 0) {
      challengesAttempted++;
      await bframe.locator("#recaptcha-reload-button").click({ timeout: 3_000 }).catch(() => {});
      lastStaticSignature = "";
      dynamicPassesOnCurrentBoard = 0;
      await page.waitForTimeout(1_200);
      continue;
    }

    const currentSig = computeBoardSignature(meta.strong, board);
    if (!meta.dynamic && currentSig === lastStaticSignature) {
      challengesAttempted++;
      await bframe.locator("#recaptcha-reload-button").click({ timeout: 3_000 }).catch(() => {});
      lastStaticSignature = "";
      dynamicPassesOnCurrentBoard = 0;
      await page.waitForTimeout(1_200);
      continue;
    }

    // Classify only currently unselected tiles in a single batched CPU pass.
    const rgbInputs = board.tiles.map((t) => (t && !t.selected ? t.rgb : null));
    const probs = await session.classifyTiles(rgbInputs);
    const matchingIndices = selectMatchingTileIndices(probs, targetIds);

    // Static board with visible "select more" error and 0 remaining matches → reload cleanly.
    if (
      matchingIndices.length === 0 &&
      !meta.dynamic &&
      /select all|check the new|try again/i.test(meta.visibleError)
    ) {
      challengesAttempted++;
      await bframe.locator("#recaptcha-reload-button").click({ timeout: 3_000 }).catch(() => {});
      lastStaticSignature = "";
      dynamicPassesOnCurrentBoard = 0;
      await page.waitForTimeout(1_200);
      continue;
    }

    const tileLocators = bframe.locator("table td.rc-imageselect-tile, table td[role='button']");
    if (matchingIndices.length > 0) {
      const beforeSrcs = new Map<number, string>();
      for (const idx of matchingIndices) {
        const tile = board.tiles[idx];
        if (tile) beforeSrcs.set(idx, tile.src);
        await tileLocators.nth(idx).click({ timeout: 3_000 }).catch(() => {});
        await page.waitForTimeout(200);
      }

      if (meta.dynamic && dynamicPassesOnCurrentBoard < maxDynamicPasses) {
        dynamicPassesOnCurrentBoard++;
        // Wait for Google's fade-in tile replacement before re-scoring.
        const replaceDeadline = Math.min(deadline, Date.now() + 7_000);
        const pairs = Array.from(beforeSrcs.entries());
        while (Date.now() < replaceDeadline) {
          const allReplaced = await bframe
            .evaluate((entries: Array<[number, string]>) => {
              const imgs = Array.from(
                document.querySelectorAll<HTMLImageElement>(
                  "table td.rc-imageselect-tile img, table td[role='button'] img",
                ),
              );
              return entries.every(([i, oldSrc]) => {
                const im = imgs[i];
                return Boolean(im && im.src !== oldSrc && im.complete && im.naturalWidth > 0);
              });
            }, pairs)
            .catch(() => true);
          if (allReplaced) break;
          await page.waitForTimeout(300);
        }
        await page.waitForTimeout(450);
        continue;
      }
    }

    challengesAttempted++;
    dynamicPassesOnCurrentBoard = 0;
    lastStaticSignature = computeBoardSignature(meta.strong, board, new Set(matchingIndices));
    await bframe.locator("#recaptcha-verify-button").click({ timeout: 4_000 }).catch(() => {});
    await page.waitForTimeout(1_800);
  }

  const finalToken = await readRecaptchaResponseToken(page);
  if (finalToken) {
    return { solved: true, token: finalToken, elapsedSeconds: elapsed(), challengesAttempted };
  }

  return {
    solved: false,
    reason: `Local reCAPTCHA v2 solver did not obtain a verified token within ${challengesAttempted} challenge(s).`,
    elapsedSeconds: elapsed(),
    challengesAttempted,
  };
}

/**
 * Unified fail-closed reCAPTCHA v2 entry point for broker `search()` and `optOut()` flows:
 * 1. Returns `{ attempted: false, solved: false }` when no reCAPTCHA v2 widget is present.
 * 2. Tries a configured external FOSS sidecar (`solver.transport === "recaptcha-sidecar"`)
 *    and injects its returned token into the page.
 * 3. Falls back to in-page local ONNX solving (`solveRecaptchaV2InPage`) when enabled.
 * 4. Fails closed cleanly (`{ attempted: true, solved: false, reason }`) on error,
 *    rate-limit, unsupported CAPTCHA (`hCaptcha`), or when all solvers are disabled.
 */
export async function resolveRecaptchaOnPage(
  page: Page,
  options: ResolveRecaptchaOnPageOptions = {},
): Promise<ResolveRecaptchaOnPageResult> {
  const detection = await detectRecaptchaV2OnPage(page);
  if (!detection.present) {
    if (detection.unsupportedCaptcha) {
      return {
        attempted: false,
        solved: false,
        reason: `Unsupported CAPTCHA type detected (${detection.unsupportedCaptcha}); failing closed.`,
      };
    }
    return { attempted: false, solved: false };
  }

  const solver = options.solver;
  const allowLocalInPage =
    options.allowLocalInPage ?? (solver === undefined || solver.transport === "builtin");

  // 1. External self-hosted FOSS sidecar when explicitly configured
  if (solver && solver.transport === "recaptcha-sidecar" && detection.sitekey) {
    try {
      const result = await solver.solve(
        detection.sitekey,
        page.url(),
        options.timeoutMs ? Math.ceil(options.timeoutMs / 1000) : undefined,
      );
      const injected = await injectRecaptchaTokenOnPage(page, result.token);
      if (injected) {
        return {
          attempted: true,
          solved: true,
          transport: "recaptcha-sidecar",
          token: result.token,
        };
      }
    } catch (err) {
      if (!allowLocalInPage) {
        return {
          attempted: true,
          solved: false,
          transport: "recaptcha-sidecar",
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  // 2. Local in-page ONNX solver
  if (allowLocalInPage) {
    const localResult = await solveRecaptchaV2InPage(page, options);
    if (localResult.solved && localResult.token) {
      return {
        attempted: true,
        solved: true,
        transport: "builtin",
        token: localResult.token,
      };
    }
    return {
      attempted: true,
      solved: false,
      transport: "builtin",
      ...(localResult.reason ? { reason: localResult.reason } : {}),
      ...(localResult.rateLimited ? { rateLimited: true } : {}),
    };
  }

  return {
    attempted: true,
    solved: false,
    reason: "No reCAPTCHA v2 solver enabled or configured; failing closed.",
  };
}
