import { createHash, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { readAppEnv, resolveDefaultDataDir } from "./env.js";

/**
 * Exact 14-class index ordering of the AGPL-3.0 YOLOv8s-cls reCAPTCHA v2 tile
 * classifier (`VeyraAgent/recaptcha_cls_s.onnx`, trained on 57k reCAPTCHA tiles).
 */
export const RECAPTCHA_ONNX_CLASSES = [
  "bicycle",
  "bridge",
  "bus",
  "car",
  "chimney",
  "crosswalk",
  "hydrant",
  "motorcycle",
  "mountain",
  "other",
  "palm",
  "stair",
  "tractor",
  "traffic light",
] as const;

export const DEFAULT_RECAPTCHA_MODEL_FILENAME = "recaptcha_cls_s.onnx";
export const DEFAULT_RECAPTCHA_MODEL_IMG_SIZE = 224;
export const DEFAULT_RECAPTCHA_MODEL_SHA256 =
  "164a4935030fe88cb6b7d56abe06b6572d1a85a7fcbecc4a7edeff4b166d987d";
export const DEFAULT_RECAPTCHA_MODEL_URL =
  "https://huggingface.co/VeyraAgent/cf-solver-models/resolve/main/solvers/recaptcha/models/recaptcha_cls_s.onnx";
export const CONTAINER_RECAPTCHA_MODEL_PATH = "/app/models/recaptcha_cls_s.onnx";

/**
 * Ordered longest/most-specific-first mapping from reCAPTCHA v2 prompt text
 * fragments to class index lists in `RECAPTCHA_ONNX_CLASSES`.
 */
const RECAPTCHA_PHRASE_TO_CLASS_IDS: ReadonlyArray<readonly [string, readonly number[]]> = [
  ["fire hydrant", [6]],
  ["traffic light", [13]],
  ["traffic signal", [13]],
  ["stoplight", [13]],
  ["palm tree", [10]],
  ["pedestrian crossing", [5]],
  ["cross walk", [5]],
  ["crosswalk", [5]],
  ["motorcycle", [7]],
  ["motorbike", [7]],
  ["bicycle", [0]],
  ["bike", [0]],
  ["hydrant", [6]],
  ["bridge", [1]],
  ["chimney", [4]],
  ["mountain", [8]],
  ["hill", [8]],
  ["stair", [11]],
  ["tractor", [12]],
  ["palm", [10]],
  ["bus", [2]],
  ["car", [3]],
  ["automobile", [3]],
  ["vehicle", [2, 3, 7]],
];

const SHA256_HEX_PATTERN = /^[a-f0-9]{64}$/i;
const MAX_MODEL_DOWNLOAD_BYTES = 80 * 1024 * 1024; // 80 MB safety ceiling

export class RecaptchaModelError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RecaptchaModelError";
  }
}

export interface RecaptchaTileSelectionOptions {
  /** Minimum probability when the top-1 class itself is in `targetClassIds`. */
  top1Threshold?: number;
  /** Minimum target-class probability even when another class narrowly leads. */
  directTargetThreshold?: number;
}

export interface RecaptchaModelEnsureOptions {
  env?: Record<string, string | undefined>;
  dataDir?: string;
  containerModelPath?: string;
  modelUrl?: string;
  expectedSha256?: string;
  fetchImpl?: typeof fetch;
  downloadTimeoutMs?: number;
}

export interface RecaptchaOnnxRuntimeSession {
  readonly inputNames: readonly string[];
  readonly outputNames: readonly string[];
  run(
    feeds: Record<string, unknown>,
  ): Promise<Record<string, { data: ArrayLike<number>; dims?: readonly number[] }>>;
}

export interface RecaptchaOnnxSession {
  readonly modelPath: string;
  readonly imgSize: number;
  readonly supportsBatch: boolean;
  classifyTiles(tilesRgb: readonly (ArrayLike<number> | null)[]): Promise<(number[] | null)[]>;
}

/**
 * Maps a Google reCAPTCHA v2 challenge instruction string (e.g.,
 * `"Select all images with fire hydrants"`, `"crosswalks"`, `"traffic lights"`)
 * to the matching class indices in `RECAPTCHA_ONNX_CLASSES`.
 */
