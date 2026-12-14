import {
  X509Certificate,
  generateKeyPairSync,
  randomBytes,
  sign as cryptoSign,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";

export type TlsMode = "auto" | "off";

export type TlsMaterial =
  | { enabled: false }
  | {
      enabled: true;
      source: "self-signed" | "custom";
      generated: boolean;
      cert: string;
      key: string;
      certPath: string;
      keyPath: string;
      fingerprint256: string;
      validTo: string;
    };

export interface ResolveTlsOptions {
  tlsMode: TlsMode;
  tlsDir: string;
  certPath?: string;
  keyPath?: string;
  sans?: string[];
}

const DEFAULT_SANS = ["localhost", "127.0.0.1", "::1"];
const CERT_LIFETIME_DAYS = 365;
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60 * 1000;

// --- Minimal RFC 5280 ASN.1 DER helpers (zero external dependencies) ---

function encodeLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len]);
  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content]);
}

function derSequence(...items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}

function derSet(...items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}

function derBoolean(value: boolean): Buffer {
  return derTag(0x01, Buffer.from([value ? 0xff : 0x00]));
}

function derInteger(raw: Buffer): Buffer {
  let start = 0;
  while (start < raw.length - 1 && raw[start] === 0) start++;
  let slice = raw.subarray(start);
  if ((slice[0] ?? 0) & 0x80) {
    slice = Buffer.concat([Buffer.from([0x00]), slice]);
  }
  return derTag(0x02, slice);
}

function derBitString(content: Buffer, unusedBits = 0): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([unusedBits]), content]));
}

function derOctetString(content: Buffer): Buffer {
  return derTag(0x04, content);
}

function derUtf8String(text: string): Buffer {
  return derTag(0x0c, Buffer.from(text, "utf8"));
}

function derOid(oid: string): Buffer {
  const parts = oid.split(".").map((p) => Number(p));
  if (parts.length < 2) throw new Error(`Invalid OID: ${oid}`);
  const out: number[] = [40 * parts[0]! + parts[1]!];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i]!;
    if (v === 0) {
      out.push(0);
      continue;
    }
    const chunk: number[] = [];
    while (v > 0) {
      chunk.unshift(v & 0x7f);
      v >>= 7;
    }
    for (let j = 0; j < chunk.length - 1; j++) {
      chunk[j] = (chunk[j] ?? 0) | 0x80;
    }
    out.push(...chunk);
  }
  return derTag(0x06, Buffer.from(out));
}

function derTime(date: Date): Buffer {
  const pad2 = (n: number): string => String(n).padStart(2, "0");
  const year = date.getUTCFullYear();
  const body =
    `${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`;
  if (year >= 1950 && year <= 2049) {
    return derTag(0x17, Buffer.from(`${pad2(year % 100)}${body}`, "ascii"));
  }
  return derTag(0x18, Buffer.from(`${year}${body}`, "ascii"));
}

function parseIpv4Bytes(ip: string): Buffer {
  const octets = ip.split(".").map((part) => Number(part));
  if (octets.length !== 4 || octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    throw new Error(`Invalid IPv4 SAN: "${ip}"`);
  }
  return Buffer.from(octets);
}

function parseIpv6Bytes(ip: string): Buffer {
  const normalized = ip.toLowerCase();
  const halves = normalized.split("::");
  if (halves.length > 2) throw new Error(`Invalid IPv6 SAN: "${ip}"`);

  const parseGroups = (half: string): number[] => {
    if (!half) return [];
    const tokens = half.split(":");
    const groups: number[] = [];
    for (const token of tokens) {
      if (token.includes(".")) {
        const v4 = parseIpv4Bytes(token);
        groups.push((v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!);
      } else {
        const val = Number.parseInt(token, 16);
        if (!Number.isInteger(val) || val < 0 || val > 0xffff) {
          throw new Error(`Invalid IPv6 SAN: "${ip}"`);
        }
        groups.push(val);
      }
    }
    return groups;
  };

  const left = parseGroups(halves[0] ?? "");
  const right = halves.length === 2 ? parseGroups(halves[1] ?? "") : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 0)) {
    throw new Error(`Invalid IPv6 SAN: "${ip}"`);
  }

  const all = [...left, ...new Array<number>(Math.max(0, missing)).fill(0), ...right];
  const buf = Buffer.alloc(16);
  for (let i = 0; i < 8; i++) {
    buf.writeUInt16BE(all[i] ?? 0, i * 2);
  }
  return buf;
}

