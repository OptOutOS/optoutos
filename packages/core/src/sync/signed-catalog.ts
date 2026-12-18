import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";

export const CATALOG_MANIFEST_FORMAT = "abrogare-catalog-manifest-v1" as const;

export interface CatalogManifestBody {
  format: typeof CATALOG_MANIFEST_FORMAT;
  /** Monotonic integer version (e.g. YYYYMMDDNN) used for anti-rollback enforcement. */
  version: number;
  publishedAt: string;
  minCoreVersion: string;
  tierACount: number;
  tierBCount: number;
  payloadSha256: string;
}

export interface SignedCatalogManifest {
  keyId: string;
  algorithm: "ed25519";
  manifest: CatalogManifestBody;
  /** Base64-encoded Ed25519 signature over canonicalizeJson(manifest). */
  signature: string;
}

/**
 * Deterministic canonical JSON serialization (sorted object keys, no whitespace)
 * so Ed25519 signatures and SHA-256 payload digests are reproducible across runtimes.
 */
export function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizeJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const pairs = keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`);
  return `{${pairs.join(",")}}`;
}

export function hashCanonicalPayload(payload: unknown): string {
  return createHash("sha256").update(canonicalizeJson(payload), "utf8").digest("hex");
}

export function signCatalogManifest(params: {
  version: number;
  publishedAt: string;
  minCoreVersion: string;
  tierACount: number;
  tierBCount: number;
  payload: unknown;
  keyId: string;
  privateKeyPem: string;
}): SignedCatalogManifest {
  if (!Number.isInteger(params.version) || params.version < 1) {
    throw new Error(`Catalog manifest version must be a positive integer, got ${params.version}`);
  }
  const manifest: CatalogManifestBody = {
    format: CATALOG_MANIFEST_FORMAT,
    version: params.version,
    publishedAt: params.publishedAt,
    minCoreVersion: params.minCoreVersion,
    tierACount: params.tierACount,
    tierBCount: params.tierBCount,
    payloadSha256: hashCanonicalPayload(params.payload),
  };

  const privateKey = createPrivateKey(params.privateKeyPem);
  const message = Buffer.from(canonicalizeJson(manifest), "utf8");
  const signature = sign(null, message, privateKey).toString("base64");

  return {
    keyId: params.keyId,
    algorithm: "ed25519",
    manifest,
    signature,
  };
}

/**
 * Fail-closed verifier for Ed25519 signed broker catalog update manifests.
 * Rejects untrusted key IDs, unsupported algorithms, signature tampering,
 * SHA-256 payload mismatch, and version rollbacks.
 */
export function verifySignedCatalogManifest(params: {
  signedManifest: SignedCatalogManifest;
  payload: unknown;
  trustedPublicKeys: Readonly<Record<string, string>>;
  currentVersion: number;
}): { valid: true; manifest: CatalogManifestBody; keyId: string } {
  const { signedManifest, payload, trustedPublicKeys, currentVersion } = params;
  if (!signedManifest || signedManifest.algorithm !== "ed25519") {
    throw new Error("Unsupported catalog manifest signature algorithm.");
  }
  if (!signedManifest.manifest || signedManifest.manifest.format !== CATALOG_MANIFEST_FORMAT) {
    throw new Error("Unsupported catalog manifest format.");
  }
  const pubPem = trustedPublicKeys[signedManifest.keyId];
  if (!pubPem) {
    throw new Error(`Untrusted catalog signing keyId: ${signedManifest.keyId}`);
  }

  const publicKey = createPublicKey(pubPem);
  const message = Buffer.from(canonicalizeJson(signedManifest.manifest), "utf8");
  const sigBytes = Buffer.from(signedManifest.signature, "base64");
  const sigValid = verify(null, message, publicKey, sigBytes);
  if (!sigValid) {
    throw new Error("Catalog manifest Ed25519 signature verification failed.");
  }

  if (!Number.isInteger(signedManifest.manifest.version) || signedManifest.manifest.version < currentVersion) {
    throw new Error(
      `Catalog manifest rollback rejected: version ${signedManifest.manifest.version} < currentVersion ${currentVersion}.`,
    );
  }

  const computedDigest = hashCanonicalPayload(payload);
  if (computedDigest !== signedManifest.manifest.payloadSha256) {
    throw new Error("Catalog payload SHA-256 digest does not match signed manifest.");
  }

  return {
    valid: true,
    manifest: signedManifest.manifest,
    keyId: signedManifest.keyId,
  };
}