export function resolveRecaptchaTargetClasses(promptText: string): number[] {
  const normalized = promptText.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return [];
  for (const [phrase, classIds] of RECAPTCHA_PHRASE_TO_CLASS_IDS) {
    if (normalized.includes(phrase)) {
      return [...classIds];
    }
  }
  return [];
}

/**
 * Ensures model output values represent valid probabilities summing to ~1.0.
 * If the model already ends with Softmax (values in [0, 1] summing to ~1),
 * values are returned unchanged; otherwise a numerically stable softmax is applied.
 */
export function normalizeClassProbabilities(raw: ArrayLike<number>): number[] {
  const n = raw.length;
  if (n === 0) return [];
  let sum = 0;
  let allUnitRange = true;
  for (let i = 0; i < n; i++) {
    const v = Number(raw[i]);
    if (!Number.isFinite(v)) return new Array<number>(n).fill(0);
    if (v < -1e-4 || v > 1 + 1e-4) allUnitRange = false;
    sum += v;
  }
  if (allUnitRange && Math.abs(sum - 1) <= 0.02) {
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      out[i] = Math.max(0, Math.min(1, Number(raw[i])));
    }
    return out;
  }

  let maxVal = -Infinity;
  for (let i = 0; i < n; i++) {
    const v = Number(raw[i]);
    if (v > maxVal) maxVal = v;
  }
  const exps = new Array<number>(n);
  let expSum = 0;
  for (let i = 0; i < n; i++) {
    const e = Math.exp(Number(raw[i]) - maxVal);
    exps[i] = e;
    expSum += e;
  }
  if (expSum <= 0 || !Number.isFinite(expSum)) {
    return new Array<number>(n).fill(0);
  }
  for (let i = 0; i < n; i++) {
    exps[i] = exps[i]! / expSum;
  }
  return exps;
}

/**
 * Converts a flat RGB (3 bytes/px) or RGBA (4 bytes/px) byte array of a square
 * `size × size` tile into an NCHW `[3, size, size]` Float32Array scaled to `[0, 1]`.
 */
export function rgbBytesToNchwFloat32(
  pixels: ArrayLike<number>,
  size: number,
  channels: 3 | 4 = 3,
): Float32Array {
  if (!Number.isInteger(size) || size <= 0) {
    throw new RecaptchaModelError(`Invalid tile size: ${String(size)}`);
  }
  const area = size * size;
  const expectedLength = area * channels;
  if (pixels.length < expectedLength) {
    throw new RecaptchaModelError(
      `Tile pixel buffer too short: expected at least ${expectedLength} bytes, got ${pixels.length}.`,
    );
  }
  const out = new Float32Array(3 * area);
  const gOffset = area;
  const bOffset = area * 2;
  for (let i = 0; i < area; i++) {
    const base = i * channels;
    out[i] = (Number(pixels[base]) || 0) / 255.0;
    out[gOffset + i] = (Number(pixels[base + 1]) || 0) / 255.0;
    out[bOffset + i] = (Number(pixels[base + 2]) || 0) / 255.0;
  }
  return out;
}

/**
 * Deterministically picks tile indices whose probability vector matches one of
 * `targetClassIds` under conservative dual thresholds tuned empirically against
 * live Google reCAPTCHA v2 3×3 grids.
 */
export function selectMatchingTileIndices(
  tileProbs: readonly (readonly number[] | null)[],
  targetClassIds: readonly number[],
  options: RecaptchaTileSelectionOptions = {},
): number[] {
  if (targetClassIds.length === 0) return [];
  const top1Threshold = options.top1Threshold ?? 0.30;
  const directTargetThreshold = options.directTargetThreshold ?? 0.38;
  const targetSet = new Set(targetClassIds);
  const matches: number[] = [];

  for (let tileIdx = 0; tileIdx < tileProbs.length; tileIdx++) {
    const rawProbs = tileProbs[tileIdx];
    if (!rawProbs || rawProbs.length === 0) continue;
    const probs = normalizeClassProbabilities(rawProbs);

    let bestClassIdx = 0;
    let bestClassProb = probs[0] ?? 0;
    for (let c = 1; c < probs.length; c++) {
      const p = probs[c] ?? 0;
      if (p > bestClassProb) {
        bestClassProb = p;
        bestClassIdx = c;
      }
    }

    let maxTargetProb = 0;
    for (const id of targetClassIds) {
      const p = probs[id] ?? 0;
      if (p > maxTargetProb) maxTargetProb = p;
    }

    const isTop1Match = targetSet.has(bestClassIdx) && bestClassProb >= top1Threshold;
    const isDirectMatch = maxTargetProb >= directTargetThreshold;
    if (isTop1Match || isDirectMatch) {
      matches.push(tileIdx);
    }
  }

  return matches;
}

