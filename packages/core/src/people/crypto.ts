import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCallback } from "node:crypto";

export interface ScryptKdfParams {
  algorithm: "scrypt";
  N: number;
  r: number;
  p: number;
}

/**
 * Legacy v1 scrypt parameters (2^14 = 16 MiB) preserved solely so existing
 * encrypted household stores without a `kdf` metadata field decrypt cleanly
 * and upgrade transparently on next save.
 */
export const LEGACY_SCRYPT_PARAMS: Readonly<ScryptKdfParams> = {
  algorithm: "scrypt",
  N: 16384,
  r: 8,
  p: 1,
};

/**
 * Default OWASP / DISA ASD STIG V-222543 memory-hard scrypt parameters
 * (N=32768, r=8, p=1 => 32 MiB RAM per key derivation).
 */
export const DEFAULT_SCRYPT_PARAMS: Readonly<ScryptKdfParams> = {
  algorithm: "scrypt",
  N: 32768,
  r: 8,
  p: 1,
};

const ALGORITHM = "aes-256-gcm";
const KEY_LENGTH = 32; // AES-256
const IV_LENGTH = 12; // recommended for GCM
const AUTH_TAG_LENGTH = 16; // full 128-bit GCM authentication tag (NIST SP 800-38D)
const SCRYPT_MAXMEM = 128 * 1024 * 1024; // 128 MiB cap (safely above 32 MiB N=32768)

/**
 * Derives a 32-byte AES-256 key from a user passphrase and a stored salt,
 * using scrypt (memory-hard, resists GPU/ASIC brute force better than
 * PBKDF2). Defaults to DEFAULT_SCRYPT_PARAMS (N=32768); callers loading
 * legacy v1 envelopes pass LEGACY_SCRYPT_PARAMS (N=16384).
 */
export async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Buffer,
  params: Readonly<ScryptKdfParams> = DEFAULT_SCRYPT_PARAMS,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(
      passphrase,
      salt,
      KEY_LENGTH,
      { N: params.N, r: params.r, p: params.p, maxmem: SCRYPT_MAXMEM },
      (err, derivedKey) => {
        if (err) reject(err);
        else resolve(derivedKey);
      },
    );
  });
}

export interface EncryptedEnvelope {
  /** AES-256-GCM ciphertext, base64-encoded. */
  ciphertext: string;
  /** Initialization vector, base64-encoded. */
  iv: string;
  /** GCM authentication tag, base64-encoded — detects any tampering. */
  authTag: string;
}

/**
 * Encrypts an arbitrary JSON-serializable value with AES-256-GCM under the
 * given key. A fresh random IV is generated per call — never reuse an IV
 * with the same key (this is why encrypting the same plaintext twice
 * produces different ciphertext).
 */
export function encryptJson(value: unknown, key: Buffer): EncryptedEnvelope {
  if (key.length !== KEY_LENGTH) {
    throw new Error(`Encryption key must be ${KEY_LENGTH} bytes, got ${key.length}`);
  }

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  const plaintext = Buffer.from(JSON.stringify(value), "utf-8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
  };
}

/**
 * Decrypts an envelope produced by encryptJson(). Throws (does not silently
 * return garbage) if the key is wrong or the ciphertext/authTag has been
 * tampered with — AES-GCM's authentication tag makes this a genuine
 * integrity check, not just a decode step.
 */
export function decryptJson<T = unknown>(envelope: EncryptedEnvelope, key: Buffer): T {
  if (key.length !== KEY_LENGTH) {
    throw new Error(`Decryption key must be ${KEY_LENGTH} bytes, got ${key.length}`);
  }

  const iv = Buffer.from(envelope.iv, "base64");
  const authTag = Buffer.from(envelope.authTag, "base64");
  const ciphertext = Buffer.from(envelope.ciphertext, "base64");
  if (iv.length !== IV_LENGTH) {
    throw new Error(`Invalid GCM IV length: expected ${IV_LENGTH} bytes, got ${iv.length}`);
  }
  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error(`Invalid GCM auth tag length: expected ${AUTH_TAG_LENGTH} bytes, got ${authTag.length}`);
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString("utf-8")) as T;
}