function derGeneralName(san: string): Buffer {
  const family = isIP(san);
  if (family === 4) return derTag(0x87, parseIpv4Bytes(san));
  if (family === 6) return derTag(0x87, parseIpv6Bytes(san));
  return derTag(0x82, Buffer.from(san, "ascii"));
}

function derExtension(oid: string, critical: boolean, value: Buffer): Buffer {
  return critical
    ? derSequence(derOid(oid), derBoolean(true), derOctetString(value))
    : derSequence(derOid(oid), derOctetString(value));
}

function toPem(label: string, der: Buffer): string {
  const b64 = der.toString("base64");
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 64) {
    lines.push(b64.slice(i, i + 64));
  }
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

// --- Public API ---

export function collectTlsSans(input: {
  allowedOrigin?: string;
  extraSansRaw?: string;
}): string[] {
  const seen = new Set<string>(DEFAULT_SANS);

  if (input.allowedOrigin) {
    try {
      const host = new URL(input.allowedOrigin).hostname.replace(/^\[(.*)\]$/, "$1");
      if (host) seen.add(host);
    } catch {
      // Invalid allowedOrigin is rejected separately by parseAllowedOrigin.
    }
  }

  if (input.extraSansRaw) {
    for (const part of input.extraSansRaw.split(",")) {
      const trimmed = part.trim().replace(/^\[(.*)\]$/, "$1");
      if (trimmed) seen.add(trimmed);
    }
  }

  return Array.from(seen);
}

/**
 * Generates an RFC 5280 X.509 v3 self-signed ECDSA P-256 leaf certificate
 * valid for 365 days (within Chrome/Safari's 398-day leaf-cert cap).
 */
export function generateSelfSignedCertificate(sans: string[]): { cert: string; key: string } {
  const uniqueSans = Array.from(new Set(sans.length > 0 ? sans : DEFAULT_SANS));
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });

  const serialBytes = randomBytes(16);
  serialBytes[0] = (serialBytes[0] ?? 0) & 0x7f;
  if (serialBytes.every((b) => b === 0)) serialBytes[15] = 1;

  // ecdsa-with-SHA256 (1.2.840.10045.4.3.2) — no NULL parameters per RFC 5758
  const sigAlg = derSequence(derOid("1.2.840.10045.4.3.2"));

  // CN=OptOutOS Local Web UI
  const name = derSequence(
    derSet(derSequence(derOid("2.5.4.3"), derUtf8String("OptOutOS Local Web UI"))),
  );

  const now = Date.now();
  const notBefore = new Date(now - 5 * 60 * 1000);
  const notAfter = new Date(now + CERT_LIFETIME_DAYS * 24 * 60 * 60 * 1000);
  const validity = derSequence(derTime(notBefore), derTime(notAfter));

  const spki = publicKey.export({ type: "spki", format: "der" });

  const extensions = derSequence(
    // basicConstraints (critical): CA:FALSE
    derExtension("2.5.29.19", true, derSequence(derBoolean(false))),
    // keyUsage (critical): digitalSignature (bit 0 = 0x80, 7 unused bits)
    derExtension("2.5.29.15", true, derBitString(Buffer.from([0x80]), 7)),
    // extKeyUsage: id-kp-serverAuth
    derExtension("2.5.29.37", false, derSequence(derOid("1.3.6.1.5.5.7.3.1"))),
    // subjectAltName
    derExtension("2.5.29.17", false, derSequence(...uniqueSans.map(derGeneralName))),
  );

  const tbsCertificate = derSequence(
    // version [0] EXPLICIT INTEGER v3 (2)
    derTag(0xa0, derInteger(Buffer.from([2]))),
    derInteger(serialBytes),
    sigAlg,
    name,
    validity,
    name,
    spki,
    // extensions [3] EXPLICIT SEQUENCE
    derTag(0xa3, extensions),
  );

  const signature = cryptoSign("sha256", tbsCertificate, privateKey);
  const certDer = derSequence(tbsCertificate, sigAlg, derBitString(signature));

  const cert = toPem("CERTIFICATE", certDer);
  const key = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return { cert, key };
}