/** Computes lowercase hex SHA-256 of a local file via streaming read. */
export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise<string>((resolveHash, rejectHash) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", (err) => rejectHash(err));
    stream.on("end", () => resolveHash(hash.digest("hex")));
  });
}

function isAutoDownloadDisabled(env: Record<string, string | undefined>): boolean {
  const raw = readAppEnv("RECAPTCHA_AUTO_DOWNLOAD", env)?.trim().toLowerCase();
  return raw === "0" || raw === "false" || raw === "no" || raw === "off";
}

async function verifyModelFileHash(filePath: string, expectedSha256: string, label: string): Promise<void> {
  const actual = (await computeFileSha256(filePath)).toLowerCase();
  const expected = expectedSha256.trim().toLowerCase();
  if (actual !== expected) {
    throw new RecaptchaModelError(
      `${label} failed SHA-256 verification (expected ${expected.slice(0, 12)}..., got ${actual.slice(0, 12)}...).`,
    );
  }
}

/**
 * Resolves and verifies the local ONNX reCAPTCHA v2 classifier file:
 * 1. Explicit `ABROGARE_RECAPTCHA_MODEL_PATH` / `OPTOUTOS_RECAPTCHA_MODEL_PATH`
 *    (fails closed if unreadable; verifies `ABROGARE_RECAPTCHA_MODEL_SHA256` if set).
 * 2. Pre-baked container model at `/app/models/recaptcha_cls_s.onnx` (SHA-256 verified).
 * 3. Cached `<dataDir>/models/recaptcha_cls_s.onnx` (SHA-256 verified; downloads once
 *    over HTTPS unless `ABROGARE_RECAPTCHA_AUTO_DOWNLOAD=0`, verifying SHA-256 before
 *    atomic rename and deleting corrupt downloads immediately).
 */
