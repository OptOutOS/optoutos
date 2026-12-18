import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { z } from "zod";

/** Maximum raw proof payload size (2 MiB) to keep encrypted vaults bounded. */
export const MAX_PROOF_ARTIFACT_BYTES = 2 * 1024 * 1024;

const ALGORITHM = "aes-256-gcm";
const KEY_LENGTH = 32;
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export const ProofArtifactKindSchema = z.enum([
  "before_removal",
  "after_verified_gone",
  "reappearance_proof",
]);

export type ProofArtifactKind = z.infer<typeof ProofArtifactKindSchema>;

export const ProofArtifactMimeSchema = z.enum([
  "image/png",
  "image/jpeg",
  "text/plain",
  "application/json",
]);

export type ProofArtifactMime = z.infer<typeof ProofArtifactMimeSchema>;

export const EncryptedProofArtifactSchema = z.object({
  schemaVersion: z.literal(1),
  personId: z.string().uuid(),
  brokerId: z.string().trim().min(1).max(80),
  kind: ProofArtifactKindSchema,
  mimeType: ProofArtifactMimeSchema,
  capturedAt: z.string().datetime(),
  byteLength: z.number().int().positive().max(MAX_PROOF_ARTIFACT_BYTES),
  /** SHA-256 hex digest of the raw unencrypted proof bytes (zero PII). */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  iv: z.string().min(1),
  authTag: z.string().min(1),
  ciphertext: z.string().min(1),
});

export type EncryptedProofArtifact = z.infer<typeof EncryptedProofArtifactSchema>;

export interface CreateEncryptedProofInput {
  personId: string;
  brokerId: string;
  kind: ProofArtifactKind;
  mimeType: ProofArtifactMime;
  payload: Buffer;
  key: Buffer;
  capturedAt?: string;
}

function buildArtifactAad(personId: string, brokerId: string, kind: ProofArtifactKind): Buffer {
  return Buffer.from(`abrogare:proof:v1:${personId}:${brokerId}:${kind}`, "utf-8");
}

export function computeSha256Hex(payload: Buffer): string {
  return createHash("sha256").update(payload).digest("hex");
}

/**
 * Encrypts a before/after removal proof buffer (e.g., Playwright screenshot PNG
 * or redacted match proof) with AES-256-GCM and AAD bound to
 * `(personId, brokerId, kind)` so ciphertext cannot be swapped across people,
 * brokers, or evidence types.
 */
export function encryptProofArtifact(input: CreateEncryptedProofInput): EncryptedProofArtifact {
  if (input.key.length !== KEY_LENGTH) {
    throw new Error(`Encryption key must be ${KEY_LENGTH} bytes, got ${input.key.length}`);
  }
  if (!Buffer.isBuffer(input.payload) || input.payload.length === 0) {
    throw new Error("Proof payload must be a non-empty Buffer.");
  }
  if (input.payload.length > MAX_PROOF_ARTIFACT_BYTES) {
    throw new Error(
      `Proof payload (${input.payload.length} bytes) exceeds limit of ${MAX_PROOF_ARTIFACT_BYTES} bytes.`,
    );
  }

  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const sha256 = computeSha256Hex(input.payload);
  const iv = randomBytes(IV_LENGTH);
  const aad = buildArtifactAad(input.personId, input.brokerId, input.kind);

  const cipher = createCipheriv(ALGORITHM, input.key, iv, { authTagLength: AUTH_TAG_LENGTH });
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(input.payload), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return EncryptedProofArtifactSchema.parse({
    schemaVersion: 1,
    personId: input.personId,
    brokerId: input.brokerId,
    kind: input.kind,
    mimeType: input.mimeType,
    capturedAt,
    byteLength: input.payload.length,
    sha256,
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  });
}

/**
 * Decrypts an `EncryptedProofArtifact` and verifies both the AES-256-GCM AAD
 * authentication tag and the raw payload's SHA-256 digest. Fails closed on any
 * tampering, key mismatch, or metadata substitution.
 */
export function decryptProofArtifact(
  artifact: EncryptedProofArtifact,
  key: Buffer,
): Buffer {
  if (key.length !== KEY_LENGTH) {
    throw new Error(`Decryption key must be ${KEY_LENGTH} bytes, got ${key.length}`);
  }

  const parsed = EncryptedProofArtifactSchema.parse(artifact);
  const iv = Buffer.from(parsed.iv, "base64");
  const authTag = Buffer.from(parsed.authTag, "base64");
  const ciphertext = Buffer.from(parsed.ciphertext, "base64");

  if (iv.length !== IV_LENGTH) {
    throw new Error(`Invalid GCM IV length: expected ${IV_LENGTH}, got ${iv.length}`);
  }
  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error(`Invalid GCM auth tag length: expected ${AUTH_TAG_LENGTH}, got ${authTag.length}`);
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAAD(buildArtifactAad(parsed.personId, parsed.brokerId, parsed.kind));
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  if (plaintext.length !== parsed.byteLength) {
    throw new Error("Decrypted proof byte length does not match envelope metadata.");
  }
  const actualSha = computeSha256Hex(plaintext);
  if (actualSha !== parsed.sha256) {
    throw new Error("Decrypted proof SHA-256 integrity verification failed.");
  }
  return plaintext;
}