function certCoversAllSans(x509: X509Certificate, sans: string[]): boolean {
  for (const san of sans) {
    if (isIP(san) !== 0) {
      if (!x509.checkIP(san)) return false;
    } else {
      if (!x509.checkHost(san)) return false;
    }
  }
  return true;
}

/**
 * Resolves TLS certificate and private key material according to `tlsMode`:
 * - `off`: disables TLS (plaintext HTTP, for upstream TLS reverse proxies on loopback).
 * - `auto`: loads custom PEMs if OPTOUTOS_TLS_CERT + OPTOUTOS_TLS_KEY are provided;
 *   otherwise loads or auto-generates a persistent self-signed ECDSA P-256 certificate
 *   in `tlsDir`, automatically regenerating if expiring within 30 days or if new SANs
 *   were configured.
 */
export function resolveTlsMaterial(options: ResolveTlsOptions): TlsMaterial {
  if (options.tlsMode === "off") {
    return { enabled: false };
  }

  const hasCert = Boolean(options.certPath?.trim());
  const hasKey = Boolean(options.keyPath?.trim());
  if (hasCert !== hasKey) {
    throw new Error(
      hasCert
        ? "OPTOUTOS_TLS_CERT is set without OPTOUTOS_TLS_KEY. Provide both paths or neither."
        : "OPTOUTOS_TLS_KEY is set without OPTOUTOS_TLS_CERT. Provide both paths or neither.",
    );
  }

  if (hasCert && hasKey) {
    const certPath = options.certPath!.trim();
    const keyPath = options.keyPath!.trim();
    const cert = readFileSync(certPath, "utf8");
    const key = readFileSync(keyPath, "utf8");
    const x509 = new X509Certificate(cert);
    return {
      enabled: true,
      source: "custom",
      generated: false,
      cert,
      key,
      certPath,
      keyPath,
      fingerprint256: x509.fingerprint256,
      validTo: x509.validTo,
    };
  }

  const sans = options.sans && options.sans.length > 0 ? options.sans : DEFAULT_SANS;
  const certPath = join(options.tlsDir, "server.crt");
  const keyPath = join(options.tlsDir, "server.key");

  if (existsSync(certPath) && existsSync(keyPath)) {
    try {
      const cert = readFileSync(certPath, "utf8");
      const key = readFileSync(keyPath, "utf8");
      const x509 = new X509Certificate(cert);
      const expiresAt = Date.parse(x509.validTo);
      const stillFresh = Number.isFinite(expiresAt) && expiresAt - Date.now() > RENEW_BEFORE_MS;
      if (stillFresh && certCoversAllSans(x509, sans)) {
        return {
          enabled: true,
          source: "self-signed",
          generated: false,
          cert,
          key,
          certPath,
          keyPath,
          fingerprint256: x509.fingerprint256,
          validTo: x509.validTo,
        };
      }
    } catch {
      // Corrupted/unreadable persisted self-signed cert — regenerate cleanly below.
    }
  }

  mkdirSync(options.tlsDir, { recursive: true, mode: 0o700 });
  const { cert, key } = generateSelfSignedCertificate(sans);
  writeFileSync(keyPath, key, { mode: 0o600 });
  writeFileSync(certPath, cert, { mode: 0o644 });

  const x509 = new X509Certificate(cert);
  return {
    enabled: true,
    source: "self-signed",
    generated: true,
    cert,
    key,
    certPath,
    keyPath,
    fingerprint256: x509.fingerprint256,
    validTo: x509.validTo,
  };
}