export async function ensureRecaptchaModel(
  options: RecaptchaModelEnsureOptions = {},
): Promise<string> {
  const env = options.env ?? process.env;
  const expectedDefaultSha = (options.expectedSha256 ?? DEFAULT_RECAPTCHA_MODEL_SHA256).toLowerCase();

  // 1. Explicit operator model path override
  const explicitPath = readAppEnv("RECAPTCHA_MODEL_PATH", env)?.trim();
  if (explicitPath) {
    const resolvedExplicit = resolve(explicitPath);
    if (!existsSync(resolvedExplicit)) {
      throw new RecaptchaModelError(
        `Configured ABROGARE_RECAPTCHA_MODEL_PATH does not exist: ${resolvedExplicit}`,
      );
    }
    const explicitSha = readAppEnv("RECAPTCHA_MODEL_SHA256", env)?.trim();
    if (explicitSha) {
      if (!SHA256_HEX_PATTERN.test(explicitSha)) {
        throw new RecaptchaModelError(
          "ABROGARE_RECAPTCHA_MODEL_SHA256 must be a valid 64-character hex SHA-256 digest.",
        );
      }
      await verifyModelFileHash(resolvedExplicit, explicitSha, "Configured reCAPTCHA ONNX model");
    } else if (resolvedExplicit.endsWith(DEFAULT_RECAPTCHA_MODEL_FILENAME)) {
      // Default pinned filename is always integrity-checked even when referenced via env path.
      await verifyModelFileHash(resolvedExplicit, expectedDefaultSha, "Pre-baked reCAPTCHA ONNX model");
    }
    return resolvedExplicit;
  }

  // 2. Pre-baked container asset (zero runtime egress inside Docker)
  const containerPath = options.containerModelPath ?? CONTAINER_RECAPTCHA_MODEL_PATH;
  if (existsSync(containerPath)) {
    await verifyModelFileHash(containerPath, expectedDefaultSha, "Container reCAPTCHA ONNX model");
    return containerPath;
  }

  // 3. Cached user-data model path
  const dataDir =
    options.dataDir ??
    readAppEnv("DATA_DIR", env)?.trim() ??
    resolveDefaultDataDir();
  const cachedPath = join(dataDir, "models", DEFAULT_RECAPTCHA_MODEL_FILENAME);
  if (existsSync(cachedPath)) {
    await verifyModelFileHash(cachedPath, expectedDefaultSha, "Cached reCAPTCHA ONNX model");
    return cachedPath;
  }

  if (isAutoDownloadDisabled(env)) {
    throw new RecaptchaModelError(
      `Local reCAPTCHA ONNX model not found at ${cachedPath} and ABROGARE_RECAPTCHA_AUTO_DOWNLOAD is disabled.`,
    );
  }

  const downloadUrl = options.modelUrl ?? DEFAULT_RECAPTCHA_MODEL_URL;
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(downloadUrl);
  } catch {
    throw new RecaptchaModelError("Invalid reCAPTCHA ONNX model download URL.");
  }
  if (parsedUrl.protocol !== "https:") {
    throw new RecaptchaModelError("reCAPTCHA ONNX model download URL must use HTTPS.");
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = Math.max(5_000, options.downloadTimeoutMs ?? 90_000);
  await mkdir(dirname(cachedPath), { recursive: true });
  const tempPath = `${cachedPath}.tmp.${process.pid}.${Date.now()}`;

  try {
    const res = await fetchFn(parsedUrl.toString(), {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new RecaptchaModelError(
        `Failed to download reCAPTCHA ONNX model from ${parsedUrl.hostname} (HTTP ${res.status}).`,
      );
    }
    const contentLengthHeader = res.headers.get("content-length");
    if (contentLengthHeader) {
      const declaredSize = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(declaredSize) && declaredSize > MAX_MODEL_DOWNLOAD_BYTES) {
        throw new RecaptchaModelError(
          `reCAPTCHA ONNX model download exceeds size safety cap (${declaredSize} bytes).`,
        );
      }
    }
    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_MODEL_DOWNLOAD_BYTES) {
      throw new RecaptchaModelError(
        `Unexpected reCAPTCHA ONNX model payload size (${arrayBuf.byteLength} bytes).`,
      );
    }

    const bytes = new Uint8Array(arrayBuf);
    const actualDigest = createHash("sha256").update(bytes).digest();
    const expectedDigest = Buffer.from(expectedDefaultSha, "hex");
    if (
      actualDigest.length !== expectedDigest.length ||
      !timingSafeEqual(actualDigest, expectedDigest)
    ) {
      const actualHash = actualDigest.toString("hex");
      throw new RecaptchaModelError(
        `Downloaded reCAPTCHA ONNX model failed SHA-256 verification (expected ${expectedDefaultSha.slice(0, 12)}..., got ${actualHash.slice(0, 12)}...).`,
      );
    }

    // Write cryptographically verified model bytes exclusively (`wx` = O_CREAT|O_EXCL)
    // to prevent symlink TOCTOU races before atomic rename into the cache directory.
    const fh = await open(tempPath, "wx", 0o600);
    try {
      await fh.write(bytes, 0, bytes.byteLength, 0);
    } finally {
      await fh.close();
    }
    await rename(tempPath, cachedPath);
    return cachedPath;
  } catch (err) {
    await unlink(tempPath).catch(() => {});
    if (err instanceof RecaptchaModelError) throw err;
    throw new RecaptchaModelError(
      `Failed to fetch local reCAPTCHA ONNX model from ${parsedUrl.hostname}.`,
      { cause: err },
    );
  }
}

const sessionCache = new Map<string, Promise<RecaptchaOnnxSession>>();

/** Clears the in-process ONNX session cache (for unit tests). */
export function resetRecaptchaOnnxCacheForTesting(): void {
  sessionCache.clear();
}

