import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  DEFAULT_SCRYPT_PARAMS,
  decryptJson,
  deriveKeyFromPassphrase,
  encryptJson,
} from "../people/crypto.js";
import { HouseholdSchema, type Household } from "../people/types.js";

/** Minimum passphrase length for portable encrypted vault backups. */
export const MIN_BACKUP_PASSPHRASE_LENGTH = 12;

/** Maximum raw backup file size accepted on import (10 MiB). */
export const MAX_BACKUP_FILE_BYTES = 10 * 1024 * 1024;

export const EncryptedVaultBackupSchema = z.object({
  format: z.literal("abrogare-vault-backup"),
  schemaVersion: z.literal(1),
  exportedAt: z.string().datetime(),
  /** Strictly non-PII structural counts for quick pre-restore inspection. */
  summary: z.object({
    peopleCount: z.number().int().nonnegative(),
    relationshipsCount: z.number().int().nonnegative(),
    customBrokersCount: z.number().int().nonnegative(),
    excludedBrokersCount: z.number().int().nonnegative(),
  }),
  kdf: z.object({
    algorithm: z.literal("scrypt"),
    N: z.number().int().min(16384),
    r: z.number().int().min(1),
    p: z.number().int().min(1),
    salt: z.string().min(16),
  }),
  /** SHA-256 hex digest of the canonical plaintext household JSON for integrity verification. */
  plaintextSha256: z.string().regex(/^[0-9a-f]{64}$/),
  cipher: z.object({
    algorithm: z.literal("aes-256-gcm"),
    iv: z.string().min(1),
    authTag: z.string().min(1),
    ciphertext: z.string().min(1),
  }),
});

export type EncryptedVaultBackup = z.infer<typeof EncryptedVaultBackupSchema>;

export interface RestoredVaultBackup {
  exportedAt: string;
  summary: EncryptedVaultBackup["summary"];
  household: Household;
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf-8").digest("hex");
}

/**
 * Exports a portable, password-encrypted household backup bundle using OWASP
 * scrypt (`N=32768, r=8, p=1`), a fresh random 32-byte salt, AES-256-GCM, and
 * a SHA-256 plaintext integrity digest. Zero plaintext PII appears anywhere in
 * the exported JSON envelope.
 */
export async function exportEncryptedVaultBackup(
  household: Household,
  passphrase: string,
  options?: { now?: Date },
): Promise<EncryptedVaultBackup> {
  if (typeof passphrase !== "string" || passphrase.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(
      `Backup passphrase must be at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters long.`,
    );
  }

  const validated = HouseholdSchema.parse(household);
  const canonicalJson = JSON.stringify(validated);
  const plaintextSha256 = sha256Hex(canonicalJson);
  const salt = randomBytes(32);
  const key = await deriveKeyFromPassphrase(passphrase, salt, DEFAULT_SCRYPT_PARAMS);

  try {
    const encrypted = encryptJson(validated, key);
    const exportedAt = (options?.now ?? new Date()).toISOString();
    return EncryptedVaultBackupSchema.parse({
      format: "abrogare-vault-backup",
      schemaVersion: 1,
      exportedAt,
      summary: {
        peopleCount: validated.people.length,
        relationshipsCount: validated.relationships.length,
        customBrokersCount: validated.customBrokers?.length ?? 0,
        excludedBrokersCount: validated.excludedBrokers?.length ?? 0,
      },
      kdf: {
        algorithm: "scrypt",
        N: DEFAULT_SCRYPT_PARAMS.N,
        r: DEFAULT_SCRYPT_PARAMS.r,
        p: DEFAULT_SCRYPT_PARAMS.p,
        salt: salt.toString("base64"),
      },
      plaintextSha256,
      cipher: {
        algorithm: "aes-256-gcm",
        iv: encrypted.iv,
        authTag: encrypted.authTag,
        ciphertext: encrypted.ciphertext,
      },
    });
  } finally {
    key.fill(0);
  }
}

/**
 * Validates and decrypts a portable `abrogare-vault-backup` v1 JSON payload,
 * failing closed on oversized files, malformed envelopes, wrong passphrases,
 * GCM auth-tag tampering, SHA-256 mismatch, or invalid `HouseholdSchema`.
 */
export async function importEncryptedVaultBackup(
  rawJson: string,
  passphrase: string,
): Promise<RestoredVaultBackup> {
  if (typeof rawJson !== "string" || rawJson.length === 0) {
    throw new Error("Backup payload is empty.");
  }
  const byteLength = Buffer.byteLength(rawJson, "utf-8");
  if (byteLength > MAX_BACKUP_FILE_BYTES) {
    throw new Error(
      `Backup payload (${byteLength} bytes) exceeds maximum limit of ${MAX_BACKUP_FILE_BYTES} bytes.`,
    );
  }
  if (!rawJson.trim()) {
    throw new Error("Backup payload is empty.");
  }
  if (typeof passphrase !== "string" || passphrase.length === 0) {
    throw new Error("Backup passphrase is required.");
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJson);
  } catch {
    throw new Error("Backup file is not valid JSON.");
  }

  const envelope = EncryptedVaultBackupSchema.parse(parsedJson);
  const salt = Buffer.from(envelope.kdf.salt, "base64");
  if (salt.length < 16) {
    throw new Error("Backup KDF salt is too short.");
  }

  const key = await deriveKeyFromPassphrase(passphrase, salt, {
    algorithm: "scrypt",
    N: envelope.kdf.N,
    r: envelope.kdf.r,
    p: envelope.kdf.p,
  });

  try {
    const household = decryptJson<unknown>(
      {
        iv: envelope.cipher.iv,
        authTag: envelope.cipher.authTag,
        ciphertext: envelope.cipher.ciphertext,
      },
      key,
    );

    const validated = HouseholdSchema.parse(household);
    const actualSha = sha256Hex(JSON.stringify(validated));
    if (actualSha !== envelope.plaintextSha256) {
      throw new Error("Backup SHA-256 integrity verification failed.");
    }

    return {
      exportedAt: envelope.exportedAt,
      summary: envelope.summary,
      household: validated,
    };
  } finally {
    key.fill(0);
  }
}