/**
 * Loads (and caches by resolved file path) the local `onnxruntime-node` CPU
 * inference session for reCAPTCHA v2 tile classification.
 */
export async function loadRecaptchaOnnxSession(
  options: RecaptchaModelEnsureOptions = {},
): Promise<RecaptchaOnnxSession> {
  const modelPath = await ensureRecaptchaModel(options);
  const cached = sessionCache.get(modelPath);
  if (cached) return cached;

  const pending = (async (): Promise<RecaptchaOnnxSession> => {
    const ort = await import("onnxruntime-node");
    const session = await ort.InferenceSession.create(modelPath, {
      executionProviders: ["cpu"],
      intraOpNumThreads: 2,
      interOpNumThreads: 1,
    });

    const inputName = session.inputNames[0];
    const outputName = session.outputNames[0];
    if (!inputName || !outputName) {
      throw new RecaptchaModelError("Loaded ONNX model is missing input/output tensor metadata.");
    }

    // Detect fixed vs dynamic input dimensions cleanly from ONNX metadata.
    const meta = (
      session as unknown as {
        inputMetadata?: ReadonlyArray<{ shape?: readonly (number | string)[] }>;
      }
    ).inputMetadata?.[0];
    const shape = meta?.shape;
    const rawBatchDim = shape?.[0];
    const rawHeightDim = shape?.[2];
    const imgSize =
      typeof rawHeightDim === "number" && rawHeightDim >= 64 && rawHeightDim <= 512
        ? rawHeightDim
        : DEFAULT_RECAPTCHA_MODEL_IMG_SIZE;
    const supportsBatch = typeof rawBatchDim !== "number" || rawBatchDim !== 1;

    return {
      modelPath,
      imgSize,
      supportsBatch,
      async classifyTiles(
        tilesRgb: readonly (ArrayLike<number> | null)[],
      ): Promise<(number[] | null)[]> {
        const results: (number[] | null)[] = new Array(tilesRgb.length).fill(null);
        const validEntries: Array<{ idx: number; tensorData: Float32Array }> = [];
        for (let i = 0; i < tilesRgb.length; i++) {
          const pixels = tilesRgb[i];
          if (!pixels) continue;
          validEntries.push({ idx: i, tensorData: rgbBytesToNchwFloat32(pixels, imgSize, 3) });
        }
        if (validEntries.length === 0) return results;

        const singleLength = 3 * imgSize * imgSize;
        if (supportsBatch && validEntries.length > 1) {
          const batchBuffer = new Float32Array(validEntries.length * singleLength);
          for (let b = 0; b < validEntries.length; b++) {
            batchBuffer.set(validEntries[b]!.tensorData, b * singleLength);
          }
          const tensor = new ort.Tensor("float32", batchBuffer, [
            validEntries.length,
            3,
            imgSize,
            imgSize,
          ]);
          const outputMap = await session.run({ [inputName]: tensor });
          const outTensor = outputMap[outputName];
          if (!outTensor) {
            throw new RecaptchaModelError("ONNX inference returned no output tensor.");
          }
          const flat = outTensor.data as ArrayLike<number>;
          const numClasses = Math.floor(flat.length / validEntries.length);
          for (let b = 0; b < validEntries.length; b++) {
            const slice = new Array<number>(numClasses);
            const offset = b * numClasses;
            for (let c = 0; c < numClasses; c++) {
              slice[c] = Number(flat[offset + c] ?? 0);
            }
            results[validEntries[b]!.idx] = normalizeClassProbabilities(slice);
          }
          return results;
        }

        // Fixed batch=1 (or single tile) path
        for (const entry of validEntries) {
          const tensor = new ort.Tensor("float32", entry.tensorData, [1, 3, imgSize, imgSize]);
          const outputMap = await session.run({ [inputName]: tensor });
          const outTensor = outputMap[outputName];
          if (!outTensor) {
            throw new RecaptchaModelError("ONNX inference returned no output tensor.");
          }
          results[entry.idx] = normalizeClassProbabilities(outTensor.data as ArrayLike<number>);
        }
        return results;
      },
    };
  })();

  sessionCache.set(modelPath, pending);
  pending.catch(() => {
    sessionCache.delete(modelPath);
  });
  return pending;
}
